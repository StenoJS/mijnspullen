'use strict';
// 1.15.0: plaatje zoeken op internet (Wikipedia en Wikimedia Commons).
const test = require('node:test');
const assert = require('node:assert');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ms-v1150-'));
const { server } = require('../server/index.js');
let base;
test.before(async () => { await new Promise((r) => server.listen(0, r)); base = `http://127.0.0.1:${server.address().port}`; });
test.after(() => { server.close(); server.closeAllConnections?.(); });

function client() {
  let cookie = '';
  const call = async (method, url, body, extra = {}) => {
    const isRaw = Buffer.isBuffer(body);
    const res = await fetch(base + url, { method, headers: { 'x-requested-with': 'mijn-spullen', ...(cookie ? { cookie } : {}), ...(body && !isRaw ? { 'content-type': 'application/json' } : {}), ...extra }, body: body ? (isRaw ? body : JSON.stringify(body)) : undefined });
    const sc = res.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    return { status: res.status, headers: res.headers, body: (res.headers.get('content-type') || '').includes('json') ? await res.json() : null };
  };
  call.cookie = () => cookie;
  return call;
}
const admin = client();
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

test('setup', async () => {
  assert.equal((await admin('POST', '/api/setup', { username: 'steno', password: 'langgenoeg1' })).status, 200);
});

const json = (o) => Promise.resolve(new Response(JSON.stringify(o), { headers: { 'content-type': 'application/json' } }));
const UP = 'https://upload.wikimedia.org/wikipedia/commons';
const WIKI = { query: { pages: [
  { index: 2, title: 'Klauwhamer', thumbnail: { source: `${UP}/thumb/b/bb/Klauw.jpg/960px-Klauw.jpg` } },
  { index: 1, title: 'Hamer', thumbnail: { source: `${UP}/thumb/a/aa/Hamer.jpg/960px-Hamer.jpg?utm_source=x` } },
  { index: 3, title: 'Zonder foto' },
] } };
const COMMONS = { query: { pages: [
  { index: 1, title: 'File:Hamer.jpg', imageinfo: [{ thumburl: `${UP}/thumb/a/aa/Hamer.jpg/960px-Hamer.jpg` }] },
  { index: 2, title: 'File:Klein.png', imageinfo: [{ thumburl: `${UP}/c/cc/Klein.png` }] },
  { index: 3, title: 'File:Film.gif', imageinfo: [{ thumburl: `${UP}/d/dd/Film.gif` }] },
  { index: 4, title: 'File:Elders.jpg', imageinfo: [{ thumburl: 'https://example.com/Elders.jpg' }] },
] } };

function mockWeb(ctx, answers) {
  const realFetch = globalThis.fetch, asked = [];
  ctx.mock.method(globalThis, 'fetch', (url, opt) => {
    const host = new URL(String(url)).hostname;
    if (host === '127.0.0.1') return realFetch(url, opt);
    asked.push(new URL(String(url)));
    return answers[host] ? answers[host]() : Promise.reject(new Error('geen netwerk'));
  });
  return asked;
}

test('zoeken: Wikipedia eerst, dan Commons, zonder dubbele of onbruikbare plaatjes', async (ctx) => {
  const asked = mockWeb(ctx, { 'nl.wikipedia.org': () => json(WIKI), 'commons.wikimedia.org': () => json(COMMONS) });
  const r = await admin('GET', `/api/image-search?q=${encodeURIComponent('hamer: "groot" -klein')}`);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.results, [
    { url: `${UP}/thumb/a/aa/Hamer.jpg/960px-Hamer.jpg`, thumb: `${UP}/thumb/a/aa/Hamer.jpg/250px-Hamer.jpg`, title: 'Hamer' },
    { url: `${UP}/thumb/b/bb/Klauw.jpg/960px-Klauw.jpg`, thumb: `${UP}/thumb/b/bb/Klauw.jpg/250px-Klauw.jpg`, title: 'Klauwhamer' },
    { url: `${UP}/c/cc/Klein.png`, thumb: `${UP}/c/cc/Klein.png`, title: 'Klein' },
  ]);
  assert.equal(asked.find((u) => u.hostname === 'nl.wikipedia.org').searchParams.get('gsrsearch'), 'hamer groot klein');
});

test('zoeken: één bron weg is genoeg, beide weg geeft een nette fout, leeg en uitgelogd mag niet', async (ctx) => {
  const answers = { 'commons.wikimedia.org': () => json(COMMONS) };
  mockWeb(ctx, answers);
  assert.equal((await admin('GET', '/api/image-search?q=hamer')).body.results.length, 2);
  answers['commons.wikimedia.org'] = () => json({ error: { code: 'ratelimited' } });
  assert.equal((await admin('GET', '/api/image-search?q=hamer')).status, 502);
  answers['nl.wikipedia.org'] = () => json({ batchcomplete: true });
  assert.deepEqual((await admin('GET', '/api/image-search?q=qqqq')).body.results, []);
  assert.equal((await admin('GET', '/api/image-search?q=')).status, 400);
  assert.equal((await client()('GET', '/api/image-search?q=hamer')).status, 401);
});

test('gekozen plaatje wordt als foto bij het item bewaard; andere sites mogen niet', async (ctx) => {
  mockWeb(ctx, { 'upload.wikimedia.org': () => Promise.resolve(new Response(PNG, { headers: { 'content-type': 'image/png' } })), 'example.com': () => Promise.resolve(new Response(PNG, { headers: { 'content-type': 'image/png' } })) });
  const t = (await admin('POST', '/api/things', { name: 'Hamer' })).body.thing;
  const r = await admin('POST', `/api/things/${t.id}/images/import`, { url: `${UP}/c/cc/Klein.png` });
  assert.equal(r.status, 200);
  assert.deepEqual((await admin('GET', `/api/things/${t.id}`)).body.thing.images.map((i) => i.id), [r.body.image.id]);
  assert.equal((await admin('POST', `/api/things/${t.id}/images/import`, { url: 'https://example.com/x.png' })).status, 400);
});
