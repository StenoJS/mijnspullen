'use strict';
// Lego-adviesprijs (RRP, in euro voor Nederland) op setnummer, via de openbare MCP-server van Brickfact: gratis en zonder
// sleutel (https://brickfact.com/nl-nl/blog/handleiding/lego-api). Brickwatch zelf laat automatische bezoekers niet toe.
// Het is een gedeelde dienst: antwoorden worden onthouden en de aanvulronde vraagt rustig één set tegelijk op.
const URL_ = process.env.LEGO_PRICE_URL || 'https://mcp.brickfact.com/mcp'; // "uit" = geen prijzen ophalen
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

function createLegoPrice() {
  const cache = new Map(); // nummer → { price, at }

  // Geeft de adviesprijs, of null als Brickfact de set of de prijs niet kent. Gooit een fout als de dienst niet werkt.
  async function lookup(number, timeout = 15000) {
    if (URL_ === 'uit') return null;
    const key = String(number);
    if (!/^\d{3,7}$/.test(key)) return null;
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < DAY) return hit.price;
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
      if (d.currency === 'EUR' && typeof d.rrp === 'number' && d.rrp > 0) price = Math.round(d.rrp * 100) / 100;
    }
    cache.set(key, { price, at: Date.now() });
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
  return { lookup, start, status: () => job };
}

module.exports = { createLegoPrice, priceSetNumber };
