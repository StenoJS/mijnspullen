'use strict';
// 1.14.0: filter "Heb ik nog niet", zoeken zonder accenten, ingelogd blijven, spoelen nooit samenvoegen.
const test = require('node:test');
const assert = require('node:assert');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ms-v1140-'));
const { server, db } = require('../server/index.js');
let base, cookie = '';
test.before(async () => { await new Promise((r) => server.listen(0, r)); base = `http://127.0.0.1:${server.address().port}`; });
test.after(() => { server.close(); server.closeAllConnections?.(); });
async function call(method, url, body) {
  const res = await fetch(base + url, { method, headers: { 'x-requested-with': 'mijn-spullen', cookie, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body && JSON.stringify(body) });
  const sc = res.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
  return { status: res.status, setCookie: sc, body: await res.json() };
}
const add = async (b) => (await call('POST', '/api/things', b)).body.thing;
const names = async (qs) => (await call('GET', `/api/things?${qs}`)).body.things.map((t) => t.name);

test('setup', async () => { assert.equal((await call('POST', '/api/setup', { username: 'steno', password: 'langgenoeg1' })).status, 200); });

test('filter zero: alleen items met aantal 0, ook met zoektekst', async () => {
  await add({ name: 'Leeg', is_container: true });
  await add({ name: 'Album 1', quantity: 0 }); await add({ name: 'Album 2', quantity: 1 }); await add({ name: 'Melk', quantity: 0 });
  assert.deepEqual(await names('zero=1'), ['Album 1', 'Melk']);
  assert.deepEqual(await names('zero=1&q=album'), ['Album 1']);
});

test('zoeken let niet op accenten of hoofdletters, in naam en tag', async () => {
  const tag = (await call('POST', '/api/tags', { name: 'Één' })).body.id;
  await add({ name: 'CAFÉ-bord', tag_ids: [tag] });
  for (const q of ['cafe', 'café', 'CAFÉ', 'een']) assert.deepEqual(await names(`q=${encodeURIComponent(q)}`), ['CAFÉ-bord'], q);
});

test('sessie wordt bij gebruik verlengd, hooguit één keer per dag, en een verlopen sessie niet', async () => {
  assert.equal((await call('GET', '/api/me')).setCookie, null);
  const set = (days) => db.prepare('UPDATE sessions SET expires_at = ?').run(new Date(Date.now() + days * 86400e3).toISOString());
  set(3);
  assert.match((await call('GET', '/api/me')).setCookie, /ms_session=.+Expires=/);
  assert.ok(Date.parse(db.prepare('SELECT expires_at e FROM sessions').get().e) > Date.now() + 29.9 * 86400e3);
  assert.equal((await call('GET', '/api/me')).setCookie, null);
  set(-1);
  assert.equal((await call('GET', '/api/me')).status, 401);
  set(30);
});

test('spoelen uit Spoolman worden nooit samengevoegd, ook niet binnen dubbele dozen', async () => {
  const link = (id, spool) => db.prepare("INSERT INTO spoolman_links(spool_id,thing_id,synced,synced_at) VALUES(?,?,'{}','x')").run(spool, id);
  const a = await add({ name: 'Bak', is_container: true }), b = await add({ name: 'Bak', is_container: true });
  const s1 = await add({ name: 'PLA Groen', parent_id: a.id }), s2 = await add({ name: 'PLA Groen', parent_id: a.id }), s3 = await add({ name: 'PLA Groen', parent_id: b.id });
  [s1, s2, s3].forEach((s, i) => link(s.id, i + 1));
  const groups = (await call('GET', '/api/duplicates')).body.groups;
  assert.deepEqual(groups.map((g) => g.name), ['Bak']);
  assert.equal((await call('POST', '/api/duplicates/merge', { keep_id: s1.id, drop_ids: [s2.id] })).status, 400);
  assert.equal((await call('POST', '/api/duplicates/merge', { keep_id: a.id, drop_ids: [b.id] })).status, 200);
  assert.equal((await names(`parent=${a.id}`)).length, 3);
});
