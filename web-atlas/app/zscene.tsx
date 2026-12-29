import {useEffect,useRef} from 'react';
import * as T from 'three';
import {OrbitControls} from 'three/examples/jsm/controls/OrbitControls.js';
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js';
import {DRACOLoader} from 'three/examples/jsm/loaders/DRACOLoader.js';
import {createSliceCaps} from './sliceCaps';
import {levelAllows} from './systemLevels';
import {SYSTEMS,type SceneState,type SystemId} from './anatomy';
import {decodeModelResponse} from './model-download';
import type {MeasureType} from './page';

export interface Annotation { id: string; note: string; }

export interface ZAtlas {
  sex:'male'|'female';
  engine:'zanatomy';
  systems:{id:SystemId;file:string;count:number}[];
  parts:{id:string;conceptId:string;name:string;system:SystemId;aliases?:string[]}[];
  concepts:{id:string;name:string;elements:string[];aliases?:string[]}[];
}

interface Props {
  atlas:ZAtlas;
  state:SceneState&{inspectorOpen:boolean};
  onSelect:(id:string,meta?:{name?:string;system?:SystemId})=>void;
  onProgress:(pct:number)=>void;
  onError:(msg:string)=>void;
  fade?:boolean;
  hiddenIds?:string[];
  female?:boolean;
  muscleLayer?:number;
  sliceTopPct?:number;
  sliceBottomPct?:number;
  sliceSagittalPct?:number;
  quizMode?:boolean;
  measureMode?:boolean;
  measureType?:MeasureType;
  annotations?:Annotation[];
  measureClearSeq?:number;
  onMeasureChange?:(cm:number|null)=>void;
  jointConfig?:{id:string;axis:'x'|'y'|'z';amp:number;pivot:'top'|'bottom'|'front';movingIds:string[];playing:boolean}|null;
  focusIds?:string[];
  heartCut?:boolean;
  systemOpacities?:Partial<Record<SystemId,number>>;
  systemLevels?:Partial<Record<SystemId,number>>;
  fadedIds?:string[];
  eyesGlbUrl?:string;
  onQuizEmpty?:(badIds:string[])=>void;
}


const CA_RENDER_ORDER:Record<string,number>={
  skeletal:0,borrowed:0,
  cardiac:1,respiratory:1,digestive:1,urinary:1,reproductive:1,lymphatic:1,endocrine:1,brain:1,arterial:1,venous:1,nervous:1,sensory:1,
  muscular:2,'donor-muscle':2,
  connective:3,
};

const applyCAHighlightShader=(mat:T.MeshStandardMaterial,hiHex='#ea7a23',alpha=0.88)=>{
  const c=new T.Color(hiHex);
  const prev=mat.onBeforeCompile;
  mat.customProgramCacheKey=()=>'ca_hi_v1_'+hiHex;
  mat.onBeforeCompile=(shader,renderer)=>{
    if(prev)prev(shader,renderer);
    shader.uniforms.uCAHiColor={value:new T.Vector4(c.r,c.g,c.b,alpha)};
    shader.fragmentShader='uniform vec4 uCAHiColor;\nvec3 caApplyHue(vec3 col,float hue){\n  const vec3 k=vec3(0.57735);\n  float cosA=cos(hue);\n  return col*cosA+cross(k,col)*sin(hue)+k*dot(k,col)*(1.0-cosA);\n}\n'+shader.fragmentShader;
    shader.fragmentShader=shader.fragmentShader.replace(
      '#include <dithering_fragment>',
      `if(uCAHiColor.a>0.001){
        vec3 hc=mix(gl_FragColor.rgb,gl_FragColor.rgb*uCAHiColor.rgb,0.8);
        hc=caApplyHue(hc,-0.1);
        hc=(hc-vec3(0.5))*1.4+vec3(0.5);
        hc+=vec3(0.15)+uCAHiColor.rgb*0.35;
        hc=mix(vec3(dot(hc,vec3(0.39,0.59,0.11))),hc,0.95);
        hc=clamp(hc,0.0,1.0);
        gl_FragColor.rgb=mix(gl_FragColor.rgb,hc,uCAHiColor.a);
      }
      #include <dithering_fragment>`
    );
  };
  mat.needsUpdate=true;
};

const caHeartPulse=(tSec:number)=>{
  // ~72 BPM (0.833s period) double-beat systole/diastole pulse
  const phase=(tSec*1.2)%1.0;
  const s1=Math.exp(-Math.pow((phase-0.12)/0.045,2))*0.045;
  const s2=Math.exp(-Math.pow((phase-0.28)/0.055,2))*0.024;
  return 1.0+s1+s2;
};

let entryFadeMat:T.MeshStandardMaterial|null=null;
const femaleMorphUniform={value:0};
const bodyBoundsUniform={value:new T.Vector4(0,1.75,0,0)};
const applyFemaleMorphShader=(mat:T.MeshStandardMaterial,tissue:"muscle"|"fascia"|"bone"|"organ"|"lobule"|"skin"="organ")=>{
  const prev=mat.onBeforeCompile;
  mat.customProgramCacheKey=()=>"anat_v3_"+tissue;
  mat.onBeforeCompile=(shader,renderer)=>{
    if(prev)prev(shader,renderer);
    shader.uniforms.uFemaleMorph=femaleMorphUniform;
    shader.uniforms.uBodyBounds=bodyBoundsUniform;
    shader.vertexShader="uniform float uFemaleMorph;\nuniform vec4 uBodyBounds;\nvarying vec3 vAnatWPos;\n"+shader.vertexShader;
    shader.vertexShader=shader.vertexShader.replace(
      "#include <project_vertex>",
      `vec4 mvPosition=vec4(transformed,1.0);
      #ifdef USE_BATCHING
        mvPosition=batchingMatrix*mvPosition;
      #endif
      #ifdef USE_INSTANCING
        mvPosition=instanceMatrix*mvPosition;
      #endif
      vec4 anatWP=modelMatrix*mvPosition;
      if(uFemaleMorph>0.01){
        float hN=clamp((anatWP.y-uBodyBounds.x)/max(0.5,uBodyBounds.y),0.0,1.0);
        float dx=anatWP.x-uBodyBounds.z;
        float shld=exp(-pow((hN-0.81)/0.075,2.0));
        float wst=exp(-pow((hN-0.62)/0.068,2.0));
        float hip=exp(-pow((hN-0.47)/0.088,2.0));
        float torsoMask=exp(-pow(dx/0.19,4.0));
        float hipMask=exp(-pow(dx/0.25,4.0));
        float sxM=1.0+uFemaleMorph*(-0.09*shld-0.115*wst*torsoMask+0.095*hip*hipMask);
        float szM=1.0+uFemaleMorph*(-0.05*wst*torsoMask+0.07*hip*hipMask);
        anatWP.x=uBodyBounds.z+dx*sxM;
        anatWP.z*=szM;
      }
      vAnatWPos=anatWP.xyz;
      mvPosition=viewMatrix*anatWP;
      gl_Position=projectionMatrix*mvPosition;`
    );
    shader.fragmentShader="varying vec3 vAnatWPos;\n"+shader.fragmentShader;
    const fragDetail = tissue==="muscle"
      ? `float fib1=sin(vAnatWPos.x*90.0+vAnatWPos.y*60.0)*cos(vAnatWPos.z*80.0);
         diffuseColor.rgb*=1.0+fib1*0.02;
         #ifndef FLAT_SHADED
           float crevM=clamp(abs(dot(normalize(vNormal),normalize(vViewPosition))),0.0,1.0);
           diffuseColor.rgb*=mix(0.76,1.04,pow(crevM,0.55));
         #endif`
      : tissue==="lobule"
      ? `float lb1=sin(vAnatWPos.x*240.0+sin(vAnatWPos.y*180.0)*1.6)*sin(vAnatWPos.y*240.0+cos(vAnatWPos.z*180.0)*1.6);
         float lb2=sin(vAnatWPos.x*470.0-vAnatWPos.y*420.0)*sin(vAnatWPos.z*430.0);
         float cell=smoothstep(-0.6,0.75,lb1)*0.24-0.12+lb2*0.06;
         diffuseColor.rgb*=vec3(1.0+cell*0.9,1.0+cell*1.12,1.0+cell*1.28);
         #ifndef FLAT_SHADED
           float crevL=clamp(abs(dot(normalize(vNormal),normalize(vViewPosition))),0.0,1.0);
           diffuseColor.rgb*=mix(0.74,1.05,pow(crevL,0.6));
         #endif`
      : tissue==="fascia"
      ? `float wv=sin(vAnatWPos.x*75.0+vAnatWPos.y*55.0)*cos(vAnatWPos.z*75.0);
         diffuseColor.rgb*=1.0+wv*0.015;`
      : tissue==="bone"
      ? `float gr=sin(vAnatWPos.x*410.0)*sin(vAnatWPos.y*410.0)*sin(vAnatWPos.z*410.0);
         diffuseColor.rgb*=1.0+gr*0.03;`
      : tissue==="skin"
      ? `float p1=sin(vAnatWPos.x*680.0+sin(vAnatWPos.y*520.0))*sin(vAnatWPos.y*680.0+cos(vAnatWPos.z*520.0));
         float p2=sin(vAnatWPos.x*180.0+vAnatWPos.z*180.0)*sin(vAnatWPos.y*160.0);
         diffuseColor.rgb*=1.0+p1*0.018+p2*0.022;
         #ifndef FLAT_SHADED
           float ndv=clamp(abs(dot(normalize(vNormal),normalize(vViewPosition))),0.0,1.0);
           float rimS=pow(1.0-ndv,2.6);
           diffuseColor.rgb=mix(diffuseColor.rgb,vec3(0.92,0.68,0.56),rimS*0.24);
         #endif`
      : `float org=sin(vAnatWPos.x*140.0+vAnatWPos.y*140.0)*sin(vAnatWPos.z*140.0);
         diffuseColor.rgb*=1.0+org*0.025;`;
    shader.fragmentShader=shader.fragmentShader.replace(
      "#include <color_fragment>",
      `#include <color_fragment>\n${fragDetail}`
    );
  };
  mat.needsUpdate=true;
};
// --- Unified skin pipeline ---------------------------------------------------
// A single tileable dermal micro-pore texture (multi-scale organic grain) shared
// by both sexes. Deliberately avoids periodic sine/stripe waves so no visible
// diagonal banding ever appears on the skin surface.
const makeDermalTexture=()=>{
  const size=256;
  const c=document.createElement('canvas');c.width=size;c.height=size;
  const ctx=c.getContext('2d');if(!ctx)return null;
  // Layered value-noise diffusion: cell 32 -> 8 -> 2 px. Pure organic grain,
  // no directional or periodic component, so the tile seams are invisible.
  const paint=(cell:number,rng:number)=>{
    for(let y=0;y<size;y+=cell){
      for(let x=0;x<size;x+=cell){
        // Near-white base (~238) so map*color stays close to the warm albedo,
        // with ±12 grain only. Keeps albedo intact while adding micro relief.
        const v=0.86+rng*0.14;
        const r=Math.round(v*255),g=Math.round(v*255),b=Math.round(v*255);
        ctx.fillStyle=`rgb(${r},${g},${b})`;
        ctx.fillRect(x,y,cell,cell);
      }
    }
  };
  let seed=1337;
  const rnd=()=>{seed=(seed*1664525+1013904223)>>>0;return (seed/4294967296);};
  paint(32,rnd());paint(8,rnd());paint(2,rnd());
  // Per-pixel micro pore speckle at a 1px scale for fine grain
  const img=ctx.getImageData(0,0,size,size);
  const d=img.data;
  for(let i=0;i<d.length;i+=4){
    const n=(rnd()-0.5)*18;
    d[i]=Math.max(0,Math.min(255,d[i]+n));
    d[i+1]=Math.max(0,Math.min(255,d[i+1]+n));
    d[i+2]=Math.max(0,Math.min(255,d[i+2]+n));
  }
  ctx.putImageData(img,0,0);
  const tex=new T.CanvasTexture(c);
  tex.wrapS=T.RepeatWrapping;tex.wrapT=T.RepeatWrapping;
  tex.colorSpace=T.SRGBColorSpace;
  tex.anisotropy=8;
  tex.needsUpdate=true;
  return tex;
};
let dermalTex:T.CanvasTexture|null=null;
const getDermalTexture=()=>dermalTex??(dermalTex=makeDermalTexture());
// Parameters are identical for both sexes; only albedo warmth differs so the
// two models share one PBR pipeline and one micro-pore texture.
const UNIFIED_SKY_PARAMS={roughness:0.50,metalness:0.0,sheen:0.28,sheenRoughness:0.65,clearcoat:0.04,clearcoatRoughness:0.6,envMapIntensity:0.80};
export const createUnifiedSkinMaterial=(sex:'male'|'female')=>{
  const tex=getDermalTexture();
  return new T.MeshPhysicalMaterial({
    color:sex==='female'?'#dfb396':'#d5a284',
    roughness:UNIFIED_SKY_PARAMS.roughness,
    metalness:UNIFIED_SKY_PARAMS.metalness,
    sheen:UNIFIED_SKY_PARAMS.sheen,
    sheenRoughness:UNIFIED_SKY_PARAMS.sheenRoughness,
    sheenColor:sex==='female'?'#f4c8b0':'#e8b094',
    clearcoat:UNIFIED_SKY_PARAMS.clearcoat,
    clearcoatRoughness:UNIFIED_SKY_PARAMS.clearcoatRoughness,
    envMapIntensity:UNIFIED_SKY_PARAMS.envMapIntensity,
    side:T.FrontSide,
    transparent:false,opacity:1,depthWrite:true,
    map:tex as T.Texture,
  });
};
let skinMaterialCache:Partial<Record<'male'|'female',T.MeshPhysicalMaterial>>={};
const getUnifiedSkinMaterial=(sex:'male'|'female')=>{
  const cached=skinMaterialCache[sex];
  if(cached)return cached;
  const m=createUnifiedSkinMaterial(sex);
  skinMaterialCache[sex]=m;
  return m;
};

// Procedural PBR bump textures for muscle and fascia (preserved from original pipeline).
const makeProcBump=(mode:"muscle"|"fascia"|"bone")=>{
  if(typeof document==="undefined")return null;
  const c=document.createElement("canvas");c.width=128;c.height=128;
  const ctx=c.getContext("2d");if(!ctx)return null;
  const img=ctx.createImageData(128,128);
  const d=img.data;
  const amp=mode==="muscle"?12:mode==="fascia"?8:10;
  let seed=mode==="muscle"?42:mode==="fascia"?99:7;
  const rnd=()=>{seed=(seed*1664525+1013904223)>>>0;return seed/4294967296;};
  for(let i=0;i<d.length;i+=4){
    const v=128+Math.round((rnd()-0.5)*amp);
    d[i]=v;d[i+1]=v;d[i+2]=v;d[i+3]=255;
  }
  ctx.putImageData(img,0,0);
  const tex=new T.CanvasTexture(c);
  tex.wrapS=T.RepeatWrapping;tex.wrapT=T.RepeatWrapping;
  return tex;
};
let pbrBumps:{muscle:T.CanvasTexture|null;fascia:T.CanvasTexture|null;bone:T.CanvasTexture|null}|null=null;
const getPbrBumps=()=>pbrBumps??(pbrBumps={muscle:makeProcBump("muscle"),fascia:makeProcBump("fascia"),bone:makeProcBump("bone")});
const SYS_COLOR:Record<string,string>={
  ...Object.fromEntries(SYSTEMS.map(s=>[s.id,s.color])),
  skeletal:'#e6decb', borrowed:'#e6decb', connective:'#d5cfc2',
  muscular:'#9e3b36', arterial:'#c93636', venous:'#3566b8',
  nervous:'#e8c958', brain:'#d8a0aa', cardiac:'#a6343a',
  respiratory:'#c9878e', digestive:'#b8836b', urinary:'#9c6654', lymphatic:'#6ea87d', integumentary:'#d9b59c', sensory:'#dce8ee',
  // Studio-grade PBR colors for Complete Anatomy 16-system upgrade
  skeletal_ivory: '#ffe4c4',    // warm ivory cortical bone
  skeletal_trabecular: '#d4a59a', // trabecular bone AO
  connective_white: '#f5f5f5',    // pearlescent articular cartilage
  connective_pearl: '#e6e0ec',    // fibrous white ligament
  muscular_crimson: '#a83841',    // deep crimson striated muscle
  muscular_ivory: '#f0e2db',     // ivory aponeuroses/tendons
  arterial_crimson: '#d22b2b',    // oxygenated crimson artery
  arterial_clearcoat: '#f0e2d2',  // wet sheen
  venous_sapphire: '#2a5a98',     // deep sapphire vein
  venous_clearcoat: '#3a6bb8',    // venous wall sheen
  brain_gold: '#d4a858',          // myelin-gold peripheral nerves
  brain_cortical: '#8a9a99',      // cortical gyri/sulci shading
  cardiac_muscular: '#c45a4a',    // cardiac muscle
  cardiac_serosal: '#f0e2d2',     // visceral serosal wet sheen
  respiratory_lung: '#f5f0e8',    // lung parenchyma
  respiratory_pleura: '#e0e8f0',   // pleural surface
  digestive_liver: '#f0e68c',     // liver parenchyma
  digestive_serosal: '#f5f5f5',   // serosal surface
  urinary_bladder: '#e0f7fa',     // bladder wall
  urinary_mucosal: '#b3e5fc',     // mucosal surface
  lymphatic_node: '#d4e6f1',      // lymph node
  endocrine_thyroid: '#ffe8e8',   // thyroid tissue
  reproductive_uterus: '#c46d75', // uterine tissue
  integumentary_skin: '#d8a182',  // skin base
  integumentary_subsurface: '#b56942', // subsurface scattering
  eyes_sclera: '#f2f0ec',        // sclera white
  eyes_iris: '#5a3a22',          // iris color
  eyes_cornea: '#e8f4fa',        // glossy cornea
  eyes_pupil: '#0c0d10',         // pupil
};

function makeFiberMap(){
  const c=document.createElement('canvas');c.width=128;c.height=128;
  const ctx=c.getContext('2d');if(!ctx)return null;
  ctx.fillStyle='#808080';ctx.fillRect(0,0,128,128);
  for(let x=0;x<128;x+=2){
    const v=105+Math.floor(Math.sin(x*0.9)*28+(x%4===0?18:-12));
    ctx.fillStyle=`rgb(${v},${v},${v})`;ctx.fillRect(x,0,2,128);
  }
  const tex=new T.CanvasTexture(c);
  tex.wrapS=tex.wrapT=T.RepeatWrapping;tex.repeat.set(6,6);
  return tex;
}

export default function ZAnatomyScene({atlas,state,onSelect,onProgress,onError,fade=false,hiddenIds=[],female=false,muscleLayer=3,sliceTopPct=100,sliceBottomPct=0,sliceSagittalPct=0,systemOpacities={},quizMode=false,jointConfig=null,focusIds=[],heartCut=false,measureMode=false,measureType='distance',annotations=[],measureClearSeq=0,onMeasureChange,systemLevels={},fadedIds=[],onQuizEmpty}:Props){
  const levelsRef=useRef(systemLevels);levelsRef.current=systemLevels;
  const fadedRef=useRef(fadedIds);fadedRef.current=fadedIds;
  const femaleRef=useRef(female);femaleRef.current=female;
  const layerRef=useRef(muscleLayer);layerRef.current=muscleLayer;
  const sliceTopRef=useRef(sliceTopPct);sliceTopRef.current=sliceTopPct;
  const sliceBottomRef=useRef(sliceBottomPct);sliceBottomRef.current=sliceBottomPct;
  const sliceSagittalRef=useRef(sliceSagittalPct);sliceSagittalRef.current=sliceSagittalPct;
  const sagClipPlaneRef=useRef(new T.Plane(new T.Vector3(1,0,0),10));
  const systemOpacitiesRef=useRef<Partial<Record<SystemId,number>>>(systemOpacities);systemOpacitiesRef.current=systemOpacities;
  const systemMatsRef=useRef<Partial<Record<SystemId,T.MeshStandardMaterial[]>>>({});
  const botClipPlaneRef=useRef(new T.Plane(new T.Vector3(0,1,0),10));
  const quizModeRef=useRef(quizMode);quizModeRef.current=quizMode;
  const onQuizEmptyRef=useRef(onQuizEmpty);onQuizEmptyRef.current=onQuizEmpty;
  const lastEmptyQuizKeyRef=useRef('');
  const jointRef=useRef(jointConfig);jointRef.current=jointConfig;
  const jointGroupRef=useRef<T.Group|null>(null);
  const jointActiveKeyRef=useRef('');
  const focusRef=useRef(focusIds);focusRef.current=focusIds;
  const heartCutRef=useRef(heartCut);heartCutRef.current=heartCut;
  const heartZRef=useRef<{minZ:number;maxZ:number}>({minZ:-0.1,maxZ:0.1});
  const brainXRef=useRef<{minX:number;maxX:number}>({minX:-0.1,maxX:0.1});
  const rendererRef=useRef<T.WebGLRenderer|null>(null);
  const measureModeRef=useRef(measureMode);measureModeRef.current=measureMode;
  const onMeasureChangeRef=useRef(onMeasureChange);onMeasureChangeRef.current=onMeasureChange;
  const measureTypeRef=useRef<MeasureType>(measureType);measureTypeRef.current=measureType;
  const measurePointARef=useRef<T.Vector3|null>(null);
  const measurePointBRef=useRef<T.Vector3|null>(null);
  const measurePointCRef=useRef<T.Vector3|null>(null); // 3rd point for angle/area
  const measureLineRef=useRef<T.Line|null>(null);
  const measureSphereARef=useRef<T.Mesh|null>(null);
  const measureSphereBRef=useRef<T.Mesh|null>(null);
  const measureSphereCRef=useRef<T.Mesh|null>(null);
  const edgeLineRef=useRef<T.Line|null>(null);
  const measureExtraRef=useRef<T.Object3D[]>([]);
  const disposeMat=(m:T.Material|T.Material[])=>{if(Array.isArray(m)){m.forEach(x=>x.dispose());}else{m.dispose();}};
  const lastClearSeqRef=useRef(measureClearSeq);
  const boundsRef=useRef<{minY:number;maxY:number;minX:number;maxX:number}>({minY:0,maxY:1.8,minX:-0.35,maxX:0.35});
  const bodyMedXRef=useRef<number|null>(null);
  const clipPlaneRef=useRef(new T.Plane(new T.Vector3(0,-1,0),10));
  const fadeRef=useRef(fade);fadeRef.current=fade;
  const hiddenRef=useRef(hiddenIds);hiddenRef.current=hiddenIds;
  const hostRef=useRef<HTMLDivElement>(null);
  const stateRef=useRef(state);
  const onSelectRef=useRef(onSelect);
  const onProgressRef=useRef(onProgress);
  const onErrorRef=useRef(onError);
  stateRef.current=state;
  onSelectRef.current=onSelect;
  onProgressRef.current=onProgress;
  onErrorRef.current=onError;

  const meshesRef=useRef(new Map() as any);
  const loadedSysRef=useRef(new Set<string>());
  const loadingSysRef=useRef(new Set<string>());
  const binLoadingRef=useRef(new Set<string>());
  
  const eyesGlbLoadedRef=useRef<string|null>(null);
  const eyesGlbLoadingRef=useRef<string|null>(null);
  const eyesGlbMissingRef=useRef<Set<string>>(new Set());
  const atlasJsonCacheRef=useRef<Record<string,any>>({});
  const EYE_RE=/\b(eyeball|bulbus|cornea|iris|pupil|lens|sclera|ciliary|retina|macula|fovea|vitreous|anterior chamber|posterior chamber|anterior segment|posterior segment|lacrimal|conjunctiv|caruncle|eyelid|palpebr)\b|\bchoroid\b(?!\s+plexus)/i;
  const annotationsRef=useRef<Annotation[]>(annotations);annotationsRef.current=annotations;
  const annotationPinRef=useRef<Record<string,{mesh:T.Object3D}>>({});
  const loaderRef=useRef<GLTFLoader|null>(null);
  const rootRef=useRef<T.Group|null>(null);
  const cameraRef=useRef<T.PerspectiveCamera|null>(null);
  const controlsRef=useRef<OrbitControls|null>(null);
  const centerRef=useRef<T.Vector3>(new T.Vector3(0,0.9,0));
  const camGoalPosRef=useRef<T.Vector3|null>(null);
  const camGoalTargetRef=useRef<T.Vector3|null>(null);
  const framedRef=useRef(false);
  const lastResetRef=useRef(-1);
  const lastFocusKeyRef=useRef('');
  const singleSysRef=useRef('');
  const hiMatRef=useRef<T.MeshStandardMaterial|null>(null);
  const pbrAnisoRef=useRef(8);
  const clonePbrRef=useRef<(src:T.Material,aniso:number)=>T.MeshPhysicalMaterial|null>(null);

  const applyView=(view:SceneState['view'],targetBox?:T.Box3,zoomMult=1)=>{
    const cam=cameraRef.current,ctrl=controlsRef.current;
    if(!cam||!ctrl)return;
    const c=targetBox?targetBox.getCenter(new T.Vector3()):centerRef.current.clone();
    const s=targetBox?targetBox.getSize(new T.Vector3()):new T.Vector3(0.6,1.8,0.4);
    const asp=Math.max(cam.aspect||0.5,0.45);
    const horiz=view==='side'?s.z:(view==='three-quarter'?Math.hypot(s.x,s.z)*0.72:s.x);
    const half=Math.max(s.y*0.5,horiz*0.5/asp);
    const maxDim=Math.max(s.x,s.y,s.z);
    let shiftFrac=0;
    if(quizModeRef.current&&targetBox){zoomMult=Math.max(zoomMult,maxDim<0.06?1.3:1.45);shiftFrac=0.30;}
    else if(jointRef.current&&targetBox){zoomMult=Math.max(zoomMult,1.82);shiftFrac=0.35;}
    else if(stateRef.current.isolate&&targetBox){zoomMult=Math.max(zoomMult,1.5);shiftFrac=0.24;}
    else if(targetBox){c.y-=Math.max(s.y*0.06,0.01);}
    const fitDist=(half/Math.tan((cam.fov*Math.PI)/360))*1.28*zoomMult;
    const minFloor=(quizModeRef.current&&targetBox)?0.004:0.03;
    const dist=Math.max(fitDist,maxDim*1.15*zoomMult,minFloor);
    const nextNear=(quizModeRef.current&&targetBox)?Math.min(0.004,Math.max(0.0005,dist*0.1)):0.004;
    if(Math.abs(cam.near-nextNear)>1e-5){cam.near=nextNear;cam.updateProjectionMatrix();}
    ctrl.minDistance=(quizModeRef.current&&targetBox)?Math.min(0.02,Math.max(0.002,dist*0.4)):0.02;
    if(shiftFrac>0){const halfVisH=dist*Math.tan((cam.fov*Math.PI)/360);c.y-=halfVisH*shiftFrac;}
    const goalPos=new T.Vector3();
    if(view==='back')goalPos.set(c.x,c.y,c.z-dist);
    else if(view==='side')goalPos.set(c.x+dist,c.y,c.z);
    else if(view==='front')goalPos.set(c.x,c.y,c.z+dist);
    else goalPos.set(c.x+dist*0.38,c.y+dist*0.08,c.z+dist*0.92);
    if(!framedRef.current||(quizModeRef.current&&targetBox)){
      if(quizModeRef.current&&rootRef.current)rootRef.current.rotation.y=0;
      ctrl.target.copy(c);
      cam.position.copy(goalPos);
      camGoalPosRef.current=null;
      camGoalTargetRef.current=null;
      ctrl.update();
    }else{
      camGoalTargetRef.current=c.clone();
      camGoalPosRef.current=goalPos;
    }
  };

  const disposeObjectDeep=(obj:T.Object3D)=>{
    const seenTex=new Set<T.Texture>();
    const seenMat=new Set<T.Material>();
    obj.traverse((o:any)=>{
      const mesh=o as T.Mesh;
      if(mesh.geometry)mesh.geometry.dispose();
      const mats=Array.isArray(mesh.material)?mesh.material:(mesh.material?[mesh.material]:[]);
      mats.forEach((m:any)=>{
        if(!m||seenMat.has(m))return;
        seenMat.add(m);
        if(m.userData?.__pbrHi&&!seenMat.has(m.userData.__pbrHi)){
          seenMat.add(m.userData.__pbrHi);
          if(typeof m.userData.__pbrHi.dispose==='function')m.userData.__pbrHi.dispose();
          delete m.userData.__pbrHi;
        }
        [m.map,m.normalMap,m.roughnessMap,m.metalnessMap,m.aoMap,m.emissiveMap].forEach((t:any)=>{if(t&&!seenTex.has(t)){seenTex.add(t);t.dispose();}});
        if(m.dispose)m.dispose();
      });
    });
  };


  const applySystemOpacities=()=>{
    const ops=systemOpacitiesRef.current;
    (Object.entries(systemMatsRef.current) as [SystemId,T.MeshStandardMaterial[]|undefined][]).forEach(([sysId,mats])=>{
      if(!mats)return;
      const op=Math.min(1,Math.max(0,ops?.[sysId]??1));
      mats.forEach(m=>{
        const baseOp=typeof m.userData.baseOpacity==='number'?m.userData.baseOpacity:1;
        const baseTr=Boolean(m.userData.baseTransparent);
        const baseDW=m.userData.baseDepthWrite!==undefined?Boolean(m.userData.baseDepthWrite):true;
        const nextTr=op<0.99?true:baseTr;
        const nextDW=op>=0.95?baseDW:false;
        const changed=m.transparent!==nextTr||m.depthWrite!==nextDW;
        m.transparent=nextTr;
        m.depthWrite=nextDW;
        m.opacity=op<0.99?(op<=0.001?0:baseOp*op):baseOp;
        if(changed)m.needsUpdate=true;
      });
    });
  };

  const syncVisuals=()=>{
    const st=stateRef.current;
    const selSet=new Set(st.selected);
    const visSet=new Set(st.visible);
    const hiddenSet=new Set(hiddenRef.current),fadedSet=new Set(fadedRef.current);
    const levels=levelsRef.current;
    applySystemOpacities();

    const hasGlbSkin=false;
    const hi=hiMatRef.current;
    const fList=focusRef.current;
    const fSet=fList.length>0?new Set(fList):null;
    const jPresetId=jointRef.current?.id?.split(':')[0]??'';
    const fKey=fList.length>0?`${jPresetId}:${fList.length}:${fList[0]}`:'';
    const focusBox=new T.Box3();
    const CUTS=['respiratory','digestive','urinary','cardiac','brain','reproductive','endocrine','sensory'];
    const chestOpen=false;
    const ribCapIds=chestOpen?new Set(atlas.parts.filter(p=>p.system==='skeletal'&&/\b(sternum|xiphoid|manubrium|costal|rib [1-7]|1st rib|2nd rib|3rd rib|4th rib|5th rib|6th rib|7th rib)\b/i.test(p.name)).map(p=>p.id)):new Set<string>();
    const activeCuts=CUTS.filter(c=>visSet.has(c as SystemId));
    const singleSys=(!fSet&&activeCuts.length===1&&!visSet.has('muscular')&&!visSet.has('connective')&&!visSet.has('integumentary')&&!visSet.has('arterial')&&!visSet.has('venous')&&!visSet.has('nervous')&&!visSet.has('lymphatic'))?activeCuts[0]:'';
    const singleBox=new T.Box3();const visBox=new T.Box3();heartZRef.current={minZ:99,maxZ:-99};brainXRef.current={minX:99,maxX:-99};
    const brainOn=visSet.has('brain');
    const skullCapIds=new Set(atlas.parts.filter(p=>p.system==='skeletal'&&/\b(frontal|frontale|parietal|parietale|calvaria|skullcap|vault)\b/i.test(p.name)).map(p=>p.id));
    const selBox=new T.Box3();
    let __visCnt=0;
    meshesRef.current.forEach((entry:any,id:string)=>{
      const pid=entry.partId??id;
      const isSel=selSet.has(pid);
      const isHid=hiddenSet.has(pid)&&!isSel;
      if(!entryFadeMat)entryFadeMat=new T.MeshStandardMaterial({color:'#8b95a5',transparent:true,opacity:0.16,depthWrite:false,roughness:0.7});
      // origin/insertion meshes belong to the skeleton's last level; never hide focused joint bones
      const inJointFocus=!!(jointRef.current&&fSet&&fSet.has(pid));
      const attachOk=isSel||inJointFocus||(levels.skeletal??3)>=3||!/\.(ol|or|el|er)$/i.test(entry.name??'');
      const layerOk=inJointFocus||(attachOk&&levelAllows(entry.system,entry.name??'',levels[entry.system as SystemId],isSel));
      const isMalePart=femaleRef.current&&((entry.system==='reproductive'&&!entry.femaleOnly)||/\b(penis|penile|testis|testes|testicular|scrotum|scrotal|epididymis|ductus deferens|vas deferens|prostate|prostatic|seminal|bulbourethral|corpus cavernosum|corpus spongiosum|glans penis|prepuce|foreskin|spermatic|cremaster|ejaculatory|pudendal)\b/i.test(entry.name??'')||/genital branch/i.test(entry.name??''));
      const isFemaleOnly=!femaleRef.current&&!!entry.femaleOnly;
      const isMaleOnly=femaleRef.current&&!!entry.maleOnly;
      const skullLift=brainOn&&visSet.has('skeletal')&&skullCapIds.has(pid);const hideSinus=!isSel&&skullLift&&/sinus/i.test(entry.name??'');if(!entry.cachedBox)entry.cachedBox=new T.Box3().setFromObject(entry.mesh);
      const isStrayVentricle = (entry.system==='cardiac'||(fSet&&fSet.has(pid)&&visSet.has('cardiac')))&&(/fourth ventricle|third ventricle|lateral ventricle|cerebral aqueduct|choroid plexus|tela choroidea|auricularis/i.test(entry.name??'')||entry.cachedBox.min.y>1.36);
      const isFemConnLig=femaleRef.current&&!!entry.femaleOnly&&/ligament/i.test(entry.name??'')&&visSet.has('connective');
      const isProcBreast=entry.system==='integumentary'&&!!entry.isBreastPart;
      // Show internal Female breast/mammary anatomy when chest musculature or integumentary is active (no opaque skin shell)
      const showProcBreast=isProcBreast&&femaleRef.current&&(visSet.has('integumentary')||visSet.has('muscular'));
      const sysOp=Math.min(1,Math.max(0,systemOpacitiesRef.current?.[entry.system as SystemId]??1));
      const opVisible=isSel||st.isolate||sysOp>0.001;
      entry.mesh.visible=opVisible&&!isMalePart&&!isFemaleOnly&&!isMaleOnly&&!isHid&&!hideSinus&&!isStrayVentricle&&layerOk&&(fSet?(fSet.has(pid)||isSel):(st.isolate?isSel:(visSet.has(entry.system)||isFemConnLig||showProcBreast||isSel)));
      if(entry.mesh.visible)__visCnt++;
      const useHi=isSel&&hi&&!quizModeRef.current&&!st.isolate;
      entry.mesh.material=useHi?hi:((!st.isolate&&(fadedSet.has(pid)||(fadeRef.current&&selSet.size>0)))?entryFadeMat:entry.baseMat);
      // PBR preservation: when the source mesh carried embedded textures, use an
      // emissive-highlight clone of that PBR material instead of the flat orange
      // highlight so textures/roughness survive selection.
      if(entry.baseMatKey==='pbr'){
        const pm=entry.baseMat as unknown as T.MeshPhysicalMaterial;
        if(!pm.userData.__pbrHi){
          const hiClone=clonePbrRef.current?.(pm,pbrAnisoRef.current);
          if(hiClone){
            hiClone.color=new T.Color(0xffffff);
            hiClone.emissive=new T.Color('#7c2d12');
            hiClone.emissiveIntensity=1.0;
            hiClone.roughness=0.35;
            hiClone.metalness=0.04;
            hiClone.transparent=false;
            hiClone.depthWrite=true;applyCAHighlightShader(hiClone);
            hiClone.needsUpdate=true;
            pm.userData.__pbrHi=hiClone;
          }
        }
        if(useHi&&pm.userData.__pbrHi)(entry.mesh as T.Mesh).material=pm.userData.__pbrHi;
      }
      // Annotation pin rendering
      if(!annotationPinRef.current)annotationPinRef.current={};
      const pin=annotationPinRef.current[pid];
      if(pin){
        const basePos=entry.homePos?entry.homePos:entry.mesh.position;
        pin.mesh.position.copy(basePos);
        pin.mesh.visible=true;
        // Add label on click via hover (already handled by hover system)
      }
      const inJoint=!!(jointGroupRef.current&&entry.mesh.parent===jointGroupRef.current);
      if(inJoint){
        // Keep local offset inside joint pivot group
      }else if(st.explode>0.001){
        entry.mesh.position.copy(entry.homePos).addScaledVector(entry.dir,st.explode*0.75);
      }else{
        entry.mesh.position.copy(entry.homePos);
        if(skullLift){entry.mesh.position.y+=0.18;entry.mesh.position.z-=0.10;}
        else if(chestOpen&&ribCapIds.has(pid)){
          const nm=entry.name??'';
          const sx=/\(left\)/i.test(nm)?0.14:/\(right\)/i.test(nm)?-0.14:0;
          const sy=/sternum|xiphoid|manubrium/i.test(nm)?0.18:0.04;
          entry.mesh.position.x+=sx;entry.mesh.position.y+=sy;entry.mesh.position.z+=0.12;
        }
      }
    const isHeartView=visSet.has('cardiac')&&!visSet.has('skeletal')&&!visSet.has('digestive')&&!visSet.has('respiratory');
      const isVenaCavaTail=isHeartView&&(/inferior vena cava|vena cava inferior|inferior segment/i.test(entry.name??'')||entry.cachedBox.min.y<1.06);
      if((isSel&&st.isolate)||(fSet&&fSet.has(pid)&&entry.mesh.visible)||(singleSys&&entry.system===singleSys&&entry.mesh.visible)){
        if(!entry.cachedBox)entry.cachedBox=new T.Box3().setFromObject(entry.mesh);
        if(isSel&&st.isolate&&entry.mesh.visible)selBox.union(entry.cachedBox);
        if(fSet&&fSet.has(pid)&&entry.mesh.visible&&!isVenaCavaTail)focusBox.union(entry.cachedBox);
        if(singleSys&&entry.system===singleSys&&entry.mesh.visible&&!isVenaCavaTail)singleBox.union(entry.cachedBox);
      }
      if(entry.mesh.visible&&!isVenaCavaTail&&entry.cachedBox&&!entry.cachedBox.isEmpty())visBox.union(entry.cachedBox);
      if(isHeartView&&entry.mesh.visible&&!isVenaCavaTail&&(entry.system==='cardiac'||(fSet&&fSet.has(pid)))){
        const cb=entry.cachedBox;
        if(!cb.isEmpty())heartZRef.current={minZ:Math.min(heartZRef.current.minZ,cb.min.z),maxZ:Math.max(heartZRef.current.maxZ,cb.max.z)};
      }
      if(entry.system==='brain'&&entry.mesh.visible&&entry.cachedBox&&!entry.cachedBox.isEmpty()){const bb=entry.cachedBox;brainXRef.current={minX:Math.min(brainXRef.current.minX,bb.min.x),maxX:Math.max(brainXRef.current.maxX,bb.max.x)};}
    });
    // Articulated Joint Movements pivot parenting (reset previous pivot before framing)
    const jc=jointRef.current;
    const jKey=jc?`${jc.id}:${jc.pivot}:${jc.movingIds.length}`:'';
    if(jointActiveKeyRef.current!==jKey&&rootRef.current){
      if(jointGroupRef.current){
        const oldG=jointGroupRef.current;
        oldG.rotation.set(0,0,0);
        oldG.updateMatrixWorld(true);
        [...oldG.children].forEach(ch=>{
          const mkey=(ch.userData as {__mkey?:string}).__mkey;
          const zid=(ch.userData as {z_id?:string}).z_id;
          const ent=(mkey?meshesRef.current.get(mkey):null)??(zid?meshesRef.current.get(zid):null);
          if(ent&&ent.homeParent){
            ent.homeParent.add(ch);
            ch.position.copy(ent.homePos);
            if(ent.homeQuat)ch.quaternion.copy(ent.homeQuat);
            if(ent.homeScale)ch.scale.copy(ent.homeScale);
            ch.updateMatrix();
          }else{
            rootRef.current!.attach(ch);
          }
        });
        rootRef.current.remove(oldG);
        rootRef.current.updateMatrixWorld(true);
        jointGroupRef.current=null;
      }
      jointActiveKeyRef.current=jKey;
      if(jc&&jc.movingIds.length>0){
        const mSet=new Set(jc.movingIds);
        const mBox=new T.Box3();
        const toAttach:T.Object3D[]=[];
        meshesRef.current.forEach((ent:any,pid:string)=>{
          if(mSet.has(ent.partId??pid)&&ent.mesh){
            const b=(ent.cachedBox&&!ent.cachedBox.isEmpty())?ent.cachedBox:new T.Box3().setFromObject(ent.mesh);
            if(!b.isEmpty())mBox.union(b);
            toAttach.push(ent.mesh);
          }
        });
        if(!mBox.isEmpty()&&toAttach.length>0){
          const mc=mBox.getCenter(new T.Vector3());
          const py=jc.pivot==='bottom'?mBox.min.y:(jc.pivot==='front'?mc.y:mBox.max.y);
          const pz=jc.pivot==='front'?mBox.min.z:mc.z;
          const piv=new T.Group();
          const pivLocal=rootRef.current.worldToLocal(new T.Vector3(mc.x,py,pz));
          piv.position.copy(pivLocal);
          rootRef.current.add(piv);
          rootRef.current.updateMatrixWorld(true);
          toAttach.forEach(m=>piv.attach(m));
          jointGroupRef.current=piv;
        }
      }
    }

    if(st.isolate&&!selBox.isEmpty()){
      lastEmptyQuizKeyRef.current='';
      applyView(st.view,selBox);
    }else if(quizModeRef.current&&st.isolate&&st.selected.length>0&&selBox.isEmpty()&&[...visSet].every(sid=>loadedSysRef.current.has(sid)&&!loadingSysRef.current.has(sid))){
      const emptyKey=st.selected.slice().sort().join(',');
      if(lastEmptyQuizKeyRef.current!==emptyKey){
        lastEmptyQuizKeyRef.current=emptyKey;
        const bad=[...st.selected];
        queueMicrotask(()=>onQuizEmptyRef.current?.(bad));
      }
    }else if(fKey&&!focusBox.isEmpty()){
      const allReady=[...visSet].every(sid=>loadedSysRef.current.has(sid));
      const fullKey=`${fKey}:${allReady?'1':'0'}`;
      if(lastFocusKeyRef.current!==fullKey){
        lastFocusKeyRef.current=fullKey;
        lastResetRef.current=st.reset;
        if(rootRef.current)rootRef.current.rotation.y=0;
        framedRef.current=true;
        const framedBox=focusBox.clone();
        if(jointRef.current){
          const fsz=framedBox.getSize(new T.Vector3());
          framedBox.expandByScalar(Math.max(fsz.y*0.06,0.02));
        }
        applyView(st.view,framedBox,1.08);
      }
    }else{
      if(!fKey&&lastFocusKeyRef.current)lastFocusKeyRef.current='';
      if(singleSys&&!singleBox.isEmpty()&&singleSysRef.current!==singleSys){
        singleSysRef.current=singleSys;if(singleSys==='brain'||visSet.has('skeletal'))singleBox.expandByScalar(visSet.has('skeletal')?0.14:0.08);applyView(st.view,singleBox);
      }else if(!singleSys&&singleSysRef.current&&!visBox.isEmpty()&&[...visSet].every(sid=>loadedSysRef.current.has(sid))){
        singleSysRef.current='';
        applyView(st.view,visBox);
      }else if(st.reset!==lastResetRef.current&&[...visSet].every(sid=>loadedSysRef.current.has(sid))&&!visBox.isEmpty()){
        lastResetRef.current=st.reset;
        singleSysRef.current='';
        if(rootRef.current)rootRef.current.rotation.y=0;
        const isOrgansOnly=activeCuts.length>=2&&!visSet.has('skeletal')&&!visSet.has('muscular')&&!visSet.has('integumentary');
        applyView(st.view,visBox,isOrgansOnly?0.84:1);
      }
    }
  };

  const ensureSystemsLoaded=async(neededIds:SystemId[])=>{
    const loader=loaderRef.current,root=rootRef.current;
    if(!loader||!root)return;
    const PRIORITY:SystemId[]=['skeletal','muscular','connective','cardiac','brain','respiratory','digestive','urinary','arterial','venous','nervous','lymphatic','endocrine','reproductive'];
    const toLoad=atlas.systems
      .filter(s=>neededIds.includes(s.id)&&!loadedSysRef.current.has(s.id)&&!loadingSysRef.current.has(s.id))
      .sort((a,b)=>(PRIORITY.indexOf(a.id)===-1?99:PRIORITY.indexOf(a.id))-(PRIORITY.indexOf(b.id)===-1?99:PRIORITY.indexOf(b.id)));
    if(toLoad.length===0){onProgressRef.current(100);syncVisuals();return;}
    for(const sys of toLoad)loadingSysRef.current.add(sys.id);
    onProgressRef.current(15);
    let done=0;
    for(const sys of toLoad){
      try{
        const gltf=await loader.loadAsync(sys.file.startsWith('/')?`${import.meta.env.BASE_URL}${sys.file.slice(1)}`:sys.file);
        if(rootRef.current!==root||loadedSysRef.current.has(sys.id)){
          disposeObjectDeep(gltf.scene);
          continue;
        }
        const sysColorKey=sys.id.replace(/_/g,'-');
        const baseColor=SYS_COLOR[`${sys.id}_${sysColorKey}`]||SYS_COLOR[sys.id]||'#dfd8c8';
        const isM=sys.id==='muscular',isB=sys.id==='skeletal'||sys.id==='connective',isSens=sys.id==='sensory',isSkin=sys.id==='integumentary';
        const isConn=sys.id==='connective';
        const isOrg=['cardiac','respiratory','digestive','urinary','brain','reproductive','endocrine'].includes(sys.id);
        // Studio-grade PBR parameters per system (Complete Anatomy quality)
        const matParams={
          skeletal:{
            color:SYS_COLOR.skeletal_ivory,
            roughness:0.38, metalness:0.04, clearcoat:0.12, clearcoatRoughness:0.45,
            sheen:0.15, sheenRoughness:0.1, sheenColor:SYS_COLOR.skeletal_trabecular,
            envMapIntensity:0.75, side:T.FrontSide
          },
          skeletal_trabecular:{
            color:SYS_COLOR.skeletal_trabecular,
            roughness:0.42, metalness:0.06, clearcoat:0.08, clearcoatRoughness:0.50,
            sheen:0.10, sheenRoughness:0.12, sheenColor:SYS_COLOR.skeletal_trabecular,
            envMapIntensity:0.80, side:T.FrontSide
          },
          connective:{
            color:SYS_COLOR.connective_white,
            roughness:0.30, metalness:0.03, clearcoat:0.10, clearcoatRoughness:0.30,
            sheen:0.25, sheenRoughness:0.28, sheenColor:SYS_COLOR.connective_pearl,
            envMapIntensity:0.90, side:T.FrontSide, transparent:true, opacity:0.30, depthWrite:false
          },
          muscular:{
            color:SYS_COLOR.muscular_crimson,
            roughness:0.36, metalness:0.05, clearcoat:0.42, clearcoatRoughness:0.32,
            sheen:0.38, sheenRoughness:0.55, sheenColor:SYS_COLOR.muscular_ivory,
            envMapIntensity:0.95, side:T.FrontSide, bumpMap:getPbrBumps().muscle, bumpScale:0.008
          },
          arterial:{
            color:SYS_COLOR.arterial_crimson,
            roughness:0.32, metalness:0.03, clearcoat:0.20, clearcoatRoughness:0.35,
            sheen:0.20, sheenRoughness:0.30, sheenColor:SYS_COLOR.arterial_clearcoat,
            envMapIntensity:0.85, side:T.FrontSide
          },
          venous:{
            color:SYS_COLOR.venous_sapphire,
            roughness:0.34, metalness:0.02, clearcoat:0.15, clearcoatRoughness:0.30,
            sheen:0.18, sheenRoughness:0.25, sheenColor:SYS_COLOR.venous_clearcoat,
            envMapIntensity:0.78, side:T.FrontSide
          },
          nervous:{
            color:SYS_COLOR.brain_gold,
            roughness:0.30, metalness:0.03, clearcoat:0.05, clearcoatRoughness:0.20,
            sheen:0.30, sheenRoughness:0.25, sheenColor:new T.Color(0.85,0.65,0.10),
            envMapIntensity:0.80, side:T.FrontSide
          },
          brain:{
            color:SYS_COLOR.brain_cortical,
            roughness:0.35, metalness:0.04, clearcoat:0.08, clearcoatRoughness:0.35,
            sheen:0.20, sheenRoughness:0.20, sheenColor:new T.Color(0.80,0.75,0.60),
            envMapIntensity:0.85, side:T.FrontSide
          },
          cardiac:{
            color:SYS_COLOR.cardiac_muscular,
            roughness:0.40, metalness:0.04, clearcoat:0.30, clearcoatRoughness:0.35,
            sheen:0.25, sheenRoughness:0.30, sheenColor:SYS_COLOR.cardiac_serosal,
            envMapIntensity:0.80, side:T.DoubleSide
          },
          respiratory:{
            color:SYS_COLOR.respiratory_lung,
            roughness:0.38, metalness:0.03, clearcoat:0.10, clearcoatRoughness:0.25,
            sheen:0.12, sheenRoughness:0.15, sheenColor:SYS_COLOR.respiratory_pleura,
            envMapIntensity:0.75, side:T.FrontSide
          },
          digestive:{
            color:SYS_COLOR.digestive_liver,
            roughness:0.42, metalness:0.04, clearcoat:0.12, clearcoatRoughness:0.30,
            sheen:0.18, sheenRoughness:0.20, sheenColor:SYS_COLOR.digestive_serosal,
            envMapIntensity:0.78, side:T.FrontSide
          },
          urinary:{
            color:SYS_COLOR.urinary_bladder,
            roughness:0.36, metalness:0.03, clearcoat:0.10, clearcoatRoughness:0.25,
            sheen:0.15, sheenRoughness:0.15, sheenColor:SYS_COLOR.urinary_mucosal,
            envMapIntensity:0.75, side:T.FrontSide
          },
          lymphatic:{
            color:SYS_COLOR.lymphatic_node,
            roughness:0.32, metalness:0.03, clearcoat:0.08, clearcoatRoughness:0.20,
            sheen:0.10, sheenRoughness:0.10, sheenColor:SYS_COLOR.lymphatic_node,
            envMapIntensity:0.78, side:T.FrontSide
          },
          endocrine:{
            color:SYS_COLOR.endocrine_thyroid,
            roughness:0.30, metalness:0.03, clearcoat:0.05, clearcoatRoughness:0.15,
            sheen:0.08, sheenRoughness:0.05, sheenColor:new T.Color(0.95,0.90,0.85),
            envMapIntensity:0.70, side:T.FrontSide
          },
          reproductive:{
            color:SYS_COLOR.reproductive_uterus,
            roughness:0.44, metalness:0.03, clearcoat:0.20, clearcoatRoughness:0.35,
            sheen:0.30, sheenRoughness:0.35, sheenColor:SYS_COLOR.reproductive_uterus,
            envMapIntensity:0.80, side:T.DoubleSide
          },
          integumentary:{
            color:SYS_COLOR.integumentary_skin,
            roughness:0.54, metalness:0.0, clearcoat:0.12, clearcoatRoughness:0.52,
            sheen:0.42, sheenRoughness:0.65, sheenColor:SYS_COLOR.integumentary_subsurface,
            envMapIntensity:0.75, side:T.DoubleSide, transparent:true, opacity:0.42, depthWrite:false
          },
          sensory:{
            color:SYS_COLOR.eyes_sclera,
            roughness:0.25, metalness:0.05, clearcoat:0.15, clearcoatRoughness:0.20,
            sheen:0.30, sheenRoughness:0.25, sheenColor:SYS_COLOR.eyes_iris,
            envMapIntensity:0.90, side:T.FrontSide
          }
        };
        const sysConf=(matParams as Record<string,any>)[sys.id]||{
          color:baseColor, roughness:0.44, metalness:0.02, clearcoat:0.15, clearcoatRoughness:0.30,
          sheen:0.20, sheenRoughness:0.25, sheenColor:new T.Color(1,1,1), envMapIntensity:0.80,
          side:T.FrontSide
        };
        const sysMat=new T.MeshPhysicalMaterial({
          color:sysConf.color, roughness:sysConf.roughness, metalness:sysConf.metalness,
          clearcoat:sysConf.clearcoat, clearcoatRoughness:sysConf.clearcoatRoughness,
          sheen:sysConf.sheen, sheenRoughness:sysConf.sheenRoughness, sheenColor:sysConf.sheenColor,
          envMapIntensity:sysConf.envMapIntensity, side:sysConf.side,
          transparent:sysConf.transparent??false, opacity:sysConf.opacity??1, depthWrite:sysConf.depthWrite??true
        });
        // tendon material only for muscular system
        const tendonMat=sys.id==='muscular'?new T.MeshPhysicalMaterial({
          color:'#cec3b0',roughness:0.40,metalness:0.02,
          clearcoat:0.18,clearcoatRoughness:0.34,
          sheen:0.22,sheenRoughness:0.45,sheenColor:new T.Color('#f5ede0'),
          envMapIntensity:0.62,bumpMap:getPbrBumps().fascia,bumpScale:0.005
        }):null;
        // Preserve embedded PBR textures from source GLBs (map/normalMap/
        // roughnessMap/metalnessMap/aoMap/emissiveMap) by cloning the source
        // material instead of replacing it with flat sysMat. Materials with no
        // such texture still get flat sysMat exactly as before.
        const PBR_TEXTURE_KEYS=['map','normalMap','roughnessMap','metalnessMap','aoMap','emissiveMap'] as const;
        const hasPbrTextures=(m:T.Material):boolean=>PBR_TEXTURE_KEYS.some(k=>{
          const v=(m as any)[k];
          return v!=null&&v!==false&&v!==undefined;
        });
        const clonePbrWithAnisotropy=(src:T.Material,aniso:number):T.MeshPhysicalMaterial=>{
          const dst=new T.MeshPhysicalMaterial();
          if((src as any).isMeshPhysicalMaterial)dst.copy(src as T.MeshPhysicalMaterial);
          else T.MeshStandardMaterial.prototype.copy.call(dst,src as T.MeshStandardMaterial);
          PBR_TEXTURE_KEYS.forEach(k=>{
            const t=(src as any)[k] as T.Texture|null|undefined;
            if(t){t.anisotropy=aniso;t.needsUpdate=true;}
            dst.userData['__pbrPreserved_'+k]=t!=null;
          });
          return dst;
        };
        clonePbrRef.current=clonePbrWithAnisotropy;
        const pbrAniso=Math.min(4,rendererRef.current?.capabilities.getMaxAnisotropy()??16);
        pbrAnisoRef.current=pbrAniso;
        const STRIPED_MAT_RE=/^PBR_(muscle|fascia|ligament|tendon|capsule|nerve)$/i;
        const smoothCache:Record<string,T.MeshPhysicalMaterial>={};
        const resolveSystemMaterial=(obj:T.Mesh,sysMat:T.MeshPhysicalMaterial,tendonMat:T.MeshPhysicalMaterial|null):T.Material=>{
          const srcMats=obj.material;
          const candidates=Array.isArray(srcMats)?srcMats:[srcMats];
          const src0=candidates[0] as T.Material|undefined;
          const srcName=src0?.name??'';
          if(src0&&STRIPED_MAT_RE.test(srcName)){
            const cacheKey=`${sys.id}:${srcName.toLowerCase()}`;
            if(smoothCache[cacheKey])return smoothCache[cacheKey];
            const mk=(opts:T.MeshPhysicalMaterialParameters)=>{
              const m=new T.MeshPhysicalMaterial(opts);
              m.clippingPlanes=sysMat.clippingPlanes;
              m.clipIntersection=sysMat.clipIntersection;
              m.clipShadows=sysMat.clipShadows;
              m.userData.__smoothOverride=true;
              smoothCache[cacheKey]=m;
              return m;
            };
            if(/^PBR_fascia$/i.test(srcName)){
              if(sys.id==='respiratory')return mk({color:'#dbe8f4',roughness:0.34,metalness:0.0,clearcoat:0.12,clearcoatRoughness:0.28,envMapIntensity:0.75,side:T.DoubleSide,transparent:true,opacity:0.24,depthWrite:false});
              return mk({color:'#cbd5e1',roughness:0.62,metalness:0.04,sheen:0.22,sheenRoughness:0.6,sheenColor:new T.Color('#e2e8f0'),envMapIntensity:0.65,side:T.DoubleSide,transparent:true,opacity:0.36,depthWrite:false});
            }
            if(/^PBR_muscle$/i.test(srcName)){
              if(sys.id==='cardiac')return mk({color:'#b03a38',roughness:0.38,metalness:0.02,clearcoat:0.26,clearcoatRoughness:0.30,sheen:0.18,sheenRoughness:0.45,sheenColor:new T.Color('#e8c4be'),envMapIntensity:0.82,side:T.DoubleSide,bumpMap:getPbrBumps().muscle,bumpScale:0.0025});
              return mk({color:'#a33b35',roughness:0.48,metalness:0.02,clearcoat:0.16,clearcoatRoughness:0.36,sheen:0.24,sheenRoughness:0.55,sheenColor:new T.Color('#e6cfc7'),envMapIntensity:0.80,side:T.FrontSide,bumpMap:getPbrBumps().muscle,bumpScale:0.002});
            }
            if(/^PBR_tendon$/i.test(srcName)){
              return mk({color:'#dcd2c0',roughness:0.42,metalness:0.02,clearcoat:0.12,clearcoatRoughness:0.38,envMapIntensity:0.68,side:T.DoubleSide,bumpMap:getPbrBumps().fascia,bumpScale:0.0015});
            }
            if(/^PBR_nerve$/i.test(srcName)){
              return mk({color:'#f2d864',emissive:'#3b2f06',emissiveIntensity:0.22,roughness:0.40,metalness:0.02,clearcoat:0.08,clearcoatRoughness:0.30,envMapIntensity:0.85,side:T.FrontSide});
            }
            // PBR_ligament / PBR_capsule
            return mk({color:'#d8d2c6',roughness:0.42,metalness:0.02,sheen:0.16,sheenRoughness:0.45,sheenColor:new T.Color('#efeae0'),envMapIntensity:0.72,side:T.DoubleSide,bumpMap:getPbrBumps().fascia,bumpScale:0.0015});
          }
          if(!candidates.some(m=>hasPbrTextures(m)))return sysMat;
          const mat=clonePbrWithAnisotropy(src0 as T.Material,pbrAniso);
          // Keep clipping/opacity/selection behavior identical to the flat material.
          mat.clippingPlanes=sysMat.clippingPlanes;
          mat.clipIntersection=sysMat.clipIntersection;
          mat.clipShadows=sysMat.clipShadows;
          mat.transparent=false;
          mat.opacity=1;
          mat.depthWrite=true;
          mat.emissive=new T.Color(0,0,0);
          mat.emissiveIntensity=1;
          mat.needsUpdate=true;
          return mat;
        };
        // Already-fitted female systems (zanatomy-female/) sit inside the locked
        // skin hull; skip the female morph shader so they are not double-deformed.
        const isFittedFemale = sys.file.includes('zanatomy-female');
        if(!isFittedFemale)applyFemaleMorphShader(sysMat,isM?"muscle":isConn?"fascia":isB?"bone":"organ");
        if(tendonMat&&!isFittedFemale)applyFemaleMorphShader(tendonMat,"fascia");
        const eyeMats=(isSens||sys.id==='nervous')?{
          cornea:new T.MeshStandardMaterial({color:SYS_COLOR.eyes_cornea,roughness:0.08,metalness:0.05,transparent:true,opacity:0.32,depthWrite:false}),
          iris:new T.MeshStandardMaterial({color:SYS_COLOR.eyes_iris,roughness:0.35,metalness:0.05}),
          pupil:new T.MeshStandardMaterial({color:SYS_COLOR.eyes_pupil,roughness:0.15,metalness:0.05}),
          sclera:new T.MeshStandardMaterial({color:SYS_COLOR.eyes_sclera,roughness:0.25,metalness:0.02}),
          lacrimal:new T.MeshStandardMaterial({color:'#d48d88',roughness:0.45,metalness:0.02}),
          nerve:new T.MeshStandardMaterial({color:SYS_COLOR.nervous,roughness:0.45,metalness:0.02}),
          lens:new T.MeshStandardMaterial({color:SYS_COLOR.eyes_sclera,roughness:0.12,transparent:true,opacity:0.55}),
          choroid:new T.MeshStandardMaterial({color:'#6b2c2c',roughness:0.45,metalness:0.02}),
        }:null;
        const regMats:T.MeshStandardMaterial[]=[sysMat,...(isM&&tendonMat?[tendonMat]:[]),...(isSens&&eyeMats?Object.values(eyeMats).filter((m):m is T.MeshStandardMaterial=>!!m):[])];
        const curOp=systemOpacitiesRef.current?.[sys.id]??1;
        regMats.forEach(m=>{
          m.userData.baseOpacity=m.opacity;
          m.userData.baseTransparent=m.transparent;
          m.userData.baseDepthWrite=m.depthWrite;m.userData.caOrder=CA_RENDER_ORDER[sys.id]??1;
          // Three.js transparency simulation inspired by CA's MBOIT pipeline.
          // CA uses moment-based OIT with R16Float/RGBA16Float textures and Cholesky-resolved transmittance;
          // Three.js uses opacity threshold for depthWrite control per CA_RENDER_ORDER priorities.
          const nextTr=curOp<0.99?true:Boolean(m.userData.baseTransparent);
          const nextDW=curOp>=0.95?Boolean(m.userData.baseDepthWrite):false;
          const changed=m.transparent!==nextTr||m.depthWrite!==nextDW;
          m.transparent=nextTr;
          m.depthWrite=nextDW;
          m.opacity=curOp<0.99?(curOp<=0.001?0:m.userData.baseOpacity*curOp):m.userData.baseOpacity;
          if(changed)m.needsUpdate=true;
          if(isFittedFemale&&(sys.id==='skeletal'||sys.id==='muscular')){m.polygonOffset=true;m.polygonOffsetFactor=sys.id==='skeletal'?2:-1;m.polygonOffsetUnits=sys.id==='skeletal'?2:-1;}
        });
        systemMatsRef.current[sys.id]=regMats;
        if(sys.id==='nervous'&&eyeMats){
          const eList=Object.values(eyeMats);
          const sensOp=systemOpacitiesRef.current?.['sensory']??1;
          eList.forEach(m=>{
            m.userData.baseOpacity=m.opacity;m.userData.baseTransparent=m.transparent;m.userData.baseDepthWrite=m.depthWrite;
            const nextTr=sensOp<0.99?true:Boolean(m.userData.baseTransparent);
            const nextDW=sensOp>=0.95?Boolean(m.userData.baseDepthWrite):false;
            const changed=m.transparent!==nextTr||m.depthWrite!==nextDW;
            m.transparent=nextTr;
            m.depthWrite=nextDW;
            m.opacity=sensOp<0.99?(sensOp<=0.001?0:m.userData.baseOpacity*sensOp):m.userData.baseOpacity;
            if(changed)m.needsUpdate=true;
          });
          systemMatsRef.current['sensory']=eList;
        }
        const box=new T.Box3();
        gltf.scene.updateMatrixWorld(true);
        if(bodyMedXRef.current===null){
          const xs:number[]=[];
          gltf.scene.traverse(o=>{if(o instanceof T.Mesh){const b0=new T.Box3().setFromObject(o);xs.push(b0.getCenter(new T.Vector3()).x);}});
          xs.sort((a,b)=>a-b);
          if(xs.length)bodyMedXRef.current=xs[Math.floor(xs.length/2)];
        }
        const medX=bodyMedXRef.current??0;
        const bH=Math.max(0.5,boundsRef.current.maxY-boundsRef.current.minY);
        const getPartMeta=(o:T.Object3D):{z_id?:string;z_name?:string;z_system?:SystemId}=>{
          let cur:T.Object3D|null=o;
          while(cur){
            const u=cur.userData as {z_id?:string;z_name?:string;z_system?:SystemId};
            if(u?.z_id||u?.z_name)return u;
            cur=cur.parent;
          }
          return o.userData as {z_id?:string;z_name?:string;z_system?:SystemId};
        };
        gltf.scene.traverse(obj=>{
          if(!(obj instanceof T.Mesh))return;
          const ud=getPartMeta(obj);
          if(ud!==obj.userData){
            if(ud.z_id)obj.userData.z_id=ud.z_id;
            if(ud.z_name)obj.userData.z_name=ud.z_name;
            if(ud.z_system)obj.userData.z_system=ud.z_system;
          }
          const zid=ud.z_id||`${sys.id}_${obj.name||obj.uuid.slice(0,8)}`;
          if(/\.(g|[oe]\d*[lr]?)$/i.test(ud.z_name??'')){obj.visible=false;return;}
          const zn=ud.z_name??'';
          if(isM&&/(palmar aponeurosis|fascia.*hand|hand.*fascia|palmar fascia|dorsal.*fascia.*hand|dorsal.*aponeurosis|fibrous sheath|synovial sheath|tendon sheath|digital sheath|orbital septum|superior tarsus|inferior tarsus|tarsal plate|palpebral.*ligament)/i.test(zn)){obj.visible=false;return;}
          let useMat:T.MeshStandardMaterial=(isM&&tendonMat&&/(tendon|aponeuro|fascia|retinac|sheath|tract|band|linea|ligament)/i.test(zn))?tendonMat:sysMat;
          // Keep PBR textures when the source mesh has them; preserve their
          // source material so the PBR pipeline is never silently flattened.
          const pbrSrcMat=resolveSystemMaterial(obj,sysMat,tendonMat);
          if(pbrSrcMat!==sysMat&&pbrSrcMat!==tendonMat)useMat=pbrSrcMat as unknown as T.MeshStandardMaterial;
          const isPbrCloned=pbrSrcMat!==sysMat&&pbrSrcMat!==tendonMat&&!(pbrSrcMat as any).userData?.__smoothOverride;
          (obj.userData as any).__pbrPreserved=isPbrCloned;
          // PBR clones and smooth material overrides must be registered too, or opacity and Fade never reach them
          if(pbrSrcMat!==sysMat&&pbrSrcMat!==tendonMat&&!regMats.includes(useMat)){
            useMat.userData.baseOpacity=useMat.opacity;useMat.userData.baseTransparent=useMat.transparent;useMat.userData.baseDepthWrite=useMat.depthWrite;
            const nextTr=curOp<0.99?true:Boolean(useMat.userData.baseTransparent);
            const nextDW=curOp>=0.95?Boolean(useMat.userData.baseDepthWrite):false;
            const changed=useMat.transparent!==nextTr||useMat.depthWrite!==nextDW;
            useMat.transparent=nextTr;
            useMat.depthWrite=nextDW;
            useMat.opacity=curOp<0.99?(curOp<=0.001?0:useMat.userData.baseOpacity*curOp):useMat.userData.baseOpacity;
            if(changed)useMat.needsUpdate=true;
            regMats.push(useMat);
          }
          const isEyePart=isSens||(sys.id==='nervous'&&EYE_RE.test(zn));
          if(eyeMats&&isEyePart){
            if(/cornea|anterior chamber|posterior chamber|vitreous/i.test(zn))useMat=eyeMats.cornea;
            else if(/pupil/i.test(zn))useMat=eyeMats.pupil;
            else if(/iris/i.test(zn))useMat=eyeMats.iris;
            else if(/lens/i.test(zn))useMat=eyeMats.lens;
            else if(/choroid|ciliary|retina|macula|fovea/i.test(zn))useMat=eyeMats.choroid;
            else if(/lacrimal|conjunctiv|caruncle|tarsal|eyelid|palpebr/i.test(zn))useMat=eyeMats.lacrimal;
            else if(/optic|olfact|nerve|tract|chiasm/i.test(zn))useMat=eyeMats.nerve;
            else if(/sclera|eyeball|bulbus/i.test(zn))useMat=eyeMats.sclera;
          }
          const g=obj.geometry;if(g){const n=g.attributes.normal;if(!n){g.computeVertexNormals();}else{const a=n.array as Float32Array;let bad=false;for(let i=0;i<a.length;i+=3){const x=a[i],y=a[i+1],z=a[i+2],l=x*x+y*y+z*z;if(!(l>1e-12)){a[i]=0;a[i+1]=1;a[i+2]=0;bad=true;}}if(bad)n.needsUpdate=true;}}obj.material=useMat;
          const b=new T.Box3().setFromObject(obj);
          const bs=b.getSize(new T.Vector3());
          if(sys.id==='skeletal'&&!/^z_mirror_/i.test(zid??'')&&(b.max.x<medX-0.36*bH||(bs.z<0.01*bH&&b.max.x<medX-0.34*bH))){obj.visible=false;return;}
          box.union(b);
          const c=b.getCenter(new T.Vector3());
          const nm=ud.z_name??'';
          const layer=/(trapezius|latissimus|pectoralis major|rectus abdominis|external oblique|deltoid|biceps|triceps|gluteus maximus|rectus femoris|sartorius|gastrocnemius|sternocleidomastoid|frontalis|platysma|epicranius)/i.test(nm)?3:/(serratus|rhomboid|internal oblique|brachialis|vastus|soleus|gluteus medius|teres|hamstring|semitendinosus|semimembranosus|biceps femoris|tibialis|fibularis|extensor|flexor)/i.test(nm)?2:1;
          const mkey=meshesRef.current.has(zid)?`${zid}__${meshesRef.current.size}`:zid;
          const partSys:SystemId=isEyePart?'sensory':(ud.z_system??sys.id);
          (obj.userData as any).__mkey=mkey;
          (obj.userData as any).z_system=partSys;
          (obj.userData as any).baseMatKey=isPbrCloned?'pbr':(isM&&tendonMat&&/(tendon|aponeuro|fascia|retinac|sheath|tract|band|linea|ligament)/i.test(zn)?'tendon':'flat');
          meshesRef.current.set(mkey,{mesh:obj,partId:zid,name:nm,system:partSys,baseMat:useMat,homeParent:obj.parent,homePos:obj.position.clone(),homeQuat:obj.quaternion.clone(),homeScale:obj.scale.clone(),dir:c,layer});
        });
        root.add(gltf.scene);
        loadedSysRef.current.add(sys.id);
        if(sys.id==='nervous')loadedSysRef.current.add('sensory');
        if(!framedRef.current&&focusRef.current.length===0&&!box.isEmpty()){
          framedRef.current=true;
          const center=box.getCenter(new T.Vector3());
          centerRef.current.copy(center);
          boundsRef.current={minY:box.min.y,maxY:box.max.y,minX:box.min.x,maxX:box.max.x};
          const syInit=1, sxInit=1;
          bodyBoundsUniform.value.set(box.min.y*syInit,Math.max(0.5,(box.max.y-box.min.y)*syInit),(bodyMedXRef.current??center.x)*sxInit,0);
          applyView(stateRef.current.view,box);
        }
        const c=centerRef.current;
        meshesRef.current.forEach((e:any)=>{
          if(!e.normed){
            e.dir.set(e.dir.x-c.x, 0, (e.dir.z-c.z)*0.6);
            if(e.dir.lengthSq()<1e-4)e.dir.set(0,0,1);else e.dir.normalize();
            const mult=e.system==='skeletal'?0:e.system==='connective'?0.28:e.system==='muscular'?(0.45+e.layer*0.22):0.4;
            e.dir.multiplyScalar(mult);
            e.normed=true;
          }
        });
      }catch(err){
        onErrorRef.current(`Failed loading ${sys.id}: ${String(err)}`);
      }finally{
        loadingSysRef.current.delete(sys.id);
      }
      done++;
      onProgressRef.current(Math.round((done/toLoad.length)*100));
      syncVisuals();
    }
  };

  const ensureBinExtras=async(neededIds:SystemId[])=>{
    const root=rootRef.current;
    if(!root)return;
    const base=import.meta.env.BASE_URL;
    const fetchJson=async(rel:string)=>{
      if(atlasJsonCacheRef.current[rel])return atlasJsonCacheRef.current[rel];
      const r=await fetch(`${base}${rel}`);
      if(!r.ok)throw new Error(`HTTP ${r.status}`);
      const j=await r.json();
      atlasJsonCacheRef.current[rel]=j;
      return j;
    };
    const fetchChunk=async(chunk:{url:string;gzip?:string;bytes:number})=>{
      const norm=(raw:string)=>raw.startsWith('/')?`${base}${raw.slice(1)}`:raw;
      if(chunk.gzip&&typeof DecompressionStream!=='undefined'){
        const rg=await fetch(norm(chunk.gzip));
        if(rg.ok)return decodeModelResponse(rg,chunk.bytes,true);
      }
      const r=await fetch(norm(chunk.url));
      if(!r.ok)throw new Error(`HTTP ${r.status}`);
      return decodeModelResponse(r,chunk.bytes,false);
    };

    // Female CheRa eyes: load in the same shared 1:1 parent frame (identity,
    // no offset or per-GLB auto-centering) so they sit in the eye sockets.
    if(femaleRef.current&&!eyesGlbLoadedRef.current&&!eyesGlbLoadingRef.current&&!eyesGlbMissingRef.current.has('eyes-female-glb')&&loaderRef.current&&rootRef.current){
      eyesGlbLoadingRef.current='eyes-female-glb';
      try{
        const egltf=await loaderRef.current.loadAsync(`${import.meta.env.BASE_URL}models/zanatomy-female/eyes.glb`);
        if(femaleRef.current!==true){disposeObjectDeep(egltf.scene);throw new Error('stale eyes load');}
        const escene=egltf.scene;escene.updateMatrixWorld(true);
        escene.position.set(0,0,0);escene.scale.setScalar(1);
        rootRef.current.add(escene);
        eyesGlbLoadedRef.current='eyes-female-glb';
        escene.traverse((o:any)=>{
          if(o instanceof T.Mesh){
            o.renderOrder=5;
            const zid=`eye-glb-${o.name||o.uuid.slice(0,8)}`;
            o.userData={...(o.userData??{}),z_id:zid,z_name:o.name||'Eye',z_system:'sensory',femaleOnly:true,__mkey:zid};
            const bm2=Array.isArray(o.material)?o.material[0]:o.material;
            meshesRef.current.set(zid,{mesh:o,partId:zid,name:o.userData.z_name,system:'sensory',femaleOnly:true,baseMat:bm2,homeParent:o.parent,homePos:o.position.clone(),homeQuat:o.quaternion.clone(),homeScale:o.scale.clone(),dir:new T.Vector3(0,0,0),layer:1,normed:true});
          }
        });
        syncVisuals();
      }catch(err){
        eyesGlbMissingRef.current.add('eyes-female-glb');
        console.warn('Female eyes GLB unavailable (continuing without eyes overlay):', err);
      }finally{
        if(eyesGlbLoadingRef.current==='eyes-female-glb')eyesGlbLoadingRef.current=null;
      }
    }
    // 1b. Skin-free Female Internal Breast / Mammary Anatomy (16 HRA parts from atlas-female.json, NO Skin shell)
    if(femaleRef.current&&(neededIds.includes('muscular')||neededIds.includes('integumentary'))&&!loadedSysRef.current.has('female-breasts')&&!binLoadingRef.current.has('female-breasts')){
      binLoadingRef.current.add('female-breasts');
      try{
        const af=await fetchJson('models/atlas-female.json');
        const afSkin=af.parts.find((pt:any)=>pt.system==='integumentary'&&pt.name==='Skin');
        const fbMin=afSkin?.bounds?.[0]??[-0.48,0,-0.226];
        const fbMax=afSkin?.bounds?.[1]??[0.48,1.658,0.101];
        const bH=boundsRef.current.maxY-boundsRef.current.minY;
        const refH=bH>1.0&&bH<2.1?bH:1.70;
        const refMinY=bH>1.0&&bH<2.1?boundsRef.current.minY:0.01;
        const medX=bodyMedXRef.current??0;
        const fScale=(refH/Math.max(0.5,fbMax[1]-fbMin[1]))*1.01;
        const fcx=(fbMin[0]+fbMax[0])*0.5, fcz=(fbMin[2]+fbMax[2])*0.5;
        const breastParts=af.parts.filter((pt:any)=>pt.system==='integumentary'&&pt.name!=='Skin'&&!/abdominal adipose/i.test(pt.name)&&/fat|mammary|areola|nipple|lactiferous|suspensory/i.test(pt.name));
        const bChunks=[...new Set(breastParts.map((pt:any)=>pt.chunk))] as number[];
        const bBufs=new Map<number,ArrayBuffer>();
        for(const cid of bChunks){bBufs.set(cid,await fetchChunk(af.chunks[cid]));}

        const matFat=new T.MeshPhysicalMaterial({color:'#e8be9e',roughness:0.46,metalness:0.01,clearcoat:0.14,clearcoatRoughness:0.40,sheen:0.28,sheenRoughness:0.55,sheenColor:new T.Color('#ffe2c6'),transparent:true,opacity:0.30,depthWrite:false,envMapIntensity:0.78,side:T.FrontSide});
        const matLobe=new T.MeshPhysicalMaterial({color:'#d98f6c',roughness:0.38,metalness:0.02,clearcoat:0.28,clearcoatRoughness:0.30,sheen:0.24,sheenRoughness:0.48,sheenColor:new T.Color('#ffd8b8'),envMapIntensity:0.84,side:T.DoubleSide});
        const matAreola=new T.MeshPhysicalMaterial({color:'#9e5d4e',roughness:0.40,metalness:0.02,clearcoat:0.22,clearcoatRoughness:0.34,sheen:0.18,sheenRoughness:0.50,sheenColor:new T.Color('#d8a698'),envMapIntensity:0.80,side:T.DoubleSide});
        const matDuct=new T.MeshPhysicalMaterial({color:'#e5ccb0',roughness:0.42,metalness:0.02,clearcoat:0.18,clearcoatRoughness:0.36,sheen:0.16,sheenRoughness:0.52,sheenColor:new T.Color('#f7e8d8'),envMapIntensity:0.76,side:T.DoubleSide});
        const curOpB=systemOpacitiesRef.current?.['integumentary']??1;
        const bMats=[matFat,matLobe,matAreola,matDuct];
        bMats.forEach(m=>{
          m.userData.baseOpacity=m.opacity;m.userData.baseTransparent=m.transparent;m.userData.baseDepthWrite=m.depthWrite;
          if(curOpB<0.99){m.transparent=true;m.opacity=Math.max(0.02,m.opacity*curOpB);m.depthWrite=false;}
        });
        systemMatsRef.current['integumentary']=[...(systemMatsRef.current['integumentary']??[]),...bMats];

        const bgrp=new T.Group();
        bgrp.name='female-breasts-group';
        for(const bp of breastParts){
          const bbuf=bBufs.get(bp.chunk);
          if(!bbuf)continue;
          const bg=new T.BufferGeometry();
          if(/fat/i.test(bp.name)){
            const sgn=/left/i.test(bp.name)?1:-1;
            const sg=new T.SphereGeometry(1,40,32);
            const pa=sg.getAttribute('position');
            for(let i=0;i<pa.count;i++){
              const x=pa.getX(i),y=pa.getY(i),z0=pa.getZ(i);
              const upper=Math.max(0,y),lower=Math.max(0,-y);
              const taperX=1.0-upper*0.26+lower*0.06;
              const taperZ=z0>0?(1.0-upper*0.42+lower*0.14):0.38;
              const vx=sgn*0.105+x*0.064*taperX;
              const vy=1.188+y*0.066-lower*0.006;
              const vz=0.036+z0*0.044*taperZ-upper*upper*0.016;
              pa.setXYZ(i,vx,vy,vz);
            }
            pa.needsUpdate=true;
            sg.computeVertexNormals();
            bg.setAttribute('position',sg.getAttribute('position'));
            bg.setAttribute('normal',sg.getAttribute('normal'));
            bg.setIndex(sg.getIndex());
          }else{
            bg.setAttribute('position',new T.BufferAttribute(new Float32Array(bbuf,bp.positions,bp.vertexCount*3),3));
            bg.setAttribute('normal',new T.BufferAttribute(new Int16Array(bbuf,bp.normals,bp.vertexCount*3),3,true));
            bg.setIndex(new T.BufferAttribute(new Uint32Array(bbuf,bp.indices,bp.indexCount),1));
            if(/lobe|duct|sinus|suspensory/i.test(bp.name)){
              const sgn=/left/i.test(bp.name)?1:-1;
              const pa=bg.getAttribute('position');
              for(let i=0;i<pa.count;i++){
                let vx=pa.getX(i),vy=pa.getY(i),vz=pa.getZ(i);
                vx=sgn*0.105+(vx-sgn*0.105)*0.72;
                vy=1.186+(vy-1.186)*0.62;
                vz=0.032+(vz-0.032)*0.70;
                pa.setXYZ(i,vx,vy,vz);
              }
              pa.needsUpdate=true;
              bg.computeVertexNormals();
            }else if(/areola|nipple|tubercle/i.test(bp.name)){
              bg.translate(0,0,0.002);
            }
          }
          bg.translate(-fcx,-fbMin[1],-fcz);
          bg.scale(fScale*0.94,fScale,fScale*0.98);
          bg.translate(medX,refMinY+0.058,0.004);
          bg.computeBoundingBox();
          bg.computeBoundingSphere();
          const useMat=/areola|nipple|tubercle/i.test(bp.name)?matAreola:/fat/i.test(bp.name)?matFat:/lobe/i.test(bp.name)?matLobe:matDuct;
          const bm=new T.Mesh(bg,useMat);
          bm.renderOrder=/fat/i.test(bp.name)?4:3;
          const bzid=`${bp.id}_f`;
          bm.userData={z_id:bzid,z_name:bp.name,z_system:'integumentary',__mkey:bzid};
          bgrp.add(bm);
          meshesRef.current.set(bzid,{
            mesh:bm,partId:bzid,name:bp.name,system:'integumentary',isBreastPart:true,
            femaleOnly:true,baseMat:useMat,homeParent:bgrp,
            homePos:bm.position.clone(),homeQuat:bm.quaternion.clone(),homeScale:bm.scale.clone(),
            dir:new T.Vector3(0,0,0.35),layer:1,normed:true
          });
        }
        root.add(bgrp);
        loadedSysRef.current.add('female-breasts');
        syncVisuals();
      }catch(err){
        console.warn('Female breast anatomy unavailable:', err);
      }finally{
        binLoadingRef.current.delete('female-breasts');
      }
    }
    // 2. Female Reproductive System (38 real HRA meshes) from models/atlas-female.json + female-5.bin
    if(femaleRef.current&&(neededIds.includes('reproductive')||neededIds.includes('connective'))&&!loadedSysRef.current.has('female-repro')&&!binLoadingRef.current.has('female-repro')){
      binLoadingRef.current.add('female-repro');
      try{
        const af=await fetchJson('models/atlas-female.json');
        const reproParts=af.parts.filter((p:any)=>p.system==='reproductive');
        const chunkIds=[...new Set(reproParts.map((p:any)=>p.chunk))] as number[];
        const bufs=new Map<number,ArrayBuffer>();
        for(const cid of chunkIds){bufs.set(cid,await fetchChunk(af.chunks[cid]));}

        // Align female pelvis center (-0.0025, 0.8515, -0.098) to ZAnatomy pelvis cavity (root scale is 1,1,1)
        const pelvisBox=new T.Box3();
        meshesRef.current.forEach((ent:any)=>{
          if(ent.system==='skeletal'&&/\b(hip bone|sacrum|ilium|ischium|pubis)\b/i.test(ent.name??'')){
            const b=ent.cachedBox??new T.Box3().setFromObject(ent.mesh);
            if(!b.isEmpty())pelvisBox.union(b);
          }
        });
        const targetPelvis=!pelvisBox.isEmpty()
          ?pelvisBox.getCenter(new T.Vector3())
          :new T.Vector3(bodyMedXRef.current??0,0.885,-0.015);
        const srcPelvis=new T.Vector3(-0.0025,0.8515,-0.098);
        const reproScale=1.04;

        const matUterus=new T.MeshPhysicalMaterial({color:'#c4646e',roughness:0.38,metalness:0.02,clearcoat:0.28,clearcoatRoughness:0.30,sheen:0.24,sheenRoughness:0.45,sheenColor:new T.Color('#f0c6ca'),envMapIntensity:0.85,side:T.DoubleSide});
        const matOvary=new T.MeshPhysicalMaterial({color:'#e8cdb8',roughness:0.38,metalness:0.02,clearcoat:0.22,clearcoatRoughness:0.34,sheen:0.20,sheenRoughness:0.50,sheenColor:new T.Color('#fae8da'),envMapIntensity:0.80,side:T.DoubleSide});
        const matTube=new T.MeshPhysicalMaterial({color:'#d8808a',roughness:0.40,metalness:0.02,clearcoat:0.24,clearcoatRoughness:0.32,sheen:0.22,sheenRoughness:0.48,sheenColor:new T.Color('#f5d0d4'),envMapIntensity:0.82,side:T.DoubleSide});
        const matLig=new T.MeshPhysicalMaterial({color:'#dfd4c5',roughness:0.46,metalness:0.02,sheen:0.18,sheenRoughness:0.52,sheenColor:new T.Color('#f5efe6'),transparent:true,opacity:0.68,depthWrite:false,envMapIntensity:0.72,side:T.DoubleSide});
        const fMats=[matUterus,matOvary,matTube,matLig];
        const curOp=systemOpacitiesRef.current?.['reproductive']??1;
        fMats.forEach(m=>{
          m.userData.baseOpacity=m.opacity;
          m.userData.baseTransparent=m.transparent;
          m.userData.baseDepthWrite=m.depthWrite;
          const nextTr=curOp<0.99?true:Boolean(m.userData.baseTransparent);
          const nextDW=curOp>=0.95?Boolean(m.userData.baseDepthWrite):false;
          const changed=m.transparent!==nextTr||m.depthWrite!==nextDW;
          m.transparent=nextTr;m.depthWrite=nextDW;
          m.opacity=curOp<0.99?(curOp<=0.001?0:m.userData.baseOpacity*curOp):m.userData.baseOpacity;
          if(changed)m.needsUpdate=true;
        });
        systemMatsRef.current['reproductive']=[...(systemMatsRef.current['reproductive']??[]),...fMats];

        const grp=new T.Group();
        grp.name='female-repro-group';
        for(const p of reproParts){
          const buf=bufs.get(p.chunk);
          if(!buf)continue;
          const g=new T.BufferGeometry();
          g.setAttribute('position',new T.BufferAttribute(new Float32Array(buf,p.positions,p.vertexCount*3),3));
          g.setAttribute('normal',new T.BufferAttribute(new Int16Array(buf,p.normals,p.vertexCount*3),3,true));
          g.setIndex(new T.BufferAttribute(new Uint32Array(buf,p.indices,p.indexCount),1));
          g.translate(-srcPelvis.x,-srcPelvis.y,-srcPelvis.z);
          g.scale(reproScale,reproScale,reproScale);
          g.translate(targetPelvis.x,targetPelvis.y-0.015,targetPelvis.z+0.005);
          g.computeBoundingBox();
          g.computeBoundingSphere();
          const nm:string=p.name;
          const useMat=/ovary/i.test(nm)?matOvary:/tube|fimbria|infundibulum|ampulla|isthmus|ostium/i.test(nm)?matTube:/ligament|mesosalpinx|mesovarium|pouch/i.test(nm)?matLig:matUterus;
          const mesh=new T.Mesh(g,useMat);
          const zid=p.id;
          const mkey=meshesRef.current.has(zid)?`${zid}__${meshesRef.current.size}`:zid;
          mesh.userData={z_id:zid,z_name:nm,z_system:'reproductive',__mkey:mkey};
          grp.add(mesh);
          const c=g.boundingBox!.getCenter(new T.Vector3());
          meshesRef.current.set(mkey,{
            mesh,partId:zid,name:nm,system:'reproductive',femaleOnly:true,
            baseMat:useMat,homeParent:grp,homePos:mesh.position.clone(),
            homeQuat:mesh.quaternion.clone(),homeScale:mesh.scale.clone(),
            dir:new T.Vector3(c.x-targetPelvis.x,0,(c.z-targetPelvis.z)*0.6).normalize().multiplyScalar(0.35),
            layer:1,normed:true
          });
        }
        root.add(grp);
        loadedSysRef.current.add('female-repro');
        loadedSysRef.current.add('reproductive');
        syncVisuals();
      }catch(err){
        onErrorRef.current(`Failed loading female reproductive: ${String(err)}`);
      }finally{
        binLoadingRef.current.delete('female-repro');
      }
    }
  };

  useEffect(()=>{
    const el=hostRef.current;
    if(!el)return;
    const renderer=new T.WebGLRenderer({antialias:true,alpha:false,powerPreference:'high-performance',stencil:true});
    rendererRef.current=renderer;
    renderer.localClippingEnabled=true;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,2));
    renderer.setClearColor('#000000');
    let contextLost=false;
    let renderErrShown=false;
    const onContextLost=(ev:Event)=>{ev.preventDefault();contextLost=true;onErrorRef.current('WebGL context lost (GPU memory limit). Try reloading Female directly.');};
    renderer.domElement.addEventListener('webglcontextlost',onContextLost);
    renderer.outputColorSpace=T.SRGBColorSpace;
    renderer.toneMapping=T.ACESFilmicToneMapping;
    renderer.toneMappingExposure=0.98;
    renderer.setSize(el.clientWidth||window.innerWidth,el.clientHeight||window.innerHeight);
    el.innerHTML='';
    el.appendChild(renderer.domElement);

    const scene=new T.Scene();
    const pmrem=new T.PMREMGenerator(renderer);
    const envScene=new T.Scene();
    envScene.background=new T.Color(0x0c0e12);
    const envGeos:T.BufferGeometry[]=[];
    const envMats:T.Material[]=[];
    const addPanel=(w:number,h:number,pos:[number,number,number],col:number)=>{
      const g=new T.PlaneGeometry(w,h),m=new T.MeshBasicMaterial({color:col,side:T.DoubleSide});
      envGeos.push(g);envMats.push(m);
      const p=new T.Mesh(g,m);
      p.position.set(...pos);p.lookAt(0,0,0);envScene.add(p);
    };
    addPanel(6,6,[0,6,2],0xfff7ed);
    addPanel(5,8,[5,2,4],0xfff1e0);
    addPanel(5,8,[-5,1,3],0xdbeafe);
    addPanel(6,5,[0,2,-6],0xfef3c7);
    const envRT=pmrem.fromScene(envScene,0.04);
    scene.environment=envRT.texture;
    envGeos.forEach(g=>g.dispose());envMats.forEach(m=>m.dispose());
    pmrem.dispose();

    scene.add(new T.HemisphereLight(0xfaf8f5,0x222938,0.85));
    const key=new T.DirectionalLight(0xfff7ec,1.65);key.position.set(2.4,3.8,3.2);scene.add(key);
    const fill=new T.DirectionalLight(0xecf2ff,0.95);fill.position.set(-2.8,1.5,2.2);scene.add(fill);
    const rim=new T.DirectionalLight(0xf2f5fa,1.05);rim.position.set(-2.2,2.6,-3.4);scene.add(rim);
    const backFill=new T.DirectionalLight(0xf4f7ff,0.95);backFill.position.set(2.0,2.2,-3.4);scene.add(backFill);

    const camera=new T.PerspectiveCamera(36,(el.clientWidth||window.innerWidth)/(el.clientHeight||window.innerHeight),0.004,20);
    cameraRef.current=camera;
    const controls=new OrbitControls(camera,renderer.domElement);
    controls.enableDamping=true;controls.dampingFactor=0.07;controls.minDistance=0.02;controls.maxDistance=8;
    controlsRef.current=controls;

    const root=new T.Group();scene.add(root);rootRef.current=root;
    meshesRef.current.clear();loadedSysRef.current.clear();loadingSysRef.current.clear();framedRef.current=false;lastResetRef.current=-1;lastFocusKeyRef.current='';singleSysRef.current='';camGoalPosRef.current=null;camGoalTargetRef.current=null;
    hiMatRef.current=new T.MeshStandardMaterial({color:'#ea7a23',emissive:'#7c2d12',roughness:0.35,metalness:0.1});

    const draco=new DRACOLoader();
    draco.setDecoderPath(`${import.meta.env.BASE_URL}draco/`);
    draco.setDecoderConfig({type:'js'});
    draco.setWorkerLimit(1);
    const loader=new GLTFLoader();
    loader.setDRACOLoader(draco);
    loaderRef.current=loader;

    const raycaster=new T.Raycaster(),pointer=new T.Vector2();
    let downX=0,downY=0,downT=0;
    const onDown=(e:PointerEvent)=>{
      downX=e.clientX;downY=e.clientY;downT=Date.now();camGoalPosRef.current=null;camGoalTargetRef.current=null;
      if(measureModeRef.current){
        const rect=renderer.domElement.getBoundingClientRect();
        pointer.x=((e.clientX-rect.left)/rect.width)*2-1;
        pointer.y=-((e.clientY-rect.top)/rect.height)*2+1;
        raycaster.setFromCamera(pointer,camera);
        const vis:T.Object3D[]=[];
        meshesRef.current.forEach((e:any)=>{if(e.mesh.visible)vis.push(e.mesh);});
        const hits=raycaster.intersectObjects(vis,false);
        if(hits.length>0){
          const hit=hits[0];
          const point=hit.point.clone();
          const local = root.worldToLocal(point.clone());
          const mode=measureTypeRef.current;
          if(mode==='distance'){
            if(!measurePointARef.current){
              measurePointARef.current=local;
              const sphereGeom=new T.SphereGeometry(0.014,12,12);
              const sphereMat=new T.MeshStandardMaterial({color:'#3CD2C2',emissive:'#3CD2C2',emissiveIntensity:0.9,roughness:0.25,metalness:0});
              const sphere=new T.Mesh(sphereGeom,sphereMat);
              sphere.position.copy(local);
              measureSphereARef.current=sphere;
              root.add(sphere);
            }else if(!measurePointBRef.current){
              measurePointBRef.current=local;
              const sphereGeom=new T.SphereGeometry(0.014,12,12);
              const sphereMat=new T.MeshStandardMaterial({color:'#3CD2C2',emissive:'#3CD2C2',emissiveIntensity:0.9,roughness:0.25,metalness:0});
              const sphereB=new T.Mesh(sphereGeom,sphereMat);
              sphereB.position.copy(local);
              measureSphereBRef.current=sphereB;
              root.add(sphereB);
              const lineGeom=new T.BufferGeometry().setFromPoints([measurePointARef.current.clone(),measurePointBRef.current.clone()]);
              const lineMat=new T.LineBasicMaterial({color:'#3CD2C2'});
              const line=new T.Line(lineGeom,lineMat);
              measureLineRef.current=line;
              root.add(line);
              const b=boundsRef.current;
              const bodyH=Math.max(0.5,(b.maxY-b.minY)*(femaleRef.current?0.96:1));
              const dist=point.distanceTo(root.localToWorld(measurePointARef.current.clone()))*(175/bodyH);
              onMeasureChangeRef.current?.(dist);
            }else{
              thisMeasureRestart();
            }
          }else if(mode==='angle'){
            if(!measurePointARef.current){
              measurePointARef.current=local;
              const sphereGeom=new T.SphereGeometry(0.014,12,12);
              const sphereMat=new T.MeshStandardMaterial({color:'#e8c225',emissive:'#3C5C7D',emissiveIntensity:0.8,roughness:0.35,metalness:0});
              const sphere=new T.Mesh(sphereGeom,sphereMat);
              sphere.position.copy(local);
              measureSphereARef.current=sphere;
              root.add(sphere);
            }else if(!measurePointBRef.current){
              measurePointBRef.current=local;
              const sphereGeom=new T.SphereGeometry(0.014,12,12);
              const sphereMat=new T.MeshStandardMaterial({color:'#e8c225',emissive:'#3C5C7D',emissiveIntensity:0.8,roughness:0.35,metalness:0});
              const sphereB=new T.Mesh(sphereGeom,sphereMat);
              sphereB.position.copy(local);
              measureSphereBRef.current=sphereB;
              root.add(sphereB);
              drawAngleArcs();
            }else if(!measurePointCRef.current){
              measurePointCRef.current=local;
              const sphereGeom=new T.SphereGeometry(0.014,12,12);
              const sphereMat=new T.MeshStandardMaterial({color:'#e8c225',emissive:'#3C5C7D',emissiveIntensity:0.8,roughness:0.35,metalness:0});
              const sphereC=new T.Mesh(sphereGeom,sphereMat);
              sphereC.position.copy(local);
              measureSphereCRef.current=sphereC;
              root.add(sphereC);
              drawAngleArcs();
            }else{
              thisMeasureRestart();
            }
          }else if(mode==='area'){
            if(!measurePointARef.current){
              measurePointARef.current=local;
              const sphereGeom=new T.SphereGeometry(0.014,12,12);
              const sphereMat=new T.MeshStandardMaterial({color:'#a78cf8',emissive:'#7c3a8c',emissiveIntensity:0.7,roughness:0.4,metalness:0});
              const sphere=new T.Mesh(sphereGeom,sphereMat);
              sphere.position.copy(local);
              measureSphereARef.current=sphere;
              root.add(sphere);
            }else if(!measurePointBRef.current){
              measurePointBRef.current=local;
              const sphereGeom=new T.SphereGeometry(0.014,12,12);
              const sphereMat=new T.MeshStandardMaterial({color:'#a78cf8',emissive:'#7c3a8c',emissiveIntensity:0.7,roughness:0.4,metalness:0});
              const sphereB=new T.Mesh(sphereGeom,sphereMat);
              sphereB.position.copy(local);
              measureSphereBRef.current=sphereB;
              root.add(sphereB);
              const edgeGeom=new T.BufferGeometry().setFromPoints([measurePointARef.current.clone(),measurePointBRef.current.clone()]);
              const edgeMat=new T.LineBasicMaterial({color:'#a78cf8'});
              const edgeLine=new T.Line(edgeGeom,edgeMat);
              edgeLineRef.current=edgeLine;
              root.add(edgeLine);
            }else if(!measurePointCRef.current){
              measurePointCRef.current=local;
              const sphereGeom=new T.SphereGeometry(0.014,12,12);
              const sphereMat=new T.MeshStandardMaterial({color:'#a78cf8',emissive:'#7c3a8c',emissiveIntensity:0.7,roughness:0.4,metalness:0});
              const sphereC=new T.Mesh(sphereGeom,sphereMat);
              sphereC.position.copy(local);
              measureSphereCRef.current=sphereC;
              root.add(sphereC);
              // draw triangle mesh depthWrite:false
              const triGeom=new T.BufferGeometry();
              const verts=new Float32Array([
                measurePointARef.current.x,measurePointARef.current.y,measurePointARef.current.z,
                measurePointBRef.current.x,measurePointBRef.current.y,measurePointBRef.current.z,
                measurePointCRef.current.x,measurePointCRef.current.y,measurePointCRef.current.z
              ]);
              triGeom.setAttribute('position',new T.BufferAttribute(verts,3));
              const triMat=new T.MeshBasicMaterial({color:'#a78cf8',transparent:true,opacity:0.18,depthWrite:false,side:T.DoubleSide});
              const tri=new T.Mesh(triGeom,triMat);
              measureExtraRef.current.push(tri);
              root.add(tri);
              const b=boundsRef.current;
              const bodyH=Math.max(0.5,(b.maxY-b.minY)*(femaleRef.current?0.96:1));
              const cmScale=175/bodyH;
              const area=computeTriangleArea(measurePointARef.current,measurePointBRef.current,measurePointCRef.current)*cmScale*cmScale;
              onMeasureChangeRef.current?.(area);
            }else{
              thisMeasureRestart();
            }
          }else if(mode==='volume'){
            if(!measurePointARef.current){
              measurePointARef.current=local;
              const sphereGeom=new T.SphereGeometry(0.014,12,12);
              const sphereMat=new T.MeshStandardMaterial({color:'#f472b6',emissive:'#b91c1c',emissiveIntensity:0.8,roughness:0.35,metalness:0});
              const sphere=new T.Mesh(sphereGeom,sphereMat);
              sphere.position.copy(local);
              measureSphereARef.current=sphere;
              root.add(sphere);
            }else if(!measurePointBRef.current){
              measurePointBRef.current=local;
              const sphereGeom=new T.SphereGeometry(0.014,12,12);
              const sphereMat=new T.MeshStandardMaterial({color:'#f472b6',emissive:'#b91c1c',emissiveIntensity:0.8,roughness:0.35,metalness:0});
              const sphereB=new T.Mesh(sphereGeom,sphereMat);
              sphereB.position.copy(local);
              measureSphereBRef.current=sphereB;
              root.add(sphereB);
              const center=new T.Vector3().addVectors(measurePointARef.current,measurePointBRef.current).multiplyScalar(0.5);
              const radius=Math.max(0.005,measurePointARef.current.distanceTo(measurePointBRef.current)/2);
              const volGeom=new T.SphereGeometry(radius,12,12);
              const volMat=new T.MeshBasicMaterial({color:'#f472b6',transparent:true,opacity:0.12,depthWrite:false});
              const volSphere=new T.Mesh(volGeom,volMat);
              volSphere.position.copy(center);
              measureExtraRef.current.push(volSphere);
              root.add(volSphere);
              const b=boundsRef.current;
              const bodyH=Math.max(0.5,(b.maxY-b.minY)*(femaleRef.current?0.96:1));
              const rCm=radius*(175/bodyH);
              const vol=(4/3)*Math.PI*Math.pow(rCm,3);
              onMeasureChangeRef.current?.(vol);
            }else{
              thisMeasureRestart();
            }
          }        }
      }
    };

    const thisMeasureRestart=()=>{
      if(measureSphereARef.current){root.remove(measureSphereARef.current);if(measureSphereARef.current.geometry){measureSphereARef.current.geometry.dispose();} if(measureSphereARef.current.material){disposeMat(measureSphereARef.current.material);} measureSphereARef.current=null;}
      if(measureSphereBRef.current){root.remove(measureSphereBRef.current);if(measureSphereBRef.current.geometry){measureSphereBRef.current.geometry.dispose();} if(measureSphereBRef.current.material){disposeMat(measureSphereBRef.current.material);} measureSphereBRef.current=null;}
      if(measureSphereCRef.current){root.remove(measureSphereCRef.current);if(measureSphereCRef.current.geometry){measureSphereCRef.current.geometry.dispose();} if(measureSphereCRef.current.material){disposeMat(measureSphereCRef.current.material);} measureSphereCRef.current=null;}
      if(measureLineRef.current){root.remove(measureLineRef.current);if(measureLineRef.current.geometry){measureLineRef.current.geometry.dispose();} if(measureLineRef.current.material){disposeMat(measureLineRef.current.material);} measureLineRef.current=null;}
      if(edgeLineRef.current){root.remove(edgeLineRef.current);if(edgeLineRef.current.geometry){edgeLineRef.current.geometry.dispose();} if(edgeLineRef.current.material){disposeMat(edgeLineRef.current.material);} edgeLineRef.current=null;}
      measureExtraRef.current.forEach(obj=>{root.remove(obj);const m=obj as T.Mesh;if(m.geometry)m.geometry.dispose();if(m.material)disposeMat(m.material);});
      measureExtraRef.current=[];
      measurePointARef.current=null;
      measurePointBRef.current=null;
      measurePointCRef.current=null;
      onMeasureChangeRef.current?.(null);
    };
    const onUp=(e:PointerEvent)=>{
      if(Math.hypot(e.clientX-downX,e.clientY-downY)>9||Date.now()-downT>450)return;
      const rect=renderer.domElement.getBoundingClientRect();
      pointer.x=((e.clientX-rect.left)/rect.width)*2-1;
      pointer.y=-((e.clientY-rect.top)/rect.height)*2+1;
      raycaster.setFromCamera(pointer,camera);
      const isChainVis=(o:T.Object3D)=>{let cur:T.Object3D|null=o;while(cur){if(!cur.visible)return false;cur=cur.parent;}return true;};
      const vis:T.Object3D[]=[];
      let hasSolid=false;
      meshesRef.current.forEach((e:any)=>{if(isChainVis(e.mesh)&&e.system!=='integumentary')hasSolid=true;});
      meshesRef.current.forEach((e:any)=>{if(isChainVis(e.mesh)&&(!hasSolid||e.system!=='integumentary'))vis.push(e.mesh);});
      const rawHits=raycaster.intersectObjects(vis,false);
      const pls=rendererRef.current?.clippingPlanes??[];
      const hits=pls.length?rawHits.filter(h=>pls.every(pl=>pl.distanceToPoint(h.point)>=0)):rawHits;
      if(hits.length>0){
        const isOpaqueHit=(h:T.Intersection)=>{
          const m=Array.isArray((h.object as T.Mesh).material)?((h.object as T.Mesh).material as T.Material[])[0]:(h.object as T.Mesh).material as T.Material;
          return !m.transparent||m.opacity>=0.5;
        };
        const chosen=hits.find(isOpaqueHit)??hits[0];
        const ud=chosen.object.userData as {z_id?:string;z_name?:string;z_system?:SystemId};
        if(ud.z_id&&!measureModeRef.current)onSelectRef.current(ud.z_id,{name:ud.z_name,system:ud.z_system});
      }
    };
    renderer.domElement.addEventListener('pointerdown',onDown);
    renderer.domElement.addEventListener('pointerup',onUp);

    const resize=()=>{
      const w=el.clientWidth||window.innerWidth,h=el.clientHeight||window.innerHeight;
      camera.aspect=w/h;camera.updateProjectionMatrix();renderer.setSize(w,h);
    };
    const ro=new ResizeObserver(resize);ro.observe(el);

    const sliceCaps=createSliceCaps();
    let raf=0;
    let lastT=performance.now();
    const tick=(now:number=performance.now())=>{
      if(contextLost)return;
      raf=requestAnimationFrame(tick);
      const dt=Math.min(0.05,Math.max(0.001,(now-lastT)*0.001));
      lastT=now;
      const jc=jointRef.current,jg=jointGroupRef.current;
      if(jc&&jg){
        if(jc.playing){
          const t=now*0.0022;
          const ang=(jc.id==='shoulder:abd'||jc.id==='elbow:flex')?((1-Math.cos(t))*0.5*jc.amp):(Math.sin(t)*jc.amp);
          jg.rotation.set(jc.axis==='x'?ang:0,jc.axis==='y'?ang:0,jc.axis==='z'?ang:0);
        }
      }
      if(camGoalPosRef.current&&camGoalTargetRef.current){
        const alpha=1-Math.exp(-10*dt);
        camera.position.lerp(camGoalPosRef.current,alpha);
        controls.target.lerp(camGoalTargetRef.current,alpha);
        if(camera.position.distanceToSquared(camGoalPosRef.current)<1e-6&&controls.target.distanceToSquared(camGoalTargetRef.current)<1e-6){
          camera.position.copy(camGoalPosRef.current);
          controls.target.copy(camGoalTargetRef.current);
          camGoalPosRef.current=null;
          camGoalTargetRef.current=null;
        }
      }
      controls.update();
      try{renderer.render(scene,camera);sliceCaps.render(renderer,camera,meshesRef.current.values());}catch(err){if(!renderErrShown){renderErrShown=true;onErrorRef.current(`Render error: ${String(err)}`);}}
    };
    tick(lastT);

    ensureSystemsLoaded(stateRef.current.visible);

    return()=>{
      contextLost=true;
      cancelAnimationFrame(raf);ro.disconnect();
      renderer.domElement.removeEventListener('webglcontextlost',onContextLost);
      renderer.domElement.removeEventListener('pointerdown',onDown);
      renderer.domElement.removeEventListener('pointerup',onUp);
      thisMeasureRestart();
      if(rootRef.current===root)rootRef.current=null;
      disposeObjectDeep(root);
      if(hiMatRef.current){hiMatRef.current.dispose();hiMatRef.current=null;}
      systemMatsRef.current={};
      envRT.dispose();
      binLoadingRef.current.clear();loadedSysRef.current.clear();loadingSysRef.current.clear();meshesRef.current.clear();
      controls.dispose();draco.dispose();sliceCaps.dispose();renderer.dispose();
    };
  },[atlas]);

  useEffect(()=>{
    if(!measureModeRef.current||lastClearSeqRef.current!==measureClearSeq){
      // Clear measure markers, lines, and overlays
      const clearMesh=(ref:{current:T.Object3D|null})=>{
        const obj=ref.current;if(!obj)return;
        rootRef.current?.remove(obj);
        const m=obj as T.Mesh;
        if(m.geometry)m.geometry.dispose();
        if(m.material)disposeMat(m.material);
        ref.current=null;
      };
      clearMesh(measureSphereARef);
      clearMesh(measureSphereBRef);
      clearMesh(measureSphereCRef);
      clearMesh(measureLineRef);
      clearMesh(edgeLineRef);
      measureExtraRef.current.forEach(obj=>{rootRef.current?.remove(obj);const m=obj as T.Mesh;if(m.geometry)m.geometry.dispose();if(m.material)disposeMat(m.material);});
      measureExtraRef.current=[];
      measurePointARef.current=null;
      measurePointBRef.current=null;
      measurePointCRef.current=null;
      lastClearSeqRef.current=measureClearSeq;
      onMeasureChangeRef.current?.(null);
    }
  },[measureMode,measureClearSeq]);

  useEffect(()=>{
    const needed=new Set<SystemId>(state.visible);
    if(state.selected.length>0){
      const byId=new Map(atlas.parts.map(p=>[p.id,p.system]));
      state.selected.forEach(id=>{const s=byId.get(id);if(s)needed.add(s);});
    }
    if(needed.has('sensory'))needed.add('nervous');
    // Dual-model: route to female or male manifest data based on modelVariant
    const currentVariant=femaleRef.current?'female':'male';
    const neededIds=[...needed];
    ensureSystemsLoaded(neededIds);
    ensureBinExtras(neededIds);
    femaleMorphUniform.value=0;
    const syF=1, sxF=1;
    const bndF=boundsRef.current;
    bodyBoundsUniform.value.set(bndF.minY*syF,Math.max(0.5,(bndF.maxY-bndF.minY)*syF),(bodyMedXRef.current??0)*sxF,0);
    if(rootRef.current)rootRef.current.scale.set(1,1,1);
    syncVisuals();
    if(rendererRef.current){
      if(heartCut){
        const isBrainCut=state.visible.includes('brain')&&!state.visible.includes('cardiac');
        if(isBrainCut){
          const {minX,maxX}=brainXRef.current;
          const midX=(maxX>minX)?(minX+maxX)*0.5:0;
          clipPlaneRef.current.normal.set(-1,0,0);
          clipPlaneRef.current.constant=midX;
        }else{
          const {minZ,maxZ}=heartZRef.current;
          clipPlaneRef.current.normal.set(0,0,-1);
          clipPlaneRef.current.constant=(maxZ>minZ)?(minZ+(maxZ-minZ)*0.62):0;
        }
        rendererRef.current.clippingPlanes=[clipPlaneRef.current];
      }else if(sliceTopPct<100||sliceBottomPct>0||sliceSagittalPct>0){
        const {minY,maxY,minX,maxX}=boundsRef.current;
        const planes:T.Plane[]=[];
        if(sliceTopPct<100){
          clipPlaneRef.current.normal.set(0,-1,0);
          clipPlaneRef.current.constant=minY+(maxY-minY)*(sliceTopPct/100);
          planes.push(clipPlaneRef.current);
        }
        if(sliceBottomPct>0){
          botClipPlaneRef.current.normal.set(0,1,0);
          const cutY=minY+(maxY-minY)*(sliceBottomPct/100);
          botClipPlaneRef.current.constant=-cutY;
          planes.push(botClipPlaneRef.current);
        }
        if(sliceSagittalPct>0){
          const sx=female?0.93:1;
          const cutX=(minX+(maxX-minX)*(sliceSagittalPct/100))*sx;
          sagClipPlaneRef.current.normal.set(1,0,0);
          sagClipPlaneRef.current.constant=-cutX;
          planes.push(sagClipPlaneRef.current);
        }
        rendererRef.current.clippingPlanes=planes;
      }else{rendererRef.current.clippingPlanes=[];}
    }
    applySystemOpacities();
  },[state,atlas,fade,hiddenIds,female,muscleLayer,sliceTopPct,sliceBottomPct,sliceSagittalPct,systemOpacities,quizMode,jointConfig,focusIds,heartCut,systemLevels,fadedIds]);

  // Measurement helper: angle arcs at vertex B
  const drawAngleArcs=()=>{
    const root=rootRef.current;
    if(!root)return;
    if(measureLineRef.current){root.remove(measureLineRef.current);if(measureLineRef.current.geometry)measureLineRef.current.geometry.dispose();if(measureLineRef.current.material)disposeMat(measureLineRef.current.material);measureLineRef.current=null;}
    const A=measurePointARef.current,B=measurePointBRef.current,C=measurePointCRef.current;
    if(!A||!B||!C)return;
    const BA=new T.Vector3().subVectors(A,B);const BC=new T.Vector3().subVectors(C,B);
    const denom=BA.length()*BC.length();
    if(denom<1e-6)return;
    const angle=Math.acos(Math.max(-1,Math.min(1,BA.dot(BC)/denom)));
    const arcRadius=0.08;const arcDiv=12;
    const arcMat=new T.LineBasicMaterial({color:'#e8c225'});
    const u=BA.clone().normalize();
    const normal=new T.Vector3().crossVectors(BA,BC).normalize();
    const v=new T.Vector3().crossVectors(normal,u).normalize();
    const points:T.Vector3[]=[];
    for(let i=0;i<=arcDiv;i++){
      const a=(angle*i)/arcDiv;
      points.push(B.clone().addScaledVector(u,Math.cos(a)*arcRadius).addScaledVector(v,Math.sin(a)*arcRadius));
    }
    const arc=new T.Line(new T.BufferGeometry().setFromPoints(points),arcMat);
    measureExtraRef.current.push(arc);
    root.add(arc);
    onMeasureChangeRef.current?.(angle*(180/Math.PI));
  };

  // Compute triangle area in cm² (model ref height = 175cm)
  const computeTriangleArea=(A:T.Vector3,B:T.Vector3,C:T.Vector3)=>{
    const AB=new T.Vector3().subVectors(B,A);const AC=new T.Vector3().subVectors(C,A);
    const cross=new T.Vector3().crossVectors(AB,AC);
    return 0.5*Math.sqrt(cross.lengthSq());
  };

  // Ref for area triangle edge line

  return <div ref={hostRef} className="viewport"/>;
}
