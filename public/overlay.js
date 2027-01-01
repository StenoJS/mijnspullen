// Zonder verbinding gemaakte wijzigingen over de bewaarde gegevens heen leggen. Alleen rekenwerk: geen DOM, geen netwerk,
// zodat de tests het los kunnen draaien. De wachtrij zelf en het versturen staan in offline.js.
//
// Een wijziging (op) is één van: create {id, body}, edit {id, base, set}, adjust {id, delta}, delete {id, version},
// photo {id, main, thumb}. `snap` is het item zoals het eruitzag vlak voor de wijziging. Nieuwe items hebben tot ze
// verstuurd zijn een negatief nummer als id.

const round = (n) => Math.round(n * 1000) / 1000;
const key = (s) => String(s || '').trim().toLowerCase();
const NUMS = ['quantity', 'min_quantity', 'price', 'parent_id'];
const BOOLS = ['favourite', 'is_container', 'on_list'];

// Eén schrijfwijze per veld, zodat "3", 3 en " 3 " hetzelfde zijn, en leeg altijd null.
export function norm(field, v) {
  if (field === 'tag_ids') return [...new Set(v || [])].sort((a, b) => a - b);
  if (BOOLS.includes(field)) return !!v;
  if (v == null || String(v).trim() === '') return null;
  return NUMS.includes(field) ? Number(String(v).replace(',', '.')) : String(v).trim();
}
// Welke velden zijn er echt veranderd? base = zoals het was, set = zoals het wordt.
export function diff(thing, body) {
  const base = {}, set = {};
  for (const [f, v] of Object.entries(body)) {
    if (f === 'version') continue;
    const a = norm(f, thing[f]), b = norm(f, v);
    if (JSON.stringify(a) === JSON.stringify(b)) continue;
    base[f] = a; set[f] = b;
  }
  return Object.keys(set).length ? { base, set } : null;
}

const fields = (set) => {
  const out = { ...set };
  for (const f of ['description', 'notes']) if (f in out) out[f] = out[f] ?? '';
  return out;
};
function fresh(op) {
  const at = new Date(op.at).toISOString();
  return {
    parent_id: null, quantity: 1, min_quantity: null, barcode: null, nfc_id: null, price: null, expires_on: null, favourite: false,
    condition: null, lent_to: null, lent_due: null, on_list: 0, description: '', notes: '', is_container: false, tag_ids: [],
    ...fields(Object.fromEntries(Object.entries(op.body).map(([f, v]) => [f, norm(f, v)]).filter(([f, v]) => v != null || f !== 'quantity'))),
    id: op.id, version: 1, created_at: at, updated_at: at, lent_at: null, image_ids: [], images: [], cover_image_id: null, child_count: 0, item_total: 0, has_items: false, elsewhere: [], path: [],
  };
}
// Eén item met alle wachtende wijzigingen erop; null = verwijderd.
export function patch(thing, ops) {
  let t = thing;
  for (const op of ops) {
    if (op.kind === 'create') t = fresh(op);
    else if (!t) continue;
    else if (op.kind === 'delete') t = null;
    else if (op.kind === 'adjust') t = { ...t, quantity: round(Math.max(0, t.quantity + op.delta)) };
    else if (op.kind === 'edit') t = { ...t, ...fields(op.set) };
  }
  return t && ops.length ? { ...t, waiting: true } : t;
}

// Alle plekken met de wachtende wijzigingen erin: id → {id, parent_id, name, is_container}.
function places(nodes, groups) {
  const map = new Map((nodes || []).map((n) => [n.id, n]));
  for (const [id, ops] of groups) {
    const t = patch(map.get(id) || ops[0].snap || null, ops);
    if (t) map.set(id, { id, parent_id: t.parent_id ?? null, name: t.name, is_container: !!t.is_container }); else map.delete(id);
  }
  return map;
}
function above(map, parentId) {
  const out = [], seen = new Set();
  for (let p = map.get(parentId); p && !seen.has(p.id); p = map.get(p.parent_id)) { seen.add(p.id); out.unshift({ id: p.id, name: p.name }); }
  return out;
}

const order = (a, b) => (b.is_container - a.is_container) || a.name.localeCompare(b.name, 'nl', { sensitivity: 'base' });

// Het antwoord van de server (of de bewaarde versie) voor `url`, met de wachtende wijzigingen erin verwerkt.
// photoUrl(op) geeft een adres voor een foto die nog verstuurd moet worden.
export function overlay(url, data, ops, nodes, photoUrl = () => null) {
  if (!ops.length || !data) return data;
  const u = new URL(url, 'http://x');
  const groups = new Map();
  for (const op of ops) { if (!groups.has(op.id)) groups.set(op.id, []); groups.get(op.id).push(op); }
  const one = /^\/api\/things\/(-?\d+)$/.exec(u.pathname);
  const list = u.pathname === '/api/things' && data.things;
  if (!one && !list && u.pathname !== '/api/tree') return data;
  const map = places(u.pathname === '/api/tree' ? data.nodes : nodes, groups);

  // Aantallen en "zit er iets in" van de containers waar iets bij of uit ging.
  const extra = new Map(), filled = new Set();
  for (const [, g] of groups) {
    const before = g[0].kind === 'create' ? null : g[0].snap, after = patch(before, g);
    const count = (t, sign) => {
      if (!t || t.parent_id == null) return;
      const e = extra.get(t.parent_id) || { c: 0, q: 0 };
      e.c += sign; e.q += sign * (t.is_container ? 1 : t.quantity);
      extra.set(t.parent_id, e);
    };
    count(before, -1); count(after, 1);
    if (after && (!after.is_container || after.has_items)) above(map, after.parent_id).forEach((p) => filled.add(p.id));
  }
  const finish = (t) => {
    if (!t) return t;
    const e = extra.get(t.id);
    const known = map.has(t.id);
    const out = { ...t };
    if (e) { out.child_count = Math.max(0, t.child_count + e.c); out.item_total = Math.max(0, round(t.item_total + e.q)); }
    if (t.is_container && filled.has(t.id)) out.has_items = true;
    if (known && t.parent_id != null && map.has(t.parent_id)) out.path = above(map, t.parent_id);
    else if (t.parent_id == null) out.path = [];
    return out;
  };

  if (one) {
    const id = Number(one[1]);
    const t = finish(patch(data.thing, groups.get(id) || []));
    if (!t) return { thing: null };
    const photos = ops.filter((o) => o.kind === 'photo' && o.id === id);
    if (photos.length) t.images = [...(t.images || []), ...photos.map((o) => ({ id: `wacht-${o.op_id}`, local: photoUrl(o) }))];
    return { ...data, thing: t };
  }
  if (!list) return { ...data, nodes: [...map.values()].sort((a, b) => a.name.localeCompare(b.name, 'nl', { sensitivity: 'base' })) };

  const parent = u.searchParams.get('parent');
  const here = (t) => !parent || (parent === 'root' ? t.parent_id == null : t.parent_id === Number(parent));
  let things = data.things.map((t) => finish(patch(t, groups.get(t.id) || []))).filter((t) => t && here(t));
  if (parent) {
    // Nieuw hier, of hierheen verplaatst.
    const have = new Set(things.map((t) => t.id));
    const added = [...groups].filter(([id, g]) => !have.has(id) && g.some((o) => o.kind === 'create' || (o.set && 'parent_id' in o.set))).map(([, g]) => finish(patch(g[0].snap || null, g))).filter((t) => t && here(t));
    if (added.length) things = [...things, ...added].sort(order);
  }
  return { ...data, things, total: data.total + things.length - data.things.length };
}

// Een scherm dat je nog niet eerder opende, afleiden uit de bewaarde lijst van alles. null = kan niet.
export function derive(url, all) {
  const u = new URL(url, 'http://x');
  const one = /^\/api\/things\/(\d+)$/.exec(u.pathname);
  if (one) {
    const t = all.find((x) => x.id === Number(one[1]));
    if (!t) return null;
    return { thing: { ...t, images: t.image_ids.map((id) => ({ id })), created_by_name: null, updated_by_name: null,
      elsewhere: t.is_container ? [] : all.filter((x) => x.id !== t.id && !x.is_container && key(x.name) === key(t.name)).map((x) => ({ id: x.id, quantity: x.quantity, path: x.path })) } };
  }
  if (u.pathname === '/api/tree') return { nodes: all.map(({ id, parent_id, name, is_container }) => ({ id, parent_id, name, is_container })).sort((a, b) => a.name.localeCompare(b.name, 'nl', { sensitivity: 'base' })) };
  if (u.pathname !== '/api/things') return null;
  const q = Object.fromEntries(u.searchParams), names = Object.keys(q);
  let things = null;
  if (names.length === 1 && q.parent) things = all.filter((t) => (q.parent === 'root' ? t.parent_id == null : t.parent_id === Number(q.parent)));
  else if (q.favourite === '1' && names.every((n) => n === 'favourite' || n === 'scope')) things = all.filter((t) => t.favourite && (!q.scope || t.path.some((p) => p.id === Number(q.scope))));
  return things && { things, total: things.length };
}
