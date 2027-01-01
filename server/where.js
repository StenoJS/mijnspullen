'use strict';
// "Waar liggen de AA-batterijen?" → een antwoord in gewone zinnen, geschikt om voor te lezen.
const { plain } = require('./db');

// Woorden uit de vraag die niets over het item zeggen.
const STOP = new Set(('waar waarin waarop ergens lig ligt liggen lag is zijn was staat staan stond zit zitten zat vind vinden vinden heb hebben heeft hebt van ' +
  'gelegd gelaten opgeborgen opgeruimd gezet gestopt bewaar bewaart bewaren kan kun kunnen moet ik je jij we wij jullie ' +
  'de het een die dat deze dit mijn jouw onze ons m n ook alweer al weer eigenlijk nou nu toch precies hier thuis mij me alle').split(' '));

// Simpele stam zodat enkelvoud en meervoud op elkaar lijken: dozen/doos, lampen/lamp, schroeven/schroef, scharen/schaar.
function stem(w) {
  if (w.length <= 3 || /\d/.test(w)) return w;
  let s = w;
  if (/[bdfghjklmnprto]s$/.test(s)) s = s.slice(0, -1);
  if (s.length >= 5 && s.endsWith('en')) s = s.slice(0, -2);
  return s.replace(/([aeou])\1(?=[^aeiou]+$)/, '$1').replace(/([^aeiou])\1$/, '$1').replace(/v$/, 'f').replace(/z$/, 's');
}
const words = (s) => plain(s).replace(/['’]/g, ' ').split(/[^\p{L}\p{N}]+/u).filter(Boolean);

function keywords(question) {
  const all = words(question);
  // Spraakherkenning schrijft AA soms uit.
  const joined = all.join(' ').replace(/\bdubbele? a\b/g, 'aa').replace(/\b(?:triple|driedubbele?|drie dubbele?) a\b/g, 'aaa').split(' ').filter(Boolean);
  const keep = joined.filter((w) => !STOP.has(w));
  return [...new Set(keep.length ? keep : joined)].slice(0, 8);
}

// 3 = heel woord in de naam, 2 = deel van een woord in de naam, 1 = alleen in tag of omschrijving, 0 = niets.
function wordScore(w, st, t) {
  if (t.nameWords.has(w) || t.nameStems.has(st)) return 3;
  if (w.length >= 3) {
    if (t.name.includes(w) || (st.length >= 4 && t.name.includes(st))) return 2;
    if (w.length >= 6 && t.glued.includes(w)) return 2; // "kerstballen" ↔ "Kerst ballen"
  }
  return t.otherWords.has(w) || t.otherStems.has(st) ? 1 : 0;
}

function search(things, question) {
  const keys = keywords(question).map((w) => [w, stem(w)]);
  if (!keys.length) return { keys: [], hits: [], exact: true };
  const scored = things.map((t) => {
    const nw = words(t.name), ow = words(`${t.description || ''} ${t.tags || ''}`);
    const x = { name: plain(t.name), glued: nw.join(''), nameWords: new Set(nw), nameStems: new Set(nw.map(stem)), otherWords: new Set(ow), otherStems: new Set(ow.map(stem)) };
    const scores = keys.map(([w, st]) => wordScore(w, st, x));
    return { t, scores, matched: scores.filter(Boolean).length, tier: Math.min(...scores), sum: scores.reduce((a, b) => a + b, 0), extra: nw.length - keys.length };
  });
  const order = (a, b) => b.sum - a.sum || (b.t.quantity > 0) - (a.t.quantity > 0) || Math.abs(a.extra) - Math.abs(b.extra) || a.t.name.localeCompare(b.t.name, 'nl') || a.t.id - b.t.id;
  const full = scored.filter((s) => s.matched === keys.length);
  if (full.length) {
    const tier = Math.max(...full.map((s) => s.tier));
    return { keys: keys.map((k) => k[0]), hits: full.filter((s) => s.tier === tier).sort(order).map((s) => s.t), exact: true };
  }
  // Niet alles gevonden ("rode hamer"): dan wat het meest lijkt, als het langste woord in de naam staat.
  const longest = keys.reduce((m, k, i) => (k[0].length > keys[m][0].length ? i : m), 0);
  const near = scored.filter((s) => s.scores[longest] >= 2);
  const best = Math.max(0, ...near.map((s) => s.matched));
  return { keys: keys.map((k) => k[0]), hits: near.filter((s) => s.matched === best).sort(order).map((s) => s.t), exact: false };
}

const fmt = (n) => String(Math.round(n * 100) / 100).replace('.', ',');
const list = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} en ${a[a.length - 1]}`);

function answer(things, question) {
  const byId = new Map(things.map((t) => [t.id, t]));
  const pathOf = (t) => {
    const out = [], seen = new Set();
    for (let p = byId.get(t.parent_id); p && !seen.has(p.id); p = byId.get(p.parent_id)) { seen.add(p.id); out.push(p.name); }
    return out; // directe plek eerst
  };
  const { keys, hits, exact } = search(things, question);
  const asked = keys.join(' ');
  const result = (text, found) => ({ answer: text, found, total: hits.length, things: hits.slice(0, 10).map((t) => ({ id: t.id, name: t.name, quantity: t.quantity, is_container: !!t.is_container, path: pathOf(t).reverse() })) });
  if (!keys.length) return result('Wat zoek je?', false);
  if (!hits.length) return result(`Ik kan "${asked}" niet vinden in Mijn Spullen.`, false);

  const place = (t) => { const p = pathOf(t); return p.length ? `in ${p.slice(0, 3).join(', ')}` : null; };
  const empty = (t) => !t.is_container && !(t.quantity > 0);
  const one = (t) => {
    const p = place(t);
    if (empty(t)) return `${t.name} is op${p ? `; de vaste plek is ${p}` : ''}.`;
    if (t.lent_to) return `${t.name} is uitgeleend aan ${t.lent_to}${p ? `; normaal ligt het ${p}` : ''}.`;
    if (!p) return t.is_container ? `${t.name} staat op het hoofdniveau, niet in een andere plek.` : `${t.name} staat in de app, maar zonder plek.`;
    return `${t.name}${!t.is_container && t.quantity !== 1 ? ` (${fmt(t.quantity)} stuks)` : ''} ${t.is_container ? 'staat' : t.quantity !== 1 ? 'liggen' : 'ligt'} ${p}.`;
  };

  // Hetzelfde item op meerdere plekken hoort bij elkaar; een lege plek telt dan niet mee.
  const groups = new Map();
  for (const t of hits) { const k = `${t.is_container ? 1 : 0}|${plain(t.name).trim()}`; (groups.get(k) || groups.set(k, []).get(k)).push(t); }
  const sentence = (g) => {
    const stocked = g.filter((t) => !empty(t)).sort((a, b) => b.quantity - a.quantity);
    const use = stocked.length ? stocked : g.slice(0, 1);
    if (use.length === 1) return one(use[0]);
    const spots = use.slice(0, 4).map((t) => `${t.is_container ? '' : `${fmt(t.quantity)} `}${t.lent_to ? `uitgeleend aan ${t.lent_to}` : place(t) || 'zonder plek'}`);
    return `${use[0].name} ${use[0].is_container ? 'staat' : 'ligt'} op ${use.length} plekken: ${list(spots)}${use.length > 4 ? ' en nog meer' : ''}.`;
  };
  const all = [...groups.values()];
  let text;
  if (all.length <= 3) text = all.map(sentence).join(' ');
  else if (all.length <= 8) text = `Ik vond ${all.length} verschillende. ${all.slice(0, 3).map(sentence).join(' ')} En nog ${all.length - 3} andere.`;
  else {
    const spots = new Map();
    for (const t of hits) { const p = pathOf(t)[0]; if (p) spots.set(p, (spots.get(p) || 0) + 1); }
    const top = [...spots].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([n, c]) => `${n} (${c})`);
    text = `Ik vond ${hits.length} keer "${asked}".${top.length ? ` De meeste in ${list(top)}.` : ''} Vraag iets preciezer, dan zeg ik waar het ligt.`;
  }
  return result(exact ? text : `"${asked}" kan ik niet precies vinden. Dit lijkt erop: ${text}`, exact);
}

module.exports = { answer, keywords, stem };
