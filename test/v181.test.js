'use strict';
// 1.8.1: de staat (zoals Nieuw in doos) slaat bij een bestaand item meteen op, los van de rest van het formulier.
const test = require('node:test');
const assert = require('node:assert');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ms-v181-'));
let server, base;
test.before(async () => {
  ({ server } = require('../server/index.js'));
  await new Promise((r) => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => { server.close(); server.closeAllConnections?.(); });

test('alleen staat wijzigen: rest blijft, versie +1, opslaan met die versie geeft geen conflict', async () => {
  let cookie = '';
  const a = async (method, url, body) => {
    const res = await fetch(base + url, { method, headers: { 'x-requested-with': 'mijn-spullen', 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: body && JSON.stringify(body) });
    const sc = res.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    return { status: res.status, body: await res.json() };
  };
  await a('POST', '/api/setup', { username: 'steno', display_name: 'Jeroen', password: 'langgenoeg1' });
  const tag = (await a('POST', '/api/tags', { name: 'Lego' })).body.id;
  const set = (await a('POST', '/api/things', { name: '10305 Lion Knights Castle', quantity: 2, notes: 'Zolder', tag_ids: [tag] })).body.thing;

  const r = await a('PATCH', `/api/things/${set.id}`, { condition: 'nib' });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.body.thing.condition, 'nib');
  assert.strictEqual(r.body.thing.version, set.version + 1);
  assert.strictEqual(r.body.thing.quantity, 2);
  assert.strictEqual(r.body.thing.notes, 'Zolder');
  assert.deepEqual(r.body.thing.tag_ids, [tag]);

  const saved = await a('PATCH', `/api/things/${set.id}`, { name: set.name, notes: 'Zolder, links', condition: 'nib', version: r.body.thing.version });
  assert.strictEqual(saved.status, 200, 'geen conflict na de directe opslag');

  const off = await a('PATCH', `/api/things/${set.id}`, { condition: null });
  assert.strictEqual(off.body.thing.condition, null);
});
