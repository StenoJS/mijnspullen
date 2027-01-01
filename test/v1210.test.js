'use strict';
// 1.21.0: wijzigen zonder verbinding. Server: nooit dubbel verwerken en netjes samenvoegen. App: overlay.js.
const test = require('node:test');
const assert = require('node:assert');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ms-v1210-'));
const { server, db } = require('../server/index.js');
let base, cookie = '', userId, n = 0;
test.before(async () => { await new Promise((r) => server.listen(0, r)); base = `http://127.0.0.1:${server.address().port}`; });
test.after(() => { server.close(); server.closeAllConnections?.(); });

const a = async (method, url, body, headers = {}) => {
  const json = body && !Buffer.isBuffer(body);
  const res = await fetch(base + url, { method, headers: { 'x-requested-with': 'mijn-spullen', cookie, ...(json ? { 'content-type': 'application/json' } : {}), ...headers }, body: json ? JSON.stringify(body) : body });
  const sc = res.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
  return { status: res.status, body: await res.json() };
};
const key = () => `test-kenmerk-${++n}`;
const sync = (op) => a('POST', '/api/sync', { user_id: userId, op_id: key(), ...op });
const add = async (b) => (await a('POST', '/api/things', b)).body.thing;
const get = async (id) => (await a('GET', `/api/things/${id}`)).body.thing;

test('setup', async () => { userId = (await a('POST', '/api/setup', { username: 'steno', password: 'langgenoeg1' })).body.user.id; });

test('zelfde kenmerk telt één keer, ook als de eerste poging langs de gewone weg ging', async () => {
  const t = await add({ name: 'Batterij', quantity: 5 });
  const op = key();
  await a('POST', `/api/things/${t.id}/adjust`, { delta: -1 }, { 'x-op-id': op });
  await a('POST', `/api/things/${t.id}/adjust`, { delta: -1 }, { 'x-op-id': op });
  const r = await sync({ op_id: op, kind: 'adjust', id: t.id, delta: -1 });
  assert.equal(r.body.replayed, true);
  assert.equal(r.body.thing.quantity, 4);
  // Andersom: eerst uit de wachtrij, daarna komt het oude verzoek alsnog binnen.
  const made = key();
  const first = await sync({ op_id: made, kind: 'create', body: { name: 'Nieuw' } });
  const late = await a('POST', '/api/things', { name: 'Nieuw' }, { 'x-op-id': made });
  assert.equal(late.body.thing.id, first.body.id);
  const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xd9]), photo = key();
  for (let i = 0; i < 2; i++) assert.equal((await a('POST', `/api/things/${t.id}/images`, jpg, { 'content-type': 'image/jpeg', 'x-op-id': photo })).status, 200);
  assert.equal((await get(t.id)).images.length, 1);
  const weg = key();
  const d1 = await a('DELETE', `/api/things/${t.id}`, null, { 'x-op-id': weg }), d2 = await a('DELETE', `/api/things/${t.id}`, null, { 'x-op-id': weg });
  assert.equal(d2.body.trash_id, d1.body.trash_id);
});

test('mislukte wijziging laat geen kenmerk achter', async () => {
  const op = key();
  assert.equal((await sync({ op_id: op, kind: 'create', body: { name: '' } })).status, 400);
  assert.equal(db.prepare('SELECT COUNT(*) c FROM sync_ops WHERE op_id = ?').get(op).c, 0);
  assert.equal((await sync({ op_id: op, kind: 'create', body: { name: 'Nu goed' } })).body.thing.name, 'Nu goed');
});

test('samenvoegen: wat elkaar niet raakt gaat door, hetzelfde veld komt terug als vraag', async () => {
  const t = await add({ name: 'Boor', notes: '', quantity: 1 });
  const tag = async (name) => (await a('POST', '/api/tags', { name })).body.id;
  const [x, y, z] = [await tag('X'), await tag('Y'), await tag('Z')];
  await a('PATCH', `/api/things/${t.id}`, { tag_ids: [x] });
  // Iemand anders:
  await a('PATCH', `/api/things/${t.id}`, { description: 'accu', notes: 'van hen', tag_ids: [x, y] });
  // Telefoon, op basis van de oude stand:
  const r = await sync({ kind: 'edit', id: t.id, base: { notes: null, price: null, tag_ids: [x] }, set: { notes: 'van mij', price: 12, tag_ids: [z] } });
  assert.deepEqual(r.body.conflicts, [{ field: 'notes', mine: 'van mij', theirs: 'van hen' }]);
  assert.equal(r.body.thing.description, 'accu');
  assert.equal(r.body.thing.price, 12);
  assert.deepEqual(r.body.thing.tag_ids.sort(), [y, z].sort(), 'X eraf en Z erbij van mij, Y erbij van hen');
  const again = await sync({ kind: 'edit', id: t.id, base: { notes: 'van hen' }, set: { notes: 'van mij' } });
  assert.deepEqual(again.body.conflicts, []);
  assert.equal(again.body.thing.notes, 'van mij');
});

test('verplaatsen, verwijderen en verdwenen plekken', async () => {
  const [d1, d2, d3] = [await add({ name: 'Doos 1', is_container: true }), await add({ name: 'Doos 2', is_container: true }), await add({ name: 'Doos 3', is_container: true })];
  const t = await add({ name: 'Lamp', parent_id: d1.id });
  await a('PATCH', `/api/things/${t.id}`, { parent_id: d2.id });
  const both = await sync({ kind: 'edit', id: t.id, base: { parent_id: d1.id }, set: { parent_id: d3.id } });
  assert.equal(both.body.conflicts[0].theirs_text, 'Doos 2');
  assert.equal(both.body.thing.parent_id, d2.id);
  await a('DELETE', `/api/things/${d3.id}`);
  const gone = await sync({ kind: 'edit', id: t.id, base: { parent_id: d2.id, notes: null }, set: { parent_id: d3.id, notes: 'x' } });
  assert.equal(gone.body.conflicts[0].place_gone, true);
  assert.equal(gone.body.thing.notes, 'x', 'de rest gaat wel door');
  const made = await sync({ kind: 'create', body: { name: 'Snoer', parent_id: d3.id } });
  assert.equal(made.body.place_gone, true);
  assert.equal(made.body.thing.parent_id, null);

  assert.equal((await sync({ kind: 'delete', id: t.id, version: t.version })).body.conflict, 'delete');
  assert.equal((await sync({ kind: 'delete', id: d2.id, version: d2.version })).body.conflict, 'delete', 'er zit iets in');
  assert.ok((await sync({ kind: 'delete', id: t.id, force: true })).body.trash_id);
  assert.equal((await sync({ kind: 'adjust', id: t.id, delta: 1 })).body.gone, true);
});

test('wijziging van een andere gebruiker wordt geweigerd', async () => {
  assert.equal((await sync({ user_id: userId + 1, kind: 'create', body: { name: 'Nee' } })).status, 403);
});

test('overlay: wachtende wijzigingen in lijst, item en boom', async () => {
  const { overlay, derive, diff } = await import(`data:text/javascript;base64,${fs.readFileSync(path.join(__dirname, '../public/overlay.js')).toString('base64')}`);
  const kast = await add({ name: 'Kast', is_container: true }), leeg = await add({ name: 'Leeg', is_container: true, parent_id: kast.id });
  const pen = await add({ name: 'Pen', quantity: 3, parent_id: kast.id });
  const all = (await a('GET', '/api/things?limit=5000')).body.things;
  const strip = (o) => JSON.parse(JSON.stringify(o));
  const url = `/api/things?parent=${kast.id}`;
  const list = (await a('GET', url)).body;
  assert.deepEqual(strip(derive(url, all)), list, 'nooit geopende plek komt uit de lijst van alles');
  const { nodes } = derive('/api/tree', all);
  assert.equal(derive(`/api/things/${pen.id}`, all).thing.quantity, 3);

  assert.equal(diff(pen, { name: 'Pen ', quantity: '3', notes: '', favourite: false, tag_ids: [] }), null);
  const d = diff(pen, { quantity: '2', parent_id: leeg.id });
  assert.deepEqual(d, { base: { quantity: 3, parent_id: kast.id }, set: { quantity: 2, parent_id: leeg.id } });

  const at = Date.now();
  const ops = [{ op_id: 'a', kind: 'edit', id: pen.id, at, snap: pen, ...d }, { op_id: 'b', kind: 'create', id: -5, at, body: { name: 'Gum', quantity: '4', parent_id: leeg.id } }, { op_id: 'c', kind: 'adjust', id: -5, at, delta: -1 }];
  const top = overlay(url, list, ops, nodes);
  assert.deepEqual(top.things.map((t) => [t.name, t.has_items, t.child_count, t.item_total]), [['Leeg', true, 2, 5]]);
  const deep = overlay(`/api/things?parent=${leeg.id}`, { things: [], total: 0 }, ops, nodes);
  assert.deepEqual(deep.things.map((t) => [t.name, t.quantity, t.path.map((p) => p.name).join('/')]), [['Gum', 3, 'Kast/Leeg'], ['Pen', 2, 'Kast/Leeg']]);
  assert.equal(overlay('/api/things/-5', { thing: null }, ops, nodes).thing.name, 'Gum');
  assert.equal(overlay(`/api/things/${pen.id}`, { thing: pen }, [{ kind: 'delete', id: pen.id, snap: pen }], nodes).thing, null);
  assert.ok(overlay('/api/tree', { nodes }, ops, null).nodes.some((x) => x.id === -5 && x.parent_id === leeg.id));
});
