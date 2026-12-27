import * as T from 'three';

// Solid cross-section fill, drawn after the normal frame. For each system: count
// front/back faces behind the cut in the stencil buffer, then paint the cut
// plane where the count is not zero. Scene materials are never changed.

// painted in this order, so later (deeper) tissues sit on top of the flesh fill
const CAPS:[string,number][]=[
  ['integumentary',0xa9574c],['connective',0xd8cdb4],['muscular',0x8e3030],
  ['digestive',0xb9775f],['respiratory',0xc98a86],['urinary',0xa8623f],
  ['reproductive',0xb06a72],['endocrine',0xb58a52],['cardiac',0x7a1f24],
  ['brain',0xc9a7a0],['lymphatic',0x6f9a58],['venous',0x34508c],
  ['arterial',0xb3282d],['nervous',0xd9b84a],['skeletal',0xe4d6b0],
];

type Entry={system:string;mesh:T.Mesh};

const stencilMat=(side:T.Side,op:T.StencilOp)=>new T.MeshBasicMaterial({
  side,colorWrite:false,depthWrite:false,depthTest:false,
  stencilWrite:true,stencilFunc:T.AlwaysStencilFunc,stencilZPass:op,
});

// one geometry per system, so each cap costs 3 draw calls instead of hundreds
function merge(meshes:T.Mesh[]){
  let nv=0,ni=0;
  for(const m of meshes){const g=m.geometry;nv+=g.attributes.position.count;ni+=g.index?g.index.count:g.attributes.position.count;}
  const pos=new Float32Array(nv*3),idx=new Uint32Array(ni),v=new T.Vector3();
  let ov=0,oi=0;
  for(const m of meshes){
    const g=m.geometry,p=g.attributes.position;
    for(let i=0;i<p.count;i++)v.fromBufferAttribute(p,i).applyMatrix4(m.matrixWorld).toArray(pos,(ov+i)*3);
    const n=g.index?g.index.count:p.count;
    for(let i=0;i<n;i++)idx[oi+i]=ov+(g.index?g.index.getX(i):i);
    ov+=p.count;oi+=n;
  }
  const out=new T.BufferGeometry();
  out.setAttribute('position',new T.BufferAttribute(pos,3));
  out.setIndex(new T.BufferAttribute(idx,1));
  return out;
}

export function createSliceCaps(){
  const back=stencilMat(T.BackSide,T.IncrementWrapStencilOp);
  const front=stencilMat(T.FrontSide,T.DecrementWrapStencilOp);
  const emptyGeo=new T.BufferGeometry();
  const volume=new T.Mesh(emptyGeo,back);
  volume.frustumCulled=false;
  const capMat=new T.MeshBasicMaterial({
    side:T.DoubleSide,toneMapped:false,
    stencilWrite:true,stencilRef:0,stencilFunc:T.NotEqualStencilFunc,
  });
  const quad=new T.Mesh(new T.PlaneGeometry(6,6),capMat);
  quad.frustumCulled=false;
  const cache=new Map<string,{key:string;geo:T.BufferGeometry}>();
  const point=new T.Vector3();

  return {
    render(renderer:T.WebGLRenderer,camera:T.Camera,entries:Iterable<Entry>){
      const planes=renderer.clippingPlanes;
      if(!planes.length)return;
      const bySystem=new Map<string,T.Mesh[]>();
      for(const e of entries){
        const m=e.mesh,mat=m.material as T.Material|T.Material[];
        const isTransparent=Array.isArray(mat)?mat.some(x=>x.transparent):mat.transparent;
        // translucent layers (skin below 0.984, faded systems) get no solid fill
        if(!m.visible||isTransparent)continue;
        const list=bySystem.get(e.system);
        if(list)list.push(m);else bySystem.set(e.system,[m]);
      }
      const autoClear=renderer.autoClear;
      renderer.autoClear=false;
      renderer.clippingPlanes=[];
      for(const [system,color] of CAPS){
        const meshes=bySystem.get(system);
        if(!meshes)continue;
        const key=meshes.map(m=>m.id).join(',');
        let hit=cache.get(system);
        if(!hit||hit.key!==key){
          hit?.geo.dispose();
          meshes.forEach(m=>m.updateWorldMatrix(true,false));
          hit={key,geo:merge(meshes)};
          cache.set(system,hit);
        }
        volume.geometry=hit.geo;
        capMat.color.setHex(color);
        for(const plane of planes){
          renderer.clearStencil();
          back.clippingPlanes=front.clippingPlanes=[plane];
          volume.material=back;renderer.render(volume,camera);
          volume.material=front;renderer.render(volume,camera);
          capMat.clippingPlanes=planes.filter(p=>p!==plane);
          plane.coplanarPoint(point);
          quad.position.copy(point);
          quad.lookAt(point.add(plane.normal));
          renderer.render(quad,camera);
        }
      }
      renderer.clippingPlanes=planes;
      renderer.autoClear=autoClear;
    },
    dispose(){
      cache.forEach(c=>c.geo.dispose());cache.clear();
      emptyGeo.dispose();back.dispose();front.dispose();capMat.dispose();quad.geometry.dispose();
    },
  };
}
