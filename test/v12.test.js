'use strict';
// 1.2.0: een deel van een item naar een andere plek (splitsen).
const test = require('node:test');
const assert = require('node:assert');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ms-v12-'));
let server, base, cookie = '';
const a = async (method, url, body, type) => {
  const raw = Buffer.isBuffer(body);
  const res = await fetch(base + url, { method, headers: { 'x-requested-with': 'mijn-spullen', ...(cookie ? { cookie } : {}), ...(body ? { 'content-type': type || 'application/json' } : {}) }, body: body ? (raw ? body : JSON.stringify(body)) : undefined });
  const sc = res.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
  return { status: res.status, body: await res.json() };
};
// Kleinste geldige PNG (1x1).
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

test.before(async () => {
  ({ server } = require('../server/index.js'));
  await new Promise((r) => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
  await a('POST', '/api/setup', { username: 'steno', display_name: 'Steno', password: 'langgenoeg1' });
});
test.after(() => { server.close(); server.closeAllConnections?.(); });

test('deel verplaatsen maakt een kopie met foto en tags op de nieuwe plek', async () => {
  const thuis = (await a('POST', '/api/things', { name: 'Doos 1', is_container: true })).body.thing;
  const auto = (await a('POST', '/api/things', { name: 'Auto', is_container: true })).body.thing;
  const tag = (await a('POST', '/api/tags', { name: 'Kamperen' })).body.id;
  const lamp = (await a('POST', '/api/things', { name: 'Hoofdlamp', quantity: 2, min_quantity: 1, parent_id: thuis.id, tag_ids: [tag], description: 'LED' })).body.thing;
  assert.strictEqual((await a('POST', `/api/things/${lamp.id}/images`, PNG, 'image/png')).status, 200);

  const r = await a('POST', `/api/things/${lamp.id}/split`, { quantity: 1, parent_id: auto.id });
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  assert.strictEqual(r.body.merged, false);
  assert.strictEqual(r.body.thing.quantity, 1);
  const k = r.body.target;
  assert.notStrictEqual(k.id, lamp.id);
  assert.strictEqual(k.parent_id, auto.id);
  assert.strictEqual(k.name, 'Hoofdlamp');
  assert.strictEqual(k.description, 'LED');
  assert.strictEqual(k.quantity, 1);
  assert.strictEqual(k.min_quantity, null);
  assert.deepStrictEqual(k.tag_ids, [tag]);
  assert.strictEqual(k.image_ids.length, 1);
  assert.notStrictEqual(k.image_ids[0], r.body.thing.image_ids[0]);
  const img = await fetch(`${base}/api/images/${k.image_ids[0]}`, { headers: { cookie } });
  assert.strictEqual(img.status, 200);
  assert.ok((await img.arrayBuffer()).byteLength > 0);

  const act = (await a('GET', '/api/activity')).body;
  const rows = act.activity;
  assert.ok(JSON.stringify(rows).includes('zette 1 van \\"Hoofdlamp\\" over naar \\"Auto\\"'));
});

test('ligt er al een gelijknamig item op de nieuwe plek, dan gaat het aantal daar omhoog', async () => {
  const kast = (await a('POST', '/api/things', { name: 'Kast', is_container: true })).body.thing;
  const zolder = (await a('POST', '/api/things', { name: 'Zolder', is_container: true })).body.thing;
  const bord = (await a('POST', '/api/things', { name: 'Bord', quantity: 6, parent_id: kast.id })).body.thing;
  const daar = (await a('POST', '/api/things', { name: 'bord ', quantity: 2, parent_id: zolder.id })).body.thing;
  const r = await a('POST', `/api/things/${bord.id}/split`, { quantity: 4, parent_id: zolder.id });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.body.merged, true);
  assert.strictEqual(r.body.target.id, daar.id);
  assert.strictEqual(r.body.target.quantity, 6);
  assert.strictEqual(r.body.thing.quantity, 2);
  const inZolder = (await a('GET', `/api/things?parent=${zolder.id}`)).body.things;
  assert.strictEqual(inZolder.length, 1);
});

test('ongeldige splitsingen worden geweigerd', async () => {
  const kast = (await a('POST', '/api/things', { name: 'Kast 2', is_container: true })).body.thing;
  const elders = (await a('POST', '/api/things', { name: 'Elders', is_container: true })).body.thing;
  const x = (await a('POST', '/api/things', { name: 'Kabel', quantity: 2, parent_id: kast.id })).body.thing;
  const item = (await a('POST', '/api/things', { name: 'Geen doos', quantity: 1, parent_id: kast.id })).body.thing;
  assert.strictEqual((await a('POST', `/api/things/${x.id}/split`, { quantity: 2, parent_id: elders.id })).status, 400); // alles = verplaatsen
  assert.strictEqual((await a('POST', `/api/things/${x.id}/split`, { quantity: 0, parent_id: elders.id })).status, 400);
  assert.strictEqual((await a('POST', `/api/things/${x.id}/split`, { quantity: 1, parent_id: kast.id })).status, 400); // zelfde plek
  assert.strictEqual((await a('POST', `/api/things/${x.id}/split`, { quantity: 1, parent_id: item.id })).status, 400); // geen container
  assert.strictEqual((await a('POST', `/api/things/${kast.id}/split`, { quantity: 1, parent_id: elders.id })).status, 400); // container
  assert.strictEqual((await a('POST', `/api/things/${x.id}/split`, { quantity: 1, parent_id: elders.id, version: 99 })).status, 409);
  assert.strictEqual((await a('GET', `/api/things/${x.id}`)).body.thing.quantity, 2);
  // naar het hoofdniveau mag wel
  const r = await a('POST', `/api/things/${x.id}/split`, { quantity: 1, parent_id: null });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.body.target.parent_id, null);
});
