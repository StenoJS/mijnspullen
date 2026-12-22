'use strict';
// 1.13.1: een opgezochte foto komt in de plaats van de oude (Lego opnieuw opzoeken na een typefout).
const test = require('node:test');
const assert = require('node:assert');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ms-v1131-'));
const { server } = require('../server/index.js');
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
const JPEG = Buffer.from('ffd8ffe000104a46494600010100000100010000ffd9', 'hex');
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

test('setup', async () => {
  assert.equal((await admin('POST', '/api/setup', { username: 'steno', password: 'langgenoeg1' })).status, 200);
});

test('foto importeren met replace: op de plek van de oude, andere foto blijft, oude blijft als ophalen mislukt', async (ctx) => {
  const realFetch = globalThis.fetch;
  let ok = true;
  ctx.mock.method(globalThis, 'fetch', (url, opt) => (String(url).startsWith('https://cdn.rebrickable.com/')
    ? Promise.resolve(new Response(ok ? PNG : 'weg', { status: ok ? 200 : 404, headers: { 'content-type': 'image/png' } }))
    : realFetch(url, opt)));
  const url = 'https://cdn.rebrickable.com/media/sets/31077-1.jpg';
  const add = async (id) => (await admin('POST', `/api/things/${id}/images`, JPEG, { 'content-type': 'image/jpeg' })).body.image.id;
  const imgs = async (id) => (await admin('GET', `/api/things/${id}`)).body.thing.images.map((i) => i.id);
  const t = (await admin('POST', '/api/things', { name: '31077' })).body.thing;
  const other = (await admin('POST', '/api/things', { name: 'Ander item' })).body.thing;
  const [a, b, c] = [await add(t.id), await add(t.id), await add(other.id)];
  const file = path.join(process.env.DATA_DIR, 'images', `${a}.jpg`);
  assert.ok(fs.existsSync(file));

  ok = false;
  assert.equal((await admin('POST', `/api/things/${t.id}/images/import`, { url, replace: a })).status, 400);
  assert.deepEqual(await imgs(t.id), [a, b], 'mislukt: oude foto blijft');
  assert.ok(fs.existsSync(file));

  ok = true;
  const r = await admin('POST', `/api/things/${t.id}/images/import`, { url, replace: a });
  assert.equal(r.status, 200);
  assert.deepEqual(await imgs(t.id), [r.body.image.id, b], 'nieuwe foto is de hoofdfoto, tweede blijft');
  assert.ok(!fs.existsSync(file), 'bestand van de oude foto is weg');

  const r2 = await admin('POST', `/api/things/${t.id}/images/import`, { url, replace: c });
  assert.deepEqual(await imgs(t.id), [r.body.image.id, b, r2.body.image.id], 'foto van een ander item: gewoon toevoegen');
  assert.deepEqual(await imgs(other.id), [c]);

  while ((await imgs(t.id)).length < 50 && (await admin('POST', `/api/things/${t.id}/images`, JPEG, { 'content-type': 'image/jpeg' })).status === 200);
  const n = (await imgs(t.id)).length;
  assert.equal((await admin('POST', `/api/things/${t.id}/images/import`, { url })).status, 400, 'vol');
  assert.equal((await admin('POST', `/api/things/${t.id}/images/import`, { url, replace: b })).status, 200, 'vervangen mag ook als het maximum bereikt is');
  assert.equal((await imgs(t.id)).length, n);
});
