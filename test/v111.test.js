'use strict';
// 1.11.0: een spoel die in Spoolman gearchiveerd wordt, gaat bij de sync naar de prullenbak. Terugzetten in Spoolman
// maakt hem opnieuw aan; een lege (niet gearchiveerde) spoel houdt aantal 0.
const test = require('node:test');
const assert = require('node:assert');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ms-v111-'));
let server, base, fake, fakeUrl;
let spools = [];
const spool = (id, o = {}) => ({
  id, archived: !!o.archived, location: o.location ?? 'AMS A4', comment: '', remaining_weight: o.left ?? 1000, initial_weight: 1000,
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

test('gearchiveerde spoel naar de prullenbak, terugzetten maakt hem opnieuw aan', async () => {
  let cookie = '';
  const a = async (method, url, body) => {
    const res = await fetch(base + url, { method, headers: { 'x-requested-with': 'mijn-spullen', ...(cookie ? { cookie } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const sc = res.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    return { status: res.status, body: await res.json() };
  };
  await a('POST', '/api/setup', { username: 'steno', display_name: 'Steno', password: 'langgenoeg1' });
  await a('PUT', '/api/integrations/spoolman', { url: fakeUrl });
  spools = [spool(77), spool(79, { location: 'AMS B2' }), spool(80, { location: 'Doos 119' })];
  let r = (await a('POST', '/api/integrations/spoolman/sync')).body.result;
  assert.deepStrictEqual([r.created, r.removed], [3, 0]);
  const count = async () => (await a('GET', '/api/things?q=Anycubic&limit=50')).body.things.length;
  assert.strictEqual(await count(), 3);

  // #77 op en gearchiveerd, #79 leeg maar nog actief
  spools[0].archived = true; spools[0].remaining_weight = 0; spools[0].location = null;
  spools[1].remaining_weight = 0;
  r = (await a('POST', '/api/integrations/spoolman/sync')).body.result;
  assert.strictEqual(r.removed, 1);
  assert.strictEqual(await count(), 2);
  const left = (await a('GET', '/api/things?q=Anycubic&limit=50')).body.things;
  assert.deepStrictEqual(left.map((t) => t.quantity).sort(), [0, 1], 'lege actieve spoel houdt aantal 0');
  const trash = (await a('GET', '/api/trash')).body.items;
  assert.strictEqual(trash.length, 1);
  assert.strictEqual(trash[0].name, 'Anycubic PLA Groen');
  const act = (await a('GET', '/api/activity?limit=50')).body.activity.map((x) => x.summary).join('\n');
  assert.match(act, /Spoolman-sync verwijderde "Anycubic PLA Groen" \(spoel #77 gearchiveerd in Spoolman\)/);
  assert.match(act, /1 gearchiveerde spoel naar de prullenbak/);

  // nog een keer syncen: niets meer te doen
  r = (await a('POST', '/api/integrations/spoolman/sync')).body.result;
  assert.deepStrictEqual([r.removed, r.created, r.skipped], [0, 0, 1]);

  // terugzetten in Spoolman: komt opnieuw
  spools[0].archived = false; spools[0].remaining_weight = 500; spools[0].location = 'Kalax links';
  r = (await a('POST', '/api/integrations/spoolman/sync')).body.result;
  assert.strictEqual(r.created, 1);
  assert.strictEqual(await count(), 3);
});
