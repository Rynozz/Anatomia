// Anatomy Tree actions and search, as pure functions so page.tsx only holds state.
export interface Part { id: string; name: string; conceptId: string; system: string }
export interface ViewState {
  hiddenIds: string[];
  fadedIds: string[]; // single structures; draw with depthWrite=false
  systemOpacities: Record<string, number>;
}
export interface History { now: ViewState; past: ViewState[] }

export type Action =
  | { type: 'toggleEye' | 'hide' | 'hideOthers' | 'showHidden'; ids: string[]; all: string[] }
  | { type: 'fade'; ids: string[]; system?: string }
  | { type: 'fadeOthers'; ids: string[]; system: string; visibleSystems: string[]; all: string[] }
  | { type: 'undo' };

export const emptyHistory = (): History => ({ now: { hiddenIds: [], fadedIds: [], systemOpacities: {} }, past: [] });

export function reduce(h: History, a: Action): History {
  if (a.type === 'undo') {
    const prev = h.past[h.past.length - 1];
    return prev ? { now: prev, past: h.past.slice(0, -1) } : h;
  }
  const s = h.now;
  const hidden = new Set(s.hiddenIds);
  const faded = new Set(s.fadedIds);
  const opacities = { ...s.systemOpacities };
  const target = new Set(a.ids);
  switch (a.type) {
    case 'toggleEye': {
      const allHidden = a.ids.every(id => hidden.has(id));
      a.ids.forEach(id => (allHidden ? hidden.delete(id) : hidden.add(id)));
      break;
    }
    case 'hide': a.ids.forEach(id => hidden.add(id)); break;
    case 'hideOthers':
      a.all.forEach(id => (target.has(id) ? hidden.delete(id) : hidden.add(id)));
      break;
    case 'showHidden': hidden.clear(); break;
    case 'fade':
      if (a.system) opacities[a.system] = 0.22;
      else a.ids.forEach(id => faded.add(id));
      break;
    case 'fadeOthers':
      a.visibleSystems.forEach(sys => (opacities[sys] = sys === a.system ? 1 : 0.18));
      a.ids.forEach(id => faded.delete(id));
      // a single structure as target also fades its neighbours in the same system
      a.all.forEach(id => { if (!target.has(id)) faded.add(id); });
      break;
  }
  return { now: { hiddenIds: [...hidden], fadedIds: [...faded], systemOpacities: opacities }, past: [...h.past, s].slice(-50) };
}

export function searchParts(parts: Part[], query: string, limit = 60) {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  return parts
    .map(p => ({ p, at: p.name.toLowerCase().indexOf(q) }))
    .filter(x => x.at >= 0)
    .sort((x, y) => x.at - y.at || x.p.name.length - y.p.name.length)
    .slice(0, limit)
    .map(({ p }) => ({ id: p.id, title: p.name, subtitle: p.conceptId.replace(/_/g, ' '), system: p.system }));
}
