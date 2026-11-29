'use strict';
// 1.4.1: foto toevoegen of verwijderen geeft de nieuwe versie terug, zodat "Opslaan" daarna geen onterecht conflict geeft.
const test = require('node:test');
const assert = require('node:assert');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ms-v141-'));
let server, base;
test.before(async () => {
  ({ server } = require('../server/index.js'));
  await new Promise((r) => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => { server.close(); server.closeAllConnections?.(); });

test('foto erbij/eraf: versie terug, opslaan met die versie geeft geen conflict', async () => {
  let cookie = '';
  const a = async (method, url, body, headers = {}) => {
    const json = body && !Buffer.isBuffer(body);
    const res = await fetch(base + url, { method, headers: { 'x-requested-with': 'mijn-spullen', ...(cookie ? { cookie } : {}), ...(json ? { 'content-type': 'application/json' } : {}), ...headers }, body: json ? JSON.stringify(body) : body });
    const sc = res.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    return { status: res.status, body: await res.json() };
  };
  await a('POST', '/api/setup', { username: 'steno', display_name: 'Jeroen', password: 'langgenoeg1' });
  const doos = (await a('POST', '/api/things', { name: 'Doos 111', is_container: true })).body.thing;
  const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);

  // Zoals het bewerkscherm: versie onthouden, foto toevoegen, daarna opslaan.
  let version = doos.version;
  const up = await a('POST', `/api/things/${doos.id}/images`, jpg, { 'content-type': 'image/jpeg' });
  assert.strictEqual(up.status, 200);
  assert.strictEqual(up.body.image.thing_version, version + 1, 'upload geeft de nieuwe versie van het item');
  version = up.body.image.thing_version;

  const del = await a('DELETE', `/api/images/${up.body.image.id}`);
  assert.strictEqual(del.body.thing_version, version + 1, 'verwijderen geeft de nieuwe versie');
  version = del.body.thing_version;

  const save = await a('PATCH', `/api/things/${doos.id}`, { description: 'Kerstspullen', version });
  assert.strictEqual(save.status, 200, 'geen conflict na eigen foto-acties');

  // Een echte wijziging van iemand anders tussendoor blijft wel een conflict.
  await a('PATCH', `/api/things/${doos.id}`, { notes: 'ander' });
  const stale = await a('PATCH', `/api/things/${doos.id}`, { description: 'x', version: save.body.thing.version });
  assert.strictEqual(stale.status, 409);
});
