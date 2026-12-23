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
  if (u.protocol !== 'https:' || !/^(upload|thumb)\.wikimedia\.org$/.test(u.hostname) || !/\.(jpe?g|png|webp)$/i.test(u.pathname)) return null;
  u.search = '';
  // Is het origineel kleiner dan WIDTH, dan is dit het origineel zelf en is er geen kleinere versie nodig.
  const thumb = u.href.replace(/\/(\d+)px-([^/]+)$/, (m, w, name) => (Number(w) > PREVIEW ? `/${PREVIEW}px-${name}` : m));
  return { url: u.href, thumb, title: String(title || '').slice(0, 200) };
}

// MediaWiki meldt fouten met status 200 en een veld "error".
const ok = (j) => !!j && !j.error && j.status !== 0;
const plainTitle = (t) => String(t || '').replace(/\s*\(.*\)$/, '').toLowerCase();
const enTitle = (p) => (p.langlinks && p.langlinks[0] && p.langlinks[0].title) || '';
// Gaat dit artikel over het zoekwoord? "kerstballen" ~ Kerstbal, "kampeertent" ~ Tent, "hdmi kabel" ~ HDMI.
function matches(p, q) {
  const words = q.toLowerCase().split(' ').filter((w) => w.length > 2);
  return [plainTitle(p.title), plainTitle(enTitle(p))].some((t) => t.length > 2 && (t === q.toLowerCase()
    || words.some((w) => w === t || (t.length > 3 && (w.startsWith(t) || w.endsWith(t))))));
}

// De zoekmachine van Commons is soms even te druk (status 200 met een foutcode); een seconde later lukt het vaak wel.
async function searchApi(url, tries) {
  for (;;) {
    const j = await getJson(url, 6000);
    if (!(j && j.error && j.error.code === 'cirrussearch-too-busy-error') || --tries < 1) return j;
    await new Promise((r) => setTimeout(r, 1000));
  }
}

// Geeft { results, partial }; partial = één van de twee bronnen deed niet mee, dus later opnieuw zoeken geeft meer.
async function searchImages(text) {
  // Leestekens met een betekenis voor de zoekmachine weghalen: het zijn gewone woorden.
  const q = String(text || '').replace(/[:"~*?\\!|<>{}[\]()]/g, ' ').replace(/(^|\s)-+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100);
  if (!q) return { results: [], partial: false };
  const wiki = await searchApi(api('nl.wikipedia.org', { gsrsearch: q, gsrlimit: '6', prop: 'pageimages|langlinks', lllang: 'en', lllimit: '6', piprop: 'thumbnail', pithumbsize: String(WIDTH), pilimit: '6' }), 2);
  const articles = ok(wiki) ? byIndex(wiki) : [];
  // Commons is vooral Engels beschreven ("hamer" geeft daar een Ethiopisch volk). Is er een artikel dat echt over het
  // zoekwoord gaat, zoek daar dan met de Engelse naam ervan.
  const fits = articles.filter((p) => matches(p, q));
  const english = fits.length ? enTitle(fits[0]) : '';
  const commons = await searchApi(api('commons.wikimedia.org', { gsrsearch: `${plainTitle(english) || q} filetype:bitmap`, gsrnamespace: '6', gsrlimit: String(MAX), prop: 'imageinfo', iiprop: 'url', iiurlwidth: String(WIDTH) }), 4);
  if (!ok(wiki) && !ok(commons)) throw new Error('Plaatjes zoeken lukt nu niet, probeer het later opnieuw');
  const cover = (p) => p.thumbnail && result(p.thumbnail.source, p.title);
  const found = [
    ...fits.map(cover),
    ...(ok(commons) ? byIndex(commons) : []).map((p) => p.imageinfo && p.imageinfo[0] && result(p.imageinfo[0].thumburl || p.imageinfo[0].url, p.title.replace(/^[^:]+:/, '').replace(/\.\w+$/, ''))),
    ...articles.filter((p) => !fits.includes(p)).map(cover),
  ].filter(Boolean);
  const seen = new Set();
  return { results: found.filter((x) => !seen.has(x.url) && seen.add(x.url)).slice(0, MAX), partial: !ok(wiki) || !ok(commons) };
}

module.exports = { searchImages };
