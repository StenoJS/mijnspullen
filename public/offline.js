// Wijzigen zonder verbinding. Lukt een wijziging niet door slecht bereik, dan gaat hij in een wachtrij op het toestel
// (IndexedDB) en versturen we hem zodra er weer verbinding is, in dezelfde volgorde. Tot die tijd laat overlay.js de
// wijziging al zien. Elke wijziging heeft een eigen kenmerk (op_id): de server verwerkt hem daardoor nooit twee keer,
// ook niet als alleen het antwoord onderweg kwijtraakte.
import { ApiError, api, request, apiSaved as rawSaved, peekSaved, setDerive, dataChanged, looksOffline, unreachable, preparePhoto } from './lib.js';
import { overlay, derive, diff, norm, patch } from './overlay.js';

setDerive(derive);
const TRY_MS = 5000, PHOTO_MS = 60000;
let userId = null;
let ops = [];      // wachtrij, in volgorde van seq
let issues = [];   // wat de server niet zomaar kon verwerken: de gebruiker kiest
let onChange = () => {}, onSynced = () => {};
const realId = new Map(); // tijdelijk nummer van een nieuw item → het nummer dat de server gaf
const photoUrls = new Map();

export const waiting = () => ops.filter((o) => o.user_id === userId);
export const openIssues = () => issues.filter((i) => i.user_id === userId);
export const resolveId = (id) => realId.get(id) ?? id;

// ---------- opslag ----------
let dbp = null;
function idb() {
  dbp ||= new Promise((res, rej) => {
    const rq = indexedDB.open('mijn-spullen-wachtrij', 1);
    rq.onupgradeneeded = () => { rq.result.createObjectStore('ops', { keyPath: 'seq', autoIncrement: true }); rq.result.createObjectStore('issues', { keyPath: 'key' }); rq.result.createObjectStore('ids', { keyPath: 'temp' }); };
    rq.onsuccess = () => res(rq.result); rq.onerror = () => rej(rq.error);
  });
  dbp.catch(() => { dbp = null; });
  return dbp;
}
// Eén transactie over alle lijsten: fn({ops, issues, ids}) doet de wijzigingen, alles of niets.
async function store(mode, fn) {
  const db = await idb();
  return new Promise((res, rej) => {
    const t = db.transaction(['ops', 'issues', 'ids'], mode, { durability: 'strict' });
    const out = fn({ ops: t.objectStore('ops'), issues: t.objectStore('issues'), ids: t.objectStore('ids') });
    t.oncomplete = () => res(out); t.onerror = t.onabort = () => rej(t.error);
  });
}
async function reload() {
  const r = await store('readonly', (s) => [s.ops.getAll(), s.issues.getAll(), s.ids.getAll()]);
  for (const x of r[2].result) realId.set(x.temp, x.real);
  ops = r[0].result.map(withIds); issues = r[1].result;
  for (const [id, url] of photoUrls) if (!ops.some((o) => o.op_id === id)) { URL.revokeObjectURL(url); photoUrls.delete(id); }
  onChange();
}
// Is een nieuw item verstuurd, dan wijzen de volgende wijzigingen voortaan naar het echte nummer.
function withIds(op) {
  const o = { ...op, id: resolveId(op.id) };
  for (const f of ['body', 'base', 'set', 'snap']) if (o[f] && o[f].parent_id) o[f] = { ...o[f], parent_id: resolveId(o[f].parent_id) };
  if (o.snap) o.snap = { ...o.snap, id: o.id };
  return o;
}
async function write(fn) { await store('readwrite', fn); await reload(); }

// ---------- lezen ----------
const photoUrl = (op) => { if (!photoUrls.has(op.op_id)) photoUrls.set(op.op_id, URL.createObjectURL(op.thumb)); return photoUrls.get(op.op_id); };
const withRealIds = (url) => url.replace(/^(\/api\/things\/|\/api\/things\?parent=)(-\d+)$/, (_, a, id) => a + resolveId(Number(id)));
// Als apiSaved in lib.js, met de wachtende wijzigingen erin verwerkt.
export async function apiSaved(rawUrl) {
  const url = withRealIds(rawUrl);
  const temp = /^\/api\/things(?:\/|\?parent=)(-\d+)$/.exec(url);
  const data = temp ? (url.includes('?') ? { things: [], total: 0 } : { thing: null }) : await rawSaved(url);
  const mine = waiting();
  if (!mine.length && !temp) return data;
  const tree = mine.length && url.startsWith('/api/things') ? await peekSaved('/api/tree') : null;
  const out = overlay(url, data, mine, tree && tree.nodes, photoUrl);
  if (out.thing === null) throw new ApiError(404, 'Niet gevonden');
  return out;
}

// ---------- wijzigen ----------
const newKey = () => (crypto.randomUUID ? crypto.randomUUID() : Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join(''));
let lastTemp = 0;
const tempId = () => { lastTemp = Math.min(lastTemp - 1, -Date.now()); return lastTemp; };

// Probeert het meteen; lukt dat niet door de verbinding, dan in de wachtrij. Staat er al iets te wachten, dan sluit deze
// wijziging achteraan aan, zodat de volgorde klopt. Geeft het antwoord van de server, of null als hij wacht.
async function run(op, direct) {
  op = { op_id: newKey(), user_id: userId, at: Date.now(), tried: false, attempts: 0, ...op };
  if (waiting().length && !looksOffline()) await Promise.race([flush(), new Promise((r) => setTimeout(r, 3000))]);
  op = withIds(op);
  if (!waiting().length && !looksOffline()) {
    op.tried = true;
    try { const r = await direct(op, { 'X-Op-Id': op.op_id }); dataChanged(); return r; }
    catch (e) { if (!unreachable(e)) throw e; }
  }
  await enqueue(op);
  return null;
}
async function enqueue(op) {
  const last = waiting().at(-1);
  try {
    await write((s) => {
      // Nog een tik op + of −: optellen bij de vorige, zolang die niet onderweg is (geweest).
      if (op.kind === 'adjust' && !op.tried && last && last.kind === 'adjust' && last.id === op.id && !last.tried) {
        const delta = Math.round((last.delta + op.delta) * 1000) / 1000;
        if (delta) s.ops.put({ ...last, delta }); else s.ops.delete(last.seq);
      } else s.ops.add(op);
    });
  } catch { throw new ApiError(0, 'Geen verbinding met de server, en bewaren op dit toestel lukt niet'); }
  navigator.storage?.persist?.().catch(() => {}); // vraag de browser dit niet op te ruimen
  if (navigator.onLine !== false) flush();
}
const send = (method, url, body, headers, ms = TRY_MS) => request(method, url, body, headers, AbortSignal.timeout(ms));
const check = (b) => {
  if ('name' in b && !String(b.name || '').trim()) throw new ApiError(400, 'Naam is verplicht');
  if ('quantity' in b) { const q = norm('quantity', b.quantity); if (q == null || Number.isNaN(q) || q < 0) throw new ApiError(400, 'Aantal moet 0 of hoger zijn'); }
};
const snapOf = ({ images, elsewhere, waiting: _, ...t }) => t;
// Het item zoals het er nu uitziet volgens de app, voor als het antwoord van de server nog moet komen.
async function shown(op) {
  const tree = await peekSaved('/api/tree');
  const nodes = tree ? overlay('/api/tree', tree, waiting(), null).nodes : [];
  return overlay(`/api/things/${op.id}`, { thing: op.snap || null }, [{ at: Date.now(), ...op }], nodes).thing;
}

export const change = {
  async create(body) {
    check(body);
    const op = { kind: 'create', id: tempId(), body: { ...body } };
    const r = await run(op, (o, hd) => send('POST', '/api/things', o.body, hd));
    return r || { queued: true, thing: await shown(op) };
  },
  // version meegeven = de server weigert (409) als iemand anders het item intussen wijzigde, zoals bij Opslaan.
  async edit(t, body, version) {
    check(body);
    const d = diff(t, body);
    if (!d) return { thing: t };
    const op = { kind: 'edit', id: t.id, snap: snapOf(t), ...d };
    const r = await run(op, (o, hd) => send('PATCH', `/api/things/${o.id}`, { ...body, ...('parent_id' in body ? { parent_id: resolveId(body.parent_id) } : {}), ...(version != null ? { version } : {}) }, hd));
    return r || { queued: true, thing: await shown(op) };
  },
  async adjust(t, by) {
    const now = t.quantity, delta = Math.round((Math.max(0, now + by) - now) * 1000) / 1000;
    if (!delta) return { thing: t };
    const op = { kind: 'adjust', id: t.id, delta, snap: snapOf(t) };
    const r = await run(op, (o, hd) => send('POST', `/api/things/${o.id}/adjust`, { delta: o.delta }, hd));
    return r || { queued: true, thing: patch(t, [op]) };
  },
  // Geeft undo() terug om het ongedaan te maken.
  async remove(t) {
    const id = resolveId(t.id);
    const mine = waiting().filter((o) => o.id === id);
    const born = mine.find((o) => o.kind === 'create');
    // Nooit verstuurd: dan hoeft de server er niets van te weten.
    if (born && !born.tried) { await write((s) => dropFrom(s, born)); return { queued: true, undo: () => write((s) => mine.forEach((o) => s.ops.put(o))) }; }
    if (t.child_count && (looksOffline() || id < 0)) throw new ApiError(0, 'Een doos met inhoud verwijderen kan alleen met verbinding');
    const op = { kind: 'delete', id, version: born || mine.length ? null : t.version, snap: snapOf(t) };
    const r = await run(op, (o, hd) => send('DELETE', `/api/things/${o.id}`, null, hd));
    if (r) return { undo: () => api('POST', `/api/trash/${r.trash_id}/restore`) };
    return { queued: true, undo: async () => {
      const o = waiting().find((x) => x.kind === 'delete' && x.id === resolveId(id));
      if (o && !o.tried) return write((s) => s.ops.delete(o.seq));
      throw new ApiError(0, 'Al onderweg naar de server. Zet het item terug via Meer → Prullenbak.');
    } };
  },
  async photo(t, file) {
    const { main, thumb } = await preparePhoto(file);
    const op = { kind: 'photo', id: t.id, main, thumb, snap: snapOf(t) };
    const r = await run(op, sendPhoto);
    return r || { queued: true, image: { id: `wacht-${op.id}-${Date.now()}`, local: URL.createObjectURL(thumb) } };
  },
};
async function sendPhoto(o, hd) {
  const r = await send('POST', `/api/things/${o.id}/images`, o.main, { ...hd, 'Content-Type': 'image/jpeg' }, PHOTO_MS);
  // Lukt het kleine plaatje nu niet, dan maakt de app het later zelf (fillThumbs).
  await send('PUT', `/api/images/${r.image.id}/thumb`, o.thumb, { 'Content-Type': 'image/jpeg' }, PHOTO_MS).catch(() => {});
  return r;
}

// Een wijziging weghalen. Is het een nieuw item, dan ook alles wat daar aan hing; wat erin zat gaat een plek omhoog.
function dropFrom(s, op) {
  s.ops.delete(op.seq);
  if (op.kind !== 'create') return;
  const up = norm('parent_id', op.body.parent_id);
  for (const o of ops) {
    if (o === op) continue;
    if (o.id === op.id) s.ops.delete(o.seq);
    else if (o.kind === 'create' && o.body.parent_id === op.id) s.ops.put({ ...o, body: { ...o.body, parent_id: up } });
    else if (o.kind === 'edit' && o.set.parent_id === op.id) s.ops.put({ ...o, set: { ...o.set, parent_id: up } });
  }
}
export const discard = (op) => write((s) => dropFrom(s, op));

// ---------- versturen ----------
let flushing = null;
export function flush() {
  if (flushing) return flushing;
  if (userId == null) return Promise.resolve();
  const work = () => sendAll().catch(() => {});
  // Staat de app twee keer open, dan verstuurt er maar één tegelijk.
  flushing = (navigator.locks ? navigator.locks.request('mijn-spullen-wachtrij', work) : work()).finally(() => { flushing = null; });
  return flushing;
}
async function sendAll() {
  await reload();
  let sent = 0;
  const mine = userId;
  for (let op; userId === mine && (op = waiting()[0]);) {
    let r;
    try {
      op.tried = true; // vanaf nu niets meer bij deze wijziging optellen: hij kan al aangekomen zijn
      await store('readwrite', (s) => { s.ops.put(op); });
      if (op.kind === 'photo') {
        if (op.id < 0) r = { gone: true };
        else r = await sendPhoto(op, { 'X-Op-Id': op.op_id }).catch((e) => { if (e.status === 404) return { gone: true }; throw e; });
      } else {
        const { op_id, kind, id, body, base, set, delta, version, force } = op;
        r = await send('POST', '/api/sync', { user_id: op.user_id, op_id, kind, id, body, base, set, delta, version, force });
      }
    } catch (e) {
      const bad = [400, 409, 413, 415].includes(e.status) || (e.status === 500 && op.attempts >= 4);
      if (!bad) {
        if (e.status === 500) await write((s) => s.ops.put({ ...op, attempts: op.attempts + 1 }));
        break; // geen bereik of uitgelogd: later verder, in dezelfde volgorde
      }
      r = { error: e.message };
    }
    await settle(op, r);
    sent++;
  }
  if (sent) { dataChanged(); onSynced(); }
}
// Verwerkt: uit de wachtrij, met in dezelfde transactie het echte nummer van een nieuw item en eventuele vragen.
async function settle(op, r) {
  const base = { user_id: op.user_id, thing_id: op.kind === 'create' ? r.id ?? null : op.id, name: (r.thing || op.snap || op.body || {}).name || 'Item', at: op.at };
  await write((s) => {
    s.ops.delete(op.seq);
    if (op.kind === 'create' && r.id) { realId.set(op.id, r.id); s.ids.put({ temp: op.id, real: r.id }); }
    for (const c of r.conflicts || []) s.issues.put({ ...base, ...c, key: `${op.id}:${c.field}`, kind: 'field', by: r.thing && r.thing.updated_by_name });
    if (r.conflict) s.issues.put({ ...base, key: `${op.id}:delete`, kind: 'delete', snap: op.snap });
    if (r.gone && op.kind !== 'delete') s.issues.put({ ...base, key: op.op_id, kind: 'gone', op });
    if (r.place_gone) s.issues.put({ ...base, key: op.op_id, kind: 'place' });
    if (r.error) s.issues.put({ ...base, key: op.op_id, kind: 'error', error: r.error, op });
  });
}
// Antwoord op een vraag. mine = jouw wijziging alsnog doorvoeren, anders blijft het zoals het op de server staat.
export async function settleIssue(i, mine) {
  const again = { op_id: newKey(), user_id: i.user_id, at: Date.now(), tried: false, attempts: 0, id: i.thing_id, snap: i.snap || null };
  await write((s) => {
    s.issues.delete(i.key);
    if (!mine) return;
    if (i.kind === 'field') s.ops.add({ ...again, kind: 'edit', base: { [i.field]: i.theirs }, set: { [i.field]: i.mine }, snap: null });
    if (i.kind === 'delete') s.ops.add({ ...again, kind: 'delete', force: true });
    if (i.kind === 'error') { const { seq, ...o } = i.op; s.ops.add({ ...o, op_id: newKey(), tried: false, attempts: 0 }); }
  });
  await flush();
}

// ---------- starten ----------
export async function startOffline(user, changed, synced) {
  userId = user.id; onChange = changed; onSynced = synced;
  await reload().catch(() => {}); // geen opslag (privévenster): dan werkt wijzigen alleen met verbinding
}
export const stopOffline = () => { userId = null; };
