'use strict';
// 1.22.0: adviesprijs bij Lego, uit een nep-Brickfact met dezelfde antwoordvorm als de echte.
const test = require('node:test');
const assert = require('node:assert');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const zlib = require('node:zlib');

const SETS = 'set_num,name,year,theme_id,num_parts,img_url\n31077-1,Modular Sweet Surprises,2018,22,422,\n4729-1,Dumbledore,2002,22,446,\n60050-1,Train Station,2014,22,423,\n';
const rb = http.createServer((req, res) => res.end(zlib.gzipSync(req.url.includes('sets') ? SETS : 'id,name,parent_id\n22,Creator,\n')));
const PRICES = { 31077: 34.99, 60050: 49.99, 4729: null, 10326: 299.99 };
const asked = [];
let down = false, busy = 0;
const bf = http.createServer(async (req, res) => {
  let s = ''; for await (const c of req) s += c;
  const { params } = JSON.parse(s);
  const id = params.arguments.set_id;
  assert.equal(params.arguments.market, 'NL');
  asked.push(id);
  if (down) { res.statusCode = 503; return res.end('weg'); }
  if (busy > 0) { busy--; res.statusCode = 429; res.setHeader('Retry-After', '1'); return res.end(); }
  const result = id in PRICES ? { structuredContent: { set_id: id, currency: 'EUR', rrp: PRICES[id] }, content: [] }
    : { isError: true, content: [{ type: 'text', text: '{"error":"set_not_found"}' }] };
  res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ jsonrpc: '2.0', id: 1, result }));
});

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ms-v1220-'));
let server, base, cookie = '';
const call = async (method, url, body) => {
  const res = await fetch(base + url, { method, headers: { 'x-requested-with': 'mijn-spullen', ...(cookie ? { cookie } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const sc = res.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
  return { status: res.status, body: await res.json() };
};
const add = async (o) => (await call('POST', '/api/things', o)).body.thing.id;
const get = async (id) => (await call('GET', `/api/things/${id}`)).body.thing;
const finish = async () => { for (let i = 0; i < 100; i++) { const { job } = (await call('GET', '/api/lego-prices')).body; if (!job.running) return job; await new Promise((r) => setTimeout(r, 50)); } throw new Error('ronde blijft hangen'); };

test.before(async () => {
  await Promise.all([rb, bf].map((s) => new Promise((r) => s.listen(0, r))));
  process.env.LEGO_DATA_URL = `http://127.0.0.1:${rb.address().port}`;
  process.env.LEGO_PRICE_URL = `http://127.0.0.1:${bf.address().port}/mcp`;
  process.env.LEGO_PRICE_PAUSE_MS = '5';
  ({ server } = require('../server/index.js'));
  await new Promise((r) => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
  await call('POST', '/api/setup', { username: 'steno', password: 'langgenoeg1' });
});
test.after(() => { for (const s of [server, rb, bf]) { s.close(); s.closeAllConnections?.(); } });

test('setnummer voor de prijs: bij twijfel geen', () => {
  const { priceSetNumber: n } = require('../server/legoprice');
  assert.equal(n('10326 Natuurhistorisch museum'), '10326');
  assert.equal(n('Lego 4729 Dumbledore'), '4729');
  assert.equal(n('10356 Star Trek NCC-1701'), '10356');
  assert.equal(n('Boot 60266-1'), '60266');
  assert.equal(n('60050-2 variant'), null);
  assert.equal(n('Ninjago 71730+71731'), null);
  assert.equal(n('Adventskalender 2024'), null);
  assert.equal(n('Jazz Club'), null);
});

test('opzoeken geeft de adviesprijs, en werkt ook als de prijsbron weg is', async () => {
  down = true;
  const a = await call('GET', '/api/lego/31077');
  assert.equal(a.status, 200); assert.equal(a.body.set.price, null);
  down = false;
  assert.equal((await call('GET', '/api/lego/31077')).body.set.price, 34.99);
  assert.equal((await call('GET', '/api/lego/4729')).body.set.price, null);
});

test('aanvullen: alleen lege prijzen van Lego-items, met één regel in de activiteit', async () => {
  const lego = (await call('POST', '/api/tags', { name: 'Lego', color: '#e53935' })).body.id;
  const sub = (await call('POST', '/api/tags', { name: 'Modular', color: '#e53935', parent_id: lego })).body.id;
  const museum = await add({ name: '10326 Museum', tag_ids: [sub] });
  const own = await add({ name: '60050 Station', tag_ids: [lego], price: 12.5 });
  const emptyBox = await add({ name: '60050 Station doos', tag_ids: [lego], condition: 'empty' });
  const old = await add({ name: '4729 Dumbledore', tag_ids: [lego] });
  const none = await add({ name: '99999 Onbekend', tag_ids: [lego] });
  const loose = await add({ name: 'Losse steentjes', tag_ids: [lego] });
  const other = await add({ name: '31077 geen tag' });
  const before = (await get(museum)).version;
  const r = (await call('GET', '/api/lego-prices')).body;
  assert.equal(r.count, 3);
  assert.deepEqual(r.unclear.map((x) => x.id), [loose]);
  busy = 1;
  await call('POST', '/api/lego-prices');
  const job = await finish();
  assert.equal(job.error, null); assert.equal(job.filled, 1); assert.equal(job.done, 3);
  assert.deepEqual(job.missing.map((x) => x.id).sort(), [old, none].sort());
  const m = await get(museum);
  assert.equal(m.price, 299.99); assert.equal(m.version, before + 1);
  assert.equal((await get(own)).price, 12.5);
  for (const id of [emptyBox, old, none, loose, other]) assert.equal((await get(id)).price, null);
  const acts = (await call('GET', '/api/activity')).body;
  assert.equal(JSON.stringify(acts).split('adviesprijs in (Brickfact)').length - 1, 1);
});

test('bron onbereikbaar: ronde stopt met een melding', async () => {
  down = true;
  const lego = (await call('GET', '/api/tags')).body.tags.find((t) => t.name === 'Lego').id;
  const id = await add({ name: '70000 Iets', tag_ids: [lego] });
  const from = asked.length;
  await call('POST', '/api/lego-prices');
  const job = await finish();
  assert.match(job.error, /503/); assert.equal(asked.length - from, 4);
  assert.equal((await get(id)).price, null);
  down = false;
});

test('Lego-sets aanvullen zet de prijs, maar niet over een eigen prijs heen', async () => {
  const a = await add({ name: '60050' }), b = await add({ name: '31077', price: 5 });
  await call('POST', '/api/lego-apply', { ids: [a, b] });
  assert.equal((await get(a)).price, 49.99); assert.equal((await get(b)).price, 5);
});
