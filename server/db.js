'use strict';
// SQLite via de ingebouwde node:sqlite (Node >= 22.13) — geen npm-dependencies nodig.
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');

const SCHEMA_VERSION = 8;

// Kleine letters zonder accenten: "Café" → "cafe". Gebruikt voor zoeken (ook in SQL, als plain(kolom)).
const plain = (s) => (s == null ? '' : String(s).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase());

function openDb(dataDir) {
  fs.mkdirSync(path.join(dataDir, 'images'), { recursive: true });
  const db = new DatabaseSync(path.join(dataDir, 'mijn-spullen.db'));
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');
  db.function('plain', { deterministic: true }, plain); // voor zoeken zonder accenten
  migrate(db, dataDir);
  // Verwerkte wijzigingen van telefoons (1.21.0). Kwam het antwoord door slecht bereik niet aan, dan stuurt de app dezelfde
  // wijziging nog eens; aan dit kenmerk zien we dat hij al verwerkt is. Losse hulptabel, dus zonder nieuw schemanummer.
  db.exec(`CREATE TABLE IF NOT EXISTS sync_ops (
    op_id TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, result TEXT NOT NULL, at TEXT NOT NULL)`);
  return db;
}

function migrate(db, dataDir) {
  db.exec('CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT)');
  const row = db.prepare("SELECT value FROM meta WHERE key='schema_version'").get();
  const current = row ? Number(row.value) : 0;
  if (current < 1) {
    db.exec(`
      CREATE TABLE users (
        id INTEGER PRIMARY KEY,
        username TEXT NOT NULL UNIQUE COLLATE NOCASE,
        display_name TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('admin','member')),
        disabled INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );
      CREATE TABLE sessions (
        token_hash TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL
      );
      -- Eén tabel voor containers (huis, kamer, doos…) én items: alles kan genest worden.
      CREATE TABLE things (
        id INTEGER PRIMARY KEY,
        parent_id INTEGER REFERENCES things(id) ON DELETE CASCADE,
        is_container INTEGER NOT NULL DEFAULT 0,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        notes TEXT NOT NULL DEFAULT '',
        quantity REAL NOT NULL DEFAULT 1,
        min_quantity REAL,
        barcode TEXT,
        price REAL,
        expires_on TEXT,
        favourite INTEGER NOT NULL DEFAULT 0,
        version INTEGER NOT NULL DEFAULT 1,
        created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX idx_things_parent ON things(parent_id);
      CREATE INDEX idx_things_barcode ON things(barcode);
      CREATE INDEX idx_things_expires ON things(expires_on);
      CREATE TABLE tags (
        id INTEGER PRIMARY KEY,
        parent_id INTEGER REFERENCES tags(id) ON DELETE SET NULL,
        name TEXT NOT NULL,
        color TEXT NOT NULL DEFAULT '#64748b'
      );
      CREATE TABLE thing_tags (
        thing_id INTEGER NOT NULL REFERENCES things(id) ON DELETE CASCADE,
        tag_id INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
        PRIMARY KEY (thing_id, tag_id)
      );
      CREATE TABLE images (
        id INTEGER PRIMARY KEY,
        thing_id INTEGER NOT NULL REFERENCES things(id) ON DELETE CASCADE,
        mime TEXT NOT NULL,
        ext TEXT NOT NULL,
        has_thumb INTEGER NOT NULL DEFAULT 0,
        position INTEGER NOT NULL DEFAULT 0,
        created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at TEXT NOT NULL
      );
      CREATE INDEX idx_images_thing ON images(thing_id);
      CREATE TABLE activity (
        id INTEGER PRIMARY KEY,
        user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        thing_id INTEGER,
        action TEXT NOT NULL,
        summary TEXT NOT NULL,
        at TEXT NOT NULL
      );
      CREATE INDEX idx_activity_at ON activity(at);
    `);
  }
  if (current < 2) {
    db.exec(`
      -- NFC: serienummer van een gekoppelde tag (een tag kan ook alleen een URL bevatten).
      ALTER TABLE things ADD COLUMN nfc_id TEXT;
      CREATE INDEX idx_things_nfc ON things(nfc_id);
      -- API-tokens voor Home Assistant, scripts en een eventuele native app.
      CREATE TABLE api_tokens (
        id INTEGER PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        token_hash TEXT NOT NULL UNIQUE,
        prefix TEXT NOT NULL,
        created_at TEXT NOT NULL,
        last_used_at TEXT
      );
      -- Meldingen die al verstuurd zijn (zodat Home Assistant niet elke dag hetzelfde krijgt).
      CREATE TABLE notified (
        thing_id INTEGER NOT NULL REFERENCES things(id) ON DELETE CASCADE,
        kind TEXT NOT NULL,
        at TEXT NOT NULL,
        PRIMARY KEY (thing_id, kind)
      );
    `);
  }
  if (current < 3) {
    db.exec(`
      -- Uitlenen
      ALTER TABLE things ADD COLUMN lent_to TEXT;
      ALTER TABLE things ADD COLUMN lent_at TEXT;
      ALTER TABLE things ADD COLUMN lent_due TEXT;
      -- Handmatig op de boodschappenlijst gezet
      ALTER TABLE things ADD COLUMN on_list INTEGER NOT NULL DEFAULT 0;
      -- Prullenbak: verwijderde (sub)bomen als momentopname, 30 dagen herstelbaar
      CREATE TABLE trash (
        id INTEGER PRIMARY KEY,
        thing_id INTEGER NOT NULL,
        name TEXT NOT NULL,
        is_container INTEGER NOT NULL,
        item_count INTEGER NOT NULL,
        parent_id INTEGER,
        payload TEXT NOT NULL,
        deleted_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        deleted_at TEXT NOT NULL
      );
    `);
  }
  if (current < 4) {
    // Profielfoto per gebruiker (bestand images/avatar-<id>.jpg); de tijd dient ook als versie voor de cache.
    db.exec('ALTER TABLE users ADD COLUMN avatar_at TEXT;');
  }
  if (current < 5) {
    // Id's nooit hergebruiken: anders wijst een oud QR-label/NFC-tag naar een nieuw ding, toont de browser een
    // oude foto uit de cache (foto's zijn 'immutable') en botsen foto-bestanden in de prullenbak.
    if (current > 0 && dataDir && db.prepare('SELECT COUNT(*) c FROM things').get().c > 0) {
      const dir = path.join(dataDir, 'backups');
      fs.mkdirSync(dir, { recursive: true });
      const file = path.join(dir, `mijn-spullen-${new Date().toISOString().slice(0, 19).replace(/:/g, '-')}.db`);
      if (!fs.existsSync(file)) db.prepare('VACUUM INTO ?').run(file);
    }
    db.exec('PRAGMA foreign_keys = OFF;');
    try {
      tx(db, () => {
        addAutoincrement(db, 'things');
        addAutoincrement(db, 'images');
        const trashMax = (key) => db.prepare(`SELECT MAX(json_extract(j.value, '$.id')) m FROM trash, json_each(trash.payload, '$.${key}') j`).get().m || 0;
        seedSequence(db, 'things', Math.max(trashMax('things'), db.prepare('SELECT MAX(thing_id) m FROM activity').get().m || 0));
        seedSequence(db, 'images', trashMax('images'));
        const bad = db.prepare('PRAGMA foreign_key_check').all();
        if (bad.length) throw new Error(`Migratie v5: ${bad.length} ongeldige verwijzingen`);
      });
    } finally {
      db.exec('PRAGMA foreign_keys = ON;');
    }
  }
  if (current < 6) {
    // Staat van een item: nib (nieuw in doos), opened, built, loose; NULL = onbekend. Additief, bestaande data blijft gelijk.
    db.exec('ALTER TABLE things ADD COLUMN condition TEXT;');
  }
  if (current > 0 && current < 7) {
    // 1.3.1: staat "Lege doos" erbij. Items met de tag "Lege doos" krijgen die staat, alleen als hun staat nog leeg
    // is. Additief: de tag blijft staan, elke wijziging krijgt een activity-regel.
    tx(db, () => {
      const rows = db.prepare(`SELECT t.id, t.name FROM things t WHERE t.is_container = 0 AND t.condition IS NULL
        AND EXISTS (SELECT 1 FROM thing_tags tt JOIN tags g ON g.id = tt.tag_id WHERE tt.thing_id = t.id AND lower(trim(g.name)) = 'lege doos')`).all();
      const at = new Date().toISOString();
      const upd = db.prepare('UPDATE things SET condition = ?, version = version + 1, updated_at = ? WHERE id = ?');
      const log = db.prepare('INSERT INTO activity(user_id,thing_id,action,summary,at) VALUES(NULL,?,?,?,?)');
      for (const r of rows) {
        upd.run('empty', at, r.id);
        log.run(r.id, 'update', `Staat van "${r.name}" gezet op Lege doos (had de tag Lege doos; update 1.3.1)`, at);
      }
      // Daarna de tag weghalen (afgesproken met Steno), maar alleen als hij nergens anders meer voor nodig is:
      // geen subtags en alle items ermee hebben nu staat Lege doos. Containers met de tag houden hem.
      for (const g of db.prepare("SELECT id, name FROM tags WHERE lower(trim(name)) = 'lege doos'").all()) {
        if (db.prepare('SELECT 1 FROM tags WHERE parent_id = ?').get(g.id)) continue;
        const rest = db.prepare(`SELECT COUNT(*) c FROM thing_tags tt JOIN things t ON t.id = tt.thing_id
          WHERE tt.tag_id = ? AND (t.is_container = 1 OR t.condition IS NOT 'empty')`).get(g.id).c;
        if (rest) continue;
        const n = db.prepare('DELETE FROM thing_tags WHERE tag_id = ?').run(g.id).changes;
        db.prepare('DELETE FROM tags WHERE id = ?').run(g.id);
        log.run(null, 'tag', `Tag "${g.name}" weggehaald: is nu de staat Lege doos (${n} item${n === 1 ? '' : 's'}; update 1.3.1)`, at);
      }
    });
  }
  if (current < 8 && !db.prepare("SELECT 1 FROM pragma_table_info('users') WHERE name = 'theme'").get()) {
    // Themakleur per gebruiker; NULL = groen (de standaard). Additief.
    db.exec('ALTER TABLE users ADD COLUMN theme TEXT;');
  }
  db.prepare("INSERT INTO meta(key,value) VALUES('schema_version',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value")
    .run(String(SCHEMA_VERSION));
}

// Tabel opnieuw opbouwen met AUTOINCREMENT (kolommen, volgorde en indexen blijven gelijk).
function addAutoincrement(db, table) {
  const row = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?").get(table);
  if (!row || /AUTOINCREMENT/i.test(row.sql)) return;
  const create = row.sql
    .replace(/^CREATE TABLE\s+"?\w+"?/i, `CREATE TABLE ${table}_new`)
    .replace(/\bid INTEGER PRIMARY KEY\b/i, 'id INTEGER PRIMARY KEY AUTOINCREMENT');
  if (!/AUTOINCREMENT/.test(create)) throw new Error(`Migratie v5: kan ${table} niet omzetten`);
  const indexes = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'index' AND tbl_name = ? AND sql IS NOT NULL").all(table);
  db.exec(create);
  db.exec(`INSERT INTO ${table}_new SELECT * FROM ${table}`);
  db.exec(`DROP TABLE ${table}`);
  db.exec(`ALTER TABLE ${table}_new RENAME TO ${table}`);
  for (const i of indexes) db.exec(i.sql);
}
// Volgende id hoger dan alles wat ooit bestond (ook wat nu in de prullenbak ligt).
function seedSequence(db, table, floor) {
  const max = Math.max(floor || 0, db.prepare(`SELECT COALESCE(MAX(id), 0) m FROM ${table}`).get().m);
  const cur = db.prepare('SELECT seq FROM sqlite_sequence WHERE name = ?').get(table);
  if (cur) { if (cur.seq < max) db.prepare('UPDATE sqlite_sequence SET seq = ? WHERE name = ?').run(max, table); }
  else db.prepare('INSERT INTO sqlite_sequence(name, seq) VALUES(?, ?)').run(table, max);
}

// Binnen een lopende transactie doet een volgende tx gewoon mee: alles of niets.
const busy = new WeakSet();
function tx(db, fn) {
  if (busy.has(db)) return fn();
  db.exec('BEGIN IMMEDIATE');
  busy.add(db);
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    try { db.exec('ROLLBACK'); } catch (_) { /* ignore */ }
    throw e;
  } finally { busy.delete(db); }
}

module.exports = { openDb, tx, plain, SCHEMA_VERSION };
