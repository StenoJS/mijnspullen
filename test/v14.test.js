'use strict';
// 1.4.0: lege (opgevouwen) dozen voorstellen bij een nieuwe doos.
const test = require('node:test');
const assert = require('node:assert');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { emptyBoxes } = require('../server/boxes');

test('lege dozen: alleen genummerd en zonder inhoud, opgevouwen eerst', () => {
  const c = (id, name, children, parent_name) => ({ id, name, is_container: 1, children, parent_name, parent_id: parent_name ? 99 : null });
  const r = emptyBoxes([c(1, 'Doos 140', 0, 'Zolder'), c(2, 'Doos 131', 0, 'Opgevouwen dozen'), c(3, 'Doos 120', 2, 'Opgevouwen dozen'),
    c(4, 'Zolderkast', 0, null), c(5, 'Doos 101', 0, null), { id: 6, name: 'Doos 7', is_container: 0, children: 0 }, c(7, 'Doos 150', null, null)]);
  assert.deepStrictEqual(r.map((b) => b.number), [131, 101, 140]);
  assert.strictEqual(r[0].folded, true);
  assert.strictEqual(r[0].where, 'Opgevouwen dozen');
  assert.strictEqual(r[1].where, null);
});

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ms-v14-'));
let server, base;
test.before(async () => {
  ({ server } = require('../server/index.js'));
  await new Promise((r) => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => { server.close(); server.closeAllConnections?.(); });

test('API geeft lege dozen en hergebruiken verplaatst de doos', async () => {
  let cookie = '';
  const a = async (method, url, body) => {
    const res = await fetch(base + url, { method, headers: { 'x-requested-with': 'mijn-spullen', ...(cookie ? { cookie } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const sc = res.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    return { status: res.status, body: await res.json() };
  };
  await a('POST', '/api/setup', { username: 'steno', display_name: 'Steno', password: 'langgenoeg1' });
  const mk = async (body) => (await a('POST', '/api/things', body)).body.thing;
  const folded = await mk({ name: 'Opgevouwen dozen', is_container: true });
  const zolder = await mk({ name: 'Zolder', is_container: true });
  const d131 = await mk({ name: 'Doos 131', is_container: true, parent_id: folded.id });
  const d140 = await mk({ name: 'Doos 140', is_container: true, parent_id: zolder.id });
  const d150 = await mk({ name: 'Doos 150', is_container: true, parent_id: zolder.id });
  await mk({ name: 'Kerstballen', parent_id: d150.id });
  let r = (await a('GET', '/api/boxes/numbers')).body;
  assert.deepStrictEqual(r.empty.map((b) => b.name), ['Doos 131', 'Doos 140']);
  assert.strictEqual(r.empty[0].folded, true);
  assert.strictEqual(r.empty[0].where, 'Opgevouwen dozen');
  assert.deepStrictEqual(r.used, [131, 140, 150]);
  // Hergebruiken: de app verplaatst de doos naar de huidige plek.
  assert.strictEqual((await a('PATCH', `/api/things/${d131.id}`, { parent_id: zolder.id })).status, 200);
  await mk({ name: 'Slingers', parent_id: d131.id });
  r = (await a('GET', '/api/boxes/numbers')).body;
  assert.deepStrictEqual(r.empty.map((b) => b.name), ['Doos 140']);
});
