'use strict';
// 1.7.0: Spoolman-sync. Een nep-Spoolman levert spoelen; opnieuw syncen werkt bij zonder dubbelen, zelf aangepaste
// velden blijven staan, en er wordt nooit iets verwijderd.
const test = require('node:test');
const assert = require('node:assert');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { spoolName, spoolFields, parseMap } = require('../server/spoolman');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ms-v17-'));
let server, base, fake, fakeUrl;
let spools = [];
const vendor = (name) => ({ id: 1, name });
const spool = (id, o = {}) => ({
  id, archived: false, location: o.location ?? null, comment: o.comment || '', remaining_weight: o.left ?? 1000, initial_weight: 1000,
  filament: { id, name: o.name || 'Charcoal', material: o.material || 'PLA Matte', vendor: vendor(o.vendor || 'Bambu Lab'), price: 19.99, diameter: 1.75, weight: 1000, color_hex: o.hex || '333333' },
  ...(o.archived ? { archived: true } : {}),
});

test.before(async () => {
  fake = http.createServer((req, res) => {
    if (req.url.startsWith('/api/v1/spool')) { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify(spools)); }
    res.writeHead(404); res.end();
  });
  await new Promise((r) => fake.listen(0, r));
  fakeUrl = `http://127.0.0.1:${fake.address().port}`;
  ({ server } = require('../server/index.js'));
  await new Promise((r) => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => { server.close(); server.closeAllConnections?.(); fake.close(); });

test('naam en velden uit een spoel', () => {
  assert.strictEqual(spoolName(spool(1)), 'Bambu Lab PLA Matte Charcoal');
  assert.strictEqual(spoolName(spool(2, { vendor: 'Prof. Lab', material: 'PETG', name: 'PETG Wit' })), 'Prof. Lab PETG Wit');
  const f = spoolFields(spool(3, { left: 634.26 }));
  assert.strictEqual(f.quantity, 1);
  assert.match(f.description, /634 g van 1000 g over · PLA Matte · 1,75 mm · kleur #333333 · Spoolman #3/);
  assert.strictEqual(spoolFields(spool(4, { left: 0 })).quantity, 0);
  assert.strictEqual(spoolFields(spool(5, { archived: true })).quantity, 0);
  assert.deepStrictEqual([...parseMap('Kalax links = Kalax (4L)\nzonder\n = x\nAMS=12')], [['kalax links', 'Kalax (4L)'], ['ams', '12']]);
});

test('sync: aanmaken, plekken, bijwerken zonder dubbelen, eigen wijzigingen blijven', async () => {
  let cookie = '';
  const a = async (method, url, body) => {
    const res = await fetch(base + url, { method, headers: { 'x-requested-with': 'mijn-spullen', ...(cookie ? { cookie } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const sc = res.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    return { status: res.status, body: await res.json() };
  };
  await a('POST', '/api/setup', { username: 'steno', display_name: 'Steno', password: 'langgenoeg1' });
  const zolder = (await a('POST', '/api/things', { name: 'Zolder', is_container: true })).body.thing;
  const doos = (await a('POST', '/api/things', { name: 'Doos 119', is_container: true, parent_id: zolder.id })).body.thing;
  const kalax = (await a('POST', '/api/things', { name: 'Kalax (4L) boekenkast', is_container: true, parent_id: zolder.id })).body.thing;

  // niet ingesteld: nette fout
  assert.strictEqual((await a('GET', '/api/integrations/spoolman')).body.configured, false);
  assert.strictEqual((await a('POST', '/api/integrations/spoolman/sync')).status, 502);
  assert.strictEqual((await a('PUT', '/api/integrations/spoolman', { url: 'ftp:/x' })).status, 400);
  const cfg = (await a('PUT', '/api/integrations/spoolman', { url: fakeUrl + '/api/v1/', map: 'Kalax links = Kalax (4L) boekenkast' })).body;
  assert.strictEqual(cfg.url, fakeUrl);

  spools = [
    spool(3, { vendor: 'Prof. Lab', material: 'PETG', name: 'PETG Wit', location: 'PETG bak', left: 634.26, comment: 'gewogen 4-11' }),
    spool(14, { vendor: 'Anycubic', material: 'PLA', name: 'Groen', location: 'Doos 119' }),
    spool(20, { location: 'Kalax links' }),
    spool(78, { vendor: 'Anycubic', material: 'PLA', name: 'Groen' }),
    spool(99, { archived: true, location: 'Weg' }),
  ];
  let r = (await a('POST', '/api/integrations/spoolman/sync')).body.result;
  assert.deepStrictEqual([r.total, r.created, r.updated, r.skipped], [5, 4, 0, 1]);
  assert.deepStrictEqual(r.places.sort(), ['Filament', 'PETG bak']);

  const things = (await a('GET', '/api/things?q=&limit=500')).body.things;
  const byName = (n) => things.filter((t) => t.name === n);
  const wit = byName('Prof. Lab PETG Wit')[0];
  assert.ok(wit, 'PETG Wit aangemaakt');
  assert.deepStrictEqual(wit.path.map((p) => p.name), ['Filament', 'PETG bak']);
  assert.strictEqual(wit.notes, 'gewogen 4-11');
  assert.strictEqual(wit.price, 19.99);
  assert.deepStrictEqual(byName('Anycubic PLA Groen').map((t) => t.parent_id).sort(), [doos.id, things.find((t) => t.name === 'Filament').id].sort());
  assert.strictEqual(byName('Bambu Lab PLA Matte Charcoal')[0].parent_id, kalax.id, 'via de koppeltabel');
  const tags = (await a('GET', '/api/tags')).body.tags;
  const fil = tags.find((t) => t.name === 'Filament');
  assert.ok(tags.find((t) => t.name === 'PETG' && t.parent_id === fil.id), 'materiaal als subtag');
  assert.strictEqual((await a('GET', `/api/things?tag=${fil.id}&limit=500`)).body.things.length, 4);

  // zelf naam aanpassen en een spoel verplaatsen; daarna verandert alleen het gewicht in Spoolman
  await a('PATCH', `/api/things/${wit.id}`, { name: 'Witte PETG', parent_id: zolder.id });
  spools[0].remaining_weight = 500;
  spools[1].remaining_weight = 0;
  spools[3].location = 'Doos 119';
  r = (await a('POST', '/api/integrations/spoolman/sync')).body.result;
  assert.deepStrictEqual([r.created, r.updated, r.moved, r.unchanged], [0, 3, 1, 1]);
  const wit2 = (await a('GET', `/api/things/${wit.id}`)).body.thing;
  assert.strictEqual(wit2.name, 'Witte PETG', 'eigen naam blijft');
  assert.strictEqual(wit2.parent_id, zolder.id, 'zelf verplaatst blijft staan');
  assert.match(wit2.description, /^500 g van 1000 g over/);
  const all = (await a('GET', '/api/things?q=groen&limit=500')).body.things;
  assert.ok(all.every((t) => t.parent_id === doos.id), 'locatie in Spoolman veranderd: verplaatst');
  assert.deepStrictEqual(all.map((t) => t.quantity).sort(), [0, 1], 'lege spoel: aantal 0');

  // spoel weg uit Spoolman of in Mijn Spullen verwijderd: niets verwijderen, niets opnieuw aanmaken
  await a('DELETE', `/api/things/${wit.id}`);
  spools = spools.slice(0, 2);
  r = (await a('POST', '/api/integrations/spoolman/sync')).body.result;
  assert.deepStrictEqual([r.created, r.skipped, r.gone], [0, 1, 2]);
  assert.strictEqual((await a('GET', `/api/things?tag=${fil.id}&limit=500`)).body.things.length, 3);
  const info = (await a('GET', '/api/integrations/spoolman')).body;
  assert.strictEqual(info.linked, 4);
  assert.strictEqual(info.parent_name, 'Filament');
  const act = (await a('GET', '/api/activity?limit=50')).body.activity.map((x) => x.summary).join('\n');
  assert.match(act, /Spoolman-sync voegde "Prof. Lab PETG Wit" toe \(spoel #3\)/);
  assert.match(act, /Spoolman-sync, 4 nieuw, 0 bijgewerkt/);
});
