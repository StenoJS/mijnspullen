'use strict';
// 1.17.0: themakleur per gebruiker.
const test = require('node:test');
const assert = require('node:assert');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const DIR = process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ms-v1170-'));
const { server } = require('../server/index.js');
const { openDb } = require('../server/db.js');
const pub = (f) => fs.readFileSync(path.join(__dirname, '..', 'public', f), 'utf8');
let base;
test.before(async () => { await new Promise((r) => server.listen(0, r)); base = `http://127.0.0.1:${server.address().port}`; });
test.after(() => { server.close(); server.closeAllConnections?.(); });
const call = async (method, url, body, cookie = '') => {
  const r = await fetch(base + url, { method, headers: { 'x-requested-with': 'mijn-spullen', 'content-type': 'application/json', cookie }, body: body && JSON.stringify(body) });
  return { status: r.status, data: await r.json(), cookie: (r.headers.get('set-cookie') || '').split(';')[0] };
};
const ids = [...pub('theme.js').matchAll(/\['(\w+)', '\w+', '#/g)].map((m) => m[1]);

test('kleur hoort bij de gebruiker, begint op groen en blijft na opnieuw inloggen', async () => {
  const steno = await call('POST', '/api/setup', { username: 'steno', password: 'langgenoeg1' });
  assert.equal(steno.data.user.theme, 'groen');
  await call('POST', '/api/users', { username: 'mika', password: 'langgenoeg1' }, steno.cookie);
  assert.equal((await call('PUT', '/api/me/theme', { theme: 'geel' }, steno.cookie)).status, 200);
  assert.equal((await call('GET', '/api/me', null, steno.cookie)).data.user.theme, 'geel');
  assert.equal((await call('POST', '/api/login', { username: 'steno', password: 'langgenoeg1' })).data.user.theme, 'geel');
  assert.equal((await call('POST', '/api/login', { username: 'mika', password: 'langgenoeg1' })).data.user.theme, 'groen');
  assert.equal((await call('PUT', '/api/me/theme', { theme: 'x"><b>' }, steno.cookie)).status, 400);
  assert.equal((await call('PUT', '/api/me/theme', { theme: 'geel' })).status, 401);
});

test('elke kleur in de kiezer bestaat op de server en in de stijl', async () => {
  const { cookie } = await call('POST', '/api/login', { username: 'steno', password: 'langgenoeg1' });
  assert.equal(ids.length, 7);
  for (const id of ids) {
    assert.equal((await call('PUT', '/api/me/theme', { theme: id }, cookie)).status, 200, id);
    if (id !== 'groen') assert.ok(pub('style.css').includes(`:root[data-color="${id}"]`), id);
  }
});

test('bestaande database (schema 7) krijgt de kolom erbij, gebruikers blijven gelijk', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ms-v1170-oud-'));
  const live = new DatabaseSync(path.join(DIR, 'mijn-spullen.db'));
  live.prepare('VACUUM INTO ?').run(path.join(dir, 'mijn-spullen.db')); live.close();
  const old = new DatabaseSync(path.join(dir, 'mijn-spullen.db'));
  old.exec("ALTER TABLE users DROP COLUMN theme; UPDATE meta SET value='7' WHERE key='schema_version'");
  const before = old.prepare('SELECT * FROM users').all(); old.close();
  const db = openDb(dir);
  assert.deepEqual(db.prepare('SELECT * FROM users').all().map(({ theme, ...u }) => (assert.equal(theme, null), u)), before.map((u) => ({ ...u })));
  db.close();
});
