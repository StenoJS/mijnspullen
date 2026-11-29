'use strict';
// 1.3.0: staat van een item (nieuw in doos, geopend, gebouwd, los/incompleet).
const test = require('node:test');
const assert = require('node:assert');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ms-v13-'));
let server, base, cookie = '';
const a = async (method, url, body, type) => {
  const raw = Buffer.isBuffer(body);
  const res = await fetch(base + url, { method, headers: { 'x-requested-with': 'mijn-spullen', ...(cookie ? { cookie } : {}), ...(body ? { 'content-type': type || 'application/json' } : {}) }, body: body ? (raw ? body : JSON.stringify(body)) : undefined });
  const sc = res.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
  return { status: res.status, body: await res.json() };
};

test.before(async () => {
  ({ server } = require('../server/index.js'));
  await new Promise((r) => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
  await a('POST', '/api/setup', { username: 'steno', display_name: 'Steno', password: 'langgenoeg1' });
});
test.after(() => { server.close(); server.closeAllConnections?.(); });

test('staat opslaan, wijzigen, leegmaken en weigeren bij onbekende waarde', async () => {
  const t = (await a('POST', '/api/things', { name: 'Jazz Club', condition: 'nib' })).body.thing;
  assert.strictEqual(t.condition, 'nib');
  const leeg = (await a('POST', '/api/things', { name: 'Zonder staat' })).body.thing;
  assert.strictEqual(leeg.condition, null);
  let r = await a('PATCH', `/api/things/${t.id}`, { condition: 'built' });
  assert.strictEqual(r.body.thing.condition, 'built');
  r = await a('PATCH', `/api/things/${t.id}`, { condition: null });
  assert.strictEqual(r.body.thing.condition, null);
  r = await a('PATCH', `/api/things/${t.id}`, { condition: 'kapot' });
  assert.strictEqual(r.status, 400);
});

test('zoeken op staat, ook meerdere tegelijk en onbekend', async () => {
  const doos = (await a('POST', '/api/things', { name: 'Zoekdoos', is_container: true })).body.thing;
  await a('POST', '/api/things', { name: 'Set A', condition: 'nib', parent_id: doos.id });
  await a('POST', '/api/things', { name: 'Set B', condition: 'opened', parent_id: doos.id });
  await a('POST', '/api/things', { name: 'Set C', condition: 'built', parent_id: doos.id });
  await a('POST', '/api/things', { name: 'Set D', parent_id: doos.id });
  const names = async (qs) => (await a('GET', `/api/things?scope=${doos.id}&${qs}`)).body.things.map((t) => t.name).sort();
  assert.deepStrictEqual(await names('condition=nib'), ['Set A']);
  assert.deepStrictEqual(await names('condition=nib,opened'), ['Set A', 'Set B']);
  assert.deepStrictEqual(await names('condition=none'), ['Set D']);
  assert.deepStrictEqual(await names('condition=onzin'), ['Set A', 'Set B', 'Set C', 'Set D']);
});

test('deel verplaatsen: nieuw deel neemt de staat over, of krijgt meteen een andere', async () => {
  const kast = (await a('POST', '/api/things', { name: 'Kast', is_container: true })).body.thing;
  const tafel = (await a('POST', '/api/things', { name: 'Tafel', is_container: true })).body.thing;
  const set = (await a('POST', '/api/things', { name: 'Treinset', quantity: 3, condition: 'nib', parent_id: kast.id })).body.thing;

  let r = await a('POST', `/api/things/${set.id}/split`, { quantity: 1, parent_id: tafel.id });
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  assert.strictEqual(r.body.target.condition, 'nib');
  assert.strictEqual(r.body.thing.condition, 'nib');

  // Een tweede, nu geopend: komt NIET bij de sealed set op de tafel, maar als apart item.
  r = await a('POST', `/api/things/${set.id}/split`, { quantity: 1, parent_id: tafel.id, condition: 'opened' });
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  assert.strictEqual(r.body.merged, false);
  assert.strictEqual(r.body.target.condition, 'opened');
  assert.strictEqual(r.body.thing.quantity, 1);
  assert.strictEqual(r.body.thing.condition, 'nib');
  const opTafel = (await a('GET', `/api/things?parent=${tafel.id}`)).body.things.map((t) => [t.condition, t.quantity]).sort();
  assert.deepStrictEqual(opTafel, [['nib', 1], ['opened', 1]]);
  const act = JSON.stringify((await a('GET', '/api/activity')).body.activity);
  assert.ok(act.includes('als Geopend'));

  r = await a('POST', `/api/things/${set.id}/split`, { quantity: 0.5, parent_id: tafel.id, condition: 'xx' });
  assert.strictEqual(r.status, 400);
});

test('staat voor meerdere items tegelijk, containers blijven ongemoeid', async () => {
  const doos = (await a('POST', '/api/things', { name: 'Bulkdoos', is_container: true })).body.thing;
  const x = (await a('POST', '/api/things', { name: 'X', parent_id: doos.id })).body.thing;
  const y = (await a('POST', '/api/things', { name: 'Y', parent_id: doos.id, condition: 'nib' })).body.thing;
  const r = await a('POST', '/api/things/bulk', { ids: [doos.id, x.id, y.id], action: 'condition', value: 'nib' });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.body.done, 1); // alleen X veranderde
  assert.strictEqual((await a('GET', `/api/things/${x.id}`)).body.thing.condition, 'nib');
  assert.strictEqual((await a('GET', `/api/things/${doos.id}`)).body.thing.condition, null);
  assert.strictEqual((await a('POST', '/api/things/bulk', { ids: [x.id], action: 'condition', value: 'raar' })).status, 400);
});

test('export.csv heeft een kolom staat', async () => {
  const res = await fetch(`${base}/api/export.csv`, { headers: { cookie } });
  const txt = await res.text();
  assert.ok(txt.split('\r\n')[0].endsWith(',staat'));
  assert.ok(txt.includes('Nieuw in doos'));
});

test('1.3.1: bij de update krijgen items met tag Lege doos die staat, alleen als hij nog leeg was', () => {
  const { openDb } = require('../server/db.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ms-v131-'));
  let db = openDb(dir);
  const at = new Date().toISOString();
  db.prepare("INSERT INTO users(id,username,display_name,password_hash,created_at) VALUES(1,'s','S','x',?)").run(at);
  db.prepare("INSERT INTO tags(id,name,color) VALUES(6,'Lege doos','#64748b'),(7,'Lego','#ff0000')").run();
  const ins = db.prepare('INSERT INTO things(id,parent_id,is_container,name,condition,created_by,updated_by,created_at,updated_at) VALUES(?,NULL,?,?,?,1,1,?,?)');
  ins.run(1, 0, 'Doos Jazz Club', null, at, at);
  ins.run(2, 0, 'Doos Treinset', 'built', at, at);
  ins.run(3, 0, 'Gewone set', null, at, at);
  ins.run(4, 1, 'Opbergdoos', null, at, at);
  db.prepare('INSERT INTO thing_tags(thing_id,tag_id) VALUES(1,6),(2,6),(3,7),(4,6)').run();
  db.prepare("UPDATE meta SET value='6' WHERE key='schema_version'").run();
  db.close();
  db = openDb(dir);
  const cond = Object.fromEntries(db.prepare('SELECT id, condition FROM things').all().map((r) => [r.id, r.condition]));
  assert.deepStrictEqual(cond, { 1: 'empty', 2: 'built', 3: null, 4: null });
  assert.strictEqual(db.prepare('SELECT COUNT(*) c FROM thing_tags WHERE tag_id = 6').get().c, 3, 'tag blijft staan: een container en een item met andere staat hebben hem nog');
  const act = db.prepare('SELECT thing_id, summary FROM activity').all();
  assert.strictEqual(act.length, 1);
  assert.strictEqual(act[0].thing_id, 1);
  assert.match(act[0].summary, /Lege doos/);
  // Nog een keer openen doet niets meer.
  db.close();
  db = openDb(dir);
  assert.strictEqual(db.prepare('SELECT COUNT(*) c FROM activity').get().c, 1);
  db.close();
});

test('1.3.1: tag Lege doos verdwijnt als al zijn items nu staat Lege doos hebben', () => {
  const { openDb } = require('../server/db.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ms-v131b-'));
  let db = openDb(dir);
  const at = new Date().toISOString();
  db.prepare("INSERT INTO users(id,username,display_name,password_hash,created_at) VALUES(1,'s','S','x',?)").run(at);
  db.prepare("INSERT INTO tags(id,name,color) VALUES(6,'Lege doos','#64748b'),(7,'Lego','#ff0000')").run();
  const ins = db.prepare('INSERT INTO things(id,parent_id,is_container,name,condition,created_by,updated_by,created_at,updated_at) VALUES(?,NULL,0,?,?,1,1,?,?)');
  ins.run(1, 'Doos A', null, at, at);
  ins.run(2, 'Doos B', 'empty', at, at);
  db.prepare('INSERT INTO thing_tags(thing_id,tag_id) VALUES(1,6),(2,6),(2,7)').run();
  db.prepare("UPDATE meta SET value='6' WHERE key='schema_version'").run();
  db.close();
  db = openDb(dir);
  assert.deepStrictEqual(db.prepare('SELECT id, condition FROM things ORDER BY id').all().map((r) => r.condition), ['empty', 'empty']);
  assert.strictEqual(db.prepare('SELECT COUNT(*) c FROM tags WHERE id = 6').get().c, 0);
  assert.deepStrictEqual(db.prepare('SELECT thing_id, tag_id FROM thing_tags').all().map((r) => [r.thing_id, r.tag_id]), [[2, 7]]);
  const act = db.prepare('SELECT summary FROM activity ORDER BY id').all().map((r) => r.summary);
  assert.strictEqual(act.length, 2);
  assert.match(act[1], /Tag "Lege doos" weggehaald.*2 items/);
  db.close();
});

test('staat Lege doos is te kiezen en te filteren', async () => {
  const t = (await a('POST', '/api/things', { name: 'Doos zonder set', condition: 'empty' })).body.thing;
  assert.strictEqual(t.condition, 'empty');
  const r = (await a('GET', '/api/things?condition=empty')).body.things.map((x) => x.id);
  assert.deepStrictEqual(r, [t.id]);
});
