'use strict';
// 1.24.0: totaalbedrag per plek, inclusief alles wat er dieper in zit.
const test = require('node:test');
const assert = require('node:assert');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ms-v1240-'));
const { server } = require('../server/index.js');
let base, cookie = '';
const call = async (method, url, body) => {
  const res = await fetch(base + url, { method, headers: { 'x-requested-with': 'mijn-spullen', ...(cookie ? { cookie } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const sc = res.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
  return res.json();
};
const add = async (o) => (await call('POST', '/api/things', o)).thing.id;
test.before(async () => { await new Promise((r) => server.listen(0, r)); base = `http://127.0.0.1:${server.address().port}`; });
test.after(() => { server.close(); server.closeAllConnections?.(); });

test('bedrag van een plek telt alles erin mee, ook dieper', async () => {
  await call('POST', '/api/setup', { username: 'steno', password: 'langgenoeg1' });
  const zolder = await add({ name: 'Zolder', is_container: true });
  const doos = await add({ name: 'Doos 1', is_container: true, parent_id: zolder });
  const leeg = await add({ name: 'Doos 2', is_container: true, parent_id: zolder });
  const los = await add({ name: 'Zonder prijs', is_container: true });
  await add({ name: 'A', price: 19.99, quantity: 2, parent_id: doos });
  await add({ name: 'B', price: 10.1, parent_id: zolder });
  await add({ name: 'C', parent_id: los });
  const item = await add({ name: 'D', price: 5 });
  const get = async (id) => (await call('GET', `/api/things/${id}`)).thing;
  assert.equal((await get(zolder)).item_value, 50.08);
  assert.equal((await get(doos)).item_value, 39.98);
  assert.equal((await get(leeg)).item_value, 0);
  const l = await get(los); assert.equal(l.item_value, 0); assert.equal(l.has_items, true);
  assert.equal((await get(item)).item_value, undefined);
  const root = (await call('GET', '/api/things?parent=root')).things;
  assert.equal(root.find((t) => t.id === zolder).item_value, 50.08);
  assert.equal(Math.round((await call('GET', '/api/stats')).stats.total_value * 100), 5508);
});
