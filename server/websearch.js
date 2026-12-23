'use strict';
// Plaatje zoeken op internet: eerst de hoofdfoto's van Nederlandse Wikipedia-artikelen (goed voor algemene dingen
// als "hamer" of "kampeertent"), daarna losse foto's van Wikimedia Commons. Gratis en zonder sleutel.
// Zoeken gaat via de server, net als het opzoeken van een barcode.
const { getJson } = require('./lookup');

const WIDTH = 960; // vaste Wikimedia-maat: groot genoeg voor de app, klein genoeg om snel op te halen
const PREVIEW = 250;
const MAX = 30;

const api = (host, params) => `https://${host}/w/api.php?${new URLSearchParams({ action: 'query', format: 'json', formatversion: '2', generator: 'search', ...params })}`;
const byIndex = (j) => ((j.query && j.query.pages) || []).slice().sort((a, b) => (a.index || 0) - (b.index || 0));

function result(url, title) {
  let u;
  try { u = new URL(url); } catch { return null; }
  if (u.protocol !== 'https:' || u.hostname !== 'upload.wikimedia.org' || !/\.(jpe?g|png|webp)$/i.test(u.pathname)) return null;
  u.search = '';
  // Is het origineel kleiner dan WIDTH, dan is dit het origineel zelf en is er geen kleinere versie nodig.
  const thumb = u.href.replace(/\/(\d+)px-([^/]+)$/, (m, w, name) => (Number(w) > PREVIEW ? `/${PREVIEW}px-${name}` : m));
  return { url: u.href, thumb, title: String(title || '').slice(0, 200) };
}

async function searchImages(text) {
  // Leestekens met een betekenis voor de zoekmachine weghalen: het zijn gewone woorden.
  const q = String(text || '').replace(/[:"~*?\\!|<>{}[\]()]/g, ' ').replace(/(^|\s)-+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100);
  if (!q) return [];
  const [wiki, commons] = await Promise.all([
    getJson(api('nl.wikipedia.org', { gsrsearch: q, gsrlimit: '10', prop: 'pageimages', piprop: 'thumbnail', pithumbsize: String(WIDTH), pilimit: '10' }), 8000),
    getJson(api('commons.wikimedia.org', { gsrsearch: `${q} filetype:bitmap`, gsrnamespace: '6', gsrlimit: String(MAX), prop: 'imageinfo', iiprop: 'url', iiurlwidth: String(WIDTH) }), 8000),
  ]);
  // MediaWiki meldt fouten met status 200 en een veld "error".
  const ok = (j) => j && !j.error && j.status !== 0;
  if (!ok(wiki) && !ok(commons)) throw new Error('Plaatjes zoeken lukt nu niet, probeer het later opnieuw');
  const found = [
    ...(ok(wiki) ? byIndex(wiki) : []).map((p) => p.thumbnail && result(p.thumbnail.source, p.title)),
    ...(ok(commons) ? byIndex(commons) : []).map((p) => p.imageinfo && p.imageinfo[0] && result(p.imageinfo[0].thumburl || p.imageinfo[0].url, p.title.replace(/^[^:]+:/, '').replace(/\.\w+$/, ''))),
  ].filter(Boolean);
  const seen = new Set();
  return found.filter((x) => !seen.has(x.url) && seen.add(x.url)).slice(0, MAX);
}

module.exports = { searchImages };
