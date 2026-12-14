'use strict';
// 1.12: hoofdfoto kiezen met het sterretje.
const test = require('node:test');
const assert = require('node:assert');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ms-v112-'));
const { server, db } = require('../server/index.js');
let base;
test.before(async () => { await new Promise((r) => server.listen(0, r)); base = `http://127.0.0.1:${server.address().port}`; });
test.after(() => { server.close(); server.closeAllConnections?.(); });

function client() {
  let cookie = '';
  const call = async (method, url, body, extra = {}) => {
    const isRaw = Buffer.isBuffer(body);
    const res = await fetch(base + url, { method, headers: { 'x-requested-with': 'mijn-spullen', ...(cookie ? { cookie } : {}), ...(body && !isRaw ? { 'content-type': 'application/json' } : {}), ...extra }, body: body ? (isRaw ? body : JSON.stringify(body)) : undefined });
    const sc = res.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    return { status: res.status, headers: res.headers, body: (res.headers.get('content-type') || '').includes('json') ? await res.json() : null };
  };
  call.cookie = () => cookie;
  return call;
}
const admin = client();
const member = client();
const JPEG = Buffer.from('ffd8ffe000104a46494600010100000100010000ffd9', 'hex');
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

test('setup', async () => {
  assert.equal((await admin('POST', '/api/setup', { username: 'steno', password: 'langgenoeg1' })).status, 200);
});

test('hoofdfoto: ster zet de foto vooraan, rest blijft in volgorde, lijst toont hem als thumbnail', async () => {
  const box = (await admin('POST', '/api/things', { name: 'Doos 7', is_container: true })).body.thing;
  const t = (await admin('POST', '/api/things', { name: 'Kerstboom', parent_id: box.id })).body.thing;
  const ids = [];
  for (let i = 0; i < 3; i++) ids.push((await admin('POST', `/api/things/${t.id}/images`, i === 1 ? PNG : JPEG, { 'content-type': i === 1 ? 'image/png' : 'image/jpeg' })).body.image.id);
  let thing = (await admin('GET', `/api/things/${t.id}`)).body.thing;
  assert.deepEqual(thing.images.map((i) => i.id), ids, 'zonder keuze: volgorde van toevoegen');
  const v = thing.version;

  const r = await admin('PUT', `/api/images/${ids[2]}/cover`);
  assert.equal(r.status, 200);
  assert.equal(r.body.thing_version, v + 1);
  thing = (await admin('GET', `/api/things/${t.id}`)).body.thing;
  assert.deepEqual(thing.images.map((i) => i.id), [ids[2], ids[0], ids[1]]);
  const list = (await admin('GET', `/api/things?parent=${box.id}`)).body.things;
  assert.equal(list.find((x) => x.id === t.id).cover_image_id, ids[2], 'thumbnail in de lijst');

  // Nog eens op de hoofdfoto: niets verandert. Daarna een andere: wisselt.
  assert.equal((await admin('PUT', `/api/images/${ids[2]}/cover`)).body.thing_version, v + 1);
  await admin('PUT', `/api/images/${ids[1]}/cover`);
  thing = (await admin('GET', `/api/things/${t.id}`)).body.thing;
  assert.deepEqual(thing.images.map((i) => i.id), [ids[1], ids[2], ids[0]]);

  // Een nieuwe foto komt achteraan, de hoofdfoto blijft. Hoofdfoto weg: de volgende wordt hoofdfoto.
  const extra = (await admin('POST', `/api/things/${t.id}/images`, JPEG, { 'content-type': 'image/jpeg' })).body.image.id;
  thing = (await admin('GET', `/api/things/${t.id}`)).body.thing;
  assert.deepEqual(thing.images.map((i) => i.id), [ids[1], ids[2], ids[0], extra]);
  await admin('DELETE', `/api/images/${ids[1]}`);
  thing = (await admin('GET', `/api/things/${t.id}`)).body.thing;
  assert.equal(thing.images[0].id, ids[2]);
  assert.equal((await admin('PUT', '/api/images/999999/cover')).status, 404);
});
