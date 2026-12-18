'use strict';
// 1.13: hetzelfde item (zelfde naam) op andere plekken tonen bij het item.
const test = require('node:test');
const assert = require('node:assert');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ms-v113-'));
const { server } = require('../server/index.js');
let base, cookie = '';
test.before(async () => { await new Promise((r) => server.listen(0, r)); base = `http://127.0.0.1:${server.address().port}`; });
test.after(() => { server.close(); server.closeAllConnections?.(); });
async function call(method, url, body) {
  const res = await fetch(base + url, { method, headers: { 'x-requested-with': 'mijn-spullen', ...(cookie ? { cookie } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const sc = res.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
  return { status: res.status, body: await res.json() };
}

test('setup', async () => {
  assert.equal((await call('POST', '/api/setup', { username: 'steno', password: 'langgenoeg1' })).status, 200);
});

test('item toont gelijknamige items op andere plekken met pad en aantal', async () => {
  const schuur = (await call('POST', '/api/things', { name: 'Schuur', is_container: true })).body.thing;
  const camper = (await call('POST', '/api/things', { name: 'Camper', is_container: true })).body.thing;
  const doos = (await call('POST', '/api/things', { name: 'Doos 3', is_container: true, parent_id: camper.id })).body.thing;
  const lamp = (await call('POST', '/api/things', { name: 'Hoofdlamp', quantity: 3, parent_id: schuur.id })).body.thing;
  assert.deepEqual((await call('GET', `/api/things/${lamp.id}`)).body.thing.elsewhere, []);

  const r = await call('POST', `/api/things/${lamp.id}/split`, { quantity: 1, parent_id: doos.id });
  assert.equal(r.status, 200);
  await call('POST', '/api/things', { name: ' hoofdlamp ', quantity: 2 });
  await call('POST', '/api/things', { name: 'Hoofdlamp', is_container: true });

  const t = (await call('GET', `/api/things/${lamp.id}`)).body.thing;
  assert.equal(t.quantity, 2);
  assert.equal(t.elsewhere.length, 2, 'container met dezelfde naam telt niet mee');
  const inDoos = t.elsewhere.find((x) => x.path.length);
  assert.equal(inDoos.quantity, 1);
  assert.deepEqual(inDoos.path.map((p) => p.name), ['Camper', 'Doos 3']);
  assert.ok(t.elsewhere.some((x) => !x.path.length && x.quantity === 2), 'hoofdniveau, naam zonder hoofdlettergevoeligheid');

  const box = (await call('GET', `/api/things/${schuur.id}`)).body.thing;
  assert.deepEqual(box.elsewhere, []);
});
