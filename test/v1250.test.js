'use strict';
// 1.25.0: Brickset als tweede bron voor Lego-prijzen (nep-servers met de gedocumenteerde antwoordvorm).
const test = require('node:test');
const assert = require('node:assert');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');

let bfMode = 'busy', bfHits = 0;
const bs = { calls: [], limit: false };
const body = async (req) => { let s = ''; for await (const c of req) s += c; return s; };
const bf = http.createServer(async (req, res) => {
  const id = JSON.parse(await body(req)).params.arguments.set_id; bfHits++;
  if (bfMode === 'busy') { res.statusCode = 429; res.setHeader('Retry-After', '60'); return res.end('{"error":"busy"}'); }
  res.end(JSON.stringify({ result: { structuredContent: { set_id: id, currency: 'EUR', rrp: id === 10326 ? 299.99 : null } } }));
});
const DB = { 10326: { DE: { retailPrice: 309.99 }, US: { retailPrice: 299.99 } }, 31077: { DE: { retailPrice: 34.99 } }, 4709: { US: { retailPrice: 89.99 }, DE: {} } };
const bsrv = http.createServer(async (req, res) => {
  const f = new URLSearchParams(await body(req)), method = req.url.split('/').pop();
  assert.ok(!req.url.includes('goed'), 'sleutel niet in het adres');
  bs.calls.push([method, f.get('params')]);
  const out = (o) => res.end(JSON.stringify(o));
  if (f.get('apiKey') !== 'goed') return out({ status: 'error', message: 'Invalid API key' });
  if (method === 'checkKey') return out({ status: 'success' });
  if (bs.limit) return out({ status: 'error', message: 'API limit exceeded' });
  const nums = JSON.parse(f.get('params')).setNumber.split(',').map((x) => x.replace(/-1$/, ''));
  const sets = nums.filter((n) => DB[n]).map((n) => ({ number: n, numberVariant: 1, LEGOCom: DB[n] }));
  out({ status: 'success', matches: sets.length, sets });
});

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ms-v1250-'));
let server, base, cookie = '', createLegoPrice;
const call = async (method, url, b) => {
  const res = await fetch(base + url, { method, headers: { 'x-requested-with': 'mijn-spullen', ...(cookie ? { cookie } : {}), ...(b ? { 'content-type': 'application/json' } : {}) }, body: b ? JSON.stringify(b) : undefined });
  const sc = res.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
  return { status: res.status, body: await res.json() };
};
test.before(async () => {
  await Promise.all([bf, bsrv].map((s) => new Promise((r) => s.listen(0, r))));
  process.env.LEGO_PRICE_URL = `http://127.0.0.1:${bf.address().port}/mcp`;
  process.env.BRICKSET_URL = `http://127.0.0.1:${bsrv.address().port}/api/v3.asmx`;
  process.env.LEGO_PRICE_PAUSE_MS = '5';
  ({ createLegoPrice } = require('../server/legoprice'));
  ({ server } = require('../server/index.js'));
  await new Promise((r) => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
  await call('POST', '/api/setup', { username: 'steno', password: 'langgenoeg1' });
});
test.after(() => { for (const s of [server, bf, bsrv]) { s.close(); s.closeAllConnections?.(); } });

test('Brickfact druk: Brickset geeft de Duitse prijs, anders de Amerikaanse, en Brickfact wordt even met rust gelaten', async () => {
  bfMode = 'busy'; bfHits = 0;
  const l = createLegoPrice({ bricksetKey: () => 'goed' });
  assert.equal(await l.lookup('10326'), 309.99);
  assert.equal(await l.lookup('4709'), 89.99);
  assert.equal(await l.lookup('99999'), null);
  assert.equal(bfHits, 1);
  const n = bs.calls.length; await l.lookup('10326'); assert.equal(bs.calls.length, n, 'antwoord wordt onthouden');
});
test('Brickfact werkt: die prijs gaat voor; kent hij hem niet, dan Brickset', async () => {
  bfMode = 'ok';
  const l = createLegoPrice({ bricksetKey: () => 'goed' });
  assert.equal(await l.lookup('10326'), 299.99);
  assert.equal(await l.lookup('31077'), 34.99);
});
test('daglimiet geeft een duidelijke fout; zonder sleutel blijft de fout van Brickfact', async () => {
  bfMode = 'busy'; bs.limit = true;
  await assert.rejects(createLegoPrice({ bricksetKey: () => 'goed' }).lookup('31077'), /daglimiet/);
  await assert.rejects(createLegoPrice().lookup('31077'), /te druk/);
  bs.limit = false;
});
test('sleutel instellen: foute wordt geweigerd, goede komt niet terug naar de app; de ronde vraagt alles in één keer', async () => {
  const no = await call('PUT', '/api/integrations/brickset', { key: 'fout' });
  assert.equal(no.status, 400); assert.match(no.body.error, /kent deze sleutel niet/);
  assert.deepEqual((await call('GET', '/api/integrations/brickset')).body, { configured: false });
  assert.deepEqual((await call('PUT', '/api/integrations/brickset', { key: 'goed' })).body, { configured: true });
  assert.deepEqual((await call('GET', '/api/integrations/brickset')).body, { configured: true });
  const lego = (await call('POST', '/api/tags', { name: 'Lego', color: '#e53935' })).body.id;
  const ids = [];
  for (const name of ['10326 Museum', '31077 Sweet', '4709 Hogwarts']) ids.push((await call('POST', '/api/things', { name, tag_ids: [lego] })).body.thing.id);
  const from = bs.calls.length;
  await call('POST', '/api/lego-prices');
  let job; do { await new Promise((r) => setTimeout(r, 30)); ({ job } = (await call('GET', '/api/lego-prices')).body); } while (job.running);
  assert.equal(job.filled, 3); assert.equal(job.error, null);
  assert.equal(bs.calls.length - from, 1);
  assert.equal((await call('GET', `/api/things/${ids[2]}`)).body.thing.price, 89.99);
  assert.deepEqual((await call('PUT', '/api/integrations/brickset', { key: '' })).body, { configured: false });
});
test('sleutel uit de stack werkt ook', async () => {
  process.env.BRICKSET_KEY = 'goed';
  assert.deepEqual((await call('GET', '/api/integrations/brickset')).body, { configured: true, stack: true });
  delete process.env.BRICKSET_KEY;
});
