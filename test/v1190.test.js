'use strict';
// 1.19.0: "Waar ligt …?" vanuit Home Assistant.
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const crypto = require('node:crypto');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ms-v1190-'));
const { server } = require('../server/index.js');
const { answer, keywords } = require('../server/where.js');
const { createAssist } = require('../server/assist.js');

let nr = 0;
const T = (name, parent_id, o = {}) => ({ id: ++nr, parent_id: parent_id ?? null, name, description: '', quantity: 1, is_container: 0, lent_to: null, tags: '', ...o });
const box = (name, p) => T(name, p, { is_container: 1 });
const zolder = box('Zolder'), berg = box('Bergruimte', zolder.id), d104 = box('Doos 104', berg.id), la = box('Keukenla');
const things = [zolder, berg, d104, la,
  T('AA-batterijen', la.id, { quantity: 12 }), T('AAA batterijen', d104.id, { quantity: 4 }), T('Batterijhouder', berg.id),
  T('Schaar', la.id), T('Kerst ballen', d104.id), T('Jazz Club', d104.id), T('Jazz Club', la.id, { quantity: 2 }),
  T('Melk', la.id, { quantity: 0 }), T('Boormachine', berg.id, { lent_to: 'Piet' }), T('Hamer', berg.id), T('Losse veer'),
  T('Café-bord', la.id), T('Accu 18V', berg.id, { description: 'Voor de Makita' }),
  ...Array.from({ length: 12 }, (_, i) => T(`Set ${1000 + i}`, d104.id, { tags: 'Lego' }))];
const ask = (q) => answer(things, q).answer;

test('de vraag wordt teruggebracht tot waar het om gaat', () => {
  assert.deepEqual(keywords('Waar liggen de AA-batterijen?'), ['aa', 'batterijen']);
  assert.deepEqual(keywords('waar heb ik mijn dubbel A batterijen gelegd'), ['aa', 'batterijen']);
  assert.deepEqual(keywords('waar is het'), ['waar', 'is', 'het']); // alleen stopwoorden: dan maar letterlijk
});

test('antwoorden', () => {
  assert.equal(ask('Waar liggen de AA-batterijen?'), 'AA-batterijen (12 stuks) liggen in Keukenla.');
  assert.equal(ask('triple a batterij'), 'AAA batterijen (4 stuks) liggen in Doos 104, Bergruimte, Zolder.');
  assert.equal(ask('waar staat de set 1003 van lego'), 'Set 1003 ligt in Doos 104, Bergruimte, Zolder.');
  assert.equal(ask('scharen'), 'Schaar ligt in Keukenla.');
  assert.equal(ask('kerstballen'), 'Kerst ballen ligt in Doos 104, Bergruimte, Zolder.');
  assert.equal(ask('waar staat doos 104'), 'Doos 104 staat in Bergruimte, Zolder.');
  assert.equal(ask('de zolder'), 'Zolder staat op het hoofdniveau, niet in een andere plek.');
  assert.equal(ask('cafe bord'), 'Café-bord ligt in Keukenla.');
  assert.equal(ask('makita'), 'Accu 18V ligt in Bergruimte, Zolder.');
  assert.equal(ask('melk'), 'Melk is op; de vaste plek is in Keukenla.');
  assert.equal(ask('boormachine'), 'Boormachine is uitgeleend aan Piet; normaal ligt het in Bergruimte, Zolder.');
  assert.equal(ask('losse veer'), 'Losse veer staat in de app, maar zonder plek.');
  assert.equal(ask('jazz club'), 'Jazz Club ligt op 2 plekken: 2 in Keukenla en 1 in Doos 104, Bergruimte, Zolder.');
  assert.match(ask('batterijen'), /^AA-batterijen \(12 stuks\) liggen in Keukenla\. AAA batterijen .+Zolder\.$/);
  assert.match(ask('lego'), /^Ik vond 12 keer "lego"\. De meeste in Doos 104 \(12\)\./);
});

test('niet of niet precies gevonden', () => {
  assert.deepEqual([answer(things, 'eenhoorn').found, ask('waar is de eenhoorn')], [false, 'Ik kan "eenhoorn" niet vinden in Mijn Spullen.']);
  const r = answer(things, 'de rode hamer');
  assert.equal(r.found, false);
  assert.equal(r.answer, '"rode hamer" kan ik niet precies vinden. Dit lijkt erop: Hamer ligt in Bergruimte, Zolder.');
});

test('GET /api/where: alleen ingelogd, leest de database', async () => {
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`, head = { 'x-requested-with': 'mijn-spullen', 'content-type': 'application/json' };
  try {
    assert.equal((await fetch(`${base}/api/where?q=x`)).status, 401);
    const s = await fetch(`${base}/api/setup`, { method: 'POST', headers: head, body: JSON.stringify({ username: 'steno', password: 'langgenoeg1' }) });
    head.cookie = s.headers.get('set-cookie').split(';')[0];
    const post = async (u, b) => (await fetch(base + u, { method: 'POST', headers: head, body: JSON.stringify(b) })).json();
    const la2 = (await post('/api/things', { name: 'La', is_container: true })).thing.id;
    const tag = (await post('/api/tags', { name: 'Gereedschap' })).id;
    await post('/api/things', { name: 'Tang', parent_id: la2, tag_ids: [tag] });
    const get = async (q) => (await fetch(`${base}/api/where?q=${encodeURIComponent(q)}`, { headers: head })).json();
    assert.equal((await get('waar liggen de tangen')).answer, 'Tang ligt in La.');
    assert.deepEqual((await get('gereedschap')).things[0].path, ['La']);
  } finally { server.close(); server.closeAllConnections?.(); }
});

// Mini-HA: net genoeg WebSocket om het gesprek na te spelen (korte tekstframes).
function fakeHa({ admin = true } = {}) {
  const srv = http.createServer(), got = [], socks = new Set();
  let onMsg = () => {};
  srv.on('upgrade', (req, s) => {
    socks.add(s); s.on('error', () => {});
    s.write(`HTTP/1.1 101 x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${crypto.createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64')}\r\n\r\n`);
    const send = (o) => { const b = Buffer.from(JSON.stringify(o)); s.write(Buffer.concat([b.length < 126 ? Buffer.from([0x81, b.length]) : Buffer.from([0x81, 126, b.length >> 8, b.length & 255]), b])); };
    srv.ask = (data) => send({ id: 1, type: 'event', event: { event_type: 'mijn_spullen_vraag', data } });
    let buf = Buffer.alloc(0);
    s.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      for (;;) {
        if (buf.length < 6) return;
        let len = buf[1] & 127, o = 2;
        if (len === 126) { len = buf.readUInt16BE(2); o = 4; }
        if (buf.length < o + 4 + len) return;
        const op = buf[0] & 15, mask = buf.subarray(o, o + 4), body = Buffer.from(buf.subarray(o + 4, o + 4 + len).map((x, i) => x ^ mask[i % 4]));
        buf = buf.subarray(o + 4 + len);
        if (op !== 1) continue;
        const m = JSON.parse(body); got.push(m);
        if (m.type === 'auth') send(m.access_token === 'goed' ? { type: 'auth_ok' } : { type: 'auth_invalid' });
        else send({ id: m.id, type: 'result', success: admin, error: admin ? undefined : { message: 'Unauthorized' } });
        onMsg(m);
      }
    });
    send({ type: 'auth_required' });
  });
  srv.got = got; srv.drop = () => { for (const s of socks) s.destroy(); socks.clear(); };
  srv.next = (type) => new Promise((r) => { onMsg = (m) => { if (m.type === type) r(m); }; });
  return srv;
}
const quiet = { log() {}, warn() {}, error() {} };
const until = async (fn) => { for (let i = 0; i < 200; i++) { if (fn()) return; await new Promise((r) => setTimeout(r, 10)); } assert.fail('duurde te lang'); };
async function withHa(opts, token, fn) {
  const ha = fakeHa(opts); await new Promise((r) => ha.listen(0, r));
  const a = createAssist({ conn: () => ({ url: `http://127.0.0.1:${ha.address().port}`, token }), answer: (q) => { if (q === 'stuk') throw new Error('x'); return { answer: `A:${q}`, found: true }; }, log: quiet, retry: [20], replyDelay: 5 });
  a.start();
  try { await fn(ha, a); } finally { a.stop(); ha.drop(); ha.close(); }
}

test('assist: luistert, antwoordt met hetzelfde id en verbindt opnieuw', () => withHa({}, 'goed', async (ha, a) => {
  await until(() => a.status() === 'verbonden');
  assert.equal(ha.got[1].event_type, 'mijn_spullen_vraag');
  let p = ha.next('fire_event'); ha.ask({ id: 'v1', vraag: 'hamer' });
  let m = await p;
  assert.deepEqual([m.event_type, m.event_data], ['mijn_spullen_antwoord', { id: 'v1', antwoord: 'A:hamer', gevonden: true }]);
  p = ha.next('fire_event'); ha.ask({ id: 'v2', vraag: 'stuk' });
  assert.equal((await p).event_data.gevonden, false);
  ha.drop();
  await until(() => a.status() !== 'verbonden');
  await until(() => a.status() === 'verbonden');
  p = ha.next('fire_event'); ha.ask({ id: 'v3', vraag: 'tang' });
  m = await p; assert.equal(m.event_data.id, 'v3');
}));
test('assist: verkeerd token of geen beheerder: melden en niet blijven proberen', async () => {
  for (const [opts, token, status] of [[{}, 'fout', 'token geweigerd'], [{ admin: false }, 'goed', 'het token is niet van een beheerder']]) {
    await withHa(opts, token, async (ha, a) => {
      await until(() => a.status() === status);
      const n = ha.got.length; await new Promise((r) => setTimeout(r, 80));
      assert.equal(ha.got.length, n); assert.equal(a.status(), status);
    });
  }
});
