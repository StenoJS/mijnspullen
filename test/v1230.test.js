'use strict';
// 1.23.0: totaalbedrag (prijs × aantal) van alles wat bij de zoekopdracht past.
const test = require('node:test');
const assert = require('node:assert');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ms-v1230-'));
const { server } = require('../server/index.js');
let base, cookie = '';
const call = async (method, url, body) => {
  const res = await fetch(base + url, { method, headers: { 'x-requested-with': 'mijn-spullen', ...(cookie ? { cookie } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const sc = res.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
  return res.json();
};
test.before(async () => { await new Promise((r) => server.listen(0, r)); base = `http://127.0.0.1:${server.address().port}`; });
test.after(() => { server.close(); server.closeAllConnections?.(); });

test('totaalbedrag volgt de filters en telt ook wat niet getoond wordt', async () => {
  await call('POST', '/api/setup', { username: 'steno', password: 'langgenoeg1' });
  const lego = (await call('POST', '/api/tags', { name: 'Lego', color: '#e53935' })).id;
  const sub = (await call('POST', '/api/tags', { name: 'Treinen', color: '#e53935', parent_id: lego })).id;
  await call('POST', '/api/things', { name: 'Set A', price: 19.99, quantity: 2, tag_ids: [lego] });
  await call('POST', '/api/things', { name: 'Set B', price: 10.1, tag_ids: [sub] });
  await call('POST', '/api/things', { name: 'Set C', tag_ids: [lego] });
  await call('POST', '/api/things', { name: 'Op', price: 50, quantity: 0, tag_ids: [lego] });
  await call('POST', '/api/things', { name: 'Boor', price: 100 });
  const v = async (q) => (await call('GET', `/api/things?${q}`)).value;
  assert.deepEqual(await v(`tag=${lego}`), { total: 50.08, priced: 2 });
  assert.deepEqual(await v(`tag=${lego}&limit=1`), { total: 50.08, priced: 2 });
  assert.deepEqual(await v(`tag=${sub}`), { total: 10.1, priced: 1 });
  assert.deepEqual(await v(''), { total: 150.08, priced: 3 });
  assert.deepEqual(await v('q=niets'), { total: 0, priced: 0 });
});
