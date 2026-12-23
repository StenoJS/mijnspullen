'use strict';
// 1.13.2: fouten uit de grote controleronde (alles laten zien, niets stil kwijtraken, server valt niet om).
const test = require('node:test');
const assert = require('node:assert');
const os = require('node:os');
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ms-v1132-'));
process.env.TRUST_PROXY = '1';
const { server, db, jobs } = require('../server/index.js');
let base, port;
test.before(async () => { await new Promise((r) => server.listen(0, r)); port = server.address().port; base = `http://127.0.0.1:${port}`; });
test.after(() => { server.close(); server.closeAllConnections?.(); });

let cookie = '';
async function call(method, url, body, extra = {}) {
  const isRaw = Buffer.isBuffer(body);
  const res = await fetch(base + url, { method, headers: { 'x-requested-with': 'mijn-spullen', cookie, ...(body && !isRaw ? { 'content-type': 'application/json' } : {}), ...extra }, body: body ? (isRaw ? body : JSON.stringify(body)) : undefined });
  const sc = res.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
  return { status: res.status, body: (res.headers.get('content-type') || '').includes('json') ? await res.json() : null };
}
const add = async (b) => (await call('POST', '/api/things', b)).body.thing;
const raw = (text) => new Promise((resolve, reject) => {
  const s = net.connect(port, '127.0.0.1', () => s.write(text));
  let out = '';
  s.on('data', (d) => { out += d; }); s.on('close', () => resolve(out)); s.on('error', reject);
});

test('setup', async () => {
  assert.equal((await call('POST', '/api/setup', { username: 'steno', password: 'langgenoeg1' })).status, 200);
});

test('een plek met meer dan 200 items toont ze allemaal; zoeken meldt het totaal', async () => {
  const box = await add({ name: 'Albums', is_container: true });
  const ins = db.prepare("INSERT INTO things(parent_id,name,created_at,updated_at) VALUES(?,?,'2026-01-01','2026-01-01')");
  for (let i = 1; i <= 316; i++) ins.run(box.id, `Album ${String(i).padStart(3, '0')}`);
  const all = (await call('GET', `/api/things?parent=${box.id}`)).body;
  assert.equal(all.things.length, 316);
  assert.equal(all.total, 316);
  const found = (await call('GET', '/api/things?q=album&limit=200')).body;
  assert.equal(found.things.length, 200);
  assert.equal(found.total, 317);
  assert.equal((await call('GET', '/api/things?q=album&limit=400')).body.things.length, 317);
});

test('uitlenen en boodschappenlijst worden ook bij een nieuw item bewaard', async () => {
  const t = await add({ name: 'Boormachine', lent_to: 'Henk', lent_due: '2027-01-10', on_list: true });
  assert.equal(t.lent_to, 'Henk');
  assert.equal(t.lent_due, '2027-01-10');
  assert.ok(t.lent_at);
  assert.equal(t.on_list, 1);
  const u = await add({ name: 'Zaag', lent_to: '', lent_due: '2027-01-10' });
  assert.equal(u.lent_due, null);
});

test('een onmogelijk adres of een vreemde cookie laat de server niet omvallen', async () => {
  assert.match(await raw('GET // HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n'), /^HTTP\/1\.1 400/);
  const res = await fetch(`${base}/api/me`, { headers: { cookie: `ander=100%; ${cookie}` } });
  assert.equal(res.status, 200);
  assert.equal((await call('POST', '/api/things', Buffer.from('null'), { 'content-type': 'application/json' })).status, 400);
});

test('een te groot bestand geeft een duidelijke melding', async () => {
  const t = await add({ name: 'Foto' });
  const r = await call('POST', `/api/things/${t.id}/images`, Buffer.alloc(9 * 1024 * 1024, 1), { 'content-type': 'image/jpeg' });
  assert.equal(r.status, 413);
  assert.match(r.body.error, /te groot/);
});

test('inloglimiet is niet te omzeilen met een verzonnen X-Forwarded-For', async () => {
  const codes = [];
  for (let i = 0; i < 12; i++) {
    codes.push((await fetch(`${base}/api/login`, { method: 'POST', headers: { 'x-requested-with': 'mijn-spullen', 'content-type': 'application/json', 'x-forwarded-for': `10.0.0.${i}, 203.0.113.9` }, body: JSON.stringify({ username: 'steno', password: 'fout' }) })).status);
  }
  assert.equal(codes[0], 401);
  assert.equal(codes[11], 429);
});

test('zoeken vindt namen met een liggend streepje of procentteken', async () => {
  await add({ name: 'Kabel USB_C' }); await add({ name: 'Katoen 100%' });
  const q = async (s) => (await call('GET', `/api/things?q=${encodeURIComponent(s)}`)).body.things.map((t) => t.name);
  assert.deepEqual(await q('usb_c'), ['Kabel USB_C']);
  assert.deepEqual(await q('100%'), ['Katoen 100%']);
});

test('aantallen met decimalen blijven netjes', async () => {
  const t = await add({ name: 'Verf', quantity: 0.1 });
  assert.equal((await call('POST', `/api/things/${t.id}/adjust`, { delta: 0.2 })).body.thing.quantity, 0.3);
});

test('terugzetten uit de prullenbak pakt een NFC-tag niet dubbel', async () => {
  const a = await add({ name: 'Oud', nfc_id: '04:aa' });
  const del = (await call('DELETE', `/api/things/${a.id}`)).body;
  const b = await add({ name: 'Nieuw', nfc_id: '04:aa' });
  const back = (await call('POST', `/api/trash/${del.trash_id}/restore`)).body.thing;
  assert.equal(back.nfc_id, null);
  assert.deepEqual((await call('GET', '/api/things?nfc=04:aa')).body.things.map((t) => t.id), [b.id]);
});

test('bijna-op-melding: opnieuw mogelijk nadat Deel verplaatsen het aantal aanvulde', async () => {
  const p1 = await add({ name: 'Plek 1', is_container: true }), p2 = await add({ name: 'Plek 2', is_container: true });
  const src = await add({ name: 'Batterij', quantity: 10, parent_id: p1.id });
  const twin = await add({ name: 'Batterij', quantity: 1, min_quantity: 2, parent_id: p2.id });
  db.prepare("INSERT OR REPLACE INTO notified(thing_id, kind, at) VALUES(?, 'low', 'x')").run(twin.id);
  await call('POST', `/api/things/${src.id}/split`, { quantity: 5, parent_id: p2.id });
  assert.equal(db.prepare("SELECT COUNT(*) c FROM notified WHERE thing_id = ? AND kind = 'low'").get(twin.id).c, 0);
});

test('CSV-export en -import: de staat komt mee terug', async () => {
  const csv = Buffer.from('naam,locatie,staat\nLegoset,Vitrine,Nieuw in doos\nRadio,Vitrine,onzin\n');
  assert.equal((await call('POST', '/api/import.csv', csv, { 'content-type': 'text/csv' })).body.created_items, 2);
  const get = async (n) => (await call('GET', `/api/things?q=${n}`)).body.things.find((t) => t.name === n).condition;
  assert.equal(await get('Legoset'), 'nib');
  assert.equal(await get('Radio'), null);
});

test('afgebroken volledige back-up laat geen tijdelijke kopie achter', async () => {
  fs.writeFileSync(path.join(process.env.DATA_DIR, 'images', 'groot.jpg'), Buffer.alloc(30 * 1024 * 1024));
  await new Promise((resolve) => {
    const s = net.connect(port, '127.0.0.1', () => s.write(`GET /api/backup.tar HTTP/1.1\r\nHost: x\r\nCookie: ${cookie}\r\n\r\n`));
    s.once('data', () => { s.destroy(); resolve(); });
  });
  const left = () => fs.readdirSync(jobs.backupDir).filter((f) => f.startsWith('.snapshot-'));
  for (let i = 0; i < 40 && left().length; i++) await new Promise((r) => setTimeout(r, 50));
  assert.deepEqual(left(), []);
});
