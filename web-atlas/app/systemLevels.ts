// Per-system depth layers. A part shows when partLevel(...) <= the chosen level.
export const LEVEL_LABELS: Record<string, readonly [string, string, string]> = {
  muscular: ['Deep', 'Intermediate', 'Superficial'],
  skeletal: ['Axial Core', '+ Appendicular', 'Full (+ Attachments)'],
  connective: ['Joint Capsules / Deep Lig.', '+ Tendons / Aponeuroses', 'Superficial Fascia'],
  arterial: ['Great Vessels', '+ Regional Branches', 'Distal Network'],
  venous: ['Great Vessels', '+ Regional Branches', 'Distal Network'],
  nervous: ['CNS Core', '+ Plexuses / Roots', 'Peripheral Branches'],
  respiratory: ['Conducting Trunks', '+ Bronchial Tree', 'Full Lungs / Pleura'],
  digestive: ['Upper GI', '+ Lower GI', '+ Accessory Organs'],
  cardiac: ['Chambers / Valves', '+ Myocardium', 'Full Heart / Coronaries'],
  integumentary: ['Ghost (0.25)', 'Semi-Opaque (0.60)', 'Opaque (1.0)'],
};
export const MAX_LEVEL = 3;
export const SKIN_OPACITY = [0.25, 0.6, 1] as const;

// same rule zscene.tsx already uses for muscle depth
const MUSCLE_3 = /(trapezius|latissimus|pectoralis major|rectus abdominis|external oblique|deltoid|biceps|triceps|gluteus maximus|rectus femoris|sartorius|gastrocnemius|sternocleidomastoid|frontalis|platysma|epicranius)/i;
const MUSCLE_2 = /(serratus|rhomboid|internal oblique|brachialis|vastus|soleus|gluteus medius|teres|hamstring|semitendinosus|semimembranosus|biceps femoris|tibialis|fibularis|extensor|flexor)/i;

const APPENDICULAR = /\b(clavicle|scapula|humerus|radius|ulna|femur|tibia|fibula|patella|hip bone|talus|calcaneus|navicular|cuboid|cuneiform|metacarpal|metatarsal|phalanx|phalanges|scaphoid|lunate|triquetrum|pisiform|trapezium|trapezoid|capitate|hamate)\b/i;
const SKEL_ATTACH = /\b(cartilage|tooth|molar|incisor|canine|premolar|sesamoid|sinus|suture)\b/i;

const GREAT_VESSEL = /\baorta\b|aortic arch|brachiocephalic (trunk|vein)|vena cava|pulmonary (trunk|artery|vein)$|(left|right) pulmonary|common carotid|internal jugular|^(left |right )?subclavian (artery|vein)|common iliac|coeliac trunk/i;
const DISTAL_VESSEL = /digital|metacarpal|metatarsal|palmar|plantar|perforating|network|arch of (hand|foot)|branch|segmental|intrarenal|nasal|labial|auricular|terminal|carpal|tarsal|malleolar|calcaneal|princeps|proper/i;

const PLEXUS = /plexus|\broots?\b|\brami\b|ramus|trunk|division|cord of|ansa|sympathetic|ganglion|\((I|II|III|IV|V|VI|VII|VIII|IX|X|XI|XII)\)/i;
const CNS = /spinal cord|spinal dura|cauda equina|medulla|\bpons\b|midbrain|cerebell|cerebr|falx|tentorium|thalam|\btract\b|fascicul|funicul|nucleus|column|grey|gray matter|white matter|substantia|commissure|decussation|lemniscus|peduncle|colliculus|ventricle|central canal|horn/i;
const SENSE_ORGAN = /eyeball|cochlea|lacrimal|semicircular|vestibule|cornea|retina|sclera|\blens\b|iris/i;

export function partLevel(system: string, rawName: string): 1 | 2 | 3 {
  const n = rawName.replace(/ \((Left|Right)\)$/, '').replace(/[()]/g, '');
  switch (system) {
    case 'muscular':
      return MUSCLE_3.test(rawName) ? 3 : MUSCLE_2.test(rawName) ? 2 : 1;
    case 'skeletal':
      if (SKEL_ATTACH.test(n)) return 3;
      return APPENDICULAR.test(n) && !/rib|vertebra/i.test(n) ? 2 : 1;
    case 'connective':
      // origin/insertion patches, fascial sheets, and intermuscular septa come last
      if (/\.(ol|or|el|er)\b/i.test(rawName) || /fascia|intermuscular septum/i.test(n)) return 3;
      return /membrane|tendon|aponeuros|retinacul|sheath|tract/i.test(n) ? 2 : 1;
    case 'arterial':
    case 'venous':
      if (DISTAL_VESSEL.test(rawName)) return 3;
      return GREAT_VESSEL.test(n) ? 1 : 2;
    case 'nervous':
      if (SENSE_ORGAN.test(n)) return 3;
      if (CNS.test(n) && !/plexus|root|ganglion/i.test(n)) return 1;
      if (/plexus|\broots?\b|ganglion/i.test(n)) return 2;
      if (/nerve|branch/i.test(n)) return PLEXUS.test(rawName) ? 2 : 3;
      return PLEXUS.test(rawName) ? 2 : 3;
    case 'respiratory':
      if (/lobe of|pleura/i.test(n)) return 3;
      return /segmental bronchus|lobar bronchus|intermediate bronchus/i.test(n) ? 2 : 1;
    case 'digestive':
      if (/liver|gallbladder|pancrea|bile|parotid|submandibular|sublingual|salivary|omentum|mesocolon|meso-appendix/i.test(n)) return 3;
      return /jejunum|ileum|colon|c(a|ae)ecum|appendix|rectum|anal|taenia/i.test(n) ? 2 : 1;
    case 'cardiac':
      if (/coronary artery|coronary vein|coronary sinus|pericard|epicard|auricle/i.test(n)) return 3;
      return /papillary|myocard|septum|left ventricle|right ventricle/i.test(n) ? 2 : 1;
    default:
      return 1;
  }
}

export function levelAllows(system: string, name: string, level: number | undefined, selected = false) {
  if (selected || system === 'integumentary') return true; // skin changes opacity, not visibility
  return partLevel(system, name) <= (level ?? MAX_LEVEL);
}
