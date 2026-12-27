// Layer capsule, Anatomy Tree and search overlay. State lives in page.tsx.
import {useState} from 'react';
import {ChevronRight,Eye,EyeOff,Minus,MoreVertical,Plus,Search,X} from 'lucide-react';
import {LEVEL_LABELS,MAX_LEVEL} from './systemLevels';

export interface TreePart {id:string;name:string;system:string}
export type TreeVerb='eye'|'hide'|'hideOthers'|'fade'|'fadeOthers';

export function LayerCapsule({system,level,x,onLevel,hiddenCount,onShowHidden}:{
  system:string;level:number;x:number;onLevel:(n:number)=>void;hiddenCount:number;onShowHidden:()=>void;
}){
  const labels=LEVEL_LABELS[system];
  if(!labels)return null;
  return(
    <div className="layer-capsule" style={{left:`clamp(94px, ${x}px, calc(100vw - 94px))`}} role="group" aria-label="Layer depth">
      <span className="layer-capsule-lbl">{labels[level-1]}</span>
      <small>Layer {level} of {MAX_LEVEL}</small>
      <div className="layer-step-row">
        <button className="layer-step-btn" aria-label="Deeper layer" disabled={level<=1} onClick={()=>onLevel(level-1)}><Minus size={17}/></button>
        <button className="layer-step-btn" aria-label="Add layer" disabled={level>=MAX_LEVEL} onClick={()=>onLevel(level+1)}><Plus size={17}/></button>
      </div>
      {hiddenCount>0&&<button className="glass-pill teal-text" onClick={onShowHidden}>Show Hidden</button>}
    </div>
  );
}

const ROWS=60;
const sideless=(n:string)=>n.replace(/\.(ol|or|el|er)$/i,'').replace(/\s*\((left|right)\)\s*$/i,'').replace(/^\((.*)\)$/,'$1').toLowerCase();

export function AnatomyTree({systems,parts,visible,hidden,faded,opacities,canUndo,onClose,onUndo,onShowHidden,onClearFades,onAction,onSelect}:{
  systems:{id:string;label:string}[];parts:TreePart[];visible:string[];hidden:string[];faded:string[];
  opacities:Record<string,number|undefined>;canUndo:boolean;
  onClose:()=>void;onUndo:()=>void;onShowHidden:()=>void;onClearFades:()=>void;
  onAction:(verb:TreeVerb,system:string,ids:string[],whole:boolean)=>void;onSelect:(p:TreePart)=>void;
}){
  const [q,setQ]=useState('');
  const [tab,setTab]=useState<'all'|'mapped'>('all');
  const [open,setOpen]=useState<string|null>(null);
  const [menu,setMenu]=useState<string|null>(null);
  const hiddenSet=new Set(hidden);
  // "Mapped" = structures that have origin/insertion meshes in the model
  const mapped=new Set(parts.filter(p=>/\.(ol|or|el|er)$/i.test(p.name)).map(p=>sideless(p.name)));
  const needle=q.trim().toLowerCase();
  const anyFade=faded.length>0||Object.values(opacities).some(v=>v!==undefined&&v<0.5);

  const controls=(key:string,system:string,ids:string[],whole:boolean,off:boolean)=>(
    <span className="tree-ctl">
      <button className="icon-btn sm" aria-label={off?'Show':'Hide'} onClick={()=>onAction('eye',system,ids,whole)}>{off?<EyeOff size={15}/>:<Eye size={15}/>}</button>
      <button className="icon-btn sm" aria-label="More actions" onClick={()=>setMenu(menu===key?null:key)}><MoreVertical size={15}/></button>
      {menu===key&&(
        <span className="tree-menu">
          {([['hide','Hide'],['hideOthers','Hide others'],['fade','Fade'],['fadeOthers','Fade others']] as [TreeVerb,string][]).map(([verb,label])=>(
            <button key={verb} onClick={()=>{setMenu(null);onAction(verb,system,ids,whole);}}>{label}</button>
          ))}
        </span>
      )}
    </span>
  );

  return(
    <aside className="tree-panel" aria-label="Anatomy Tree">
      <header className="tree-head"><strong>Anatomy Tree</strong><button className="icon-btn sm" aria-label="Close" onClick={onClose}><X size={18}/></button></header>
      <div className="search-input-box"><Search size={16}/><input value={q} onChange={e=>setQ(e.target.value)} placeholder="Search this model"/></div>
      <div className="tree-tabs">
        <button className={tab==='all'?'active':''} onClick={()=>setTab('all')}>Structures</button>
        <button className={tab==='mapped'?'active':''} onClick={()=>setTab('mapped')}>Mapped</button>
      </div>
      <div className="tree-actions">
        <button className="ghost-btn" disabled={!canUndo} onClick={onUndo}>Undo</button>
        {hidden.length>0&&<button className="ghost-btn teal-text" onClick={onShowHidden}>Show Hidden ({hidden.length})</button>}
        {anyFade&&<button className="ghost-btn teal-text" onClick={onClearFades}>Clear fades</button>}
      </div>
      <div className="tree-list">
        {systems.map(s=>{
          const own=parts.filter(p=>p.system===s.id);
          const rows=own.filter(p=>(!needle||p.name.toLowerCase().includes(needle))&&(tab==='all'||(!/\.(ol|or|el|er)$/i.test(p.name)&&mapped.has(sideless(p.name)))));
          if((needle||tab==='mapped')&&!rows.length)return null;
          const ids=own.map(p=>p.id);
          const expanded=open===s.id||!!needle;
          const off=!visible.includes(s.id)||(ids.length>0&&ids.every(id=>hiddenSet.has(id)));
          return(
            <div key={s.id}>
              <div className={`tree-row system ${off?'off':''}`}>
                <button className="tree-name" onClick={()=>setOpen(open===s.id?null:s.id)}><ChevronRight size={14} className={expanded?'turned':''}/>{s.label}</button>
                {controls(s.id,s.id,ids,true,off)}
              </div>
              {expanded&&rows.slice(0,ROWS).map(p=>(
                <div key={p.id} className={`tree-row part ${hiddenSet.has(p.id)||!visible.includes(s.id)?'off':''}`}>
                  <button className="tree-name" onClick={()=>onSelect(p)}>{p.name}</button>
                  {controls(p.id,s.id,[p.id],false,hiddenSet.has(p.id)||!visible.includes(s.id))}
                </div>
              ))}
              {expanded&&rows.length>ROWS&&<p className="empty-note">{rows.length-ROWS} more. Search to narrow the list.</p>}
            </div>
          );
        })}
      </div>
    </aside>
  );
}

export interface SearchHit {key:string;title:string;subtitle:string;open:()=>void}
type Tab='all'|'structures'|'screens'|'videos';

export function SearchOverlay({query,setQuery,hits,screens,videos=[],sex,onSex,onClose}:{
  query:string;setQuery:(q:string)=>void;hits:SearchHit[];screens:SearchHit[];videos?:SearchHit[];
  sex:'female'|'male';onSex:(s:'female'|'male')=>void;onClose:()=>void;
}){
  const [tab,setTab]=useState<Tab>('all');
  const q=query.trim().toLowerCase();
  const shownScreens=screens.filter(s=>!q||s.title.toLowerCase().includes(q));
  const shownVideos=videos.filter(v=>!q||v.title.toLowerCase().includes(q)||v.subtitle.toLowerCase().includes(q));
  const rows=tab==='structures'?hits:tab==='screens'?shownScreens:tab==='videos'?shownVideos:[...hits,...shownScreens,...shownVideos];
  return(
    <div className="modal-screen">
      <div className="search-top">
        <div className="search-input-box">
          <Search size={18} className="muted-icon"/>
          <input autoFocus value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search Anatomia"/>
          {query&&<button className="icon-btn sm" aria-label="Clear" onClick={()=>setQuery('')}><X size={15}/></button>}
        </div>
        <button className="search-cancel" onClick={onClose}>Cancel</button>
      </div>
      <div className="model-tabs">
        {(['all','structures','screens','videos'] as Tab[]).map(t=>(
          <button key={t} className={`model-tab ${tab===t?'active':''}`} onClick={()=>setTab(t)}>{t.toUpperCase()}</button>
        ))}
      </div>
      <div className="search-models">
        {(['female','male'] as const).map(s=>(
          <button key={s} className={`glass-pill ${sex===s?'teal-text on':''}`} onClick={()=>onSex(s)}>{s==='female'?'Female':'Male'} Model</button>
        ))}
      </div>
      <div className="search-wrap">
        <div className="search-results">
          {rows.map(r=>(
            <button key={r.key} className="search-row" onClick={r.open}>
              <span className="search-text"><span>{r.title}</span><small>{r.subtitle}</small></span>
            </button>
          ))}
          {rows.length===0&&<p className="empty-note">{tab==='videos'?'No videos found.':'No matches found.'}</p>}
        </div>
      </div>
    </div>
  );
}
