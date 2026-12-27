'use strict';
// 1.16.0: snel starten bij slecht bereik: ingepakte bestanden, ETags en een service worker die met de app-bestanden meeverandert.
const test = require('node:test');
const assert = require('node:assert');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ms-v1160-'));
const { server } = require('../server/index.js');
const PUBLIC = path.join(__dirname, '..', 'public');
let port, cookie = '';
test.before(async () => { await new Promise((r) => server.listen(0, r)); port = server.address().port; });
test.after(() => { server.close(); server.closeAllConnections?.(); });

// Rauw verzoek: fetch pakt gzip zelf uit, en we willen juist zien wat er over de lijn gaat.
const raw = (method, url, headers = {}, body) => new Promise((resolve, reject) => {
  const req = http.request({ port, method, path: url, headers: { 'x-requested-with': 'mijn-spullen', cookie, ...headers } }, (res) => {
    const parts = []; res.on('data', (d) => parts.push(d)); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(parts) }));
  });
  req.on('error', reject); req.end(body);
});
const json = (method, url, body) => raw(method, url, { 'content-type': 'application/json' }, JSON.stringify(body));
const gunzip = require('node:zlib').gunzipSync;

test('setup', async () => {
  const r = await json('POST', '/api/setup', { username: 'steno', password: 'langgenoeg1' });
  assert.equal(r.status, 200);
  cookie = r.headers['set-cookie'][0].split(';')[0];
});

test('app-bestanden: ingepakt, met ETag en 304 als er niets veranderde', async () => {
  const plain = await raw('GET', '/app.js');
  assert.equal(plain.headers['content-encoding'], undefined);
  assert.deepEqual(plain.body, fs.readFileSync(path.join(PUBLIC, 'app.js')));
  const gz = await raw('GET', '/app.js', { 'accept-encoding': 'gzip, br' });
  assert.equal(gz.headers['content-encoding'], 'gzip');
  assert.equal(gz.headers['cache-control'], 'no-cache');
  assert.ok(gz.body.length < plain.body.length / 2);
  assert.deepEqual(gunzip(gz.body), plain.body);
  const again = await raw('GET', '/app.js', { 'accept-encoding': 'gzip', 'if-none-match': gz.headers.etag });
  assert.equal(again.status, 304);
  assert.equal(again.body.length, 0);
});

test('service worker: kenmerk ingevuld, verandert mee met elk app-bestand, schil bestaat helemaal', async () => {
  const sw = async () => (await raw('GET', '/sw.js')).body.toString();
  const first = await sw();
  assert.doesNotMatch(first, /__BUILD__/);
  assert.equal(await sw(), first);
  const extra = path.join(PUBLIC, 'tijdelijk-test.css');
  fs.writeFileSync(extra, 'a{}');
  try { assert.notEqual(await sw(), first); } finally { fs.unlinkSync(extra); }
  for (const u of JSON.parse(/SHELL = (\[.*?\])/.exec(first)[1].replace(/'/g, '"'))) assert.equal((await raw('GET', u)).status, 200, u);
});

test('lange lijsten gaan ingepakt, korte antwoorden niet', async () => {
  for (let i = 0; i < 20; i++) await json('POST', '/api/things', { name: `Item ${i}` });
  const list = await raw('GET', '/api/things?parent=root', { 'accept-encoding': 'gzip' });
  assert.equal(list.headers['content-encoding'], 'gzip');
  assert.equal(Number(list.headers['content-length']), list.body.length);
  assert.equal(JSON.parse(gunzip(list.body)).things.length, 20);
  assert.equal((await raw('GET', '/api/health', { 'accept-encoding': 'gzip' })).headers['content-encoding'], undefined);
});

test('foto zonder klein plaatje: tweede keer 304, daarna het echte kleine plaatje', async () => {
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  const id = JSON.parse((await json('POST', '/api/things', { name: 'Foto' })).body).thing.id;
  const im = JSON.parse((await raw('POST', `/api/things/${id}/images`, { 'content-type': 'image/png' }, PNG)).body).image;
  const url = `/api/images/${im.id}?thumb=1`;
  const big = await raw('GET', url);
  assert.equal(big.headers['cache-control'], 'private, no-cache');
  assert.equal((await raw('GET', url, { 'if-none-match': big.headers.etag })).status, 304);
  const small = Buffer.concat([PNG, Buffer.from('x')]);
  await raw('PUT', `/api/images/${im.id}/thumb`, { 'content-type': 'image/png' }, small);
  const after = await raw('GET', url, { 'if-none-match': big.headers.etag });
  assert.equal(after.status, 200, 'het klein plaatje vervangt het bewaarde origineel');
  assert.deepEqual(after.body, small);
  assert.match(after.headers['cache-control'], /immutable/);
});
