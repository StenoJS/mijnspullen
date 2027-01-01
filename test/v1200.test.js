'use strict';
// 1.20.0: het aantal van een spoel volgt altijd Spoolman, ook na een handmatige aanpassing in Mijn Spullen.
const test = require('node:test');
const assert = require('node:assert');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ms-v1200-'));
let server, base, fake, fakeUrl;
let spools = [];
const spool = (id, o = {}) => ({
  id, archived: !!o.archived, location: o.location ?? 'AMS A4', comment: '', remaining_weight: 'left' in o ? o.left : 1000, initial_weight: 1000,
  filament: { id, name: o.name || 'Groen', material: 'PLA', vendor: { name: 'Anycubic' }, color_hex: '22C55E' },
});

test.before(async () => {
  fake = http.createServer((req, res) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(spools)); });
  await new Promise((r) => fake.listen(0, r));
  fakeUrl = `http://127.0.0.1:${fake.address().port}`;
  ({ server } = require('../server/index.js'));
  await new Promise((r) => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => { server.close(); server.closeAllConnections?.(); fake.close(); });

test('aantal volgt Spoolman, eigen naam blijft', async () => {
  let cookie = '';
  const a = async (method, url, body) => {
    const res = await fetch(base + url, { method, headers: { 'x-requested-with': 'mijn-spullen', ...(cookie ? { cookie } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const sc = res.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    return { status: res.status, body: await res.json() };
  };
  await a('POST', '/api/setup', { username: 'steno', display_name: 'Steno', password: 'langgenoeg1' });
  await a('PUT', '/api/integrations/spoolman', { url: fakeUrl });
  const sync = async () => (await a('POST', '/api/integrations/spoolman/sync')).body.result;
  spools = [spool(24, { name: 'Bijna vol', left: 974 }), spool(25, { name: 'Leeg', left: 0 }), spool(26, { name: 'Onbekend', left: null }), spool(27, { name: 'Doos', left: 500 })];
  await sync();
  const list = (await a('GET', '/api/things?q=Anycubic&limit=50')).body.things;
  const id = Object.fromEntries(list.map((t) => [t.name.replace('Anycubic PLA ', ''), t.id]));
  const get = async (n) => (await a('GET', `/api/things/${id[n]}`)).body.thing;
  assert.strictEqual((await get('Onbekend')).quantity, 1, 'gewicht onbekend is niet leeg');

  // met de hand aangepast terwijl er in Spoolman niets verandert
  assert.strictEqual((await a('PATCH', `/api/things/${id['Bijna vol']}`, { quantity: 0, name: 'Mijn groen' })).status, 200);
  await a('PATCH', `/api/things/${id.Leeg}`, { quantity: 1 });
  await a('PATCH', `/api/things/${id.Onbekend}`, { quantity: 0 });
  assert.strictEqual((await a('PATCH', `/api/things/${id.Doos}`, { is_container: true, quantity: 3 })).status, 200);
  const r = await sync();
  assert.strictEqual(r.updated, 2);
  const vol = await get('Bijna vol');
  assert.deepStrictEqual([vol.quantity, vol.name], [1, 'Mijn groen']);
  assert.strictEqual((await get('Leeg')).quantity, 0);
  assert.strictEqual((await get('Onbekend')).quantity, 0, 'Spoolman weet het niet: eigen aantal blijft');
  assert.strictEqual((await get('Doos')).quantity, 3, 'container: aantal blijft');
  const act = (await a('GET', '/api/activity?limit=50')).body.activity.map((x) => x.summary).join('\n');
  assert.match(act, /Spoolman-sync: "Mijn groen" aantal 1 \(volgens Spoolman\)/);

  // opnieuw syncen doet niets; raakt de spoel leeg, dan 0
  assert.strictEqual((await sync()).updated, 0);
  spools[0].remaining_weight = 0;
  await sync();
  assert.strictEqual((await get('Bijna vol')).quantity, 0);
});
