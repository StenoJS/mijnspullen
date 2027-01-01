// Kleine hulpfuncties: DOM-bouwer, API-client, iconen, formattering, afbeeldingen.

export function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'value') el.value = v;
    else if (k === 'checked' || k === 'selected' || k === 'disabled') el[k] = !!v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  const add = (c) => {
    if (c == null || c === false) return;
    if (Array.isArray(c)) c.forEach(add);
    else el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  };
  kids.forEach(add);
  return el;
}

// Tekstkleur die leesbaar is op een tagkleur: donker op lichte kleuren, wit op donkere (relatieve luminantie).
export function textOn(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''));
  if (!m) return '#fff';
  const lin = (i) => { const c = parseInt(m[1].slice(i, i + 2), 16) / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const L = 0.2126 * lin(0) + 0.7152 * lin(2) + 0.0722 * lin(4);
  return L > 0.35 ? '#1f2937' : '#fff'; // grens iets boven het wiskundige midden: rood/oranje-rood houdt witte tekst
}

// Het Lego-setnummer in een naam: een los getal van 4 t/m 7 cijfers, zonder variant (-1). Eén per item.
// Typenummers als "NCC-1701" tellen niet mee (streepje ervoor). Een nummer vooraan wint ("10356 Star Trek …"),
// anders het eerste nummer van 5+ cijfers, anders het eerste.
export function legoSetNumber(name) {
  const text = String(name || '');
  const nums = [...text.matchAll(/(?<![\d.,\-\p{L}])(\d{4,7})(?:-\d{1,2})?(?![\d.,]|\p{L})/gu)];
  if (!nums.length) return null;
  const lead = nums.find((m) => !text.slice(0, m.index).replace(/^\s*(?:lego\s*)?#?\s*/i, '').length);
  return (lead || nums.find((m) => m[1].length >= 5) || nums[0])[1];
}
export const brickwatchUrl = (num) => `https://brickwat.ch/${encodeURIComponent(num)}`;

// Zoeken zonder accenten en hoofdletters: "Café" → "cafe" (de server doet hetzelfde).
export const plain = (s) => String(s || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

// Wat bladeren verbergt: lege dozen en ruimtes (ook dieper geen item) en items met aantal 0. Items in `keep` (id's die
// op dit scherm nog voorraad hadden) blijven staan, anders verspringt de lijst terwijl je op − tikt.
export function emptyInBrowse(things, keep = new Set()) {
  return {
    places: things.filter((t) => t.is_container && t.has_items === false),
    items: things.filter((t) => !t.is_container && t.quantity <= 0 && !keep.has(t.id)),
  };
}
export const flat = (...kids) => kids.flat(Infinity).filter((k) => k != null && k !== false);

const ICONS = {
  box: 'M21 8 12 3 3 8v8l9 5 9-5zM3 8l9 5 9-5M12 13v8',
  tag: 'M3 12V4h8l10 10-8 8zM7.5 8.5h.01',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM21 21l-4.3-4.3',
  scan: 'M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M7 12h10',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  home: 'M3 11 12 3l9 8M5 10v10h14V10',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  star: 'M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z',
  clock: 'M12 7v5l3 2M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z',
  alert: 'M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z',
  camera: 'M4 8h3l2-3h6l2 3h3v11H4zM12 17a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z',
  sparkle: 'M12 3l1.8 4.7 4.7 1.8-4.7 1.8L12 16l-1.8-4.7-4.7-1.8 4.7-1.8zM19 14l.9 2.1 2.1.9-2.1.9L19 20l-.9-2.1-2.1-.9 2.1-.9z',
  x: 'M6 6l12 12M18 6 6 18',
  back: 'M15 5l-7 7 7 7',
  chevron: 'M9 5l7 7-7 7',
  move: 'M5 9l-3 3 3 3M9 5l3-3 3 3M15 19l-3 3-3-3M19 9l3 3-3 3M2 12h20M12 2v20',
  trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0',
  logout: 'M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 8l-4 4 4 4M6 12h11',
  download: 'M12 4v11M7 11l5 5 5-5M5 20h14',
  folder: 'M3 6a1 1 0 0 1 1-1h5l2 2h8a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z',
  nfc: 'M6 8.5a5 5 0 0 1 0 7M9 6a8.5 8.5 0 0 1 0 12M12.5 3.5a12 12 0 0 1 0 17M3 11v2',
  flash: 'M13 2 4 14h7l-1 8 9-12h-7z',
  print: 'M6 9V3h12v6M6 18H4v-7h16v7h-2M7 14h10v7H7z',
  upload: 'M12 16V5M7 9l5-5 5 5M5 20h14',
  key: 'M14 10a4 4 0 1 0-3.5 4L9 15.5V18H6.5v2.5H3V17l6.5-6.5A4 4 0 0 0 14 10zM15.5 8.5h.01',
  image: 'M4 5h16v14H4zM4 15l4-4 4 4 3-3 5 5M15.5 9h.01',
  qr: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 18h2v2h-2zM14 18h2M18 14h2',
  link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
  check: 'M5 12l5 5L20 7',
  undo: 'M9 14 4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3',
  cart: 'M3 4h2l2.5 11h11L21 7H6.2M9 20h.01M18 20h.01',
  hand: 'M7 11V6a1.5 1.5 0 0 1 3 0v4M10 10V4.5a1.5 1.5 0 0 1 3 0V10M13 10V5.5a1.5 1.5 0 0 1 3 0V12M16 9.5a1.5 1.5 0 0 1 3 0V14a7 7 0 0 1-7 7h-.5A6.5 6.5 0 0 1 6 17.5L3.5 13a1.5 1.5 0 0 1 2.6-1.5L7 13',
  select: 'M4 4h6v6H4zM14 6h6M14 8h4M4 14h6v6H4zM14 16h6M14 18h4',
  shield: 'M12 3 4 6v6c0 4.5 3.4 8.2 8 9 4.6-.8 8-4.5 8-9V6z',
  filter: 'M4 6h16M7 12h10M10 18h4',
};
export function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'i');
  svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  p.setAttribute('d', ICONS[name] || ICONS.box);
  svg.append(p);
  return svg;
}

// ---------- API ----------
export class ApiError extends Error {
  constructor(status, message, data) { super(message); this.status = status; this.data = data; }
}
let onUnauthorized = () => {};
let changedAt = 0; // laatste wijziging: wat daarvóór is opgehaald kan verouderd zijn
export const CLIENT_ID = Math.random().toString(36).slice(2) + Date.now().toString(36);
export const setUnauthorizedHandler = (fn) => { onUnauthorized = fn; };

export async function api(method, url, body, extraHeaders, signal) {
  if (method === 'GET') return request(method, url, body, extraHeaders, signal);
  dataChanged();
  try { return await request(method, url, body, extraHeaders, signal); } finally { dataChanged(); }
}
// Lukte het laatste verzoek niet, dan gaan we er even van uit dat er geen bereik is: niet bij elke tik opnieuw wachten.
let failedAt = 0;
export const looksOffline = () => (typeof navigator !== 'undefined' && navigator.onLine === false) || Date.now() - failedAt < 20000;
export async function request(method, url, body, extraHeaders, signal) {
  const isRaw = body instanceof Blob;
  let res;
  try {
    res = await fetch(url, {
      method, signal,
      credentials: 'same-origin',
      headers: { 'X-Requested-With': 'mijn-spullen', 'X-Client-Id': CLIENT_ID, ...(body && !isRaw ? { 'Content-Type': 'application/json' } : {}), ...(extraHeaders || {}) },
      body: body ? (isRaw ? body : JSON.stringify(body)) : undefined,
    });
  } catch {
    failedAt = Date.now();
    throw new ApiError(0, 'Geen verbinding met de server');
  }
  const isJson = (res.headers.get('content-type') || '').includes('json');
  failedAt = res.status >= 502 && res.status <= 504 && !isJson ? Date.now() : 0; // met JSON antwoordt de app zelf (bijv. Lego-database onbereikbaar)
  let data = null;
  if (isJson) data = await res.json().catch(() => null);
  if (!res.ok) {
    if (res.status === 401 && !url.endsWith('/login') && !url.endsWith('/setup')) onUnauthorized();
    throw new ApiError(res.status, (data && data.error) || `Fout ${res.status}`, data);
  }
  return data;
}

// ---------- bewaarde gegevens (slecht bereik) ----------
// Schermen die je al eens opende staan ook op het toestel. Antwoordt de server niet binnen SLOW_MS (of helemaal niet),
// dan tonen we die bewaarde versie. Het echte antwoord komt er daarna overheen. Bij goed bereik is alles gewoon live.
const DATA_CACHE = 'mijn-spullen-data-v1';
const SLOW_MS = 1000, GIVE_UP_MS = 60000, MAX_SAVED = 80;
// Alles in één lijst: daaruit halen we zonder verbinding ook plekken en items die je nog niet eerder opende.
const ALL_URL = '/api/things?limit=5000', ALL_MAX_AGE = 3600e3;
const KEEP = [ALL_URL, '/api/tree', '/api/tags', '/api/me', '/api/setup-status', '/api/stats'];
const saved = new Map(); // url -> { text, sent, got, live }: sent = verzoek verstuurd, got = antwoord binnen, live = sinds het openen opgehaald
const stale = new Map(); // url -> bewaarde versie die nu getoond wordt en nog niet ververst is
const inFlight = new Set();
let slow = false, epoch = 0;
let onFresh = () => {}, onStale = () => {};
let disk = Promise.resolve(); // schrijf- en wisacties netjes na elkaar
const onDisk = (fn) => { if ('caches' in window) disk = disk.then(fn).catch(() => {}); return disk; };

export function dataChanged() { changedAt = Date.now(); }
// fresh(url, data): het echte antwoord wijkt af van wat er getoond werd. staleChange(tijd | null): toont het scherm bewaarde gegevens?
export function onSavedData(fresh, staleChange) { onFresh = fresh; onStale = staleChange; }
export function clearSaved() {
  epoch++; saved.clear(); stale.clear(); onStale(null);
  onDisk(() => caches.delete(DATA_CACHE));
}
function save(url, entry) {
  saved.set(url, entry);
  onDisk(async () => {
    const c = await caches.open(DATA_CACHE);
    await c.put(url, new Response(entry.text, { headers: { 'x-sent': String(entry.sent), 'x-got': String(entry.got) } }));
    const keys = await c.keys();
    const extra = keys.filter((k) => !KEEP.some((u) => k.url.endsWith(u)));
    for (const k of extra.slice(0, Math.max(0, extra.length - MAX_SAVED))) await c.delete(k);
  });
}
async function readSaved(url) {
  if (saved.has(url) || !('caches' in window)) return saved.get(url) || null;
  try {
    await disk;
    const r = await (await caches.open(DATA_CACHE)).match(url);
    if (!r) return null;
    const entry = { text: await r.text(), sent: Number(r.headers.get('x-sent')), got: Number(r.headers.get('x-got')) };
    if (!saved.has(url)) saved.set(url, entry);
    return saved.get(url);
  } catch { return null; }
}
let derive = () => null; // (url, alles) → gegevens voor dat scherm; zie overlay.js
export const setDerive = (fn) => { derive = fn; };
export async function peekSaved(url) { const hit = await readSaved(url) || await readDerived(url); return hit ? JSON.parse(hit.text) : null; }
async function readDerived(url) {
  const all = url.startsWith('/api/things') || url === '/api/tree' ? await readSaved(ALL_URL) : null;
  const data = all && derive(url, JSON.parse(all.text).things);
  return data ? { text: JSON.stringify(data), sent: all.sent, got: all.got } : null;
}
// Op de achtergrond, hooguit één keer per uur.
export async function saveAll() {
  const hit = await readSaved(ALL_URL);
  if (looksOffline() || inFlight.has(ALL_URL) || (navigator.connection || {}).saveData || (hit && Date.now() - hit.got < ALL_MAX_AGE)) return;
  await fetchAndSave(ALL_URL, AbortSignal.timeout(GIVE_UP_MS));
}
export const unreachable = (e) => e.status === 0 || (e.status >= 502 && e.status <= 504);
const setStale = (url, hit) => { if (hit) stale.set(url, hit); else stale.delete(url); onStale(stale.size ? Math.min(...[...stale.values()].map((s) => s.got)) : null); };
async function fetchAndSave(url, signal) {
  const mine = epoch, sent = Date.now();
  inFlight.add(url);
  try {
    const data = await api('GET', url, null, null, signal);
    const got = Date.now();
    slow = got - sent > SLOW_MS;
    // Uitgelogd terwijl dit onderweg was: niets meer bewaren.
    if (mine === epoch) save(url, { text: JSON.stringify(data), sent, got, live: true });
    return data;
  } finally { inFlight.delete(url); }
}
// Ververst op de achtergrond een scherm dat nu bewaarde gegevens toont.
async function catchUp(url, hit, req, mine) {
  try {
    const data = await req;
    if (mine !== epoch) return;
    setStale(url, null);
    if (JSON.stringify(data) !== hit.text) onFresh(url, data);
  } catch (e) {
    if (mine !== epoch || unreachable(e)) return; // nog steeds geen bereik: retrySaved probeert het later weer
    setStale(url, null);
    if (e.status !== 401) onFresh(url, null); // bijv. intussen verwijderd: het scherm haalt zelf opnieuw op
  }
}
export function retrySaved() {
  for (const [url, hit] of stale) if (!inFlight.has(url)) catchUp(url, hit, fetchAndSave(url, AbortSignal.timeout(GIVE_UP_MS)), epoch);
}
export async function apiSaved(url) {
  const hit = await readSaved(url) || await readDerived(url);
  if (!hit) return fetchAndSave(url);
  const current = hit.sent > changedAt;
  // Net binnengekomen over een trage verbinding: niet meteen nog eens ophalen.
  if (slow && hit.live && current && !stale.has(url) && Date.now() - hit.got < 10000) return JSON.parse(hit.text);
  const mine = epoch;
  const req = fetchAndSave(url, AbortSignal.timeout(GIVE_UP_MS));
  // Na een wijziging klopt de bewaarde versie niet meer: dan wachten we op de server, behalve als er toch geen bereik is.
  const late = Symbol('late');
  let timer;
  const wait = current || looksOffline() ? new Promise((r) => { timer = setTimeout(() => r(late), slow ? 0 : SLOW_MS); }) : new Promise(() => {});
  try {
    const first = await Promise.race([req, wait]);
    if (first !== late) { setStale(url, null); return first; }
  } catch (e) {
    if (!unreachable(e) || mine !== epoch) throw e;
  } finally { clearTimeout(timer); }
  slow = true;
  if (mine === epoch) { setStale(url, hit); catchUp(url, hit, req, mine); }
  return JSON.parse(hit.text);
}

// ---------- formattering ----------
const eur = new Intl.NumberFormat('nl-NL', { style: 'currency', currency: 'EUR' });
export const money = (n) => eur.format(n);
const eur0 = new Intl.NumberFormat('nl-NL', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
export const euros = (n) => eur0.format(n); // hele euro's, voor in een lijst
export const num = (n) => new Intl.NumberFormat('nl-NL', { maximumFractionDigits: 2 }).format(n);
export function daysUntil(iso) {
  if (!iso) return null;
  const [y, m, d] = iso.split('-').map(Number);
  const target = new Date(y, m - 1, d);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  return Math.round((target - today) / 86400000);
}
export function fmtDate(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleString('nl-NL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}
export function expiryText(iso) {
  const d = daysUntil(iso);
  if (d == null) return null;
  if (d < 0) return `Verlopen (${-d} d geleden)`;
  if (d === 0) return 'Verloopt vandaag';
  return `Nog ${d} d houdbaar`;
}
export const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

// ---------- toasts & dialogs ----------
export function toast(msg, isErr, action) {
  const el = h('div', { class: 'toast' + (isErr ? ' err' : '') + (action ? ' has-action' : '') }, msg,
    action && h('button', { class: 'toast-btn', onclick: () => { el.remove(); action.fn(); } }, action.label));
  document.getElementById('toasts').append(el);
  setTimeout(() => el.remove(), action ? 7000 : isErr ? 5000 : 2500);
}
export function openDialog(build) {
  return new Promise((resolve) => {
    const dlg = h('dialog');
    const close = (v) => { dlg.close(); dlg.remove(); resolve(v); };
    dlg.append(build(close));
    // Esc of de terugknop van Android. Een dialoog met camera of NFC zet close.onCancel om die ook te stoppen.
    dlg.addEventListener('cancel', (e) => { if (e.target !== dlg) return; if (close.onCancel) close.onCancel(); dlg.remove(); resolve(undefined); });
    document.body.append(dlg);
    dlg.showModal();
  });
}
export const confirmDialog = (title, text, okLabel = 'Verwijderen', danger = true) =>
  openDialog((close) => h('div', { class: 'dlg' },
    h('h2', {}, title), h('p', { style: 'margin:0;color:var(--muted)' }, text),
    h('div', { class: 'dlg-actions' },
      h('button', { class: 'btn', onclick: () => close(false) }, 'Annuleren'),
      h('button', { class: 'btn primary' + (danger ? ' danger' : ''), style: danger ? 'background:var(--danger);border-color:var(--danger);color:#fff' : '', onclick: () => close(true) }, okLabel)))).then(Boolean);

// ---------- afbeeldingen verkleinen in de browser ----------
export async function shrinkImage(file, maxSide, quality) {
  const bmp = await createImageBitmap(file).catch(() => null);
  if (!bmp) throw new Error('Kan deze afbeelding niet lezen');
  const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); // JPEG kent geen doorzichtig: wit in plaats van zwart
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close?.();
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Verkleinen mislukt'))), 'image/jpeg', quality));
}
// Klein plaatje maken voor een foto die al op de server staat (van internet, of buiten de app om toegevoegd).
export async function makeThumb(imageId) {
  const r = await fetch(`/api/images/${imageId}`, { credentials: 'same-origin' });
  if (!r.ok) throw new Error('Foto niet gevonden');
  const thumb = await shrinkImage(await r.blob(), 320, 0.7);
  await api('PUT', `/api/images/${imageId}/thumb`, thumb, { 'Content-Type': 'image/jpeg' });
}
export async function importPhoto(thingId, body) {
  const { image } = await api('POST', `/api/things/${thingId}/images/import`, body);
  await makeThumb(image.id).catch(() => {}); // lukt het nu niet, dan later op de achtergrond
  return image;
}
// Verkleinde foto plus klein plaatje, klaar om te versturen (offline.js doet dat, nu of later).
export async function preparePhoto(file) { return { main: await shrinkImage(file, 1600, 0.82), thumb: await shrinkImage(file, 320, 0.7) }; }
