'use strict';
// 1.9.0: containers krijgen has_items (ergens eronder minstens één item), zodat de app lege plekken bij bladeren verbergt.
const test = require('node:test');
const assert = require('node:assert');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ms-v190-'));
let server, base;
test.before(async () => {
  ({ server } = require('../server/index.js'));
  await new Promise((r) => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => { server.close(); server.closeAllConnections?.(); });

test('has_items: leeg, alleen lege dozen erin, item diep erin, item met aantal 0', async () => {
  let cookie = '';
  const a = async (method, url, body) => {
    const res = await fetch(base + url, { method, headers: { 'x-requested-with': 'mijn-spullen', 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: body && JSON.stringify(body) });
    const sc = res.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    return { status: res.status, body: await res.json() };
  };
  await a('POST', '/api/setup', { username: 'steno', display_name: 'Jeroen', password: 'langgenoeg1' });
  const mk = async (b) => (await a('POST', '/api/things', b)).body.thing;
  const kantoor = await mk({ name: 'Kantoor', is_container: true });
  const zolder = await mk({ name: 'Zolder', is_container: true });
  const doos = await mk({ name: 'Doos 101', is_container: true, parent_id: zolder.id });
  const binnen = await mk({ name: 'Doos 102', is_container: true, parent_id: doos.id });
  const schuur = await mk({ name: 'Schuur', is_container: true });
  await mk({ name: 'Album 67', quantity: 0, parent_id: schuur.id });

  const root = (await a('GET', '/api/things?parent=root')).body.things;
  const by = (n) => root.find((t) => t.name === n);
  assert.strictEqual(by('Kantoor').has_items, false, 'helemaal leeg');
  assert.strictEqual(by('Zolder').has_items, false, 'alleen lege dozen erin');
  assert.strictEqual(by('Schuur').has_items, true, 'item met aantal 0 telt als inhoud');

  await mk({ name: 'Kerstballen', parent_id: binnen.id });
  const root2 = (await a('GET', '/api/things?parent=root')).body.things;
  assert.strictEqual(root2.find((t) => t.name === 'Zolder').has_items, true, 'item twee dozen diep');
  const kids = (await a('GET', `/api/things?parent=${zolder.id}`)).body.things;
  assert.strictEqual(kids[0].has_items, true);
  const item = (await a('GET', '/api/things?q=kerstballen')).body.things[0];
  assert.strictEqual(item.has_items, undefined, 'alleen containers krijgen het veld');
  // Zoeken vindt de lege ruimte gewoon.
  assert.strictEqual((await a('GET', '/api/things?q=kantoor')).body.things.length, 1);
  void kantoor;
});
