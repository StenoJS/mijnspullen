'use strict';
// 1.10.0: spoelplaatjes in de kleur uit Spoolman. Alleen zonder eigen foto, vervangen bij nieuwe kleur of vulling,
// niet terug als je het zelf weghaalt.
const test = require('node:test');
const assert = require('node:assert');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { spoolArt, render } = require('../server/spoolart');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ms-v110-'));
let server, base, fake, fakeUrl;
let spools = [];
const spool = (id, o = {}) => ({
  id, archived: false, location: null, comment: '', remaining_weight: o.left ?? 1000, initial_weight: 1000,
  filament: { id, name: o.name || 'Kleur', material: o.material || 'PLA', vendor: { name: 'Merk' }, color_hex: o.hex ?? '61C680', multi_color_hexes: o.multi, multi_color_direction: o.dir },
});
const PNG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

test.before(async () => {
  fake = http.createServer((req, res) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(spools)); });
  await new Promise((r) => fake.listen(0, r));
  fakeUrl = `http://127.0.0.1:${fake.address().port}`;
  ({ server } = require('../server/index.js'));
  await new Promise((r) => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => { server.close(); server.closeAllConnections?.(); fake.close(); });

test('spoelplaatje: sleutel en PNG', () => {
  const a = spoolArt(spool(1, { left: 600 }));
  assert.deepStrictEqual([a.colors, a.level, a.finish], [['61C680'], 3, 'normal']);
  assert.strictEqual(spoolArt(spool(1, { left: 0 })).level, 0);
  assert.strictEqual(spoolArt(spool(1, { material: 'PLA Matte' })).finish, 'matte');
  const m = spoolArt(spool(2, { hex: null, multi: '8e44ad, F48FB1,xyz,#3B82F6', dir: 'coaxial', material: 'Silk PLA' }));
  assert.deepStrictEqual([m.colors, m.dir, m.finish], [['8E44AD', 'F48FB1', '3B82F6'], 'coaxial', 'silk']);
  const png = render(a, 64);
  assert.ok(png.subarray(0, 8).equals(PNG));
  assert.strictEqual(png.readUInt32BE(16), 64);
});

test('sync zet plaatjes, vervangt alleen de eigen, raakt foto\'s niet aan', async () => {
  let cookie = '';
  const a = async (method, url, body, raw) => {
    const res = await fetch(base + url, { method, headers: { 'x-requested-with': 'mijn-spullen', ...(cookie ? { cookie } : {}), ...(body ? { 'content-type': raw ? 'image/png' : 'application/json' } : {}) }, body: body ? (raw ? body : JSON.stringify(body)) : undefined });
    const sc = res.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    const ct = res.headers.get('content-type') || '';
    return { status: res.status, body: ct.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer()), ct };
  };
  await a('POST', '/api/setup', { username: 'steno', display_name: 'Steno', password: 'langgenoeg1' });
  await a('PUT', '/api/integrations/spoolman', { url: fakeUrl });
  spools = [spool(1), spool(2, { name: 'Multi', hex: null, multi: '8E44AD,F48FB1,FFD43B' }), spool(3, { name: 'Eigen foto' })];
  let r = (await a('POST', '/api/integrations/spoolman/sync')).body.result;
  assert.deepStrictEqual([r.created, r.images], [3, 3]);
  const list = (await a('GET', '/api/things?q=Merk&limit=50')).body.things;
  const get = async (name) => (await a('GET', `/api/things/${list.find((t) => t.name.endsWith(name)).id}`)).body.thing;
  const t1 = await get('Kleur');
  assert.strictEqual(t1.images.length, 1);
  const img = await a('GET', `/api/images/${t1.images[0].id}?thumb=1`);
  assert.strictEqual(img.ct, 'image/png');
  assert.ok(img.body.subarray(0, 8).equals(PNG));
  assert.match((await get('Multi')).description, /kleuren #8E44AD #F48FB1 #FFD43B/);

  // eigen foto erbij bij item 3, plaatje weg bij item 2, item 1 wordt bijna leeg en krijgt een andere kleur
  const t3 = await get('Eigen foto');
  await a('DELETE', `/api/images/${t3.images[0].id}`);
  const own = render(spoolArt(spool(9, { hex: 'FF0000' })), 32);
  assert.strictEqual((await a('POST', `/api/things/${t3.id}/images`, own, true)).status, 200);
  const t2 = await get('Multi');
  await a('DELETE', `/api/images/${t2.images[0].id}`);
  spools[0].remaining_weight = 100; spools[0].filament.color_hex = '0078BF';
  spools[2].filament.color_hex = '000000';
  r = (await a('POST', '/api/integrations/spoolman/sync')).body.result;
  assert.strictEqual(r.images, 1, 'alleen item 1 krijgt een nieuw plaatje');
  const t1b = await get('Kleur');
  assert.strictEqual(t1b.images.length, 1);
  assert.notStrictEqual(t1b.images[0].id, t1.images[0].id, 'nieuw id, zodat de browser niet het oude toont');
  assert.strictEqual((await a('GET', `/api/images/${t1.images[0].id}`)).status, 404, 'oud plaatje opgeruimd');
  assert.strictEqual((await get('Multi')).images.length, 0, 'zelf weggehaald: komt niet terug');
  const t3b = await get('Eigen foto');
  assert.strictEqual(t3b.images.length, 1, 'eigen foto blijft de enige');
  assert.notStrictEqual(t3b.images[0].id, t3.images[0].id);

  // niets veranderd: geen nieuw plaatje
  r = (await a('POST', '/api/integrations/spoolman/sync')).body.result;
  assert.deepStrictEqual([r.images, r.updated, r.unchanged], [0, 0, 3]);
});
