'use strict';
// 1.1.0: vrije doosnummers bij een nieuwe doos.
const test = require('node:test');
const assert = require('node:assert');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { boxNumber, boxNumbers } = require('../server/boxes');

test('doosnummer uit de naam halen', () => {
  assert.strictEqual(boxNumber('Doos 101'), 101);
  assert.strictEqual(boxNumber('doos #7'), 7);
  assert.strictEqual(boxNumber('Box 12 kabels'), 12);
  assert.strictEqual(boxNumber('42'), 42);
  assert.strictEqual(boxNumber('Doos kabels'), null);
  assert.strictEqual(boxNumber('Kast 2'), null);
  assert.strictEqual(boxNumber('Doos 123456'), null);
});

test('vrije nummers, volgende en dubbelen', () => {
  const c = (id, name) => ({ id, name, is_container: 1 });
  const r = boxNumbers([c(1, 'Doos 101'), c(2, 'Doos 102'), c(3, 'Doos 105'), c(4, 'Doos 107'), c(5, 'Doos 102'), c(6, 'Zolder'), { id: 7, name: 'Doos 103', is_container: 0 }]);
  assert.deepStrictEqual(r.used, [101, 102, 105, 107]);
  assert.deepStrictEqual(r.free, [[103, 104], [106, 106]]);
  assert.strictEqual(r.next, 108);
  assert.deepStrictEqual(r.doubles, [102]);
  assert.strictEqual(r.boxes[102].length, 2);
  assert.deepStrictEqual(boxNumbers([]), { used: [], free: [], next: 1, doubles: [], boxes: {} });
});

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ms-v11-'));
let server, base;
test.before(async () => {
  ({ server } = require('../server/index.js'));
  await new Promise((r) => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => { server.close(); server.closeAllConnections?.(); });

test('API geeft vrije doosnummers', async () => {
  let cookie = '';
  const a = async (method, url, body) => {
    const res = await fetch(base + url, { method, headers: { 'x-requested-with': 'mijn-spullen', ...(cookie ? { cookie } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const sc = res.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    return { status: res.status, body: await res.json() };
  };
  await a('POST', '/api/setup', { username: 'steno', display_name: 'Steno', password: 'langgenoeg1' });
  for (const name of ['Doos 1', 'Doos 2', 'Doos 5']) await a('POST', '/api/things', { name, is_container: true });
  const d = (await a('POST', '/api/things', { name: 'Doos 4', is_container: true })).body.thing;
  await a('DELETE', `/api/things/${d.id}`); // in de prullenbak: nummer is weer vrij
  const r = await a('GET', '/api/boxes/numbers');
  assert.strictEqual(r.status, 200);
  assert.deepStrictEqual(r.body.used, [1, 2, 5]);
  assert.deepStrictEqual(r.body.free, [[3, 4]]);
  assert.strictEqual(r.body.next, 6);
});
