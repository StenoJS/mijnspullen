'use strict';
// Lego-adviesprijs (RRP, in euro voor Nederland) op setnummer, via de openbare MCP-server van Brickfact: gratis en zonder
// sleutel (https://brickfact.com/nl-nl/blog/handleiding/lego-api). Brickwatch zelf laat automatische bezoekers niet toe.
// Het is een gedeelde dienst: antwoorden worden onthouden en de aanvulronde vraagt rustig één set tegelijk op.
// Weigert of mist Brickfact iets, dan volgt Brickset (https://brickset.com/article/52664, eigen sleutel in de database,
// 100 getSets-verzoeken per dag): de Duitse adviesprijs in euro, en bij oude sets de Amerikaanse één op één als euro.
const URL_ = process.env.LEGO_PRICE_URL || 'https://mcp.brickfact.com/mcp'; // "uit" = geen prijzen ophalen
const BRICKSET = process.env.BRICKSET_URL || 'https://brickset.com/api/v3.asmx';
const BUSY_WAIT = 3600e3; // zo lang laat de app een drukke Brickfact met rust als er een Brickset-sleutel is
const PAUSE = Number(process.env.LEGO_PRICE_PAUSE_MS || 500);
const DAY = 86400e3;

// Setnummer in een naam, zelfde regels als legoSetNumber in public/lib.js, maar strenger: bij twijfel (meerdere sets,
// een andere variant dan -1, of een los jaartal als "Kalender 2024") geen nummer, want dan zou de prijs niet kloppen.
function priceSetNumber(name) {
  const text = String(name || '');
  const nums = [...text.matchAll(/(?<![\d.,\-\p{L}])(\d{4,7})(?:-(\d{1,2}))?(?![\d.,]|\p{L})/gu)];
  if (!nums.length) return null;
  if (new Set(nums.filter((m) => m[1].length >= 5).map((m) => m[1])).size > 1) return null;
  const lead = nums.find((m) => !text.slice(0, m.index).replace(/^\s*(?:lego\s*)?#?\s*/i, '').length);
  const m = lead || nums.find((x) => x[1].length >= 5) || nums[0];
  if (m[2] && Number(m[2]) !== 1) return null;
  if (!lead && /^(19|20)\d\d$/.test(m[1])) return null;
  return m[1];
}

const cents = (n) => (typeof n === 'number' && n > 0 ? Math.round(n * 100) / 100 : null);

function createLegoPrice({ bricksetKey = () => null } = {}) {
  const cache = new Map(); // nummer → { price, at }
  const sets = new Map(); // zelfde, maar alleen wat Brickset gaf
  const fresh = (map, key) => { const hit = map.get(key); return hit && Date.now() - hit.at < DAY ? hit : null; };
  let busyUntil = 0;

  async function brickset(method, fields, timeout = 15000) {
    // POST: zo komt de sleutel niet in een adres (en dus niet in logs) terecht.
    const r = await fetch(`${BRICKSET}/${method}`, { method: 'POST', signal: AbortSignal.timeout(timeout), headers: { 'User-Agent': 'MijnSpullen (self-hosted inventory)' }, body: new URLSearchParams(fields) })
      .catch(() => { throw new Error('Brickset is niet bereikbaar'); });
    let d = null;
    try { d = JSON.parse(await r.text()); } catch { /* geen JSON */ }
    if (!d) throw new Error(`Brickset gaf ${r.ok ? 'een onleesbaar antwoord' : `HTTP ${r.status}`}`);
    if (d.status !== 'success') {
      const msg = String(d.message || 'onbekende fout');
      throw new Error(/invalid api key/i.test(msg) ? 'Brickset kent deze sleutel niet' : /limit exceeded/i.test(msg) ? 'De daglimiet van Brickset is bereikt' : `Brickset: ${msg.slice(0, 100)}`);
    }
    return d;
  }
  // Prijzen van meerdere sets in één verzoek; wat Brickset niet kent wordt als onbekend onthouden.
  async function fromBrickset(numbers, timeout) {
    const want = numbers.filter((n) => !fresh(sets, n));
    for (let i = 0; i < want.length; i += 100) {
      const part = want.slice(i, i + 100);
      const d = await brickset('getSets', { apiKey: bricksetKey(), userHash: '', params: JSON.stringify({ setNumber: part.map((n) => `${n}-1`).join(','), pageSize: 500 }) }, timeout);
      const found = new Map((Array.isArray(d.sets) ? d.sets : []).filter((s) => Number(s.numberVariant) === 1).map((s) => [String(s.number), s.LEGOCom || {}]));
      for (const n of part) { const l = found.get(n) || {}; sets.set(n, { price: cents(l.DE && l.DE.retailPrice) ?? cents(l.US && l.US.retailPrice), at: Date.now() }); }
    }
  }

  // Geeft de adviesprijs, of null als geen bron de set of de prijs kent. Gooit een fout als er geen bron werkt.
  async function lookup(number, timeout = 15000) {
    if (URL_ === 'uit') return null;
    const key = String(number);
    if (!/^\d{3,7}$/.test(key)) return null;
    const hit = fresh(cache, key);
    if (hit) return hit.price;
    const second = !!bricksetKey();
    let price = null, failed = null;
    if (!second || Date.now() >= busyUntil) {
      try { price = await fromBrickfact(key, second ? Math.min(timeout, 5000) : timeout); } catch (e) {
        if (!second) throw e;
        failed = e;
        if (e.retryAfter) busyUntil = Date.now() + BUSY_WAIT;
      }
    }
    if (price == null && second) {
      try { await fromBrickset([key], timeout); price = sets.get(key).price; } catch (e) { throw failed && !failed.retryAfter ? failed : e; }
    }
    cache.set(key, { price, at: Date.now() });
    return price;
  }

  async function fromBrickfact(key, timeout) {
    const r = await fetch(URL_, {
      method: 'POST', signal: AbortSignal.timeout(timeout),
      headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', 'MCP-Protocol-Version': '2025-06-18', 'User-Agent': 'MijnSpullen (self-hosted inventory)' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'get_set_details', arguments: { market: 'NL', language: 'nl', set_id: Number(key) } } }),
    });
    if (!r.ok) {
      const e = new Error(r.status === 429 ? 'Brickfact is even te druk' : `Brickfact gaf HTTP ${r.status}`);
      if (r.status === 429) e.retryAfter = Math.max(1, Number(r.headers.get('retry-after')) || 30);
      throw e;
    }
    const text = await r.text();
    let msg;
    try { msg = JSON.parse(text.startsWith('{') ? text : text.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5)).pop()); } catch { throw new Error('Onleesbaar antwoord van Brickfact'); }
    const res = msg && msg.result;
    if (!res) throw new Error('Onverwacht antwoord van Brickfact');
    let price = null;
    if (res.isError) {
      if (!/set_not_found/.test(JSON.stringify(res.content || ''))) throw new Error('Brickfact kon de prijs niet geven');
    } else {
      const d = res.structuredContent;
      if (!d || String(d.set_id) !== key) throw new Error('Onverwacht antwoord van Brickfact');
      if (d.currency === 'EUR') price = cents(d.rrp);
    }
    return price;
  }

  // Aanvulronde op de achtergrond: loopt door als het scherm dichtgaat. apply(item, prijs) → true als er iets gevuld is.
  let job = null;
  const wait = (ms) => new Promise((r) => { setTimeout(r, ms).unref(); });
  function start(items, { apply, done }) {
    if (job && job.running) return job;
    const j = job = { running: true, total: items.length, done: 0, filled: 0, missing: [], error: null };
    (async () => {
      let fails = 0;
      // Met Brickset alles vooraf in een paar verzoeken ophalen: dat spaart de daglimiet. Lukt dat niet, dan per set.
      if (bricksetKey()) await fromBrickset([...new Set(items.map((x) => x.number))]).catch((e) => console.warn(`Lego-prijzen: ${e.message}`));
      for (let i = 0; i < items.length;) {
        const it = items[i];
        try {
          const known = cache.has(it.number);
          const price = await lookup(it.number);
          if (price == null) j.missing.push({ id: it.id, name: it.name });
          else if (apply(it, price)) j.filled++;
          fails = 0; i++; j.done = i;
          if (!known && i < items.length) await wait(PAUSE);
        } catch (e) {
          if (++fails >= 4) { j.error = e.message; break; }
          await wait(e.retryAfter ? Math.min(e.retryAfter, 120) * 1000 : PAUSE * 4);
        }
      }
    })().catch((e) => { j.error = e.message; }).finally(() => { j.running = false; try { done(j); } catch (e) { console.error('Lego-prijzen:', e.message); } });
    return j;
  }
  // Sleutel controleren zonder de daglimiet aan te spreken.
  const checkKey = (k) => brickset('checkKey', { apiKey: k }, 10000);
  const reset = () => { cache.clear(); sets.clear(); busyUntil = 0; };
  return { lookup, start, checkKey, reset, status: () => job };
}

module.exports = { createLegoPrice, priceSetNumber };
