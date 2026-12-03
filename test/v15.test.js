'use strict';
// 1.5.0: naar rechts vegen = verplaatsen. De lijst stuurt PATCH {parent_id, version} met de versie die hij kent;
// na +/- in de lijst moet die versie kloppen (adjust geeft hem terug), en ongedaan maken zet het terug.
const test = require('node:test');
const assert = require('node:assert');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ms-v15-'));
let server, base;
test.before(async () => {
  ({ server } = require('../server/index.js'));
  await new Promise((r) => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => { server.close(); server.closeAllConnections?.(); });

test('veeg-verplaatsen: versie na +/- klopt, item verhuist, ongedaan maken zet terug', async () => {
  let cookie = '';
  const a = async (method, url, body) => {
    const res = await fetch(base + url, { method, headers: { 'x-requested-with': 'mijn-spullen', ...(cookie ? { cookie } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const sc = res.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    return { status: res.status, body: await res.json() };
  };
  await a('POST', '/api/setup', { username: 'steno', display_name: 'Jeroen', password: 'langgenoeg1' });
  const zolder = (await a('POST', '/api/things', { name: 'Zolder', is_container: true })).body.thing;
  const doos = (await a('POST', '/api/things', { name: 'Doos 7', is_container: true, parent_id: zolder.id })).body.thing;
  const lamp = (await a('POST', '/api/things', { name: 'Hoofdlamp', quantity: 1, parent_id: zolder.id })).body.thing;

  // Zoals de lijst: eerst + tikken, dan vegen en verplaatsen met de versie uit het adjust-antwoord.
  const adj = await a('POST', `/api/things/${lamp.id}/adjust`, { delta: 1 });
  assert.strictEqual(adj.body.thing.version, lamp.version + 1);
  const mv = await a('PATCH', `/api/things/${lamp.id}`, { parent_id: doos.id, version: adj.body.thing.version });
  assert.strictEqual(mv.status, 200);
  assert.strictEqual(mv.body.thing.parent_id, doos.id);
  assert.deepStrictEqual(mv.body.thing.path.map((p) => p.name), ['Zolder', 'Doos 7'], 'pad voor de melding');
  const act = (await a('GET', '/api/activity?limit=1')).body.activity[0];
  assert.strictEqual(act.action, 'move');

  // Met een oude versie: conflict in plaats van stil overschrijven.
  const old = await a('PATCH', `/api/things/${lamp.id}`, { parent_id: zolder.id, version: lamp.version });
  assert.strictEqual(old.status, 409);

  // Ongedaan maken (zonder versie) zet hem terug.
  const back = await a('PATCH', `/api/things/${lamp.id}`, { parent_id: zolder.id });
  assert.strictEqual(back.body.thing.parent_id, zolder.id);

  // Een doos niet in zichzelf.
  const self = await a('PATCH', `/api/things/${zolder.id}`, { parent_id: doos.id });
  assert.strictEqual(self.status, 400);
});
