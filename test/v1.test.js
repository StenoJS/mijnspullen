'use strict';
// 1.0: zoeken op meerdere tags tegelijk (standaard EN, met tagmode=any OF).
const test = require('node:test');
const assert = require('node:assert');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ms-v1-'));
const { server } = require('../server/index.js');
let base, cookie = '';
test.before(async () => { await new Promise((r) => server.listen(0, r)); base = `http://127.0.0.1:${server.address().port}`; });
test.after(() => { server.close(); server.closeAllConnections?.(); });

async function a(method, url, body) {
  const res = await fetch(base + url, { method, headers: { 'x-requested-with': 'mijn-spullen', ...(cookie ? { cookie } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const sc = res.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
  return { status: res.status, body: await res.json() };
}
const names = async (qs) => (await a('GET', '/api/things?' + qs)).body.things.map((t) => t.name).sort();

test('zoeken op meerdere tags: alle samen, één van, subtags en rommel in de lijst', async () => {
  assert.equal((await a('POST', '/api/setup', { username: 'steno', password: 'langgenoeg1' })).status, 200);
  const lego = (await a('POST', '/api/tags', { name: 'Lego' })).body.id;
  const trein = (await a('POST', '/api/tags', { name: 'Treinen', parent_id: lego })).body.id;
  const kerst = (await a('POST', '/api/tags', { name: 'Kerst' })).body.id;
  const zolder = (await a('POST', '/api/tags', { name: 'Zolder' })).body.id;
  await a('POST', '/api/things', { name: 'Kersttrein', tag_ids: [trein, kerst] });
  await a('POST', '/api/things', { name: 'Kerstdorp Lego', tag_ids: [lego, kerst, zolder] });
  await a('POST', '/api/things', { name: 'Kerstballen', tag_ids: [kerst, zolder] });
  await a('POST', '/api/things', { name: 'Brandweer', tag_ids: [lego] });

  assert.deepEqual(await names(`tag=${kerst}`), ['Kerstballen', 'Kerstdorp Lego', 'Kersttrein'], 'één tag werkt als vroeger');
  assert.deepEqual(await names(`tag=${lego},${kerst}`), ['Kerstdorp Lego', 'Kersttrein'], 'EN, en de subtag Treinen telt mee voor Lego');
  assert.deepEqual(await names(`tag=${lego},${kerst},${zolder}`), ['Kerstdorp Lego']);
  assert.deepEqual(await names(`tag=${trein},${zolder}`), []);
  assert.deepEqual(await names(`tag=${trein},${zolder}&tagmode=any`), ['Kerstballen', 'Kerstdorp Lego', 'Kersttrein'], 'OF');
  assert.deepEqual(await names(`tag=${lego},${kerst}&q=dorp`), ['Kerstdorp Lego'], 'samen met de zoektekst');
  assert.deepEqual(await names(`tag=${kerst},${kerst},abc,`), ['Kerstballen', 'Kerstdorp Lego', 'Kersttrein'], 'dubbele en ongeldige id\'s genegeerd');
  assert.deepEqual(await names(`tag=${lego},99999`), [], 'een onbekende tag geeft niets');
});
