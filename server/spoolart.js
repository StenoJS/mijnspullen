'use strict';
// Plaatje van een filamentspoel in de kleur uit Spoolman (1.10.0). Zonder dependencies: zelf tekenen per pixel en
// als PNG opslaan (zlib zit in Node). Vooraanzicht: donkere flens, gewikkeld filament in de kleur(en), naaf met gat.
// Hoeveel filament er op de spoel zit volgt het resterende gewicht, in stappen van een kwart (geen nieuw plaatje
// bij elke gram). Meerkleurig: "longitudinal" = kleuren lopen in elkaar over rond de spoel, "coaxial" = ringen.
const zlib = require('node:zlib');

const BG = [241, 243, 246];
const FLANGE = [44, 48, 56];
const HUB = [62, 67, 77];

const CRC = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
function crc32(buf) { let c = 0xffffffff; for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function encodePng(w, h, rgb) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 3 + 1)] = 0; rgb.copy(raw, y * (w * 3 + 1) + 1, y * w * 3, (y + 1) * w * 3); }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2; // 8 bit RGB
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

const hexRgb = (hex) => { const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim()); return m ? [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)) : null; };
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const clamp = (v, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
const edge = (d, aa) => clamp(0.5 - d / aa); // 1 binnen, 0 buiten, zachte rand van 1 pixel

// Wat het plaatje bepaalt; verandert dit, dan maakt de sync een nieuw plaatje.
function spoolArt(spool) {
  const f = (spool && spool.filament) || {};
  const multi = String(f.multi_color_hexes || '').split(',').map((s) => s.trim().replace(/^#/, '').toUpperCase()).filter((s) => hexRgb(s));
  const colors = multi.length ? multi : [hexRgb(f.color_hex) ? String(f.color_hex).replace(/^#/, '').toUpperCase() : null].filter(Boolean);
  const finish = /silk|glans|shiny/i.test(`${f.material} ${f.name}`) ? 'silk' : /matte?\b/i.test(`${f.material} ${f.name}`) ? 'matte' : 'normal';
  const left = Number(spool && spool.remaining_weight), total = Number((spool && spool.initial_weight) || f.weight);
  const level = spool && spool.archived ? 0 : Number.isFinite(left) && total > 0 ? Math.ceil(clamp(left / total) * 4) : 4;
  const dir = multi.length > 1 && f.multi_color_direction === 'coaxial' ? 'coaxial' : 'longitudinal';
  return { colors, finish, level, dir, key: `${colors.join(',') || 'none'}|${dir}|${finish}|${level}` };
}

function render(art, size) {
  const S = size, c = S / 2, aa = 1;
  const rgb = Buffer.alloc(S * S * 3);
  const cols = (art.colors.length ? art.colors : ['B8BEC8']).map(hexRgb);
  const rOut = 0.47 * S, rRim = 0.445 * S, rHub = 0.2 * S, rHole = 0.085 * S;
  const rFill = rHub + (rRim - rHub - 0.01 * S) * [0, 0.3, 0.55, 0.78, 1][art.level];
  const contrast = art.finish === 'matte' ? 0.5 : 1;
  // Donker filament op een donkere spoel valt weg: dan een lichtgrijze spoel.
  const lum = (c) => (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255;
  const darkFil = art.level > 0 && cols.reduce((m, c) => m + lum(c), 0) / cols.length < 0.3;
  const flangeBase = darkFil ? [176, 182, 192] : FLANGE, flangeHi = darkFil ? [222, 226, 232] : [90, 96, 108];
  const hubBase = darkFil ? [150, 156, 166] : HUB, hubHi = darkFil ? [196, 201, 209] : [110, 116, 128];
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const dx = x + 0.5 - c, dy = y + 0.5 - c, r = Math.hypot(dx, dy);
      const ang = Math.atan2(dy, dx); // -pi..pi
      const light = (-dx - dy) / (Math.SQRT2 * rOut); // licht van linksboven: -1..1
      // achtergrond met een zachte schaduw onder de spoel
      const sh = clamp((r - rOut * 0.98) / (0.06 * S));
      let px = mix(mix(BG, [200, 204, 212], 1 - sh), BG, 0.4 + 0.6 * sh);
      // flens (achterkant, donker) tot de buitenrand
      const flange = mix(flangeBase, flangeHi, clamp(0.35 + 0.35 * light));
      px = mix(px, flange, edge(r - rOut, aa));
      // rand van de flens iets lichter
      const rimLine = clamp(1 - Math.abs(r - rRim) / (0.006 * S));
      px = mix(px, darkFil ? [235, 238, 242] : [120, 126, 138], 0.5 * rimLine * edge(r - rOut, aa));
      // filament
      if (r < rFill + 1 && r > rHub - 1 && art.level > 0) {
        let col;
        if (cols.length === 1) col = cols[0];
        else if (art.dir === 'coaxial') col = cols[Math.floor(((r - rHub) / (0.018 * S))) % cols.length];
        else { const t = ((ang + Math.PI) / (2 * Math.PI)) * cols.length; const i = Math.floor(t); col = mix(cols[i % cols.length], cols[(i + 1) % cols.length], t - i); }
        const wind = Math.sin(((r - rHub) / (0.0105 * S)) * Math.PI * 2); // wikkelingen
        const depth = (r - rHub) / Math.max(1, rFill - rHub); // binnen donkerder
        let shade = (0.78 + 0.22 * depth) * (1 + 0.16 * contrast * light) * (1 - 0.06 * contrast * (wind * 0.5 + 0.5));
        let p = col.map((v) => clamp(v * shade + (lum(col) < 0.2 ? 18 * (wind * 0.5 + 0.5) * contrast + 14 * light : 0), 0, 255));
        if (art.finish !== 'matte') {
          // glimlicht: een zachte boog linksboven; bij silk sterker en scherper
          const a = Math.cos(ang + Math.PI * 0.75); // 1 linksboven
          const spec = Math.pow(clamp(a), art.finish === 'silk' ? 18 : 10) * (0.5 + 0.5 * depth);
          p = mix(p, [255, 255, 255], spec * (art.finish === 'silk' ? 0.75 : 0.3));
        }
        const cover = edge(r - rFill, aa) * edge(rHub - r, aa);
        px = mix(px, p, cover);
        // dunne schaduwlijn aan de buitenkant van de wikkeling
        px = mix(px, [0, 0, 0], 0.18 * clamp(1 - Math.abs(r - rFill) / (0.004 * S)) * cover);
      }
      // naaf
      const hub = mix(hubBase, hubHi, clamp(0.4 + 0.4 * light));
      px = mix(px, hub, edge(r - rHub, aa));
      // zes ronde gaatjes in de naaf
      const step = Math.PI / 3, k = Math.round(ang / step) * step, rr = (rHole + rHub) / 2;
      const dh = Math.hypot(dx - rr * Math.cos(k), dy - rr * Math.sin(k));
      px = mix(px, mix(flangeBase, [0, 0, 0], 0.45), edge(dh - 0.022 * S, aa));
      // gat in het midden
      px = mix(px, mix(BG, [190, 195, 204], 0.5), edge(r - rHole, aa));
      px = mix(px, [30, 33, 40], 0.6 * clamp(1 - Math.abs(r - rHole) / (0.005 * S)));
      const o = (y * S + x) * 3;
      rgb[o] = Math.round(px[0]); rgb[o + 1] = Math.round(px[1]); rgb[o + 2] = Math.round(px[2]);
    }
  }
  return encodePng(S, S, rgb);
}

module.exports = { spoolArt, render, encodePng, hexRgb };
