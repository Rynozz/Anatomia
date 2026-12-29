import {flushSync} from 'react-dom';
import {registerAtlasTools} from './agent-tools';
import {useEffect,useMemo,useRef,useState} from 'react';
import {
  Activity,ArrowLeft,Bookmark,Brain,Compass,Focus,
  HelpCircle,Home as HomeIcon,Info,Layers3,Orbit,Pause,Play,
  RotateCcw,Ruler,Scissors,Search,Slice,Sparkles,SquareSplitHorizontal,Volume2,X,
  Plus,Edit,Trash2,ListTree
} from 'lucide-react';
import AnatomyScene from './scene';
import ZAnatomyScene,{type ZAtlas} from './zscene';
import {AnatomyTree,LayerCapsule,SearchOverlay,type TreeVerb} from './AtlasPanels';
import {reduce,type Action,type ViewState} from './treeActions';
import {LEVEL_LABELS,MAX_LEVEL} from './systemLevels';
import {
  SYSTEMS,defaultVisible,described,edition,edition_,explanation,
  systemName,term,type Atlas,type Concept,type SceneState,type Sex,type SystemId,type View
} from './anatomy';
import {direction,fold,say,type Language} from './i18n';
export type MeasureType = 'distance'|'angle'|'area'|'volume';
import type {Annotation} from './zscene';

const initial=(modelVariant:Sex):SceneState=>({
  explode:0,visible:['skeletal','borrowed','muscular'],selected:[],isolate:false,view:'three-quarter',rotate:false,reset:0
});

type Screen='home'|'viewer';
type ModelTab='female'|'male'|'detailed';
type PendingAction={systems?:SystemId[];keywords?:string[];conceptId?:string;view?:View;isolate?:boolean}|null;

interface RegionCard{
  id:string;
  label:string;
  tall?:boolean;
  view?:View;
  systems?:SystemId[];
  keywords?:string[];
}

const REGION_CARDS:RegionCard[]=[
  {id:'full',label:'Full Body',tall:true,view:'front'},
  {id:'head',label:'Head & Neck',view:'front',keywords:['frontal','parietal','temporal','occipital','sphenoid','ethmoid','zygomatic','maxilla','mandible','nasal','lacrimal','palatine','vomer','hyoid','cervical','tooth','teeth','incisor','canine','premolar','molar','masseter','temporalis','orbicularis','buccinator','zygomaticus','risorius','mentalis','depressor','levator labii','nasalis','procerus','corrugator','frontalis','occipitalis','platysma','sternocleidomastoid','scalene','longus colli','longus capitis','digastric','mylohyoid','stylohyoid','geniohyoid','sternohyoid','omohyoid','sternothyroid','thyrohyoid','thyroid cartilage','cricoid','larynx','pharynx','carotid','jugular','facial artery','facial vein','temporal artery','temporal vein','occipital artery','vertebral artery','clavicle','manubrium']},
  {id:'upper-r',label:'Upper Limb (Right)',view:'front',keywords:['clavicle','scapula','humerus','radius','ulna','carpal','metacarpal','scaphoid','lunate','triquetrum','pisiform','trapezium','trapezoid','capitate','hamate','phalanx','phalanges','deltoid','supraspinatus','infraspinatus','teres minor','teres major','subscapularis','biceps brachii','brachialis','coracobrachialis','triceps brachii','anconeus','pronator','flexor carpi','palmaris longus','flexor digitorum','flexor pollicis','brachioradialis','extensor carpi','extensor digitorum','extensor pollicis','extensor indicis','supinator','abductor pollicis','adductor pollicis','opponens','lumbrical','interosse','axillary','brachial','radial','ulnar','cephalic','basilic','median cubital']},
  {id:'upper-l',label:'Upper Limb (Left)',view:'front',keywords:['clavicle','scapula','humerus','radius','ulna','carpal','metacarpal','scaphoid','lunate','triquetrum','pisiform','trapezium','trapezoid','capitate','hamate','phalanx','phalanges','deltoid','supraspinatus','infraspinatus','teres minor','teres major','subscapularis','biceps brachii','brachialis','coracobrachialis','triceps brachii','anconeus','pronator','flexor carpi','palmaris longus','flexor digitorum','flexor pollicis','brachioradialis','extensor carpi','extensor digitorum','extensor pollicis','extensor indicis','supinator','abductor pollicis','adductor pollicis','opponens','lumbrical','interosse','axillary','brachial','radial','ulnar','cephalic','basilic','median cubital']},
  {id:'thorax',label:'Thorax',view:'front',keywords:['rib','costal','sternum','manubrium','xiphoid','thoracic','clavicle','scapula','pectoralis','subclavius','serratus anterior','intercostal','transversus thoracis','levatores costarum','diaphragm','internal thoracic','azygos','hemiazygos','intercostal artery','intercostal vein']},
  {id:'abdomen',label:'Abdomen',view:'front',keywords:['seventh rib','eighth rib','ninth rib','tenth rib','eleventh rib','twelfth rib','costal cartilage of seventh','costal cartilage of eighth','costal cartilage of ninth','costal cartilage of tenth','lumbar','rectus abdominis','external oblique','internal oblique','transversus abdominis','pyramidalis','quadratus lumborum','psoas','linea alba','rectus sheath','inguinal','iliac crest','abdominal aorta','celiac','superior mesenteric','inferior mesenteric','renal artery','renal vein','inferior vena cava','common iliac','portal vein']},
  {id:'pelvis',label:'Pelvis & Perineum',view:'front',keywords:['hip bone','coxal','ilium','ischium','pubis','acetabulum','pelvi','sacrum','coccyx','obturator','piriformis','levator ani','coccygeus','perine','bulbospongiosus','ischiocavernosus','internal iliac','external iliac','pudendal','sacroiliac','sacrotuberous','sacrospinous','inguinal ligament']},
  {id:'back',label:'Back',view:'back',keywords:['occipital','cervical','thoracic','lumbar','vertebra','spine','spinous','transverse process','sacrum','coccyx','scapula','humerus','rib','hip bone','ilium','trapezius','latissimus','rhomboid','levator scapulae','serratus posterior','erector spinae','iliocostalis','longissimus','spinalis','multifidus','semispinalis','splenius','suboccipital','teres major','teres minor','infraspinatus','deltoid']},
  {id:'lower-r',label:'Lower Limb (Right)',view:'front',keywords:['hip bone','ilium','ischium','pubis','femur','patella','tibia','fibula','tarsal','metatarsal','calcaneus','talus','navicular','cuboid','cuneiform','phalanx','phalanges','iliacus','gluteus','tensor fasciae latae','piriformis','obturator','gemellus','quadratus femoris','sartorius','quadriceps','rectus femoris','vastus','pectineus','adductor','gracilis','biceps femoris','semitendinosus','semimembranosus','popliteus','tibialis','gastrocnemius','soleus','plantaris','fibularis','peroneus','flexor hallucis','flexor digitorum longus','extensor hallucis','extensor digitorum longus','extensor digitorum brevis','calcaneal','femoral','popliteal','saphenous','tibial artery','tibial vein','fibular artery','dorsalis pedis','plantar']},
  {id:'lower-l',label:'Lower Limb (Left)',view:'front',keywords:['hip bone','ilium','ischium','pubis','femur','patella','tibia','fibula','tarsal','metatarsal','calcaneus','talus','navicular','cuboid','cuneiform','phalanx','phalanges','iliacus','gluteus','tensor fasciae latae','piriformis','obturator','gemellus','quadratus femoris','sartorius','quadriceps','rectus femoris','vastus','pectineus','adductor','gracilis','biceps femoris','semitendinosus','semimembranosus','popliteus','tibialis','gastrocnemius','soleus','plantaris','fibularis','peroneus','flexor hallucis','flexor digitorum longus','extensor hallucis','extensor digitorum longus','extensor digitorum brevis','calcaneal','femoral','popliteal','saphenous','tibial artery','tibial vein','fibular artery','dorsalis pedis','plantar']},
];

const DETAILED_CARDS:{id:string;label:string;keywords:string[];systems?:SystemId[]}[]=[
  {id:'heart',label:'Heart',keywords:['heart','ventricle','atrium','pericardium','myocardium'],systems:['cardiac','muscular']},
  {id:'brain',label:'Brain',keywords:['brain','cerebr','cerebell','brainstem','hippocampus','thalamus'],systems:['brain']},
  {id:'lungs',label:'Lungs & Bronchi',keywords:['lung','bronch','trachea','larynx'],systems:['respiratory']},
  {id:'kidney',label:'Kidney & Urinary',keywords:['kidney','ureter','bladder','nephron'],systems:['urinary']},
  {id:'liver',label:'Liver & Gallbladder',keywords:['liver','gallbladder','hepatic','bile'],systems:['digestive']},
  {id:'stomach',label:'Stomach & GI',keywords:['stomach','duodenum','esophagus','intestine'],systems:['digestive']},
  {id:'eye',label:'Eye',keywords:['eyeball','cornea','lens','iris','pupil','retina','sclera','choroid','ciliary','vitreous','anterior chamber','posterior chamber','macula','fovea','conjunctiva','lacrimal'],systems:['nervous','sensory']},
  {id:'spine',label:'Vertebral Column',keywords:['vertebra','sacrum','coccyx','intervertebral'],systems:['skeletal']},
  {id:'skull',label:'Skull & Cranium',keywords:['skull','cranium','mandible','maxilla','frontal bone','parietal','temporal','occipital'],systems:['skeletal']},
  {id:'pancreas',label:'Pancreas',keywords:['pancreas','pancreatic'],systems:['digestive','endocrine']},
  {id:'thyroid',label:'Thyroid Gland',keywords:['thyroid','parathyroid'],systems:['endocrine']},
  {id:'spleen',label:'Spleen & Lymph',keywords:['spleen','lymph','thymus'],systems:['lymphatic']},
];


interface JointMove{id:string;label:string;axis:'x'|'y'|'z';amp:number;desc:string;}
interface JointPreset{id:string;label:string;subtitle:string;view:'front'|'side'|'back'|'three-quarter';pivot:'top'|'bottom'|'front';stationary:string[];moving:string[];side?:'right'|'left';moves:JointMove[];}
const JOINT_PRESETS:JointPreset[]=[
  {id:'hip',label:'Hip Joint',subtitle:'Coxofemoral · Ball & Socket',view:'front',pivot:'top',side:'right',
    stationary:['hip bone','ilium','ischium','pubis','acetabulum','sacrum','coccyx'],
    moving:['femur','patella','tibia','fibula','tarsal','metatarsal','calcaneus','talus','navicular','cuboid','cuneiform','finger of foot','sesamoid bones of foot'],
    moves:[
      {id:'flex',label:'Flexion / Extension',axis:'x',amp:0.48,desc:'Sagittal swing of the femur at the acetabulum'},
      {id:'abd',label:'Abduction / Adduction',axis:'z',amp:0.38,desc:'Coronal lateral/medial swing away from and toward midline'},
      {id:'rot',label:'Internal / External Rotation',axis:'y',amp:0.42,desc:'Axial rotation of the femoral head inside the hip socket'},
    ]},
  {id:'shoulder',label:'Shoulder Joint',subtitle:'Glenohumeral · Ball & Socket',view:'front',pivot:'top',side:'right',
    stationary:['clavicle','scapula','sternum','manubrium','rib'],
    moving:['humerus','radius','ulna','carpal','metacarpal','scaphoid','lunate','triquetrum','pisiform','trapezium','trapezoid','capitate','hamate','finger of hand'],
    moves:[
      {id:'flex',label:'Flexion / Extension',axis:'x',amp:0.55,desc:'Forward elevation and backward extension of the humerus'},
      {id:'abd',label:'Abduction / Adduction',axis:'z',amp:-0.58,desc:'Lateral elevation of the arm in the coronal plane'},
      {id:'rot',label:'Internal / External Rotation',axis:'y',amp:0.45,desc:'Medial and lateral rotation of the humeral head'},
    ]},
  {id:'elbow',label:'Elbow Joint',subtitle:'Humeroulnar & Radioulnar · Hinge',view:'side',pivot:'top',side:'right',
    stationary:['scapula','humerus'],
    moving:['radius','ulna','carpal','metacarpal','scaphoid','lunate','triquetrum','pisiform','trapezium','trapezoid','capitate','hamate','finger of hand'],
    moves:[
      {id:'flex',label:'Flexion / Extension',axis:'x',amp:0.95,desc:'Bending and straightening of the forearm at the trochlea'},
      {id:'pron',label:'Pronation / Supination',axis:'y',amp:0.55,desc:'Rotation of the radius around the ulna'},
    ]},
  {id:'knee',label:'Knee Joint',subtitle:'Tibiofemoral · Modified Hinge',view:'side',pivot:'top',side:'right',
    stationary:['hip bone','ilium','ischium','pubis','femur','patella'],
    moving:['tibia','fibula','tarsal','metatarsal','calcaneus','talus','navicular','cuboid','cuneiform','finger of foot','sesamoid bones of foot'],
    moves:[
      {id:'flex',label:'Flexion / Extension',axis:'x',amp:0.62,desc:'Posterior flexion and anterior extension of the leg'},
      {id:'rot',label:'Axial Rotation',axis:'y',amp:0.22,desc:'Medial/lateral rotation when the knee is flexed'},
    ]},
  {id:'wrist',label:'Wrist Joint',subtitle:'Radiocarpal · Ellipsoid',view:'front',pivot:'top',side:'right',
    stationary:['radius','ulna'],
    moving:['carpal','metacarpal','scaphoid','lunate','triquetrum','pisiform','trapezium','trapezoid','capitate','hamate','finger of hand'],
    moves:[
      {id:'flex',label:'Flexion / Extension',axis:'x',amp:0.48,desc:'Palmar flexion and dorsiflexion of the hand'},
      {id:'dev',label:'Radial / Ulnar Deviation',axis:'z',amp:0.32,desc:'Abduction toward radius and adduction toward ulna'},
    ]},
  {id:'ankle',label:'Ankle Joint',subtitle:'Talocrural · Hinge',view:'side',pivot:'top',side:'right',
    stationary:['tibia','fibula'],
    moving:['tarsal','metatarsal','calcaneus','talus','navicular','cuboid','cuneiform','finger of foot','sesamoid bones of foot'],
    moves:[
      {id:'dorsi',label:'Dorsiflexion / Plantarflexion',axis:'x',amp:0.36,desc:'Upward toe lift and downward pointing at the talocrural mortise'},
      {id:'inv',label:'Inversion / Eversion',axis:'z',amp:0.28,desc:'Subtalar inward and outward tilting of the foot'},
    ]},
  {id:'neck',label:'Cervical Spine',subtitle:'Atlanto-Axial & Cervical · Pivot',view:'three-quarter',pivot:'bottom',
    stationary:['thoracic','first rib','second rib','clavicle','manubrium','sternum'],
    moving:['cervical','atlas','axis','c1','c2','c3','c4','c5','c6','c7','skull','frontal','parietal','temporal','occipital','sphenoid','ethmoid','zygomatic','maxilla','mandible','nasal','lacrimal','palatine','vomer','hyoid','tooth','incisor','canine','premolar','molar'],
    moves:[
      {id:'rot',label:'Axial Rotation (Left / Right)',axis:'y',amp:0.48,desc:'Rotation of the atlas and skull around the dens of C2'},
      {id:'flex',label:'Flexion / Extension',axis:'x',amp:0.22,desc:'Forward nodding and backward extension of the cervical column'},
      {id:'lat',label:'Lateral Bending',axis:'z',amp:0.20,desc:'Side-to-side tilting of the head and neck'},
    ]},
  {id:'jaw',label:'Temporomandibular Joint',subtitle:'TMJ · Hinge & Gliding',view:'three-quarter',pivot:'top',
    stationary:['frontal','parietal','temporal','occipital','sphenoid','ethmoid','zygomatic','maxilla','nasal','lacrimal','palatine','vomer'],
    moving:['mandible','lower','mandibular'],
    moves:[
      {id:'open',label:'Depression / Elevation',axis:'x',amp:0.28,desc:'Opening and closing rotation of the mandibular condyle'},
      {id:'lat',label:'Lateral Excursion',axis:'y',amp:0.14,desc:'Side-to-side grinding movement of the mandible'},
    ]},
];

const DOCK_SYSTEMS:{id:SystemId;label:string;extra?:SystemId[]}[]=[
  {id:'skeletal',label:'Skeletal',extra:['borrowed']},
  {id:'connective',label:'Connective T.'},
  {id:'muscular',label:'Muscular',extra:['donor-muscle']},
  {id:'arterial',label:'Arteries'},
  {id:'venous',label:'Veins'},
  {id:'nervous',label:'Nervous'},
  {id:'respiratory',label:'Respiratory'},
  {id:'digestive',label:'Digestive'},
  {id:'cardiac',label:'Cardiac'},
  {id:'brain',label:'Brain'},
  {id:'urinary',label:'Urinary'},
  {id:'lymphatic',label:'Lymphatic'},
  {id:'endocrine',label:'Endocrine'},
  {id:'reproductive',label:'Reproductive'},
  {id:'sensory',label:'Eyes'},
];

function RegionIcon({id}:{id:string}){
  const stroke='#dfd8c8';
  if(id==='full')return(
    <svg viewBox="0 0 64 130" className="region-svg tall">
      <circle cx="32" cy="14" r="8" fill="none" stroke={stroke} strokeWidth="2.5"/>
      <path d="M32 22v36M19 30h26M21 36h22M22 42h20M24 48h16" stroke={stroke} strokeWidth="2.2" strokeLinecap="round"/>
      <path d="M19 30l-7 26-3 20M45 30l7 26 3 20" stroke={stroke} strokeWidth="2.2" strokeLinecap="round"/>
      <path d="M22 58c4 8 16 8 20 0" fill="none" stroke={stroke} strokeWidth="2.5"/>
      <path d="M25 64l-3 30-1 26M39 64l3 30 1 26" stroke={stroke} strokeWidth="2.5" strokeLinecap="round"/>
    </svg>
  );
  if(id==='head')return(
    <svg viewBox="0 0 64 64" className="region-svg">
      <circle cx="32" cy="24" r="14" fill="none" stroke={stroke} strokeWidth="2.4"/>
      <circle cx="27" cy="23" r="2.3" fill={stroke}/><circle cx="37" cy="23" r="2.3" fill={stroke}/>
      <path d="M26 33h12M32 38v16M22 48h20" stroke={stroke} strokeWidth="2.2" strokeLinecap="round"/>
    </svg>
  );
  if(id==='thorax'||id==='abdomen'||id==='back')return(
    <svg viewBox="0 0 64 64" className="region-svg">
      <path d="M32 10v44" stroke={stroke} strokeWidth="2.6" strokeLinecap="round"/>
      <path d="M18 18c8-3 20-3 28 0M16 26c9-3 23-3 32 0M17 34c8-2 22-2 30 0M20 42c7-2 17-2 24 0" fill="none" stroke={stroke} strokeWidth="2.2" strokeLinecap="round"/>
      {id==='abdomen'&&<path d="M22 50c5 6 15 6 20 0" fill="none" stroke={stroke} strokeWidth="2.4"/>}
    </svg>
  );
  if(id==='pelvis')return(
    <svg viewBox="0 0 64 64" className="region-svg">
      <path d="M32 12v22M14 28c2-8 14-4 18 4 4-8 16-12 18-4 2 10-6 22-18 22s-20-12-18-22z" fill="none" stroke={stroke} strokeWidth="2.4"/>
    </svg>
  );
  return(
    <svg viewBox="0 0 64 64" className="region-svg">
      <circle cx="32" cy="14" r="5" fill="none" stroke={stroke} strokeWidth="2.4"/>
      <path d="M32 19l-5 18 4 18M32 19l6 17" fill="none" stroke={stroke} strokeWidth="2.4" strokeLinecap="round"/>
    </svg>
  );
}

function JointIcon({id}:{id:string}){
  const stroke='#dfd8c8';
  if(id==='hip'||id==='shoulder')return(
    <svg viewBox="0 0 64 64" className="region-svg">
      <path d="M22 14c-6 8-6 20 2 24" fill="none" stroke={stroke} strokeWidth="2.5" strokeLinecap="round"/>
      <circle cx="30" cy="26" r="6.5" fill="none" stroke={stroke} strokeWidth="2.3"/>
      <path d="M35 30l12 20" stroke={stroke} strokeWidth="2.8" strokeLinecap="round"/>
    </svg>
  );
  if(id==='elbow'||id==='knee')return(
    <svg viewBox="0 0 64 64" className="region-svg">
      <path d="M24 12l4 18" stroke={stroke} strokeWidth="2.8" strokeLinecap="round"/>
      <circle cx="29" cy="32" r="5.5" fill="none" stroke={stroke} strokeWidth="2.3"/>
      <path d="M31 37l11 16" stroke={stroke} strokeWidth="2.8" strokeLinecap="round"/>
    </svg>
  );
  if(id==='wrist'||id==='ankle')return(
    <svg viewBox="0 0 64 64" className="region-svg">
      <path d="M26 12v18M34 12v18" stroke={stroke} strokeWidth="2.4" strokeLinecap="round"/>
      <rect x="22" y="32" width="16" height="7" rx="3.5" fill="none" stroke={stroke} strokeWidth="2.2"/>
      <path d="M22 43l-4 10M30 43v11M38 43l4 10" stroke={stroke} strokeWidth="2.2" strokeLinecap="round"/>
    </svg>
  );
  if(id==='neck')return(
    <svg viewBox="0 0 64 64" className="region-svg">
      <circle cx="32" cy="18" r="9" fill="none" stroke={stroke} strokeWidth="2.4"/>
      <path d="M32 27v24M24 34h16M25 41h14M26 48h12" stroke={stroke} strokeWidth="2.2" strokeLinecap="round"/>
    </svg>
  );
  return(
    <svg viewBox="0 0 64 64" className="region-svg">
      <path d="M18 22c0-7 28-7 28 0v8H18v-8z" fill="none" stroke={stroke} strokeWidth="2.4"/>
      <circle cx="21" cy="32" r="3.5" fill="none" stroke={stroke} strokeWidth="2.2"/>
      <circle cx="43" cy="32" r="3.5" fill="none" stroke={stroke} strokeWidth="2.2"/>
      <path d="M21 35l4 13h14l4-13" fill="none" stroke={stroke} strokeWidth="2.4" strokeLinejoin="round"/>
    </svg>
  );
}

function SystemGlyph({id}:{id:SystemId}){
  switch(id){
    case 'integumentary':return <svg viewBox="0 0 24 24" className="sys-svg"><circle cx="12" cy="5.5" r="2.5" fill="none" stroke="currentColor" strokeWidth="1.7"/><path d="M7 10.5c2-1.2 8-1.2 10 0l1.2 8.5H5.8L7 10.5z" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round"/></svg>;
    case 'sensory':return <svg viewBox="0 0 24 24" className="sys-svg"><path d="M2.5 12s3.8-6 9.5-6 9.5 6 9.5 6-3.8 6-9.5 6-9.5-6-9.5-6z" fill="none" stroke="currentColor" strokeWidth="1.7"/><circle cx="12" cy="12" r="2.8" fill="currentColor"/></svg>;
    case 'skeletal':return <svg viewBox="0 0 24 24" className="sys-svg"><circle cx="12" cy="5" r="2.6" fill="currentColor"/><path d="M12 8.5v9M8 11h8M8.5 14h7M9.5 17h5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/></svg>;
    case 'muscular':return <svg viewBox="0 0 24 24" className="sys-svg"><circle cx="12" cy="5" r="2.4" fill="none" stroke="currentColor" strokeWidth="1.7"/><path d="M7 10c2-1 8-1 10 0l1 9H6l1-9zM12 10v9" fill="none" stroke="currentColor" strokeWidth="1.6"/></svg>;
    case 'cardiac':return <svg viewBox="0 0 24 24" className="sys-svg"><path d="M12 20s-7-4.5-7-10a4 4 0 017-2.6A4 4 0 0119 10c0 5.5-7 10-7 10z" fill="none" stroke="currentColor" strokeWidth="1.8"/></svg>;
    case 'brain':return <Brain size={20}/>;
    default:return <svg viewBox="0 0 24 24" className="sys-svg"><circle cx="12" cy="5" r="2.3" fill="none" stroke="currentColor" strokeWidth="1.7"/><path d="M8 10h8l1 9H7l1-9z" fill="none" stroke="currentColor" strokeWidth="1.7"/><path d="M12 10v9" stroke="currentColor" strokeWidth="1.4"/></svg>;
  }
}

type AtlasModelView='male'|'female';
type SavedAtlasEntry={id:string;name:string;modelView?:AtlasModelView};
const parseModelView=(val:unknown):AtlasModelView|undefined=>val==='female'?'female':val==='male'?'male':undefined;
const sanitizeSavedEntries=(raw:unknown):SavedAtlasEntry[]=>{
  if(!Array.isArray(raw))return[];
  const out:SavedAtlasEntry[]=[];
  for(const item of raw){
    if(!item||typeof item!=='object')continue;
    const rec=item as Record<string,unknown>;
    if(typeof rec.id!=='string'||typeof rec.name!=='string')continue;
    const mv=parseModelView(rec.modelView);
    out.push(mv?{id:rec.id,name:rec.name,modelView:mv}:{id:rec.id,name:rec.name});
  }
  return out;
};

export default function Home(){
  const [screen,setScreen]=useState<Screen>('home');
  const [modelsOpen,setModelsOpen]=useState(false);
  const [modelTab,setModelTab]=useState<ModelTab>('male');
  const [recentsOpen,setRecentsOpen]=useState(false);
  const [searchOpen,setSearchOpen]=useState(false);
  const [bookmarksOpen,setBookmarksOpen]=useState(false);
  const [quizOpen,setQuizOpen]=useState(false);
  const [aboutOpen,setAboutOpen]=useState(false);
  const [showcaseOpen,setShowcaseOpen]=useState(false);
  const [hasNativeUpdater,setHasNativeUpdater]=useState(false);
  const [installedVersion,setInstalledVersion]=useState('1.5.1');
  const [updateChecking,setUpdateChecking]=useState(false);
  const [updateCheckError,setUpdateCheckError]=useState<string|null>(null);
  const [updateInfo,setUpdateInfo]=useState<{
    ok:boolean;currentVersion:string;latestVersion?:string;updateAvailable:boolean;
    releaseNotes?:string;apkUrl?:string;apkName?:string;apkSize?:number;htmlUrl?:string;error?:string;
  }|null>(null);
  const [updateProgress,setUpdateProgress]=useState<{
    percent:number;downloadedBytes:number;totalBytes:number;
    status:'idle'|'downloading'|'ready'|'permission_needed'|'error';message?:string;
  }>({percent:0,downloadedBytes:0,totalBytes:0,status:'idle'});
  const [openPopover,setOpenPopover]=useState<'orbit'|'slice'|'layers'|'cross-section'|'presets'|'annotation'|null>(null);
  const [measureMode,setMeasureMode]=useState(false);
  const [measureDistance,setMeasureDistance]=useState<number|null>(null);
  const [measureClearSeq,setMeasureClearSeq]=useState(0);
  const [measureType,setMeasureType]=useState<MeasureType>('distance');
  const [annotationTarget,setAnnotationTarget]=useState<Concept|null>(null);
  const [annotationNote,setAnnotationNote]=useState<string>('');
  const [annotations,setAnnotations]=useState<{id:string;note:string}[]>(()=>{
    try{const v=JSON.parse(localStorage.getItem('atlas3d_annotations')||'[]');return Array.isArray(v)?v:[];}catch{return[];}
  });
  // Study View Presets
  interface ViewPreset {
    id: string;
    name: string;
    icon: string;
    builtin?: boolean;
    systemOpacities: Partial<Record<SystemId,number>>;
    sliceTopPct: number;
    sliceBottomPct: number;
    sliceSagittalPct: number;
    cameraView: View;
  }
  const [userPresets,setUserPresets]=useState<ViewPreset[]>(()=>{
    try{const v=JSON.parse(localStorage.getItem('atlas3d_presets')||'[]');return Array.isArray(v)?v:[];}catch{return[];}
  });
  const [builtinPresets,setBuiltinPresets]=useState<ViewPreset[]>([]);

  const [modelVariant,setModelVariant]=useState<Sex>('male');
  const [language]=useState<Language>('en');
  const t=(phrase:Parameters<typeof say>[1])=>say(language,phrase);
  const name=(text:string)=>term(text,language);

  useEffect(()=>{
    document.documentElement.lang=language;
    document.documentElement.dir=direction(language);
  },[language]);

  const [atlas,setAtlas]=useState<Atlas|ZAtlas|null>(null);
  const [state,setState]=useState<SceneState>(()=>initial('male'));
  const [progress,setProgress]=useState(0);
  const [error,setError]=useState('');
  const [details,setDetails]=useState(false);
  const [fadeOthers,setFadeOthers]=useState(false);
  const [hiddenIds,setHiddenIds]=useState<string[]>([]);
  const [focusIds,setFocusIds]=useState<string[]>([]);
  const [heartCut,setHeartCut]=useState(false);
  const [prevRoute,setPrevRoute]=useState<'home'|'models'>('home');
  const [systemLevels, setSystemLevels] = useState<Partial<Record<SystemId, number>>>({});
  const [layerSystem, setLayerSystem] = useState<SystemId | null>(null);

  const [capsuleX,setCapsuleX]=useState(0);
  const [fadedIds,setFadedIds]=useState<string[]>([]);
  const [undoStack,setUndoStack]=useState<(ViewState&{visible:SystemId[]})[]>([]);
  const [treeOpen,setTreeOpen]=useState(false);
  const [sliceTopPct,setSliceTopPct]=useState(100);
  const [sliceBottomPct,setSliceBottomPct]=useState(0);
  const [sliceSagittalPct,setSliceSagittalPct]=useState(0);
  const [systemOpacities,setSystemOpacities]=useState<Partial<Record<SystemId,number>>>((()=>{
  try{
    const v=JSON.parse(localStorage.getItem('atlas3d_opacities')||'{}');
    if(!v||typeof v!=='object'||Array.isArray(v))return{};
    const out:Partial<Record<SystemId,number>>={};
    for(const [k,val] of Object.entries(v)){
      const n=Number(val);
      if(Number.isFinite(n)&&n>0.02)out[k as SystemId]=n;
    }
    return out;
  }catch{return{};}
})());
  const [jointsOpen,setJointsOpen]=useState(false);
  const [activeJoint,setActiveJoint]=useState<JointPreset|null>(null);
  const [activeMoveIdx,setActiveMoveIdx]=useState(0);
  const [jointPlaying,setJointPlaying]=useState(true);
  const [query,setQuery]=useState('');
  const [chosen,setChosen]=useState<Concept|null>(null);
  const [activeRegion,setActiveRegion]=useState<string>('full');
  const [pendingAction,setPendingAction]=useState<PendingAction>(null);

  const [recents,setRecents]=useState<SavedAtlasEntry[]>(()=>{
    try{return sanitizeSavedEntries(JSON.parse(localStorage.getItem('atlas3d_recents')||'[]'));}catch{return[];}
  });
  const [bookmarks,setBookmarks]=useState<SavedAtlasEntry[]>(()=>{
    try{return sanitizeSavedEntries(JSON.parse(localStorage.getItem('atlas3d_bookmarks')||'[]'));}catch{return[];}
  });

  // Study Quiz state
  const [quizTarget,setQuizTarget]=useState<Concept|null>(null);
  const [quizOptions,setQuizOptions]=useState<Concept[]>([]);
  const [quizAnswer,setQuizAnswer]=useState<string|null>(null);
  const [quizScore,setQuizScore]=useState({right:0,total:0});
  const badQuizIdsRef=useRef<Set<string>>(new Set());
  const quizRetryRef=useRef(0);

  const source=edition_(modelVariant,language);

  useEffect(()=>{
    const abort=new AbortController();
    badQuizIdsRef.current.clear();quizRetryRef.current=0;
    setProgress(0);setError('');setAtlas(null);setChosen(null);setDetails(false);
    setHiddenIds([]);setFadedIds([]);setUndoStack([]);
    setFocusIds([]);setActiveJoint(null);setJointsOpen(false);setQuizOpen(false);setOpenPopover(null);setHeartCut(false);setActiveRegion('full');
    setState(initial(modelVariant));
    // Dual-model manifest routing: Female tries zanatomy-female/manifest.json first,
    // falls back to zanatomy/manifest.json (male data + female filter). Male uses zanatomy directly.
    const femaleManifest=`${import.meta.env.BASE_URL}models/zanatomy-female/manifest.json`;
    const maleManifest=`${import.meta.env.BASE_URL}models/zanatomy/manifest.json`;
    const tryManifests=async(urls:string[]):Promise<any>=>{
      let lastErr:any=new Error('no manifest URLs');
      for(const url of urls){
        try{
          const r=await fetch(url,{signal:abort.signal});
          if(r.ok)return await r.json();
          lastErr=new Error(`HTTP ${r.status}`);
        }catch(err:any){
          if(err?.name==='AbortError')throw err;
          lastErr=err;
        }
      }
      throw lastErr;
    };
    const manifestUrls=modelVariant==='female'?[femaleManifest,maleManifest]:[maleManifest];
    tryManifests(manifestUrls)
      .then((data:any)=>setAtlas({...data,modelVariant} as Atlas|ZAtlas))
      .catch((e:any)=>{if(e?.name!=='AbortError')setError(e?.message??'Failed to load manifest');});
    return()=>abort.abort();
  },[modelVariant,language]);

  useEffect(()=>{
    const win=window as any;
    const bridge=win.AnatomiaUpdater;
    if(!bridge)return;
    setHasNativeUpdater(true);
    try{
      const ver=bridge.getCurrentVersion?.();
      if(typeof ver==='string'&&ver.trim())setInstalledVersion(ver.trim());
    }catch{}
    win.__onAnatomiaUpdateCheck=(raw:any)=>{
      setUpdateChecking(false);
      try{
        const res=typeof raw==='string'?JSON.parse(raw):raw;
        if(res&&res.ok){
          setUpdateCheckError(null);
          if(typeof res.currentVersion==='string'&&res.currentVersion.trim())setInstalledVersion(res.currentVersion.trim());
          setUpdateInfo(res);
        }else{
          setUpdateInfo(prev=>prev&&prev.updateAvailable?prev:null);
          setUpdateCheckError(res?.error||'Unable to check for updates');
        }
      }catch{}
    };
    win.__onAnatomiaUpdateProgress=(raw:any)=>{
      try{
        const p=typeof raw==='string'?JSON.parse(raw):raw;
        if(!p)return;
        setUpdateProgress({
          percent:typeof p.percent==='number'?p.percent:0,
          downloadedBytes:typeof p.downloadedBytes==='number'?p.downloadedBytes:0,
          totalBytes:typeof p.totalBytes==='number'?p.totalBytes:0,
          status:p.status||'downloading',
          message:typeof p.message==='string'?p.message:undefined,
        });
      }catch{}
    };
    try{bridge.checkForUpdate?.();}catch{}
    return()=>{
      if(win.__onAnatomiaUpdateCheck)delete win.__onAnatomiaUpdateCheck;
      if(win.__onAnatomiaUpdateProgress)delete win.__onAnatomiaUpdateProgress;
    };
  },[]);

  const formatMb=(bytes?:number)=>bytes&&bytes>0?`${(bytes/(1024*1024)).toFixed(1)} MB`:'';
  const formatVer=(v?:string)=>{if(!v)return'';const s=v.trim();return s.startsWith('v')||s.startsWith('V')?s:`v${s}`;};
  const manualCheckForUpdate=()=>{
    const bridge=(window as any).AnatomiaUpdater;
    if(!bridge)return;
    setUpdateChecking(true);
    setUpdateCheckError(null);
    try{bridge.checkForUpdate?.();}catch{setUpdateChecking(false);}
  };
  const handleDownloadAndInstall=()=>{
    const bridge=(window as any).AnatomiaUpdater;
    if(!bridge||!updateInfo?.apkUrl||!updateInfo?.apkName)return;
    setUpdateProgress({percent:0,downloadedBytes:0,totalBytes:updateInfo.apkSize||0,status:'downloading'});
    try{bridge.downloadAndInstall?.(updateInfo.apkUrl,updateInfo.apkName);}catch{
      setUpdateProgress({percent:0,downloadedBytes:0,totalBytes:0,status:'error',message:'Failed to start download'});
    }
  };
  const handleInstallPending=()=>{
    const bridge=(window as any).AnatomiaUpdater;
    if(!bridge)return;
    try{bridge.installPendingUpdate?.();}catch{}
  };

  const parts=useMemo(()=>new Map(atlas?.parts.map(p=>[p.id,p])),[atlas]);
  const counts=useMemo(()=>Object.fromEntries(SYSTEMS.map(s=>[s.id,atlas?.parts.filter(p=>p.system===s.id).length??0])),[atlas]);
  const selectedParts=state.selected.map(id=>parts.get(id)).filter((p):p is NonNullable<typeof p>=>!!p);
  const selected=selectedParts[0];
  const system=SYSTEMS.find(s=>s.id===selected?.system);

  const pushRecent=(c:{id:string;name:string})=>{
    setRecents(prev=>{
      const mv=parseModelView(modelVariant);
      const next=sanitizeSavedEntries([{id:String(c.id),name:String(c.name),modelView:mv},...prev.filter(x=>x.id!==c.id)]).slice(0,12);
      try{localStorage.setItem('atlas3d_recents',JSON.stringify(next));}catch{}
      return next;
    });
  };

  const toggleBookmark=(c:Concept)=>{
    setBookmarks(prev=>{
      const exists=prev.some(x=>x.id===c.id);
      const mv=parseModelView(modelVariant);
      const next=sanitizeSavedEntries(exists?prev.filter(x=>x.id!==c.id):[{id:String(c.id),name:String(c.name),modelView:mv},...prev]);
      try{localStorage.setItem('atlas3d_bookmarks',JSON.stringify(next));}catch{}
      return next;
    });
  };

  const choose=(c:Concept)=>{
    setChosen(c);
    setActiveJoint(null);setJointsOpen(false);setQuizOpen(false);
    setState(s=>({...s,selected:c.elements,isolate:false,rotate:false}));
    setDetails(true);
    setSearchOpen(false);
    setScreen('viewer');
    pushRecent(c);
  };

  useEffect(()=>{if(!atlas||'engine' in atlas)return;return registerAtlasTools(atlas,c=>flushSync(()=>choose(c)));},[atlas]);

  const choosePart=(id:string,meta?:{name?:string;system?:SystemId})=>{
    if(state.selected.includes(id)){
      setState(s=>({...s,selected:s.selected.filter(x=>x!==id),isolate:false}));
      setDetails(false);setChosen(null);return;
    }
    const p=parts.get(id)??(meta?.name?{id,conceptId:id,name:meta.name,system:meta.system??'reproductive'}:undefined);
    if(!p)return;
    const c:Concept={id:p.conceptId,name:p.name,elements:[id]};
    setChosen(c);
    setActiveJoint(null);setJointsOpen(false);setQuizOpen(false);
    setState(s=>({...s,selected:[id],isolate:false,rotate:false}));
    setDetails(true);
    pushRecent(c);
  };

  const matchRegionParts=(data:Atlas|ZAtlas,regionId:string,keywords:string[])=>{
    const REGION_SYS=new Set<SystemId>(['skeletal','borrowed','muscular','donor-muscle','arterial','venous','nervous']);
    const kws=keywords.map(k=>k.toLowerCase());
    const wantRight=regionId.endsWith('-r');
    const wantLeft=regionId.endsWith('-l');
    const LOWER_EXCL=/(foot|toes?|tarsal|metatarsal|calcane|talus|navicular|cuboid|cuneiform|hallucis|pedis|plantar|femur|femor|tibia|tibi|fibula|fibul|patella|poplite|gastrocnem|soleus|plantaris|perone|sural|saphenous|glute|quadriceps|vastus|sartorius|gracilis|adductor|semitendinosus|semimembranosus|iliacus|psoas|pectineus|digitorum longus|digitorum brevis)/;
    const UPPER_EXCL=/\b(hand|carpal|metacarpal|scaphoid|lunate|triquetrum|pisiform|trapezium|trapezoid|capitate|hamate|pollicis|indicis|palmar|brachii|brachialis|brachioradialis|carpi|humerus|radius|ulna|axillary|brachial|radial|ulnar|cephalic|basilic|deltoid|supraspinatus|infraspinatus|teres|subscapularis|pronator|supinator|anconeus)\b/;
    return data.parts.filter(p=>{
      if(!REGION_SYS.has(p.system))return false;
      const n=p.name.toLowerCase();
      if(regionId==='pelvis'&&/\b(rib|costal|thoracic|femur|lumbar|psoas|iliacus)\b/.test(n))return false;
      if(regionId==='head'&&/\b(rib|costal|thoracic|lumbar|pectoralis|serratus|latissimus|deltoid|humerus|scapula)\b/.test(n))return false;
      if(regionId==='thorax'&&/\b(lumbar|pelvi|hip bone|ilium|ischium|pubis|sacrum|femur|humerus|cervical|skull|frontal|parietal|temporal|occipital|mandible)\b/.test(n))return false;
      if(regionId==='abdomen'&&/\b(femur|ischium|pubis|acetabulum|pectoralis|clavicle|scapula|cervical|first rib|second rib|third rib|fourth rib|fifth rib|sixth rib)\b/.test(n))return false;
      if((regionId==='upper-r'||regionId==='upper-l'||regionId==='back')&&LOWER_EXCL.test(n))return false;
      if((regionId==='lower-r'||regionId==='lower-l')&&UPPER_EXCL.test(n))return false;
      if(wantRight){
        if(/\(left\)|\.el\b|\.ol\b|\bleft\b/.test(n))return false;
        if(!/\(right\)|\.er\b|\.or\b|\bright\b/.test(n))return false;
      }else if(wantLeft){
        if(/\(right\)|\.er\b|\.or\b|\bright\b/.test(n))return false;
        if(!/\(left\)|\.el\b|\.ol\b|\bleft\b/.test(n))return false;
      }
      return kws.some(k=>n.includes(k));
    }).map(p=>p.id);
  };
  // Apply queued focus/region action once atlas is loaded
  const applyAction=(data:Atlas|ZAtlas,act:NonNullable<PendingAction>&{regionId?:string})=>{
    if(act.keywords&&act.keywords.length>0&&act.regionId&&act.regionId!=='full'){
      const matchedIds=matchRegionParts(data,act.regionId,act.keywords);
      if(matchedIds.length>0){
        setFocusIds(matchedIds);
        setChosen(null);
        setDetails(false);
        setState(s=>({
          ...initial(modelVariant),
          visible:['skeletal','borrowed','muscular','donor-muscle','arterial','venous','nervous'],
          selected:[],
          isolate:false,
          view:act.view??'front',
          reset:s.reset+1
        }));
        return;
      }
    }
    setFocusIds([]);
    if(act.isolate&&(act.conceptId||(act.keywords&&act.keywords.length>0))){
      const kw=(act.keywords?.[0]??'').toLowerCase();
      const found=(act.conceptId?data.concepts.find(c=>c.id===act.conceptId):undefined)??data.concepts.find(c=>c.name.toLowerCase()===kw)??data.concepts.find(c=>kw&&c.name.toLowerCase().includes(kw));
      if(found){
        const tSys=[...new Set(data.parts.filter(pt=>found.elements.includes(pt.id)).map(pt=>pt.system))];
        setChosen(found);setActiveJoint(null);setJointsOpen(false);setQuizOpen(false);setDetails(true);setSearchOpen(false);
        setState(s=>({...s,visible:tSys.length?tSys:['skeletal'],selected:found.elements,isolate:true,explode:0,rotate:false,view:act.view??'front',reset:s.reset+1}));
        return;
      }
      const mParts=data.parts.filter(pt=>(act.conceptId&&(pt.id===act.conceptId||pt.conceptId===act.conceptId))||(kw&&pt.name.toLowerCase()===kw));
      if(mParts.length>0){
        const tSys=[...new Set(mParts.map(pt=>pt.system))];
        const elIds=mParts.map(pt=>pt.id);
        setChosen({id:mParts[0].conceptId,name:mParts[0].name,elements:elIds});setActiveJoint(null);setJointsOpen(false);setQuizOpen(false);setDetails(true);setSearchOpen(false);
        setState(s=>({...s,visible:tSys,selected:elIds,isolate:true,explode:0,rotate:false,view:act.view??'front',reset:s.reset+1}));
        return;
      }
    }
    setState(s=>({
      ...initial(modelVariant),
      visible:act.systems??defaultVisible(modelVariant),
      selected:[],
      isolate:false,
      view:act.view??'front',
      reset:s.reset+1
    }));
  };

  useEffect(()=>{
    if(!atlas||!pendingAction)return;
    applyAction(atlas,pendingAction as any);
    setPendingAction(null);
  },[atlas,pendingAction]);

  // Load builtin presets (static import)
  useEffect(()=>{
  },[]);

  const openRegion=(targetSex:Sex,card:RegionCard)=>{
    setActiveRegion(card.id);
    setPrevRoute('models');setModelsOpen(false);
    setScreen('viewer');
    setDetails(false);
    setActiveJoint(null);setJointsOpen(false);setQuizOpen(false);setChosen(null);setOpenPopover(null);setHeartCut(false);
    setFadeOthers(false);
    setHiddenIds([]);
    if(card.id==='full'){
      setFocusIds([]);
      const act:PendingAction={systems:['skeletal'],view:'front',isolate:false};
      if(targetSex!==modelVariant){setModelVariant(targetSex);setPendingAction(act);}
      else if(atlas){applyAction(atlas,act);}
      else{setPendingAction(act);}
      return;
    }
    const act:PendingAction&{regionId?:string}={keywords:card.keywords,view:card.view??'front',isolate:false,regionId:card.id};
    if(targetSex!==modelVariant){
      setModelVariant(targetSex);
      setPendingAction(act);
    }else if(atlas){
      applyAction(atlas,act);
    }else{
      setPendingAction(act);
    }
  };

  const openDetailed=(card:typeof DETAILED_CARDS[number])=>{
    setHeartCut(false);setActiveRegion(card.id);
    setPrevRoute('models');setModelsOpen(false);
    setScreen('viewer');
    setDetails(false);
    setFadeOthers(false);
    setHiddenIds([]);
    if(atlas){
      const kws=card.keywords.map(k=>k.toLowerCase());
      const sysSet=new Set(card.systems??[]);
      const matched=atlas.parts.filter(p=>{
        const n=p.name.toLowerCase();
        if(card.id==='heart')return !/fourth ventricle|third ventricle|lateral ventricle|cerebral aqueduct|choroid plexus|tela choroidea|auricularis|inferior vena cava|vena cava inferior/.test(n)&&(p.system==='cardiac'||/heart|myocard|epicard|endocard|pericard|coronar|atrium|ventricle|right auricle|left auricle|chordae|papillar|tricuspid|mitral|bicuspid|semilunar|pulmonary trunk|superior vena cava|vena cava superior|ascending aorta|arch of aorta/.test(n));
        if(card.id==='brain')return p.system==='brain';
        if(card.id==='kidney')return p.system==='urinary';
        if(card.id==='eye')return (p.system==='nervous'||p.system==='sensory')&&/eyeball|cornea|lens|iris|pupil|retina|sclera|choroid|ciliary|vitreous|anterior chamber|posterior chamber|macula|fovea|conjunctiva|lacrimal/i.test(n)&&!/nucleus|nerve|tract|ganglion|artery|vein/i.test(n);
        return (sysSet.size===0||sysSet.has(p.system))&&kws.some(k=>n.includes(k));
      });
      const list=matched.length>0?matched:atlas.parts.filter(p=>sysSet.has(p.system));
      const ids=list.map(p=>p.id);
      const vis=Array.from(new Set(list.map(p=>p.system))) as SystemId[];
      setFocusIds(ids);
      setState(s=>({...s,visible:vis.length?vis:(card.systems??['skeletal']),selected:[],isolate:false,view:'front',reset:s.reset+1}));
    }else{
      const act:PendingAction={keywords:card.keywords,systems:card.systems,view:'front',isolate:true};
      setPendingAction(act);
    }
  };

  // Every hide/fade goes through here so that Undo can restore it
  const snapshot=()=>({hiddenIds,fadedIds,systemOpacities:{...systemOpacities} as Record<string,number>,visible:state.visible});
  const run=(action:Action,visible?:SystemId[])=>{
    const before=snapshot();
    const next=reduce({now:before,past:[]},action).now;
    setUndoStack(u=>[...u,before].slice(-50));
    setHiddenIds(next.hiddenIds);setFadedIds(next.fadedIds);
    setSystemOpacities(next.systemOpacities as Partial<Record<SystemId,number>>);
    setState(s=>({...s,visible:visible??s.visible,selected:[],isolate:false}));
    setChosen(null);setDetails(false);setFadeOthers(false);
  };
  const undo=()=>{
    const prev=undoStack[undoStack.length-1];
    if(!prev)return;
    setUndoStack(u=>u.slice(0,-1));
    setHiddenIds(prev.hiddenIds);setFadedIds(prev.fadedIds);
    setSystemOpacities(prev.systemOpacities as Partial<Record<SystemId,number>>);
    setState(s=>({...s,visible:prev.visible,isolate:false}));
  };
  const showHidden=()=>run({type:'showHidden',ids:[],all:[]});
  const clearFades=()=>{
    setUndoStack(u=>[...u,snapshot()].slice(-50));
    setFadedIds([]);setSystemOpacities({});
  };
  const treeAction=(verb:TreeVerb,system:string,ids:string[],whole:boolean)=>{
    const sys=system as SystemId;
    const all=atlas?.parts.map(p=>p.id)??[];
    const shown=state.visible.includes(sys);
    const added:SystemId[]=shown?state.visible:[...state.visible,sys];
    if(verb==='eye'){
      // a system that is off gets switched on; otherwise toggle the ids
      if(!shown)run({type:'toggleEye',ids:ids.filter(id=>hiddenIds.includes(id)),all},added);
      else run({type:'toggleEye',ids,all});
    }else if(verb==='hide')run({type:'hide',ids,all});
    else if(verb==='hideOthers'){
      if(whole)run({type:'toggleEye',ids:ids.filter(id=>hiddenIds.includes(id)),all},[sys]);
      else run({type:'hideOthers',ids,all},added.filter(v=>v!=='integumentary'||sys==='integumentary'));
    }else if(verb==='fade')run({type:'fade',ids,system:whole?system:undefined},added);
    else{
      const own=atlas?.parts.filter(p=>p.system===sys).map(p=>p.id)??[];
      run({type:'fadeOthers',ids,system,visibleSystems:added,all:whole?ids:own},added);
    }
  };

  // skin "layers" are opacity steps, kept in step with the opacity sliders
  const levelOf=(sys:SystemId)=>systemLevels[sys]??MAX_LEVEL;
  const setLevel=(sys:SystemId,level:number)=>setSystemLevels(l=>({...l,[sys]:level}));

  const ORGAN_ONLY_SYSTEMS = new Set<SystemId>([
    'cardiac','respiratory','digestive','urinary','endocrine','reproductive',
    'brain','sensory','nervous','arterial','venous','lymphatic',
  ]);

  const toggleDockSystem=(item:typeof DOCK_SYSTEMS[number])=>{
    setFocusIds([]);setHeartCut(false);
    const ids:SystemId[]=[item.id,...(item.extra??[])];
    setDetails(false);
    setState(s=>{
      const active=s.visible.includes(item.id);
      if(!active&&ORGAN_ONLY_SYSTEMS.has(item.id)){
        return{...s,visible:[...new Set(ids)],isolate:false};
      }
      const next=active
        ?s.visible.filter(v=>!ids.includes(v))
        :[...new Set([...s.visible,...ids])];
      if(item.id==='skeletal'){
        setHeartCut(false);
        return{...s,visible:['skeletal'],isolate:false,view:'front',reset:s.reset+1};
      }
      return{...s,visible:next,isolate:false};
    });
  };

  const openJointPreset=(jp:JointPreset,moveIdx=0)=>{
    if(!atlas||!('engine' in atlas))return;
    const matchSide=(n:string)=>{
      if(!jp.side)return true;
      if(jp.side==='right'){
        if(/\(left\)|\.el\b|\.ol\b|\bleft\b/i.test(n))return false;
        return /\(right\)|\.er\b|\.or\b|\bright\b/i.test(n)||/sternum|manubrium|sacrum|coccyx|cervical|thoracic/i.test(n);
      }
      return true;
    };
    const statIds=atlas.parts.filter(p=>p.system==='skeletal'&&matchSide(p.name)&&jp.stationary.some(k=>p.name.toLowerCase().includes(k))).map(p=>p.id);
    const movIds=atlas.parts.filter(p=>(p.system==='skeletal'||p.system==='borrowed')&&matchSide(p.name)&&jp.moving.some(k=>p.name.toLowerCase().includes(k))&&!statIds.includes(p.id)).map(p=>p.id);
    const allIds=[...new Set([...statIds,...movIds])];
    setActiveRegion(`joint-${jp.id}`);
    setActiveJoint(jp);
    setActiveMoveIdx(moveIdx);
    setJointPlaying(true);
    setJointsOpen(false);
    setQuizOpen(false);
    setChosen(null);
    setDetails(false);
    setOpenPopover(null);
    setFadeOthers(false);
    setHiddenIds([]);setFadedIds([]);setUndoStack([]);
    setHeartCut(false);
    setSliceTopPct(100);
    setSliceBottomPct(0);
    setSystemLevels(prev=>({...prev,skeletal:3}));
    setFocusIds(allIds);
    setScreen('viewer');
    setState(s=>({...s,visible:['skeletal','borrowed'],selected:[],isolate:false,explode:0,rotate:false,view:jp.view,reset:s.reset+1}));
  };

  const restoreFullBody=()=>{
    setActiveRegion('full');
    setActiveJoint(null);
    setJointsOpen(false);
    setQuizOpen(false);
    setOpenPopover(null);
    setChosen(null);
    setDetails(false);
    setRecentsOpen(false);
    setScreen('viewer');
    setFadeOthers(false);setHiddenIds([]);setFocusIds([]);setHeartCut(false);setSystemLevels({...systemLevels,muscular:3});setSliceTopPct(100);setSliceBottomPct(0);setState(s=>({...initial(modelVariant),view:'front',reset:s.reset+1}));
  };

  const isQuizPartRenderable=(p:{id:string;name:string;system:SystemId;femaleOnly?:boolean;maleOnly?:boolean},qSys:Set<SystemId>,isFemale:boolean)=>{
    if(!qSys.has(p.system))return false;
    if(badQuizIdsRef.current.has(p.id))return false;
    if(/\.(g|j|[oe]\d*[lr]?)$/i.test(p.name))return false;
    if(isFemale&&(p.maleOnly||/\b(penis|penile|testis|testes|testicular|scrotum|scrotal|epididymis|ductus deferens|vas deferens|prostate|prostatic|seminal|bulbourethral|corpus cavernosum|corpus spongiosum|glans penis|prepuce|foreskin|spermatic|cremaster|ejaculatory|pudendal)\b/i.test(p.name)||/genital branch/i.test(p.name)))return false;
    if(!isFemale&&p.femaleOnly)return false;
    if(p.system==='muscular'&&/(palmar aponeurosis|fascia.*hand|hand.*fascia|palmar fascia|dorsal.*fascia.*hand|dorsal.*aponeurosis|fibrous sheath|synovial sheath|tendon sheath|digital sheath|orbital septum|superior tarsus|inferior tarsus|tarsal plate|palpebral.*ligament)/i.test(p.name))return false;
    if(p.system==='cardiac'&&/fourth ventricle|third ventricle|lateral ventricle|cerebral aqueduct|choroid plexus|tela choroidea|auricularis/i.test(p.name))return false;
    if(/\b(parathyroid|pineal|pituitary|hypophysis|carotid body|paraganglion|ganglion|lymph node|sesamoid|malleus|incus|stapes|lacrimal gland|sublingual gland)\b/i.test(p.name))return false;
    return true;
  };

  const pickQuizQuestion=(isRetry=false)=>{
    if(!atlas||atlas.concepts.length<4)return;
    if(!isRetry)quizRetryRef.current=0;
    const isFemale=modelVariant==='female';
    const qSys=new Set<SystemId>(['skeletal','muscular','cardiac','brain','respiratory','digestive','urinary','endocrine']);
    const partById=new Map(atlas.parts.map(p=>[p.id,p as {id:string;name:string;system:SystemId;femaleOnly?:boolean;maleOnly?:boolean}]));
    const validIds=new Set<string>();
    for(const p of partById.values()){
      if(isQuizPartRenderable(p,qSys,isFemale))validIds.add(p.id);
    }
    const pool=atlas.concepts.filter(c=>
      c.elements.length>0&&
      c.elements.some(id=>validIds.has(id))&&
      c.name.length>3&&c.name.length<38&&
      !/\.(g|j|[oe]\d*[lr]?)$/i.test(c.name)
    );
    if(pool.length<4)return;
    const picked:Concept[]=[];
    const pickedLabels=new Set<string>();
    let guard=0;
    while(picked.length<4&&guard<pool.length*4){
      guard++;
      const c=pool[Math.floor(Math.random()*pool.length)];
      const lbl=name(c.name).trim().toLowerCase();
      if(!picked.some(x=>x.id===c.id)&&!pickedLabels.has(lbl)){
        picked.push(c);
        pickedLabels.add(lbl);
      }
    }
    if(picked.length<4)return;
    const target=picked[Math.floor(Math.random()*picked.length)];
    const targetElements=target.elements.filter(id=>validIds.has(id));
    if(targetElements.length===0)return;
    const targetSys=('engine' in atlas)?[...new Set(targetElements.map(id=>partById.get(id)?.system).filter((s):s is SystemId=>!!s))]:[];
    const ensureSys:SystemId[]=targetSys.length?targetSys:['skeletal'];
    setQuizTarget(target);
    setQuizOptions(picked);
    setQuizAnswer(null);
    setActiveJoint(null);
    setJointsOpen(false);
    setFocusIds([]);
    setHiddenIds([]);
    setFadedIds([]);
    setFadeOthers(false);
    setHeartCut(false);
    setSliceTopPct(100);
    setSliceBottomPct(0);
    setSliceSagittalPct(0);
    setSystemLevels(prev=>{
      const next={...prev};
      for(const sid of ensureSys)next[sid]=3;
      return next;
    });
    setSystemOpacities(prev=>{
      const next={...prev};
      for(const sid of ensureSys)next[sid]=1;
      return next;
    });
    setQuizOpen(true);
    setScreen('viewer');
    setOpenPopover(null);
    setDetails(false);
    setState(s=>({...s,visible:ensureSys,selected:targetElements,isolate:true,explode:0,rotate:false,view:'front',reset:s.reset+1}));
  };

  const startQuizQuestion=()=>pickQuizQuestion(false);

  const handleQuizEmpty=(badIds:string[])=>{
    if(quizRetryRef.current>=12)return;
    quizRetryRef.current+=1;
    badIds.forEach(id=>badQuizIdsRef.current.add(id));
    pickQuizQuestion(true);
  };

  const togglePopover=(k:'orbit'|'slice'|'layers'|'cross-section'|'presets')=>setOpenPopover(cur=>cur===k?null:k);
  const resetAll=()=>{
    setSliceTopPct(100);setSliceBottomPct(0);setSliceSagittalPct(0);
    setSystemOpacities({});setHiddenIds([]);setFadedIds([]);setUndoStack([]);setSystemLevels({});setLayerSystem(null);
    setMeasureMode(false);setMeasureDistance(null);setMeasureClearSeq(s=>s+1);
    setOpenPopover(null);
    restoreFullBody();
  };

  // Preset functions
  const applyPreset=(preset:ViewPreset)=>{
    setSystemOpacities(preset.systemOpacities);
    setSliceTopPct(preset.sliceTopPct);
    setSliceBottomPct(preset.sliceBottomPct);
    setSliceSagittalPct(preset.sliceSagittalPct);
    setState(s=>({...s,view:preset.cameraView,reset:s.reset+1}));
    setOpenPopover(null);
    try{localStorage.setItem('atlas3d_opacities',JSON.stringify(preset.systemOpacities));}catch{}
  };

  const saveCurrentAsPreset=()=>{
    const name=prompt('Preset name:',`Custom ${userPresets.length+1}`);
    if(!name)return;
    const newPreset:ViewPreset={
      id:`preset_${Date.now()}`,
      name,
      icon:'muscular',
      builtin:false,
      systemOpacities:{...systemOpacities},
      sliceTopPct,sliceBottomPct,sliceSagittalPct,
      cameraView:state.view
    };
    setUserPresets(prev=>{
      const next=[...prev,newPreset];
      try{localStorage.setItem('atlas3d_presets',JSON.stringify(next));}catch{}
      return next;
    });
    setOpenPopover(null);
  };

  const renamePreset=(id:string)=>{
    const preset=userPresets.find(p=>p.id===id);
    if(!preset)return;
    const name=prompt('Rename preset:',preset.name);
    if(!name)return;
    setUserPresets(prev=>{const next=prev.map(p=>p.id===id?{...p,name}:p);try{localStorage.setItem('atlas3d_presets',JSON.stringify(next));}catch{}return next;});
  };

  const deletePreset=(id:string)=>{
    if(!confirm('Delete this preset?'))return;
    setUserPresets(prev=>{const next=prev.filter(p=>p.id!==id);try{localStorage.setItem('atlas3d_presets',JSON.stringify(next));}catch{}return next;});
  }

  const getLevelLabel=(sys:SystemId,level:number)=>{
    const map:Partial<Record<SystemId,string[]>>={
      muscular:['Deep','Intermediate','Superficial'],
      skeletal:['Axial Core','+ Appendicular','Full (+ Attachments)'],
      connective:['Joint Capsules / Deep Lig.','+ Tendons / Aponeuroses','Superficial Fascia'],
      arterial:['Great Vessels','+ Regional Branches','Distal Network'],
      venous:['Great Vessels','+ Regional Branches','Distal Network'],
      nervous:['CNS Core','+ Plexuses / Roots','Peripheral Branches'],
      respiratory:['Conducting Trunks','+ Bronchial Tree','Full Lungs / Pleura'],
      digestive:['Upper GI','+ Lower GI','+ Accessory Organs'],
      cardiac:['Chambers / Valves','+ Myocardium','Full Heart / Coronaries'],
      integumentary:['Ghost (0.25)','Semi-Opaque (0.60)','Opaque (1.0)'],
    };
    const labels=map[sys]||['Level 1','Level 2','Level 3'];
    return labels[level-1]||'Level 1';
  };

  const results=useMemo(()=>{
    if(!atlas)return[];
    const q=query.toLowerCase().trim();
    if(!q)return edition(atlas.sex??'female').suggestions
      .map(n=>atlas.concepts.find(c=>c.name.toLowerCase()===n))
      .filter((x):x is Concept=>!!x);
    const folded=fold(q);
    return atlas.concepts
      .filter(c=>c.name.toLowerCase().includes(q)||c.id.toLowerCase().includes(q)||fold(name(c.name)).includes(folded)||!!(c as {aliases?:string[]}).aliases?.some(a=>a.toLowerCase().includes(q)||fold(a).includes(folded)))
      .sort((a,b)=>a.name.length-b.name.length)
      .slice(0,60);
  },[atlas,query,language]);

  const isBookmarked=chosen?bookmarks.some(b=>b.id===chosen.id):false;
  const sexSymbol=modelVariant==='female'?'♀':'♂';

  return(
    <main className="atlas-shell">
      {/* Persistent 3D WebGL Engine */}
      <div className={`scene-layer ${screen==='home'?'scene-dim':''}`}>
        {atlas&&('engine' in atlas?(
          <ZAnatomyScene
            atlas={atlas}
            fade={fadeOthers}
            hiddenIds={hiddenIds} fadedIds={fadedIds} focusIds={focusIds} heartCut={heartCut}
            female={modelVariant==='female'}
            systemLevels={systemLevels}
            sliceTopPct={sliceTopPct}
            sliceBottomPct={sliceBottomPct}
            sliceSagittalPct={sliceSagittalPct}
            quizMode={quizOpen}
            onQuizEmpty={handleQuizEmpty}
            measureType={measureType}
            annotations={annotations}
            measureClearSeq={measureClearSeq}
            onMeasureChange={(cm)=>setMeasureDistance(cm)}
              systemOpacities={systemOpacities}
            jointConfig={activeJoint?(()=>{
              const mv=activeJoint.moves[activeMoveIdx]??activeJoint.moves[0];
              const matchSide=(n:string)=>{
                if(!activeJoint.side)return true;
                if(/\(left\)|\.el\b|\.ol\b|\bleft\b/i.test(n))return false;
                return /\(right\)|\.er\b|\.or\b|\bright\b/i.test(n);
              };
              const mIds=(atlas&&'engine' in atlas)?atlas.parts.filter(p=>(p.system==='skeletal'||p.system==='borrowed')&&matchSide(p.name)&&activeJoint.moving.some(k=>p.name.toLowerCase().includes(k))).map(p=>p.id):[];
              return {id:`${activeJoint.id}:${mv.id}`,axis:mv.axis,amp:mv.amp,pivot:activeJoint.pivot,movingIds:mIds,playing:jointPlaying};
            })():null}
            state={{...state,inspectorOpen:details&&selectedParts.length>0}}
            onSelect={choosePart}
            onProgress={setProgress}
            onError={setError}
          />
        ):(
          <AnatomyScene
            atlas={atlas}
            state={{...state,inspectorOpen:details&&selectedParts.length>0}}
            onSelect={choosePart}
            onProgress={setProgress}
            onError={setError}
          />
        ))}
      </div>

      {/* Loading Indicator */}
      {progress<100&&!error&&screen==='viewer'&&(
        <div className="atlas-loading">
          <Activity size={18} className="teal-text"/>
          <div>
            <strong>Loading {source.label} Atlas</strong>
            <span>{progress}% · Offline 3D Reference</span>
            <div className="loading-bar"><i style={{width:`${progress}%`}}/></div>
          </div>
        </div>
      )}
      {error&&(
        <div className="atlas-loading err">
          <p>{error}</p>
          <button className="teal-btn" onClick={()=>location.reload()}>Reload</button>
        </div>
      )}

      {/* HOME HUB SCREEN */}
      {screen==='home'&&(
        <section className="home-hub">
          <header className="hub-topbar">
            <div className="hub-top-left">
              <button className="icon-btn" aria-label="Search" onClick={()=>setSearchOpen(true)}><Search size={20}/></button>
              <button className="icon-btn about-update-btn-wrap" aria-label="About Anatomia" onClick={()=>setAboutOpen(true)}><HelpCircle size={20}/>{hasNativeUpdater&&updateInfo?.updateAvailable&&<span className="update-dot" aria-label="Update available"/>}</button>
            </div>
            <button className="avatar-badge" aria-label="About Anatomia" onClick={()=>setAboutOpen(true)}>
              <img src={`${import.meta.env.BASE_URL}anatomia-logo.png`} alt="Anatomia" width="42" height="42" className="avatar-logo-img"/>
            </button>
          </header>

          <h1 className="hub-title">Anatomia</h1>

          <div className="hub-scroll">
            <button className="hub-hero-card" onClick={()=>{setModelTab(modelVariant);setModelsOpen(true);}}>
              <div className="hub-hero-copy">
                <span className="hub-card-title">Models</span>
                <span className="hub-card-sub">Male, Female &amp; Detailed 3D</span>
              </div>
              <div className="hub-hero-art">
                <RegionIcon id="full"/>
              </div>
            </button>

            <div className="hub-grid">
              <button className="hub-card hub-card-tall" onClick={()=>{
                setScreen('viewer');
                setActiveRegion('organs');setFocusIds([]);setActiveJoint(null);setJointsOpen(false);setQuizOpen(false);setOpenPopover(null);setChosen(null);setHeartCut(false);setHiddenIds([]);setDetails(false);setState(s=>({...initial(modelVariant),visible:['brain','cardiac','respiratory','digestive','urinary'],view:'front',reset:s.reset+1}));
              }}>
                <div className="hub-brain-art"><Brain size={54} strokeWidth={1.3}/></div>
                <div className="hub-card-foot">
                  <span className="hub-card-title">Brain &amp;<br/>Organs</span>
                  <span className="unlocked-pill">3D</span>
                </div>
              </button>

              <div className="hub-col-stack">
                <button className="hub-card" onClick={restoreFullBody}>
                  <span className="hub-card-title">Atlas Explorer</span>
                  <Compass size={20} className="teal-text"/>
                </button>
                <button className="hub-card" onClick={()=>setBookmarksOpen(true)}>
                  <span className="hub-card-title">Bookmarks</span>
                  <span className="count-pill">{bookmarks.length}</span>
                </button>
              </div>

              <button className="hub-card" onClick={startQuizQuestion}>
                <span className="hub-card-title">Study Quiz</span>
                <Sparkles size={20} className="teal-text"/>
              </button>

              <button className="hub-card" onClick={()=>{setDetails(false);setQuizOpen(false);setJointsOpen(true);}}>
                <span className="hub-card-title">Joint Movements</span>
                <Activity size={20} className="teal-text"/>
              </button>
            </div>

            <button className="hub-showcase-card" onClick={()=>setShowcaseOpen(true)}>
              <div className="hub-showcase-left">
                <span className="hub-showcase-play"><Play size={16} fill="currentColor"/></span>
                <div style={{display:'flex',flexDirection:'column',gap:2}}>
                  <span className="hub-card-title" style={{fontSize:16}}>Showcase Video</span>
                  <span className="hub-card-sub">Offline 3D tour · Male, Female &amp; Organs</span>
                </div>
              </div>
              <span className="unlocked-pill">MP4</span>
            </button>
          </div>
        </section>
      )}

      {/* 3D VIEWER OVERLAYS */}
      {screen==='viewer'&&(
        <>
          <div className="viewer-topbar">
            <div style={{display:'flex',alignItems:'center',gap:8}}>
              <button className="glass-icon" aria-label="Back" title="Back" onClick={()=>{setDetails(false);setOpenPopover(null);setQuizOpen(false);if(activeJoint){setJointsOpen(true);}else if(prevRoute==='models'){setModelsOpen(true);}else{setScreen('home');}}}><ArrowLeft size={17}/></button>
              <button className="glass-icon" aria-label="Home" title="Home" onClick={()=>{setDetails(false);setOpenPopover(null);setQuizOpen(false);setPrevRoute('home');setScreen('home');}}><HomeIcon size={17}/></button>
            </div>
            <div className="viewer-top-right">{undoStack.length>0&&<button className="glass-pill" onClick={undo}>Undo</button>}{hiddenIds.length>0&&<button className="glass-pill teal-text" onClick={showHidden}>Show Hidden ({hiddenIds.length})</button>}
              <button className="glass-pill" onClick={()=>setSearchOpen(true)}><Search size={17}/><span>Search</span></button>
              <button className="glass-icon about-update-btn-wrap" onClick={()=>setAboutOpen(true)} aria-label="Info"><Info size={17}/>{hasNativeUpdater&&updateInfo?.updateAvailable&&<span className="update-dot" aria-label="Update available"/>}</button>
            </div>
          </div>

          {/* Compact right-side icon rail - replaces large tools drawer */}
          <div className="viewer-tools-rail">
            <button className="glass-icon" aria-label="Search" title="Search" onClick={()=>setSearchOpen(true)}><Search size={20} className="teal-text"/></button>
            <button className={`glass-icon ${treeOpen?'active':''}`} aria-label="Anatomy Tree" title="Anatomy Tree" onClick={()=>{setOpenPopover(null);setTreeOpen(o=>!o);}}><ListTree size={20} className="teal-text"/></button>
            {/* Orbit button - opens popover */}
            <button
              className={`glass-icon orbit-btn ${openPopover==='orbit'?'active':''}`}
              aria-label="Camera Angle"
              onClick={()=>togglePopover('orbit')}
            >
              <Orbit size={20} className="teal-text"/>
            </button>

            {/* Slice button - opens popover */}
            <button
              className={`glass-icon slice-btn ${openPopover==='slice'?'active':''}`}
              aria-label="Slice"
              onClick={()=>togglePopover('slice')}
            >
              <Slice size={20} className="teal-text"/>
            </button>

            {/* Layers button - opens popover */}
            <button
              className={`glass-icon layers-btn ${openPopover==='layers'?'active':''}`}
              aria-label="Layers"
              onClick={()=>togglePopover('layers')}
            >
              <Layers3 size={20} className="teal-text"/>
            </button>

            {/* Cross-Section button - opens popover */}
            <button
              className={`glass-icon crosssection-btn ${openPopover==='cross-section'?'active':''}`}
              aria-label="Cross-Section"
              onClick={()=>togglePopover('cross-section')}
            >
              <SquareSplitHorizontal size={20} className="teal-text"/>
            </button>


            {/* Reset button */}
            <button
              className="glass-icon reset-btn"
              aria-label="Reset All"
              onClick={resetAll}
            >
              <RotateCcw size={20} className="teal-text"/>
            </button>

            {/* Quiz button */}
            <button
              className="glass-icon quiz-btn"
              aria-label="Study Quiz"
              onClick={startQuizQuestion}
            >
              <Sparkles size={20} className="teal-text"/>
            </button>

            {/* Presets button - opens popover */}
            <button
              className={`glass-icon presets-btn ${openPopover==='presets'?'active':''}`}
              aria-label="View Presets"
              onClick={()=>togglePopover('presets')}
            >
              <Layers3 size={20} className="teal-text"/>
            </button>
          </div>

          {/* Active popover - only one open at a time */}
          {openPopover && (
            <div className="popover-backdrop" onClick={()=>setOpenPopover(null)}>
              <div className="popover-container" onClick={e=>e.stopPropagation()}>
                {openPopover === 'orbit' && (
                  <div className="popover orbit-popover">
                    <div className="popover-head">
                      <span>Camera Angle</span>
                      <button className="popover-close" onClick={()=>setOpenPopover(null)}>&times;</button>
                    </div>
                    <div className="popover-body">
                      <div className={`popover-option orbit-three-quarter ${state.view==='three-quarter'?'active':''}`} onClick={()=>{
                        setState(s=>({...s,view:'three-quarter',reset:s.reset+1,rotate:false}));
                        setOpenPopover(null);
                      }}>
                        ¾
                      </div>
                      <div className={`popover-option orbit-front ${state.view==='front'?'active':''}`} onClick={()=>{
                        setState(s=>({...s,view:'front',reset:s.reset+1,rotate:false}));
                        setOpenPopover(null);
                      }}>
                        Front
                      </div>
                      <div className={`popover-option orbit-side ${state.view==='side'?'active':''}`} onClick={()=>{
                        setState(s=>({...s,view:'side',reset:s.reset+1,rotate:false}));
                        setOpenPopover(null);
                      }}>
                        Side
                      </div>
                      <div className={`popover-option orbit-back ${state.view==='back'?'active':''}`} onClick={()=>{
                        setState(s=>({...s,view:'back',reset:s.reset+1,rotate:false}));
                        setOpenPopover(null);
                      }}>
                        Back
                      </div>
                    </div>
                  </div>
                )}

                {openPopover === 'slice' && (
                  <div className="popover slice-popover">
                    <div className="popover-head">
                      <span>Sagittal Slice</span>
                      <button className="popover-close" onClick={()=>setOpenPopover(null)}>&times;</button>
                    </div>
                    <div className="popover-body">
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={sliceSagittalPct}
                        className="popover-slider"
                        onChange={e=>setSliceSagittalPct(Number(e.target.value))}
                      />
                    </div>
                  </div>
                )}

                {openPopover === 'layers' && (
                  <div className="popover layers-popover">
                    <div className="popover-head">
                      <span>Explore Layers</span>
                      <button className="popover-close" onClick={()=>setOpenPopover(null)}>&times;</button>
                    </div>
                    <div className="popover-body">
                      <div className="layers-quick-actions">
                        <button
                          type="button"
                          className="glass-pill"
                          onClick={()=>{
                            setHiddenIds(prev=>{
                              const attachIds=atlas?.parts.filter(pt=>/\.(ol|or|el|er)$/i.test(pt.name)).map(pt=>pt.id)??[];
                              if(!attachIds.length)return prev;
                              const hasHidden=attachIds.some(id=>prev.includes(id));
                              return hasHidden?prev.filter(id=>!attachIds.includes(id)):[...new Set([...prev,...attachIds])];
                            });
                          }}
                        >Attachments</button>
                        <button
                          type="button"
                          className="glass-pill"
                          onClick={()=>{
                            setState(s=>({
                              ...s,
                              visible:[...new Set<SystemId>([...s.visible,'skeletal','arterial','venous'])],
                            }));
                            setSystemOpacities(prev=>{
                              const next:Partial<Record<SystemId,number>>={
                                ...prev,
                                skeletal:0.25,
                                arterial:1,
                                venous:1,
                                muscular:0,
                              };
                              const persisted:Partial<Record<SystemId,number>>={};
                              for(const [k,val] of Object.entries(next)){
                                if(typeof val==='number'&&val>0.02)persisted[k as SystemId]=val;
                              }
                              try{localStorage.setItem('atlas3d_opacities',JSON.stringify(persisted));}catch{}
                              return next;
                            });
                          }}
                        >Radiology</button>
                      </div>
                      <div className="popover-section">
                        <label>Layers</label>
                        <input
                          type="range"
                          min={0}
                          max={100}
                          value={Math.round(state.explode*100)}
                          className="popover-slider"
                          onChange={e=>{
                            const val=Number(e.target.value);
                            setState(s=>({...s,explode:val/100,view:val>80?'front':s.view,rotate:false}));
                          }}
                        />
                      </div>
                      <div className="popover-section">
                        <label>System Opacities</label>
                        <div className="opacity-grid-mini">
                          {(()=>{
                            const available=SYSTEMS.filter(sys=>!(atlas&&'systems' in atlas)||atlas.systems.some(s=>s.id===sys.id));
                            const active=available.filter(sys=>
                              state.visible.includes(sys.id)||
                              (sys.id==='integumentary'&&modelVariant==='female'&&state.visible.includes('muscular'))
                            );
                            if(active.length===0){
                              return <span className="opacity-sys-mini">No visible systems</span>;
                            }
                            return active.map(sys=>{
                              const val=systemOpacities[sys.id]??1;
                              return(
                                <div key={sys.id} className="opacity-row-mini">
                                  <span className="opacity-sys-mini">{sys.name}</span>
                                  <input
                                    type="range"
                                    min={0}
                                    max={1}
                                    step={0.05}
                                    value={val}
                                    className="teal-slider opacity-slider-mini"
                                    onChange={e=>{
                                      const v=Number(e.target.value);
                                      setSystemOpacities(o=>{
                                        const next={...o};
                                        if(v>=0.995){delete next[sys.id];}else{next[sys.id]=v;}
                                        // Never persist a 0/near-0 opacity: a stale 0 would hide
                                        // that system permanently across reloads instead of resetting it.
                                        const persisted:Partial<Record<SystemId,number>>={};
                                        for(const [k,pv] of Object.entries(next)){
                                          if(typeof pv==='number'&&pv>0.02)persisted[k as SystemId]=pv;
                                        }
                                        try{localStorage.setItem('atlas3d_opacities',JSON.stringify(persisted));}catch{}
                                        return next;
                                      });
                                    }}
                                  />
                                  <span className="opacity-val-mini">{Math.round(val*100)}%</span>
                                </div>
                              );
                            });
                          })()}
                          {Object.keys(systemOpacities).length>0&&<button className="opacity-reset-btn" onClick={()=>{setSystemOpacities({});try{localStorage.setItem('atlas3d_opacities','{}');}catch{}}}>Reset all</button>}
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {openPopover === 'cross-section' && (
                  <div className="popover crosssection-popover">
                    <div className="popover-head">
                      <span>Cross-Section</span>
                      <button className="popover-close" onClick={()=>setOpenPopover(null)}>&times;</button>
                    </div>
                    <div className="popover-body">
                      <div className="popover-section">
                        <label>Top &rarr; Bottom</label>
                        <input
                          type="range"
                          min={10}
                          max={100}
                          value={sliceTopPct}
                          className="popover-slider"
                          onChange={e=>setSliceTopPct(Number(e.target.value))}
                        />
                        <span className="teal-text">{sliceTopPct}%</span>
                      </div>
                      <div className="popover-section">
                        <label>Bottom &rarr; Top</label>
                        <input
                          type="range"
                          min={0}
                          max={90}
                          value={sliceBottomPct}
                          className="popover-slider"
                          onChange={e=>setSliceBottomPct(Number(e.target.value))}
                        />
                        <span className="teal-text">{sliceBottomPct}%</span>
                      </div>
                    </div>
                  </div>
                )}

                {openPopover === 'presets' && (
                  <div className="popover presets-popover" style={{minWidth:260,maxHeight:'80vh'}}>
                    <div className="popover-head">
                      <span>View Presets</span>
                      <button className="popover-close" onClick={()=>setOpenPopover(null)}>&times;</button>
                    </div>
                    <div className="popover-body">
                      <div className="popover-section">
                        <label>Built-in</label>
                        <div style={{display:'flex',flexDirection:'column',gap:6}}>
                          {builtinPresets.map(preset=>(
                            <button
                              key={preset.id}
                              className="preset-row"
                              onClick={()=>applyPreset(preset)}
                            >
                              <span className="preset-name">{preset.name}</span>
                              <span className="preset-badge">Built-in</span>
                            </button>
                          ))}
                        </div>
                      </div>
                      {userPresets.length>0&&(
                        <div className="popover-section">
                          <label>My Presets</label>
                          <div style={{display:'flex',flexDirection:'column',gap:6}}>
                            {userPresets.map(preset=>(
                              <div key={preset.id} className="preset-row" style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:8}}>
                                <button
                                  className="preset-name"
                                  onClick={()=>applyPreset(preset)}
                                >
                                  {preset.name}
                                </button>
                                <div style={{display:'flex',gap:4}}>
                                  <button className="icon-btn sm" onClick={()=>renamePreset(preset.id)}><Edit size={12}/></button>
                                  <button className="icon-btn sm" onClick={()=>deletePreset(preset.id)}><Trash2 size={12}/></button>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                      <div className="popover-section">
                        <button className="teal-btn" style={{width:'100%'}} onClick={()=>saveCurrentAsPreset()}>
                          <Plus size={14}/> Save Current View
                        </button>
                      </div>
                    </div>
                  </div>
                )}

              </div>
            </div>
          )}

          {!details&&!quizOpen&&(()=>{const cuts:SystemId[]=['respiratory','digestive','urinary','cardiac','brain','reproductive','endocrine'];const n=cuts.filter(c=>state.visible.includes(c)).length;return !state.visible.includes('skeletal')&&!state.visible.includes('muscular')&&!state.visible.includes('connective')&&(n===1||['heart','brain','lungs','kidney','liver','stomach','pancreas'].includes(activeRegion));})()&&(<div className='layer-stepper'><button className={`layer-step-btn ${heartCut?'active':''}`} aria-label='Cut Organ' title='Cut Organ' onClick={()=>setHeartCut(c=>!c)}><Scissors size={15}/></button></div>)}
          {!details&&layerSystem&&state.visible.includes(layerSystem)&&(
            <LayerCapsule system={layerSystem} level={levelOf(layerSystem)} x={capsuleX}
              onLevel={n=>setLevel(layerSystem,n)} hiddenCount={hiddenIds.length} onShowHidden={showHidden}/>
          )}

          {/* Bottom Scrollable System Bar (matching Complete Anatomy) */}
          <nav className="bottom-sysbar" aria-label="Anatomy Systems">
            <button className="models-dock-btn" onClick={()=>{setModelTab(modelVariant);setModelsOpen(true);}}>
              <span className="modelVariant-corner">{sexSymbol}</span>
              <svg viewBox="0 0 24 24" className="sys-svg"><circle cx="9" cy="6" r="2.2" fill="none" stroke="currentColor" strokeWidth="1.6"/><path d="M6 19v-6a2 2 0 012-2h2a2 2 0 012 2v6" fill="none" stroke="currentColor" strokeWidth="1.6"/><circle cx="16" cy="6.5" r="1.9" fill="none" stroke="currentColor" strokeWidth="1.5"/><path d="M14 19v-5.5a1.5 1.5 0 011.5-1.5h1a1.5 1.5 0 011.5 1.5V19" fill="none" stroke="currentColor" strokeWidth="1.5"/></svg>
              <span>Models</span>
            </button>
            <div className="sys-scroll">
              {DOCK_SYSTEMS.filter(d=>d.id==='integumentary'||d.id==='sensory'||counts[d.id]>0||(d.extra&&d.extra.some(e=>counts[e]>0))).map(item=>{
                const active=state.visible.includes(item.id);
                return(
                  <button
                    key={item.id}
                    className={`sys-item ${active?'active':''}`}
                    onClick={e=>{
                      const r=e.currentTarget.getBoundingClientRect();
                      setCapsuleX(r.left+r.width/2);
                      const layered=!!LEVEL_LABELS[item.id];
                      if(active&&layered&&layerSystem!==item.id){
                        setLayerSystem(item.id);
                        if(ORGAN_ONLY_SYSTEMS.has(item.id)){
                          setState(s=>s.visible.includes('skeletal')?{...s,visible:s.visible.filter(v=>v!=='skeletal')}:s);
                        }
                        return;
                      }
                      setLayerSystem(!active&&layered?item.id:null);
                      toggleDockSystem(item);
                    }}
                  >
                    <SystemGlyph id={item.id}/>
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
          </nav>

          {/* Structure Detail Bottom Sheet */}
          {details&&!activeJoint&&!jointsOpen&&!quizOpen&&chosen&&selectedParts.length>0&&(
            <div className="detail-card">
              <div className="detail-card-head">
                <div>
                  <div className="detail-sys-tag">
                    <span className="sys-dot" style={{background:system?.color??'#3CD2C2'}}/>
                    {system?systemName(system.id,language):'Anatomy'}
                  </div>
                  <div style={{display:'flex',alignItems:'center',gap:8}}><h3>{name(chosen.name)}</h3><button className='speak-btn' aria-label='Pronounce' onClick={()=>{const t=name(chosen.name);const a=(window as any).AndroidTTS;if(a?.speak){a.speak(t);}else{try{window.speechSynthesis.cancel();const u=new SpeechSynthesisUtterance(t);u.rate=0.9;window.speechSynthesis.speak(u);}catch{}}}}><Volume2 size={16}/></button></div>
                </div>
                <button className="icon-btn sm" onClick={()=>setDetails(false)}><X size={18}/></button>
              </div>
              <p className="detail-desc">
                {selected?explanation(chosen.name,selected.system,modelVariant,language):''}
              </p>
              {!described(chosen.name)&&<span className="detail-muted">System overview · {state.selected.length} piece(s)</span>}
              <div className="detail-btn-row">
                <button
                  className={`teal-btn ${state.isolate?'solid':''}`}
                  onClick={()=>setState(s=>({...s,isolate:!s.isolate,explode:0}))}
                >
                  <Focus size={15}/> {state.isolate?'Show All':'Isolate'}
                </button>
                <button
                  className={`teal-outline-btn ${isBookmarked?'saved':''}`}
                  onClick={()=>toggleBookmark(chosen)}
                >
                  <Bookmark size={15}/> {isBookmarked?'Saved':'Bookmark'}
                </button>
                <button
                  className="ghost-btn"
                  onClick={()=>{setState(s=>({...s,selected:[],isolate:false}));setDetails(false);}}
                >Clear</button>
                <button className={`ghost-btn ${fadeOthers?'teal-text':''}`} onClick={()=>setFadeOthers(f=>!f)}>{fadeOthers?'Unfade':'Fade'}</button>
                <button className="ghost-btn" onClick={()=>run({type:'hide',ids:state.selected,all:[]})}>Hide</button>
              </div>
              <div className="detail-pathways">
                <label>Pathways &amp; supply</label>
                <div className="detail-pathways-row">
                  <button className="chip-btn" onClick={()=>{}}>Arterial supply</button>
                  <button className="chip-btn" onClick={()=>{}}>Venous drainage</button>
                  <button className="chip-btn" onClick={()=>{}}>Nerve innervation</button>
                  <button className="chip-btn" onClick={()=>{}}>Lymphatic</button>
                </div>
              </div>
            </div>
          )}


          {/* Joint Movements Kinematic HUD */}
          {activeJoint&&!jointsOpen&&!quizOpen&&!details&&(
            <div className="quiz-card" style={{padding:'12px 14px'}}>
              <div className="quiz-head" style={{marginBottom:4}}>
                <span>{activeJoint.label.toUpperCase()} · {activeJoint.subtitle}</span>
                <div style={{display:'flex',gap:6}}>
                  <button className="icon-btn sm" aria-label="Joint List" onClick={()=>{setDetails(false);setJointsOpen(true);}}><Activity size={15}/></button>
                  <button className="icon-btn sm" aria-label="Close Joint" onClick={restoreFullBody}><X size={16}/></button>
                </div>
              </div>
              <p style={{fontSize:'12px',color:'#94A3B8',margin:'0 0 8px'}}>
                {(activeJoint.moves[activeMoveIdx]??activeJoint.moves[0]).desc}
              </p>
              <div style={{display:'flex',flexWrap:'wrap',gap:6,marginBottom:8}}>
                {activeJoint.moves.map((mv,idx)=>(
                  <button
                    key={mv.id}
                    className={`quiz-opt ${idx===activeMoveIdx?'teal-outline-btn saved':''}`}
                    style={{flex:'1 1 auto',padding:'8px 10px',fontSize:'12px',fontWeight:600,textAlign:'center'}}
                    onClick={()=>{setActiveMoveIdx(idx);setJointPlaying(true);}}
                  >{mv.label}</button>
                ))}
              </div>
              <div style={{display:'flex',gap:8}}>
                <button className="teal-btn" style={{flex:1}} onClick={()=>setJointPlaying(p=>!p)}>
                  {jointPlaying?<><Pause size={14}/> Pause Motion</>:<><Play size={14}/> Play Motion</>}
                </button>
                <button className="teal-outline-btn" onClick={()=>{setDetails(false);setJointsOpen(true);}}>All Joints</button>
              </div>
            </div>
          )}

          {/* Study Quiz Overlay */}
          {quizOpen&&quizTarget&&(
            <div className="quiz-card">
              <div className="quiz-head">
                <span>STUDY QUIZ · Score {quizScore.right}/{quizScore.total}</span>
                <button className="icon-btn sm" onClick={()=>{setQuizOpen(false);setState(s=>({...s,isolate:false,selected:[]}));}}><X size={16}/></button>
              </div>
              <p className="quiz-q">Identify the isolated 3D structure:</p>
              <div className="quiz-opts">
                {quizOptions.map(opt=>{
                  const picked=quizAnswer===opt.id;
                  const right=opt.id===quizTarget.id;
                  const cls=quizAnswer?(right?'correct':picked?'wrong':''):'';
                  return(
                    <button
                      key={opt.id}
                      disabled={!!quizAnswer}
                      className={`quiz-opt ${cls}`}
                      onClick={()=>{
                        setQuizAnswer(opt.id);
                        setQuizScore(sc=>({right:sc.right+(right?1:0),total:sc.total+1}));
                      }}
                    >{name(opt.name)}</button>
                  );
                })}
              </div>
              {quizAnswer&&(
                <button className="teal-btn full" onClick={startQuizQuestion}>Next Structure</button>
              )}
            </div>
          )}
        </>
      )}


      {/* MODELS PICKER MODAL */}
      {modelsOpen&&(
        <div className="modal-screen">
          <header className="modal-head">
            <span className="modal-spacer"/>
            <h2>Models</h2>
            <button className="icon-btn" onClick={()=>{setModelsOpen(false);setScreen('home');}} aria-label="Close"><X size={22}/></button>
          </header>

          <div className="model-tabs">
            {(['female','male','detailed'] as ModelTab[]).map(tab=>(
              <button
                key={tab}
                className={`model-tab ${modelTab===tab?'active':''}`}
                onClick={()=>setModelTab(tab)}
              >{tab.toUpperCase()}</button>
            ))}
          </div>

          <div className="models-scroll">
            {modelTab!=='detailed'?(
              <div className="models-grid">
                {REGION_CARDS.map(card=>{
                  const isActive=modelVariant===modelTab&&activeRegion===card.id;
                  return(
                    <button
                      key={card.id}
                      className={`model-card ${card.tall?'tall':''} ${isActive?'active':''}`}
                      onClick={()=>openRegion(modelTab,card)}
                    >
                      <div className="model-card-art"><RegionIcon id={card.id}/></div>
                      <span className="model-card-label">
                        {card.label} <em>{modelTab==='female'?'♀':'♂'}</em>
                      </span>
                    </button>
                  );
                })}
              </div>
            ):(
              <div className="models-grid">
                {DETAILED_CARDS.map(card=>(
                  <button
                    key={card.id}
                    className={`model-card ${activeRegion===card.id?'active':''}`}
                    onClick={()=>openDetailed(card)}
                  >
                    <div className="model-card-art"><RegionIcon id={card.id==='skull'?'head':card.id==='spine'?'back':'thorax'}/></div>
                    <span className="model-card-label">{card.label}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ANATOMY TREE */}
      {screen==='viewer'&&treeOpen&&atlas&&(
        <AnatomyTree
          systems={SYSTEMS.filter(x=>(counts[x.id]??0)>0).map(x=>({id:x.id,label:systemName(x.id,language)}))}
          parts={atlas.parts} visible={state.visible} hidden={hiddenIds} faded={fadedIds}
          opacities={systemOpacities} canUndo={undoStack.length>0}
          onClose={()=>setTreeOpen(false)} onUndo={undo} onShowHidden={showHidden} onClearFades={clearFades}
          onAction={treeAction}
          onSelect={p=>{
            const id=p.id;
            setHiddenIds(h=>h.filter(x=>x!==id));
            setState(s=>({...s,visible:s.visible.includes(p.system as SystemId)?s.visible:[...s.visible,p.system as SystemId]}));
            const part=atlas.parts.find(x=>x.id===id);
            if(part){setChosen({id:part.conceptId,name:part.name,elements:[id]});setActiveJoint(null);setJointsOpen(false);setQuizOpen(false);setState(s=>({...s,selected:[id],isolate:false,rotate:false}));setDetails(true);setTreeOpen(false);pushRecent({id:part.conceptId,name:part.name});}
          }}
        />
      )}

      {/* SEARCH OVERLAY */}
      {searchOpen&&(
        <SearchOverlay
          query={query} setQuery={setQuery} sex={modelVariant}
          onSex={v=>{setModelTab(v);setModelVariant(v);}} onClose={()=>setSearchOpen(false)}
          hits={results.map(c=>({
            key:c.id,title:name(c.name),
            subtitle:`${c.id.replace(/_/g,' ')} · ${c.elements.length} pcs`,
            open:()=>{
              const systems=(atlas?.parts??[]).filter(x=>c.elements.includes(x.id)).map(x=>x.system);
              setHiddenIds(h=>h.filter(id=>!c.elements.includes(id)));
              setFocusIds([]);choose(c);
              setState(s=>({...s,visible:[...new Set([...s.visible,...systems])],selected:c.elements,isolate:true,explode:0,view:'front',reset:s.reset+1}));
            }
          }))}
          screens={[
            {key:'s-models',title:'Models',subtitle:'Screen',open:()=>{setSearchOpen(false);setModelsOpen(true);}},
            {key:'s-joints',title:'Joint Movements',subtitle:'Screen',open:()=>{setSearchOpen(false);setDetails(false);setQuizOpen(false);setScreen('viewer');setJointsOpen(true);}},
            {key:'s-bookmarks',title:'Bookmarks',subtitle:'Screen',open:()=>{setSearchOpen(false);setBookmarksOpen(true);}},
            {key:'s-quiz',title:'Quiz',subtitle:'Screen',open:()=>{setSearchOpen(false);setScreen('viewer');startQuizQuestion();}},
            {key:'s-about',title:'About',subtitle:'Screen',open:()=>{setSearchOpen(false);setAboutOpen(true);}},
          ]}
          videos={[
            {key:'v-showcase',title:'Anatomia 3D Showcase',subtitle:'Offline video · Male, Female, Layers & Cutaways',open:()=>{setSearchOpen(false);setShowcaseOpen(true);}},
          ]}
        />
      )}

      {/* BOOKMARKS MODAL */}
      {bookmarksOpen&&(
        <div className="modal-screen">
          <header className="modal-head">
            <h2>Bookmarks</h2>
            <button className="icon-btn" onClick={()=>setBookmarksOpen(false)}><X size={22}/></button>
          </header>
          <div className="search-wrap">
            {bookmarks.length===0&&<p className="empty-note">No bookmarked structures yet. Tap any structure in the 3D viewer and press Bookmark.</p>}
            {bookmarks.map(b=>{
              const bSex=b.modelView??modelVariant;
              return(
              <button
                key={`${bSex}-${b.id}`}
                className="search-row"
                onClick={()=>{
                  setBookmarksOpen(false);
                  setScreen('viewer');
                  const act:PendingAction={conceptId:b.id,keywords:[b.name],isolate:true,view:'front'};
                  if(bSex!==modelVariant){setModelVariant(bSex);setPendingAction(act);}
                  else if(atlas){
                    setFocusIds([]);setActiveJoint(null);setJointsOpen(false);setQuizOpen(false);setHeartCut(false);setHiddenIds([]);setFadeOthers(false);
                    const found=atlas.concepts.find(c=>c.id===b.id)??atlas.concepts.find(c=>c.name.toLowerCase()===b.name.toLowerCase());
                    if(found){
                      const tSys=[...new Set(atlas.parts.filter(pt=>found.elements.includes(pt.id)).map(pt=>pt.system))];
                      setChosen(found);setDetails(true);setSearchOpen(false);pushRecent(found);
                      setState(s=>({...s,visible:tSys.length?tSys:['skeletal'],selected:found.elements,isolate:true,explode:0,rotate:false,view:'front',reset:s.reset+1}));
                    }else applyAction(atlas,act);
                  }
                }}
              >
                <span>{b.name}</span>
                <small>{bSex==='female'?'♀':'♂'}</small>
              </button>
              );
            })}
          </div>
        </div>
      )}

      {/* ABOUT / HELP MODAL */}
      
      {/* Joint Movements Picker Modal (Detailed Grid Style) */}
      {jointsOpen&&(
        <div className="modal-screen">
          <header className="modal-head">
            <span className="modal-spacer"/>
            <h2>Joint Movements</h2>
            <button className="icon-btn" onClick={()=>{setJointsOpen(false);setActiveJoint(null);setFocusIds([]);setScreen('home');}} aria-label="Close"><X size={22}/></button>
          </header>
          <div className="models-scroll">
            <div className="models-grid">
              {JOINT_PRESETS.map(jp=>(
                <button
                  key={jp.id}
                  className={`model-card ${activeJoint?.id===jp.id?'active':''}`}
                  onClick={()=>openJointPreset(jp,0)}
                >
                  <div className="model-card-art"><JointIcon id={jp.id}/></div>
                  <span className="model-card-label">{jp.label}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {showcaseOpen&&(
        <div className="showcase-modal" role="dialog" aria-label="Anatomia Showcase">
          <button className="showcase-close" aria-label="Close" onClick={()=>setShowcaseOpen(false)}><X size={20}/></button>
          <div className="showcase-wrap">
            <div className="showcase-video-box">
              <video
                className="showcase-video"
                controls
                playsInline
                preload="metadata"
                poster={`${import.meta.env.BASE_URL}videos/anatomia-showcase-poster.jpg?v=151b`}
                src={`${import.meta.env.BASE_URL}videos/anatomia-showcase.mp4`}
              />
            </div>
            <p className="showcase-caption">Offline 3D tour · Male, Female, Cardiac Cutaway &amp; Joint Movements</p>
          </div>
        </div>
      )}

      {aboutOpen&&(
        <div className="modal-screen">
          <header className="modal-head">
            <h2>About Anatomia</h2>
            <button className="icon-btn" onClick={()=>setAboutOpen(false)}><X size={22}/></button>
          </header>
          <div className="about-wrap">
            <div className="about-hero">
              <div className="about-logo">
                <img src={`${import.meta.env.BASE_URL}anatomia-logo.png`} alt="Anatomia" width="44" height="44" style={{borderRadius:10,objectFit:"cover",display:"block"}}/>
              </div>
              <div>
                <h3 style={{margin:0,fontSize:'20px',fontWeight:700,color:'#F8FAFC'}}>Anatomia</h3>
                <div style={{fontSize:'12px',color:'#94A3B8',marginTop:2}}>Clinical 3D Human Anatomy</div>
                <span className="about-ver-pill">APK {formatVer(installedVersion)} · Offline</span>
              </div>
            </div>
            {hasNativeUpdater&&updateInfo?.updateAvailable&&(
              <div className="about-card about-update-card">
                <div className="about-update-head">
                  <strong>Update Available</strong>
                  {!!updateInfo.apkSize&&<span className="about-update-size">{formatMb(updateInfo.apkSize)}</span>}
                </div>
                <div className="about-update-vers">
                  <span>{formatVer(installedVersion)}</span>
                  <span style={{color:'#64748B'}}>→</span>
                  <span className="new-ver">{formatVer(updateInfo.latestVersion)}</span>
                </div>
                {updateInfo.releaseNotes&&(
                  <p className="about-update-notes">
                    {updateInfo.releaseNotes.length>320?`${updateInfo.releaseNotes.slice(0,320)}…`:updateInfo.releaseNotes}
                  </p>
                )}
                {updateProgress.status==='downloading'&&(
                  <div className="about-progress-wrap">
                    <div className="about-progress-meta">
                      <span>Downloading update… {updateProgress.percent}%</span>
                      <span>
                        {formatMb(updateProgress.downloadedBytes)}
                        {updateProgress.totalBytes>0?` / ${formatMb(updateProgress.totalBytes)}`:''}
                      </span>
                    </div>
                    <div className="about-progress-track">
                      <div className="about-progress-fill" style={{width:`${updateProgress.percent}%`}}/>
                    </div>
                  </div>
                )}
                {updateProgress.status==='permission_needed'&&(
                  <p className="about-update-status">Allow &ldquo;Install unknown apps&rdquo; for Anatomia in Settings, then tap Install Update.</p>
                )}
                {updateProgress.status==='error'&&updateProgress.message&&(
                  <p className="about-update-error">{updateProgress.message}</p>
                )}
                {updateProgress.status==='downloading'?(
                  <button type="button" className="about-update-btn" disabled>Downloading {updateProgress.percent}%…</button>
                ):updateProgress.status==='permission_needed'?(
                  <button type="button" className="about-update-btn amber" onClick={handleInstallPending}>Allow Installs / Install Update</button>
                ):updateProgress.status==='ready'?(
                  <button type="button" className="about-update-btn" onClick={handleInstallPending}>Install Update</button>
                ):(
                  <button type="button" className="about-update-btn" onClick={handleDownloadAndInstall}>
                    {updateProgress.status==='error'?'Retry Download':'Download & Install'}
                  </button>
                )}
              </div>
            )}
            <div className="about-stats-grid">
              <div className="about-stat"><strong>2,913+</strong><span>3D Structures</span></div>
              <div className="about-stat"><strong>14 Systems</strong><span>Male &amp; Female</span></div>
              <div className="about-stat"><strong>8 Joints</strong><span>3D Kinematics</span></div>
              <div className="about-stat"><strong>100% Offline</strong><span>On-Device 2K PBR</span></div>
            </div>
            <div className="about-card">
              <strong>What&apos;s New in v1.5.1</strong>
              <p>Per-system L1/L2/L3 layer filtering, organ-only explore mode, smooth 2K PBR materials, skin-free Female anatomy with internal HRA mammary glands and 38 reproductive meshes, centered Study Quiz framing with natural isolated textures, mutually exclusive Joint Movements and Info Sheets, stacked Explore Layers actions, streamlined rail (Tours &amp; Auto-Rotate removed), GPU-accelerated UI motion, 120 Hz camera damping, full-body zoom-reset fixes, and an offline Showcase Video player.</p>
            </div>
            <div className="about-card">
              <strong>Developer &amp; Architecture</strong>
              <p>Designed and engineered by <span className="teal-text" style={{fontWeight:600}}>Rohan Dey</span> using Three.js, React, Z-Anatomy, and native Android WebView + TextToSpeech.</p>
            </div>
            <div className="about-card">
              {hasNativeUpdater?(
                <>
                  <div className="about-uptodate-row">
                    <strong style={{margin:0}}>App Updates</strong>
                    {updateInfo&&!updateInfo.updateAvailable&&<span className="about-uptodate-pill">Up to date</span>}
                  </div>
                  <p className="muted" style={{marginTop:6}}>
                    {updateInfo?.updateAvailable
                      ?`New release ${formatVer(updateInfo.latestVersion)} is ready above.`
                      :`Installed version ${formatVer(installedVersion)}. Updates download directly from GitHub Releases.`}
                  </p>
                  {updateCheckError&&<p className="about-update-error">{updateCheckError}</p>}
                  <button type="button" className="about-update-btn secondary" disabled={updateChecking} onClick={manualCheckForUpdate}>
                    {updateChecking?'Checking…':'Check for updates'}
                  </button>
                </>
              ):(
                <>
                  <strong>Direct APK Updates</strong>
                  <p className="muted">Download the latest builds and release notes directly from the official repository.</p>
                  <a className="about-update-btn" href="https://github.com/Rynozz/Anatomia/releases" target="_blank" rel="noopener noreferrer">Check for Updates ↗</a>
                </>
              )}
            </div>
            <div className="about-card">
              <strong>Touch Controls</strong>
              <p className="muted">1-finger drag to rotate · Pinch to zoom · 2-finger drag to pan · Tap any structure to inspect, pronounce, isolate, fade, or hide.</p>
            </div>
            <div className="about-card">
              <strong>Open-Source Attribution</strong>
              <p className="muted">Anatomy geometry derived from Z-Anatomy (CC BY-SA 4.0) &amp; BodyParts3D (DBCLS, CC BY-SA 2.1 JP / CC BY 4.0).</p>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
