'use strict';
// Spoolman-sync (1.7.0): elke spoel uit Spoolman wordt een item in Mijn Spullen. Eenrichting: Spoolman is de bron.
// Koppeling via spoolman_links (spool-id -> item). Opnieuw syncen werkt bij in plaats van dubbel aanmaken.
// Een veld wordt alleen bijgewerkt als het in Spoolman veranderde sinds de vorige sync; wat je zelf in Mijn Spullen
// aanpast blijft dus staan. Uitzondering is het aantal (1.20.0): dat volgt altijd Spoolman, 1 zolang er filament op zit
// en 0 als de spoel leeg is. Een gearchiveerde spoel gaat naar de prullenbak (1.11.0).
const fs = require('node:fs');
const path = require('node:path');
const boxes = require('./boxes');
const art = require('./spoolart');

const DEFAULT_PARENT_NAME = 'Filament';
const TAG_NAME = 'Filament';
const TAG_COLOR = '#0ea5e9';
const HOUR = 60 * 60e3;

const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const grams = (n) => `${Math.round(Number(n) || 0)} g`;

// "Bambu Lab" + "PLA Matte" + "Charcoal" -> "Bambu Lab PLA Matte Charcoal"; "Prof. Lab" + "PETG" + "PETG Wit" -> "Prof. Lab PETG Wit".
function spoolName(spool) {
  const f = spool.filament || {};
  const vendor = clean(f.vendor && f.vendor.name);
  const material = clean(f.material);
  const name = clean(f.name);
  const parts = [vendor];
  if (material && !name.toLowerCase().includes(material.toLowerCase())) parts.push(material);
  parts.push(name);
  return clean(parts.filter(Boolean).join(' ')) || `Spoel ${spool.id}`;
}

// Resterend gewicht in gram, of null als Spoolman het niet weet.
const weightLeft = (spool) => (spool.remaining_weight != null && Number.isFinite(Number(spool.remaining_weight)) ? Number(spool.remaining_weight) : null);

// Wat Spoolman over een spoel zegt, in Mijn Spullen-velden. Deze velden houdt de sync bij.
function spoolFields(spool) {
  const f = spool.filament || {};
  const left = weightLeft(spool);
  const total = Number(spool.initial_weight || f.weight);
  const bits = [
    left != null ? `${grams(left)}${total ? ` van ${grams(total)}` : ''} over` : null,
    clean(f.material) || null,
    f.diameter ? `${String(f.diameter).replace('.', ',')} mm` : null,
    f.multi_color_hexes ? `kleuren ${String(f.multi_color_hexes).split(',').map((h) => `#${h.trim().replace(/^#/, '').toUpperCase()}`).join(' ')}`
      : f.color_hex ? `kleur #${String(f.color_hex).replace(/^#/, '').toUpperCase()}` : null,
    `Spoolman #${spool.id}`,
  ].filter(Boolean);
  const empty = spool.archived || (left != null && left <= 0);
  const price = spool.price ?? f.price;
  return {
    name: spoolName(spool).slice(0, 200),
    description: bits.join(' · '),
    quantity: empty ? 0 : 1,
    price: price == null || !Number.isFinite(Number(price)) ? null : Number(price),
  };
}

// "Kalax links = Kalax (4L) boekenkast" of "AMS = 512": één per regel.
function parseMap(text) {
  const map = new Map();
  for (const line of String(text || '').split(/\r?\n/)) {
    const i = line.indexOf('=');
    if (i < 1) continue;
    const from = clean(line.slice(0, i)).toLowerCase(), to = clean(line.slice(i + 1));
    if (from && to) map.set(from, to);
  }
  return map;
}

function createSpoolman({ db, tx, logActivity, changed, getSetting, setSetting, fetchImpl, imgDir, removeThing }) {
  const doFetch = fetchImpl || ((...a) => fetch(...a));
  db.exec(`CREATE TABLE IF NOT EXISTS spoolman_links (
    spool_id INTEGER PRIMARY KEY,
    thing_id INTEGER NOT NULL,
    synced TEXT NOT NULL,
    synced_at TEXT NOT NULL
  )`);

  const url = () => clean(getSetting('spoolman_url')).replace(/\/+$/, '');
  function info() {
    const last = getSetting('spoolman_last');
    const parentId = Number(getSetting('spoolman_parent')) || null;
    const parent = parentId ? db.prepare('SELECT id, name FROM things WHERE id = ? AND is_container = 1').get(parentId) : null;
    return {
      configured: !!url(), url: url(), auto: getSetting('spoolman_auto') === '1', map: getSetting('spoolman_map') || '',
      parent_id: parent ? parent.id : null, parent_name: parent ? parent.name : null,
      linked: db.prepare('SELECT COUNT(*) c FROM spoolman_links').get().c,
      last: last ? JSON.parse(last) : null,
    };
  }
  function configure(b) {
    if ('url' in b) {
      const u = clean(b.url).replace(/\/+$/, '').replace(/\/api\/v1$/, '');
      if (u && !/^https?:\/\/[^\s/]+/i.test(u)) throw new Error('Gebruik een adres als http://spoolman:8000');
      setSetting('spoolman_url', u);
    }
    if ('auto' in b) setSetting('spoolman_auto', b.auto ? '1' : '');
    if ('map' in b) setSetting('spoolman_map', String(b.map || '').slice(0, 5000));
    if ('parent_id' in b) {
      const id = b.parent_id ? Number(b.parent_id) : null;
      if (id && !db.prepare('SELECT 1 FROM things WHERE id = ? AND is_container = 1').get(id)) throw new Error('Die plek bestaat niet');
      setSetting('spoolman_parent', id ? String(id) : '');
    }
    return info();
  }

  async function fetchSpools() {
    if (!url()) throw new Error('Spoolman is niet ingesteld: vul het adres in onder Meer → Koppelingen');
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 15000);
    try {
      const r = await doFetch(`${url()}/api/v1/spool?allow_archived=true`, { headers: { accept: 'application/json' }, signal: ctl.signal });
      if (!r.ok) throw new Error(`Spoolman gaf ${r.status}`);
      const list = await r.json();
      if (!Array.isArray(list)) throw new Error('Onverwacht antwoord van Spoolman');
      return list;
    } catch (e) {
      throw new Error(e.name === 'AbortError' ? 'Spoolman reageerde niet op tijd' : `Spoolman niet bereikbaar: ${e.message}`);
    } finally { clearTimeout(timer); }
  }

  // Plek voor een Spoolman-locatie: koppeltabel, dan een container met precies die naam, dan een doosnummer
  // ("Doos 119"), anders een sub-container met die naam onder de filamentplek (wordt aangemaakt als dat nodig is).
  function placer(user, at) {
    const map = parseMap(getSetting('spoolman_map'));
    const containers = db.prepare('SELECT id, name, parent_id FROM things WHERE is_container = 1').all();
    const byName = (n) => containers.filter((c) => clean(c.name).toLowerCase() === clean(n).toLowerCase());
    const made = [];
    let base = Number(getSetting('spoolman_parent')) || null;
    if (base && !containers.some((c) => c.id === base)) base = null;
    const newContainer = (name, parentId) => {
      const id = Number(db.prepare(`INSERT INTO things(parent_id,is_container,name,description,notes,quantity,created_by,updated_by,created_at,updated_at)
        VALUES(?,1,?,?,'',1,?,?,?,?)`).run(parentId, name, 'Aangemaakt door de Spoolman-sync', user ? user.id : null, user ? user.id : null, at, at).lastInsertRowid);
      containers.push({ id, name, parent_id: parentId });
      made.push(name);
      logActivity(user, id, 'create', `Spoolman-sync maakte de plek "${name}" aan`);
      return id;
    };
    const baseId = () => {
      if (base) return base;
      const hit = byName(DEFAULT_PARENT_NAME).find((c) => c.parent_id == null) || byName(DEFAULT_PARENT_NAME)[0];
      base = hit ? hit.id : newContainer(DEFAULT_PARENT_NAME, null);
      setSetting('spoolman_parent', String(base));
      return base;
    };
    const resolve = (target) => {
      if (/^\d+$/.test(target) && containers.some((c) => c.id === Number(target))) return Number(target);
      const hits = byName(target);
      if (hits.length) return hits[0].id;
      const n = boxes.boxNumber(target);
      if (n != null) { const b = containers.filter((c) => boxes.boxNumber(c.name) === n); if (b.length === 1) return b[0].id; }
      return null;
    };
    const cache = new Map();
    return {
      made,
      parentFor(location) {
        const loc = clean(location);
        if (!loc) return baseId();
        if (cache.has(loc.toLowerCase())) return cache.get(loc.toLowerCase());
        const mapped = map.get(loc.toLowerCase());
        let id = (mapped && resolve(mapped)) || resolve(loc);
        if (!id) { const sub = containers.find((c) => c.parent_id === baseId() && clean(c.name).toLowerCase() === loc.toLowerCase()); id = sub ? sub.id : newContainer(loc.slice(0, 200), baseId()); }
        cache.set(loc.toLowerCase(), id);
        return id;
      },
    };
  }

  function tagIds(material) {
    const find = (name, parent) => db.prepare(`SELECT id FROM tags WHERE lower(trim(name)) = lower(?) AND ${parent == null ? 'parent_id IS NULL' : 'parent_id = ?'}`).get(...(parent == null ? [name] : [name, parent]));
    const ensure = (name, parent) => {
      const hit = find(name, parent) || (parent == null ? db.prepare('SELECT id FROM tags WHERE lower(trim(name)) = lower(?)').get(name) : null);
      if (hit) return hit.id;
      return Number(db.prepare('INSERT INTO tags(name, color, parent_id) VALUES(?,?,?)').run(name, TAG_COLOR, parent ?? null).lastInsertRowid);
    };
    const root = ensure(TAG_NAME, null);
    const m = clean(material);
    return m ? [root, ensure(m.slice(0, 60), root)] : [root];
  }

  // Spoelplaatje (1.10.0): alleen als het item geen eigen foto heeft. Een eerder gemaakt plaatje wordt vervangen als
  // kleur, afwerking of vulling verandert; heb je het zelf weggehaald, dan komt het niet terug. Eigen foto's: nooit.
  function syncImage(thingId, spool, prev, at) {
    if (!imgDir) return { image_id: prev.image_id ?? null, art: prev.art ?? null, changed: false };
    const a = art.spoolArt(spool);
    const imgs = db.prepare('SELECT id, position FROM images WHERE thing_id = ? ORDER BY position, id').all(thingId);
    const ours = prev.image_id ? imgs.find((i) => i.id === prev.image_id) : null;
    if (prev.image_id && !ours) return { image_id: prev.image_id, art: prev.art, changed: false }; // zelf weggehaald
    if (ours && prev.art === a.key) return { image_id: ours.id, art: a.key, changed: false };
    if (!ours && imgs.length) return { image_id: null, art: null, changed: false }; // eigen foto('s)
    const pos = ours ? ours.position : 0;
    const id = Number(db.prepare("INSERT INTO images(thing_id,mime,ext,has_thumb,position,created_by,created_at) VALUES(?,'image/png','png',1,?,NULL,?)").run(thingId, pos, at).lastInsertRowid);
    fs.writeFileSync(path.join(imgDir, `${id}.png`), art.render(a, 480));
    fs.writeFileSync(path.join(imgDir, `${id}.thumb.png`), art.render(a, 160));
    if (ours) {
      db.prepare('DELETE FROM images WHERE id = ?').run(ours.id);
      for (const f of [`${ours.id}.png`, `${ours.id}.thumb.png`]) { try { fs.unlinkSync(path.join(imgDir, f)); } catch { /* */ } }
    }
    return { image_id: id, art: a.key, changed: true };
  }

  let running = null;
  function sync(user) {
    if (!running) running = run(user).finally(() => { running = null; });
    return running;
  }
  async function run(user) {
    const spools = await fetchSpools();
    const who = user ? user.display_name : 'Automatische sync';
    const result = tx(db, () => {
      const at = new Date().toISOString();
      const place = placer(user, at);
      const res = { at, total: spools.length, created: 0, updated: 0, images: 0, moved: 0, unchanged: 0, skipped: 0, gone: 0, removed: 0, places: place.made };
      const getLink = db.prepare('SELECT * FROM spoolman_links WHERE spool_id = ?');
      const setLink = db.prepare('INSERT OR REPLACE INTO spoolman_links(spool_id, thing_id, synced, synced_at) VALUES(?,?,?,?)');
      const seen = new Set();
      const remove = [];
      for (const s of spools) {
        if (!s || !Number.isInteger(s.id)) continue;
        seen.add(s.id);
        const want = spoolFields(s);
        const link = getLink.get(s.id);
        if (!link) {
          if (s.archived) { res.skipped++; continue; } // gearchiveerd en nooit gesynct: niet aanmaken
          const parentId = place.parentFor(s.location);
          const id = Number(db.prepare(`INSERT INTO things(parent_id,is_container,name,description,notes,quantity,price,created_by,updated_by,created_at,updated_at)
            VALUES(?,0,?,?,?,?,?,?,?,?,?)`).run(parentId, want.name, want.description, clean(s.comment).slice(0, 10000), want.quantity, want.price,
            user ? user.id : null, user ? user.id : null, at, at).lastInsertRowid);
          const ins = db.prepare('INSERT OR IGNORE INTO thing_tags(thing_id, tag_id) VALUES(?,?)');
          for (const t of tagIds(s.filament && s.filament.material)) ins.run(id, t);
          const img = syncImage(id, s, {}, at);
          if (img.changed) res.images++;
          setLink.run(s.id, id, JSON.stringify({ ...want, parent_id: parentId, image_id: img.image_id, art: img.art }), at);
          logActivity(user, id, 'create', `Spoolman-sync voegde "${want.name}" toe (spoel #${s.id})`);
          res.created++;
          continue;
        }
        const cur = db.prepare('SELECT * FROM things WHERE id = ?').get(link.thing_id);
        if (!cur) { res.skipped++; continue; } // in Mijn Spullen verwijderd: niet opnieuw aanmaken
        // 1.11.0: gearchiveerd in Spoolman = op. Het item gaat (na deze transactie) naar de prullenbak en de koppeling
        // verdwijnt, zodat een spoel die je in Spoolman terugzet bij de volgende sync opnieuw verschijnt.
        if (s.archived && removeThing && !cur.is_container) { remove.push({ spool_id: s.id, thing_id: cur.id, name: cur.name }); continue; }
        const prev = JSON.parse(link.synced);
        const set = {};
        // Het aantal volgt Spoolman ook als het hier met de hand is aangepast, behalve als Spoolman het gewicht niet
        // kent (dan is 1 maar een aanname) of als het item een container is geworden.
        const follow = weightLeft(s) != null && !cur.is_container;
        for (const k of ['name', 'description', 'quantity', 'price']) {
          if (want[k] !== cur[k] && (want[k] !== prev[k] || (k === 'quantity' && follow))) set[k] = want[k];
        }
        // Verplaatsen alleen als de plek in Spoolman (of de koppeltabel) veranderde én het item nog ligt waar de sync
        // het neerlegde. Zelf verplaatst in Mijn Spullen? Dan blijft het daar.
        const parentId = s.archived ? prev.parent_id : place.parentFor(s.location);
        if (parentId !== prev.parent_id && cur.parent_id === prev.parent_id && parentId !== cur.parent_id) set.parent_id = parentId;
        const img = syncImage(cur.id, s, prev, at);
        if (img.changed) res.images++;
        const keys = Object.keys(set);
        if (!keys.length && img.changed) db.prepare('UPDATE things SET version = version + 1, updated_at = ? WHERE id = ?').run(at, cur.id);
        if (keys.length) {
          db.prepare(`UPDATE things SET ${keys.map((k) => `${k} = ?`).join(', ')}, version = version + 1, updated_by = ?, updated_at = ? WHERE id = ?`)
            .run(...keys.map((k) => set[k]), user ? user.id : null, at, cur.id);
          const what = [];
          if ('quantity' in set) what.push(set.quantity === 0 ? 'aantal 0 (spoel leeg of gearchiveerd)' : `aantal ${set.quantity} (volgens Spoolman)`);
          if ('parent_id' in set) { what.push('verplaatst'); res.moved++; }
          if ('name' in set) what.push(`naam "${set.name}"`);
          if (what.length) logActivity(user, cur.id, 'update', `Spoolman-sync: "${set.name || cur.name}" ${what.join(', ')}`);
          res.updated++;
        } else if (!img.changed) res.unchanged++;
        setLink.run(s.id, cur.id, JSON.stringify({ ...want, parent_id: parentId, image_id: img.image_id, art: img.art }), at);
      }
      res.toRemove = remove;
      res.gone = db.prepare('SELECT spool_id FROM spoolman_links').all().filter((r) => !seen.has(r.spool_id)).length;
      if (res.created || res.updated || res.images) logActivity(user, null, 'spoolman', `${who}: Spoolman-sync, ${res.created} nieuw, ${res.updated} bijgewerkt${res.images ? `, ${res.images} spoelplaatje${res.images === 1 ? '' : 's'}` : ''}${res.gone ? `, ${res.gone} niet meer in Spoolman (blijven staan)` : ''}`);
      setSetting('spoolman_last', JSON.stringify(res));
      return res;
    });
    // Buiten de sync-transactie: deleteThing opent zelf een transactie.
    for (const r of result.toRemove) {
      try {
        removeThing(user, r.thing_id, `Spoolman-sync verwijderde "${r.name}" (spoel #${r.spool_id} gearchiveerd in Spoolman)`);
        db.prepare('DELETE FROM spoolman_links WHERE spool_id = ?').run(r.spool_id);
        result.removed++;
      } catch (e) { console.error(`Spoolman-sync: verwijderen van spoel #${r.spool_id} mislukt:`, e.message); }
    }
    delete result.toRemove;
    if (result.removed) {
      logActivity(user, null, 'spoolman', `${user ? user.display_name : 'Automatische sync'}: Spoolman-sync, ${result.removed} gearchiveerde spoel${result.removed === 1 ? '' : 'en'} naar de prullenbak`);
      setSetting('spoolman_last', JSON.stringify(result));
    }
    if (result.created || result.updated || result.images || result.removed || result.places.length) changed(user, 'thing', null);
    return result;
  }

  function start() {
    const tick = () => { if (url() && getSetting('spoolman_auto') === '1') sync(null).catch((e) => console.error('Spoolman-sync mislukt:', e.message)); };
    setTimeout(tick, 60e3).unref();
    setInterval(tick, HOUR).unref();
  }

  return { info, configure, sync, start };
}

module.exports = { createSpoolman, spoolName, spoolFields, parseMap };
