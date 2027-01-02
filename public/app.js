import { CLIENT_ID, h, flat, icon, api, ApiError, setUnauthorizedHandler, money, euros, num, daysUntil, fmtDate, expiryText, debounce, toast, openDialog, confirmDialog, importPhoto, makeThumb, shrinkImage, saveAll, onSavedData, retrySaved, clearSaved, dataChanged, textOn, legoSetNumber, brickwatchUrl, plain, emptyInBrowse } from './lib.js';
import { nfcSupported, readTag, linkTag } from './nfc.js';
import { qrSvg } from './qr.js';
import { apiSaved, change, waiting, openIssues, discard, flush, settleIssue, startOffline, stopOffline } from './offline.js';

const app = document.getElementById('app');
const S = { me: null, tags: [], version: '', ai: false, aiFile: null };
let routeToken = 0;
// Klein Lego-poppetjeshoofd voor de Brickwatch-link (nagetekend naar Steno's eigen ontwerp).
const LEGO_HEAD = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><g fill="#f5c72f" stroke="#111" stroke-width="1.2" stroke-linejoin="round"><path d="M9.9 6.4V3.6a1.6 1.6 0 0 1 1.6-1.6h8.9a1.6 1.6 0 0 1 1.6 1.6v2.8z"/><rect x="9.1" y="26" width="14.2" height="4.2"/><rect x="3.6" y="6.1" width="24.8" height="20.3" rx="5.2"/></g><path d="M11.2 14.5q1.6-1.4 3 0" fill="none" stroke="#111" stroke-width="1.6" stroke-linecap="round"/><circle cx="20.1" cy="14" r="1.6" fill="#111"/><path d="M13.2 19.3q3.4 2.6 6.8 0" fill="none" stroke="#111" stroke-width="1.7" stroke-linecap="round"/></svg>');
let refresh = null; // wordt door de actieve view ingesteld voor live-updates
let events = null;

// ============ opstarten ============
setUnauthorizedHandler(() => { if (S.me) { S.me = null; renderAuth('login'); } });

async function boot() {
  try {
    // Tegelijk ophalen: scheelt wachten als de verbinding traag is.
    const orError = (p) => p.catch((e) => e);
    const [st, me, tags] = await Promise.all([apiSaved('/api/setup-status'), orError(apiSaved('/api/me')), orError(apiSaved('/api/tags'))]);
    S.version = st.version;
    if (st.needsSetup) return renderAuth('setup');
    if (me instanceof Error) throw me;
    S.me = me.user; S.ai = !!me.ai; window.appTheme.set(S.me.theme);
    await start(tags instanceof Error ? null : tags);
  } catch (e) {
    if (e.status === 401) return renderAuth('login');
    app.replaceChildren(h('p', { class: 'boot' }, e.message || 'Kan de server niet bereiken'),
      h('p', { class: 'boot' }, h('button', { class: 'btn', onclick: () => location.reload() }, 'Opnieuw proberen')));
  }
}

async function start(tags) {
  await startOffline(S.me, drawNet, () => { loadTags().catch(() => {}); kickRefresh(); });
  if (tags) S.tags = tags.tags; else await loadTags();
  connectEvents();
  window.addEventListener('hashchange', route);
  await route();
  flush();
  setTimeout(() => { saveAll().catch(() => {}); fillThumbs().catch(() => {}); }, 5000);
}

async function loadTags() { S.tags = (await apiSaved('/api/tags')).tags; }

// ============ slecht bereik ============
// Bij traag of geen bereik toont de app wat op het toestel bewaard is (apiSaved in lib.js), met een balkje erboven.
const kickRefresh = debounce(() => { if (refresh) refresh(); }, 250);
const netBar = document.getElementById('net');
let netTimer = null;
onSavedData((url, data) => {
  if (url === '/api/tags' && data) S.tags = data.tags;
  if (url === '/api/me' && data && S.me) { S.me = data.user; S.ai = !!data.ai; window.appTheme.set(S.me.theme); }
  if (url !== '/api/setup-status') kickRefresh();
}, (since) => { savedSince = since; drawNet(); });
let savedSince = null;
const changesText = (n) => `${num(n)} wijziging${n === 1 ? '' : 'en'}`;
function drawNet() {
  clearTimeout(netTimer);
  const n = S.me ? waiting().length : 0, ask = S.me ? openIssues().length : 0;
  if (!savedSince && !n && !ask) { netBar.hidden = true; return; }
  // Even wachten: komt het echte antwoord zo binnen, dan hoeft het balkje niet te knipperen.
  netTimer = setTimeout(() => {
    const text = [savedSince && `Slecht bereik. Je ziet de gegevens van ${fmtDate(savedSince)}.`,
      n && `${changesText(n)} ${n === 1 ? 'wacht' : 'wachten'} op verbinding.`,
      ask && `${changesText(ask)} ${ask === 1 ? 'vraagt' : 'vragen'} je aandacht.`].filter(Boolean).join(' ');
    netBar.replaceChildren(text, ...flat((n || ask) && [' ', h('a', { href: '#/sync' }, 'Bekijken')]));
    netBar.hidden = false;
  }, netBar.hidden ? 1500 : 0);
}
const catchUpNow = () => { if (document.hidden) return; retrySaved(); if (S.me && waiting().length) flush(); };
window.addEventListener('online', catchUpNow);
document.addEventListener('visibilitychange', () => { catchUpNow(); if (S.me && !document.hidden) saveAll().catch(() => {}); });
setInterval(catchUpNow, 15000);
// Melding na een wijziging: nu opgeslagen, of nog te versturen.
const doneText = (r, text) => (r.queued ? `${text}. Wordt verstuurd zodra er verbinding is.` : text);

// Foto's zonder klein plaatje (buiten de app om toegevoegd) krijgen er op de achtergrond een. Niet over mobiel internet.
async function fillThumbs() {
  const c = navigator.connection || {};
  if (!S.me || c.saveData || c.type === 'cellular' || (c.effectiveType && c.effectiveType !== '4g')) return;
  await makeMissingThumbs(() => {});
}
const tagById = (id) => S.tags.find((t) => t.id === id);
function tagsFlat() {
  const out = [];
  const walk = (parent, depth) => S.tags.filter((t) => (t.parent_id || null) === parent).forEach((t) => { out.push({ ...t, depth }); walk(t.id, depth + 1); });
  walk(null, 0);
  // wees-tags (parent verwijderd) komen alsnog mee
  S.tags.forEach((t) => { if (!out.find((o) => o.id === t.id)) out.push({ ...t, depth: 0 }); });
  return out;
}

function connectEvents() {
  if (events) events.close();
  events = new EventSource('/api/events');
  // Verbinding weg geweest (telefoon in slaap, server herstart)? Dan zijn er wijzigingen gemist: opnieuw ophalen.
  let opened = false;
  events.onopen = async () => { if (opened) { dataChanged(); await loadTags().catch(() => {}); kickRefresh(); } opened = true; };
  events.onmessage = async (m) => {
    let ev; try { ev = JSON.parse(m.data); } catch { return; }
    if (ev.src && ev.src === CLIENT_ID) return;
    dataChanged();
    if (ev.kind === 'tag') await loadTags().catch(() => {});
    kickRefresh();
  };
}

// ============ inloggen ============
function renderAuth(mode) {
  if (events) { events.close(); events = null; }
  stopOffline(); drawNet(); // wachtende wijzigingen blijven bewaard tot deze gebruiker weer inlogt
  clearSaved(); // niets van een vorige gebruiker op het toestel laten staan
  refresh = null;
  const err = h('div', { class: 'error', role: 'alert' });
  const u = h('input', { name: 'username', autocomplete: 'username', required: true, autocapitalize: 'none' });
  const dn = h('input', { name: 'display', autocomplete: 'name' });
  const pw = h('input', { name: 'password', type: 'password', autocomplete: mode === 'setup' ? 'new-password' : 'current-password', required: true, minlength: mode === 'setup' ? 8 : 1 });
  const btn = h('button', { class: 'btn primary', type: 'submit' }, mode === 'setup' ? 'Account aanmaken' : 'Inloggen');
  const form = h('form', {
    onsubmit: async (e) => {
      e.preventDefault(); err.textContent = ''; btn.disabled = true;
      try {
        const body = mode === 'setup' ? { username: u.value, display_name: dn.value, password: pw.value } : { username: u.value, password: pw.value };
        const r = await api('POST', mode === 'setup' ? '/api/setup' : '/api/login', body);
        S.me = r.user; window.appTheme.set(S.me.theme);
        S.ai = !!(await api('GET', '/api/me').catch(() => ({}))).ai;
        await start();
      } catch (ex) { err.textContent = ex.message; btn.disabled = false; }
    },
  },
  h('div', { class: 'field' }, h('label', {}, 'Gebruikersnaam'), u),
  mode === 'setup' && h('div', { class: 'field' }, h('label', {}, 'Je naam'), dn),
  h('div', { class: 'field' }, h('label', {}, mode === 'setup' ? 'Wachtwoord (minimaal 8 tekens)' : 'Wachtwoord'), pw),
  err, btn);
  app.replaceChildren(h('div', { class: 'auth' },
    h('div', { class: 'logo' }, icon('box')),
    h('h1', {}, 'Mijn Spullen'),
    h('p', {}, mode === 'setup' ? 'Welkom! Maak het eerste (beheerders)account aan.' : 'Log in om je spullen te zien.'),
    form, h('div', { class: 'ver' }, S.version && `versie ${S.version}`)));
  u.focus();
}

// ============ shell ============
function shell(title, opts = {}) {
  const main = h('main');
  const back = opts.back != null && h('a', { class: 'btn icon ghost', href: opts.back, 'aria-label': 'Terug', onclick: (e) => { if (isPrev(opts.back)) { e.preventDefault(); history.back(); } } }, icon('back'));
  const crowded = flat(opts.actions).length >= 5; // titel dan op een eigen regel
  // Tab Zoeken opent je laatste zoekopdracht weer; sta je al op Zoeken, dan begint de tab een lege zoekopdracht.
  const nav = [['#/', 'home', 'Spullen', (r) => r === 'home'], [opts.tab === 'search' ? '#/search' : lastSearch, 'search', 'Zoeken', (r) => r === 'search'], ['#/tags', 'tag', 'Tags', (r) => r === 'tags'], ['#/more', 'more', 'Meer', (r) => r === 'more']];
  app.replaceChildren(h('div', { class: 'shell' },
    h('header', { class: 'topbar' + (crowded ? ' crowded' : '') }, back, h('h1', {}, title), crowded && h('span', { class: 'spacer' }), opts.actions),
    main,
    h('nav', { class: 'nav' }, h('div', { class: 'nav-in' }, nav.map(([href, ic, label, on]) => h('a', { href, class: on(opts.tab) ? 'on' : '' }, icon(ic), label))))));
  // Eerste opbouw van deze pagina: bovenaan beginnen, of bij terug de oude plek herstellen.
  // Een live-update of herteken van dezelfde pagina laat de scrollpositie met rust.
  if (shellFor !== routeToken) {
    shellFor = routeToken;
    if (restoreY) restoreScroll(restoreY, routeToken); else window.scrollTo(0, 0);
  }
  return main;
}

// ============ scrollpositie bij terug ============
// Per adres onthouden we hoe ver je gescrold was. Ga je terug naar de vorige pagina (Android-terug,
// browser-terug of de terugpijl als die naar de vorige pagina wijst), dan kom je weer op dezelfde plek.
const scrollPos = new Map();
const navStack = []; // adressen in de volgorde waarin je ze bezocht, zoals de browsergeschiedenis
let restoreY = 0;
let lastSearch = '#/search'; // laatste zoekopdracht (tekst + filters), voor terug en de tab Zoeken
const prevHref = () => (navStack.length > 1 ? navStack[navStack.length - 2] : null);
let shellFor = 0;
const here = () => normHash(location.hash);
function normHash(x) { return !x || x === '#' ? '#/' : x; }
const isPrev = (href) => navStack.length > 1 && navStack[navStack.length - 2] === normHash(href);
if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
window.addEventListener('scroll', () => scrollPos.set(here(), window.scrollY), { passive: true });
function trackNav() {
  const cur = here();
  if (isPrev(cur)) { navStack.pop(); restoreY = scrollPos.get(cur) || 0; }
  else if (navStack[navStack.length - 1] === cur) restoreY = scrollPos.get(cur) || 0; // zelfde pagina opnieuw laden
  else { navStack.push(cur); if (navStack.length > 100) navStack.shift(); restoreY = 0; }
}
// Lijsten laden soms nog na (zoekresultaten, foto's): wacht tot de pagina lang genoeg is, maximaal 2 seconden.
// Stopt zodra je zelf gaat scrollen of naar een andere pagina gaat.
function restoreScroll(y, token) {
  const until = Date.now() + 2000;
  let user = false;
  const stop = () => { user = true; };
  window.addEventListener('touchstart', stop, { once: true, passive: true });
  window.addEventListener('wheel', stop, { once: true, passive: true });
  const step = () => {
    if (user || token !== routeToken) return;
    const max = document.documentElement.scrollHeight - window.innerHeight;
    window.scrollTo(0, Math.min(y, Math.max(0, max)));
    if (max >= y || Date.now() > until) { window.removeEventListener('touchstart', stop); window.removeEventListener('wheel', stop); return; }
    requestAnimationFrame(step);
  };
  step();
}
// Naar een adres gaan; is dat de vorige pagina, dan echt terug (zodat de geschiedenis klopt en de plek terugkomt).
function goTo(href) { if (isPrev(href)) history.back(); else location.hash = href; }
const scanBtn = (ctx) => h('button', { class: 'btn icon ghost', 'aria-label': 'Scan barcode', onclick: () => scanAndGo(ctx) }, icon('scan'));

// ============ router ============
async function route() {
  const token = ++routeToken;
  trackNav();
  refresh = null;
  sel.on = false; sel.ids.clear(); sel.redraw = null;
  const raw = location.hash.slice(1) || '/';
  const [p, qs] = raw.split('?');
  const q = Object.fromEntries(new URLSearchParams(qs || ''));
  const seg = p.split('/').filter(Boolean);
  const id = Number(seg[1]);
  try {
    if (!seg.length) await viewBrowse(null, token);
    else if (seg[0] === 'c' && id) await viewBrowse(id, token);
    else if (seg[0] === 't' && id) await viewThing(id, null, token);
    else if (seg[0] === 'new') await viewThing(null, q, token);
    else if (seg[0] === 'search') await viewSearch(q, token);
    else if (seg[0] === 'tags') await viewTags(token);
    else if (seg[0] === 'more') await viewMore(token);
    else if (seg[0] === 'labels') await viewLabels(Number(seg[1]) || null, q, token);
    else if (seg[0] === 'shopping') await viewShopping(token);
    else if (seg[0] === 'sync') viewSync(token);
    else if (seg[0] === 'trash') await viewTrash(token);
    else if (seg[0] === 'duplicates') await viewDuplicates(token);
    else await viewBrowse(null, token);
  } catch (e) {
    if (token !== routeToken || e.status === 401) return;
    const main = shell('Oeps', { back: '#/' });
    main.append(h('div', { class: 'empty' }, e.status === 404 ? 'Dit item bestaat niet (meer).' : e.message, h('br'), h('a', { class: 'btn', href: '#/' }, 'Naar het begin')));
  }
}
const stale = (t) => t !== routeToken;

// ============ selecteren (meerdere tegelijk) ============
const sel = { on: false, ids: new Set(), bar: null, count: null, redraw: null }; // redraw: lang indrukken zet selecteren aan
function selectBtn(redraw) {
  sel.redraw = redraw;
  return h('button', { class: 'btn icon ghost' + (sel.on ? ' primary' : ''), 'aria-label': 'Selecteren', title: 'Meerdere selecteren', onclick: () => { sel.on = !sel.on; sel.ids.clear(); redraw(); } }, icon('select'));
}
function bulkBar(redraw) {
  if (!sel.on) return null;
  const count = h('b', {}, '0 geselecteerd');
  sel.count = () => { count.textContent = `${sel.ids.size} geselecteerd`; };
  const run = async (body, msg) => {
    if (!sel.ids.size) { toast('Selecteer eerst iets', true); return; }
    try { const r = await api('POST', '/api/things/bulk', { ids: [...sel.ids], ...body }); toast(msg(r.done)); sel.on = false; sel.ids.clear(); redraw(); }
    catch (ex) { toast(ex.message, true); }
  };
  const bar = h('div', { class: 'bulkbar' }, h('div', { class: 'bulkbar-in' }, count,
    h('button', { class: 'btn sm', onclick: async () => { const r = await pickLocation(null, null, true); if (r) run({ action: 'move', parent_id: r.id }, (n) => `${n} verplaatst`); } }, icon('move'), 'Verplaatsen'),
    h('button', { class: 'btn sm', onclick: async () => { const t = await pickTag(); if (t) run({ action: t.remove ? 'untag' : 'tag', tag_id: t.id }, (n) => `Tag ${t.remove ? 'weggehaald bij' : 'gezet op'} ${n}`); } }, icon('tag'), 'Tag'),
    h('button', { class: 'btn sm', onclick: () => run({ action: 'list', value: true }, (n) => `${n} op de lijst`) }, icon('cart'), 'Op lijst'),
    h('button', { class: 'btn sm', onclick: () => {
      if (!sel.ids.size) { toast('Selecteer eerst iets', true); return; }
      const ids = [...sel.ids].join(','); sel.on = false; sel.ids.clear(); location.hash = `#/labels/0?ids=${ids}`;
    } }, icon('qr'), 'Labels'),
    h('button', { class: 'btn sm', onclick: async () => { const c = await pickCondition(); if (c !== undefined) run({ action: 'condition', value: c }, (n) => `Staat ${c ? `"${condName(c)}"` : 'leeggemaakt'} bij ${n} item${n === 1 ? '' : 's'}`); } }, 'Staat'),
    h('button', { class: 'btn sm danger', onclick: async () => {
      if (!sel.ids.size) return;
      if (await confirmDialog(`${sel.ids.size} dingen verwijderen?`, `Ze gaan naar de prullenbak (Meer → Prullenbak) en zijn daar ${30} dagen terug te zetten. Wat erin zit gaat mee.`)) run({ action: 'delete' }, (n) => `${n} naar de prullenbak`);
    } }, icon('trash'), 'Verwijderen'),
    h('button', { class: 'btn sm ghost', onclick: () => { sel.on = false; sel.ids.clear(); redraw(); } }, 'Klaar')));
  sel.count();
  // Ruimte onder de lijst zo hoog als de balk, zodat het onderste item niet onder de balk verdwijnt.
  if (window.ResizeObserver) new ResizeObserver(() => document.documentElement.style.setProperty('--bulk-h', `${bar.firstChild.offsetHeight}px`)).observe(bar.firstChild);
  return bar;
}
// Staat kiezen voor de selectie: geeft de staat, null (onbekend maken) of undefined (annuleren).
function pickCondition() {
  return openDialog((close) => h('div', { class: 'dlg' }, h('h2', {}, 'Staat zetten'),
    h('p', { style: 'margin:0;color:var(--muted)' }, 'Geldt voor de geselecteerde items (containers slaan we over).'),
    h('div', { class: 'list' }, ...CONDITIONS.map(([k, lbl]) => h('button', { class: 'btn', style: 'justify-content:flex-start', onclick: () => close(k) }, lbl)),
      h('button', { class: 'btn ghost', style: 'justify-content:flex-start', onclick: () => close(null) }, 'Onbekend (leegmaken)')),
    h('div', { class: 'dlg-actions' }, h('button', { class: 'btn', onclick: () => close(undefined) }, 'Annuleren'))));
}
async function pickTag() {
  const remove = h('input', { type: 'checkbox' });
  const t = await tagPicker({ multi: false, title: 'Welke tag?', footer: h('label', { class: 'check' }, remove, 'Tag juist weghalen') });
  return t ? { id: t.id, remove: remove.checked } : null;
}

// ============ rijen ============
// Staat van een item (leeg = onbekend). Volgorde = volgorde van de keuzes.
const CONDITIONS = [['nib', 'Nieuw in doos'], ['opened', 'Geopend'], ['built', 'Gebouwd'], ['loose', 'Los/incompleet'], ['empty', 'Lege doos']];
const COND_COLOR = { nib: '#16a34a', opened: '#d97706', built: '#2563eb', loose: '#64748b', empty: '#a16207' };
const condName = (c) => (CONDITIONS.find(([k]) => k === c) || [])[1] || '';
// Tikbare keuzes; nog eens tikken op de gekozen staat maakt hem weer onbekend.
function condChips(value, onPick) {
  const box = h('div', { class: 'chips cond-chips', role: 'radiogroup', 'aria-label': 'Staat' });
  const draw = () => box.replaceChildren(...CONDITIONS.map(([k, lbl]) => h('button', {
    type: 'button', class: 'chip sm' + (value === k ? ' on' : ''), role: 'radio', 'aria-checked': String(value === k),
    onclick: () => { value = value === k ? null : k; onPick(value); draw(); },
  }, lbl)));
  draw();
  return box;
}
function badgesFor(t) {
  const b = [];
  // Staat als vaste "tag": eigen kleur en rand, niet te bewerken als tag. Nieuw in doos kort als "Nieuw".
  if (t.condition && !t.is_container) b.push(h('span', { class: 'badge cond' + (t.condition === 'nib' ? ' nib' : ''), style: `--c:${COND_COLOR[t.condition] || '#64748b'}`, title: `Staat: ${condName(t.condition)}` }, t.condition === 'nib' ? 'Nieuw' : condName(t.condition)));
  if (t.lent_to) b.push(h('span', { class: 'badge lent' }, `Bij ${t.lent_to}`));
  if (!t.is_container && t.min_quantity != null && t.quantity <= t.min_quantity) b.push(h('span', { class: 'badge low' }, 'Bijna op'));
  const d = daysUntil(t.expires_on);
  if (d != null && d <= 30) b.push(h('span', { class: 'badge exp' }, d < 0 ? 'Verlopen' : d === 0 ? 'Vandaag' : `Nog ${d} d`));
  for (const tid of t.tag_ids.slice(0, 3)) { const g = tagById(tid); if (g) b.push(h('span', { class: 'badge tag', style: `background:${g.color};color:${textOn(g.color)}` }, g.name)); }
  return b;
}
// Locatiepad in één regel: de directe plek (bv. Doos 126) blijft altijd heel zichtbaar,
// de bovenliggende plekken worden ingekort als er te weinig ruimte is.
function pathLine(path) {
  const last = path[path.length - 1].name;
  const lead = path.slice(0, -1).map((p) => p.name).join(' › ');
  return h('span', { class: 'path', title: path.map((p) => p.name).join(' › ') },
    lead && h('span', { class: 'path-lead' }, lead), lead && h('span', { class: 'path-sep' }, '›'), h('span', { class: 'path-last' }, last));
}
function thingRow(t, { showPath } = {}) {
  const go = () => {
    if (sel.swallow) { sel.swallow = false; return; } // de klik bij het loslaten na lang indrukken
    if (sel.on) {
      if (sel.ids.has(t.id)) sel.ids.delete(t.id); else sel.ids.add(t.id);
      // Laatste vinkje weg: selecteren gaat vanzelf uit.
      if (!sel.ids.size && sel.redraw) { sel.on = false; sel.redraw(); return; }
      row.classList.toggle('picked', sel.ids.has(t.id)); sel.count && sel.count(); return;
    }
    location.hash = t.is_container ? `#/c/${t.id}` : `#/t/${t.id}`;
  };
  const thumb = h('div', { class: 'thumb' }, t.cover_image_id ? h('img', { src: `/api/images/${t.cover_image_id}?thumb=1`, loading: 'lazy', alt: '' }) : icon(t.is_container ? 'folder' : 'box'));
  let sub = '';
  if (showPath && t.path.length) sub = pathLine(t.path);
  else if (t.is_container) { const n = t.item_total ?? t.child_count; sub = (n === 1 ? '1 item' : `${num(n)} items`) + (t.item_value > 0 ? ` · ${euros(t.item_value)}` : ''); }
  else if (t.description) sub = t.description;
  const row = h('div', { class: 'row' + (t.is_container ? ' container' : '') + (sel.on && sel.ids.has(t.id) ? ' picked' : ''), role: 'link', tabindex: '0', onclick: go, onkeydown: (e) => { if (e.key === 'Enter') go(); } },
    sel.on && h('span', { class: 'pickbox' }, icon('check')),
    thumb,
    h('div', { class: 'main' }, h('div', { class: 'name' }, (t.favourite ? '★ ' : '') + t.name), sub && h('div', { class: 'sub' }, sub), h('div', { class: 'badges' }, badgesFor(t))));
  // Lang indrukken (± half seconde): selecteren aanzetten met dit ding al aangevinkt.
  let timer = null, sx = 0, sy = 0;
  const cancel = () => { clearTimeout(timer); timer = null; };
  row.addEventListener('pointerdown', (e) => {
    sel.swallow = false;
    if (sel.on || !sel.redraw || e.button > 0 || e.target.closest('.qty')) return;
    sx = e.clientX; sy = e.clientY;
    timer = setTimeout(() => {
      timer = null; sel.swallow = true;
      navigator.vibrate?.(15);
      sel.on = true; sel.ids.clear(); sel.ids.add(t.id);
      sel.redraw();
    }, 500);
  });
  row.addEventListener('pointermove', (e) => { if (timer && Math.hypot(e.clientX - sx, e.clientY - sy) > 10) cancel(); });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach((ev) => row.addEventListener(ev, cancel));
  row.addEventListener('contextmenu', (e) => { if (sel.redraw) e.preventDefault(); });
  let out = null;
  if (!t.is_container && !sel.on) {
    out = h('output', {}, num(t.quantity));
    const adj = (delta) => async (e) => {
      e.stopPropagation();
      try { const r = await change.adjust(t, delta); t.quantity = r.thing.quantity; t.version = r.thing.version; out.textContent = num(r.thing.quantity); }
      catch (ex) { toast(ex.message, true); }
    };
    row.append(h('div', { class: 'qty', onclick: (e) => e.stopPropagation() },
      h('button', { 'aria-label': 'Minder', onclick: adj(-1) }, icon('minus')), out, h('button', { 'aria-label': 'Meer', onclick: adj(1) }, icon('plus'))));
  }
  return sel.on ? row : swipeRow(t, row, out);
}

// Zoekresultaten: items met dezelfde naam op verschillende plekken (bv. Jazz Club 2x in doos A, 1x in doos B)
// komen bij elkaar onder een kopje met het totaal. Elke rij toont zelf de plek en het aantal.
function resultRows(things) {
  const key = (t) => t.name.trim().toLowerCase();
  const groups = new Map();
  for (const t of things) if (!t.is_container) { const k = key(t); groups.set(k, [...(groups.get(k) || []), t]); }
  const out = [], done = new Set();
  for (const t of things) {
    const g = !t.is_container && groups.get(key(t));
    if (!g || g.length < 2) { out.push(thingRow(t, { showPath: true })); continue; }
    if (done.has(key(t))) continue;
    done.add(key(t));
    const total = g.reduce((s, x) => s + (Number(x.quantity) || 0), 0);
    const places = new Set(g.map((x) => x.parent_id || 0)).size;
    out.push(h('div', { class: 'same-group' },
      h('div', { class: 'same-head' }, h('b', {}, g[0].name), ` · ${num(total)} in totaal`, places > 1 ? ` op ${places} plekken` : ` (${g.length}x)`),
      g.map((x) => thingRow(x, { showPath: true }))));
  }
  return out;
}

// Naar links vegen over een rij onthult twee knoppen: "Op 0" (alleen spullen, geen dozen) en "Verwijderen".
// Naar rechts vegen onthult "Verplaatsen": kies een plek en het item (of de doos met inhoud) gaat erheen.
// Er staat er altijd maar één open; tikken ergens anders klapt hem weer dicht.
let closeOpenSwipe = null;
document.addEventListener('pointerdown', (e) => { if (closeOpenSwipe && !e.target.closest('.swipe.open')) closeOpenSwipe(); }, true);
function swipeRow(t, row, out) {
  const act = (fn) => (e) => { e.stopPropagation(); close(); fn(); };
  const acts = h('div', { class: 'swipe-acts' },
    !t.is_container && h('button', { class: 'swipe-btn zero', type: 'button', onclick: act(setZero) }, icon('minus'), h('span', {}, 'Op 0')),
    h('button', { class: 'swipe-btn del', type: 'button', onclick: act(remove) }, icon('trash'), h('span', {}, 'Verwijderen')));
  const actsL = h('div', { class: 'swipe-acts left' },
    h('button', { class: 'swipe-btn move', type: 'button', onclick: act(move) }, icon('move'), h('span', {}, 'Verplaatsen')));
  const wrap = h('div', { class: 'swipe' }, actsL, acts, row);
  const width = () => acts.offsetWidth || 1;
  const widthL = () => actsL.offsetWidth || 1;
  const setX = (x, animate) => { row.style.transition = animate ? '' : 'none'; row.style.transform = x ? `translateX(${x}px)` : ''; };
  let side = 0; // -1 = rechterknoppen open (naar links geveegd), 1 = Verplaatsen open (naar rechts geveegd)
  const offset = (s) => (s < 0 ? -width() : s > 0 ? widthL() : 0);
  function close() {
    side = 0; wrap.classList.remove('open', 'moving', 'to-left', 'to-right'); setX(0, true);
    if (closeOpenSwipe === close) closeOpenSwipe = null;
  }
  function open(s) {
    if (closeOpenSwipe && closeOpenSwipe !== close) closeOpenSwipe();
    side = s;
    wrap.classList.add('open'); wrap.classList.remove('moving');
    wrap.classList.toggle('to-left', s < 0); wrap.classList.toggle('to-right', s > 0);
    setX(offset(s), true);
    closeOpenSwipe = close;
  }
  let pid = null, x0 = 0, y0 = 0, base = 0, cur = 0, drag = false, decided = false, swallow = false;
  row.style.touchAction = 'pan-y';
  row.addEventListener('pointerdown', (e) => {
    swallow = false;
    if (sel.on || e.button > 0 || e.target.closest('button')) return;
    pid = e.pointerId; x0 = e.clientX; y0 = e.clientY; drag = false; decided = false;
    base = cur = offset(side);
  });
  row.addEventListener('pointermove', (e) => {
    if (e.pointerId !== pid) return;
    const dx = e.clientX - x0, dy = e.clientY - y0;
    if (!decided) {
      if (Math.hypot(dx, dy) < 10) return;
      decided = true; drag = Math.abs(dx) > Math.abs(dy) * 1.2;
      if (!drag) { pid = null; return; }
      try { row.setPointerCapture(pid); } catch {}
      wrap.classList.add('moving');
    }
    cur = Math.min(widthL() + 48, Math.max(-width() - 48, base + dx));
    wrap.classList.toggle('to-left', cur < 0); wrap.classList.toggle('to-right', cur > 0);
    setX(cur, false);
  });
  const end = (e) => {
    if (e.pointerId !== pid) return;
    pid = null;
    if (!drag) return;
    drag = false; swallow = true;
    if (e.type === 'pointercancel') return side ? open(side) : close();
    const w = width(), wl = widthL();
    if (side < 0) return cur < -w * 0.65 ? open(-1) : close();
    if (side > 0) return cur > wl * 0.65 ? open(1) : close();
    if (cur < -w * 0.35) open(-1); else if (cur > wl * 0.35) open(1); else close();
  };
  row.addEventListener('pointerup', end);
  row.addEventListener('pointercancel', end);
  // Klik na het vegen niet als "openen" zien; een tik op een open rij klapt hem eerst dicht.
  row.addEventListener('click', (e) => {
    if (!swallow && !wrap.classList.contains('open')) return;
    e.stopImmediatePropagation(); e.preventDefault();
    if (swallow) swallow = false; else close();
  }, true);

  // Verplaatsen: plek kiezen. Heb je er meer dan één, dan kies je daarna alles of een deel (Deel verplaatsen).
  async function move() {
    const r = await pickLocation(t.is_container ? t.id : null, t.parent_id, true);
    if (!r) return;
    const to = r.id || null, from = t.parent_id || null;
    if (to === from) { toast(`"${t.name}" ligt daar al`); return; }
    if (!t.is_container && t.quantity > 1) {
      const how = await openDialog((close) => h('div', { class: 'dlg' }, h('h2', {}, 'Hoeveel verplaats je?'),
        h('p', { style: 'margin:0;color:var(--muted)' }, `Je hebt ${num(t.quantity)}× "${t.name}".`),
        h('div', { class: 'dlg-actions' }, h('button', { class: 'btn', onclick: () => close(undefined) }, 'Annuleren'),
          h('button', { class: 'btn', onclick: () => close('part') }, 'Een deel…'),
          h('button', { class: 'btn primary', onclick: () => close('all') }, `Alle ${num(t.quantity)}`))));
      if (!how) return;
      if (how === 'part') { splitDialog(t, to); return; }
    }
    try {
      const x = await change.edit(t, { parent_id: to }, t.version);
      Object.assign(t, x.thing);
      const dest = x.thing.path.length ? x.thing.path[x.thing.path.length - 1].name : 'hoofdniveau';
      toast(doneText(x, `"${t.name}" naar ${dest}`), false, { label: 'Ongedaan maken', fn: async () => {
        try { const y = await change.edit(t, { parent_id: from }); Object.assign(t, y.thing); toast('Teruggezet'); refresh && refresh(); }
        catch (ex) { toast(ex.message, true); }
      } });
      refresh && refresh();
    } catch (ex) { toast(ex.message, true); }
  }
  async function setZero() {
    const old = t.quantity;
    if (!old) { toast(`"${t.name}" staat al op 0`); return; }
    try {
      const r = await change.adjust(t, -old);
      t.quantity = r.thing.quantity; t.version = r.thing.version; if (out) out.textContent = num(t.quantity);
      hadStock.delete(t.id); // bewust op 0: bij bladeren meteen uit de lijst
      toast(doneText(r, `"${t.name}" op 0 gezet`), false, { label: 'Ongedaan maken', fn: async () => {
        try { const x = await change.adjust(t, old); t.quantity = x.thing.quantity; t.version = x.thing.version; if (out) out.textContent = num(t.quantity); refresh && refresh(); }
        catch (ex) { toast(ex.message, true); }
      } });
      refresh && refresh();
    } catch (ex) { toast(ex.message, true); }
  }
  async function remove() {
    const kids = t.child_count, total = t.item_total ?? kids;
    if (t.is_container && kids && !await confirmDialog(`"${t.name}" verwijderen?`, `Alles wat erin zit gaat mee (${num(total)} item${total === 1 ? '' : 's'} direct erin, plus alles daaronder). Je kunt het 30 dagen terugzetten vanuit de prullenbak.`)) return;
    try {
      const r = await change.remove(t);
      wrap.classList.add('gone');
      setTimeout(() => wrap.remove(), 220);
      toast(doneText(r, `"${t.name}" naar de prullenbak`), false, { label: 'Ongedaan maken', fn: async () => {
        try { await r.undo(); toast('Teruggezet'); refresh && refresh(); }
        catch (ex) { toast(ex.message, true); }
      } });
      refresh && refresh();
    } catch (ex) { toast(ex.message, true); }
  }
  return wrap;
}

// ============ bladeren ============
// Ster in de bovenbalk: alleen favorieten tonen (hier en in alles eronder). Blijft aan tot je hem weer uitzet.
let favOnly = false;
let showEmpty = false; // lege dozen, ruimtes en items met aantal 0 bij bladeren toch tonen
let hadStock = new Set(); // items die sinds het openen van dit scherm voorraad hadden: blijven staan als je ze met − op 0 zet
let homeQ = ''; // zoektekst op het startscherm (blijft staan bij live updates)
async function viewBrowse(id, token) {
  hadStock = new Set();
  const load = async () => {
    const [cur, list, stats] = await Promise.all([
      id ? apiSaved(`/api/things/${id}`) : null,
      apiSaved(favOnly ? `/api/things?favourite=1${id ? `&scope=${id}` : ''}` : `/api/things?parent=${id || 'root'}`),
      id ? null : apiSaved('/api/stats'),
    ]);
    if (stale(token)) return;
    const typing = document.activeElement && document.activeElement.name === 'q'; // live update tijdens het typen: focus houden
    const c = cur && cur.thing;
    if (c && c.id !== id) { nowReal(`#/c/${c.id}`); return; }
    const parentHref = c ? (c.path.length ? `#/c/${c.path[c.path.length - 1].id}` : '#/') : null;
    const main = shell(c ? c.name : 'Mijn Spullen', {
      tab: 'home', back: parentHref,
      actions: [h('button', { class: 'btn icon ghost' + (favOnly ? ' primary' : ''), 'aria-label': 'Alleen favorieten', 'aria-pressed': String(favOnly), title: 'Alleen favorieten', onclick: () => { favOnly = !favOnly; load(); } }, icon('star')),
        selectBtn(load), h('a', { class: 'btn icon ghost', href: `#/labels/${id || 0}`, 'aria-label': 'Labels printen', title: 'Labels printen' }, icon('qr')),
        c && h('a', { class: 'btn icon ghost', href: `#/t/${c.id}`, 'aria-label': 'Bewerken' }, icon('more')), scanBtn(id)],
    });
    if (!c) {
      const s = stats.stats;
      main.append(
        h('form', { class: 'search', onsubmit: (e) => { e.preventDefault(); location.hash = `#/search?q=${encodeURIComponent(e.target.q.value)}`; } }, icon('search'), h('input', { name: 'q', placeholder: 'Zoek in al je spullen…', type: 'search', 'aria-label': 'Zoeken', value: homeQ, oninput: debounce((e) => liveSearch(e.target.value), 200) })),
        h('div', { class: 'stats' },
          h('a', { class: 'stat', href: '#/search' }, h('b', {}, num(s.items)), h('span', {}, 'items')),
          h('a', { class: 'stat' + (s.shopping ? ' alert' : ''), href: '#/shopping' }, h('b', {}, num(s.shopping)), h('span', {}, 'op lijst')),
          h('a', { class: 'stat' + (s.expiring ? ' warn' : ''), href: '#/search?expiring=30' }, h('b', {}, num(s.expiring)), h('span', {}, 'verloopt')),
          h('a', { class: 'stat', href: '#/search?lent=1' }, h('b', {}, num(s.lent)), h('span', {}, 'uitgeleend'))));
    } else {
      main.append(h('nav', { class: 'crumbs', 'aria-label': 'Locatie' }, h('a', { href: '#/' }, 'Alles'), c.path.map((p) => [' › ', h('a', { href: `#/c/${p.id}` }, p.name)]), ' › ', h('b', {}, c.name)));
    }
    // Totale waarde van alles hier (bij een plek ook wat er dieper in zit).
    const worth = c ? c.item_value : stats.stats.total_value;
    if (worth > 0) main.append(h('div', { class: 'filter-note worth', 'data-browse': '1' }, h('span', {}, c ? 'Alles hier samen ' : 'Al je spullen samen ', h('b', {}, money(worth)))));
    // Live zoeken op het startscherm: resultaten verschijnen al tijdens het typen in plaats van de lijst.
    const resultsBox = h('div', { class: 'list' });
    const liveSearch = async (value) => {
      homeQ = value.trim();
      const rest = [...main.children].filter((el) => el.dataset.browse || el.classList.contains('stats'));
      rest.forEach((el) => { el.hidden = !!homeQ; });
      resultsBox.hidden = !homeQ;
      if (!homeQ) return;
      const r = await api('GET', `/api/things?q=${encodeURIComponent(homeQ)}&sort=name`).catch(() => null);
      if (!r || stale(token) || homeQ !== value.trim()) return;
      resultsBox.replaceChildren(...(r.things.length ? resultRows(r.things.slice(0, 100)) : [h('div', { class: 'empty' }, 'Niets gevonden.')]),
        ...(r.total > 100 ? [h('div', { class: 'filter-note' }, icon('search'), h('span', {}, `100 van ${num(r.total)} getoond`),
          h('a', { class: 'btn sm ghost', href: `#/search?q=${encodeURIComponent(homeQ)}` }, 'Alles zoeken'))] : []));
    };
    const browseStart = main.children.length;
    if (favOnly) main.append(h('div', { class: 'filter-note' }, icon('star'), h('span', {}, list.things.length ? `Alleen favorieten${c ? ` in ${c.name}` : ''}` : 'Nog geen favorieten hier. Zet bij een item "Favoriet" aan.'), h('button', { class: 'btn sm ghost', onclick: () => { favOnly = false; load(); } }, 'Alles tonen')));
    if (favOnly && !list.things.length) { /* melding staat er al */ } else if (!list.things.length) {
      main.append(h('div', { class: 'empty' }, c ? 'Hier staat nog niets.' : 'Begin met een plek, bijvoorbeeld "Huis" of "Zolder".', h('br'),
        h('a', { class: 'btn primary', href: `#/new?container=1${id ? `&parent=${id}` : ''}` }, icon('plus'), 'Nieuwe container')));
    } else {
      // Lege dozen en ruimtes (zonder items, ook niet dieper) en items met aantal 0 staan bij bladeren niet in de lijst.
      // Onderaan staat hoeveel er verborgen zijn, met een knop om ze toch te tonen. Zoeken, favorieten en verplaatsen
      // tonen ze altijd.
      for (const t of list.things) if (!t.is_container && t.quantity > 0) hadStock.add(t.id);
      const { places, items } = favOnly ? { places: [], items: [] } : emptyInBrowse(list.things, hadStock);
      const empties = new Set([...places, ...items]);
      const shown = showEmpty ? list.things : list.things.filter((t) => !empties.has(t));
      if (shown.length) main.append(h('div', { class: 'list' }, shown.map((t) => thingRow(t, { showPath: favOnly }))));
      if (empties.size) {
        const what = [places.length && `${num(places.length)} lege ${places.length === 1 ? 'plek' : 'plekken'}`,
          items.length && `${num(items.length)} ${items.length === 1 ? 'item' : 'items'} op 0`].filter(Boolean).join(' en ');
        main.append(h('div', { class: 'filter-note empties' }, icon(places.length ? 'folder' : 'box'),
          h('span', {}, `${what} ${showEmpty ? 'getoond' : 'verborgen'}`),
          h('button', { class: 'btn sm ghost', onclick: () => { showEmpty = !showEmpty; load(); } }, showEmpty ? 'Verbergen' : 'Tonen')));
      }
    }
    [...main.children].slice(browseStart).forEach((el) => { el.dataset.browse = '1'; });
    if (!c) {
      main.append(resultsBox); resultsBox.hidden = true;
      if (homeQ) liveSearch(homeQ);
      if (typing) { const qi = main.querySelector('input[name=q]'); qi.focus(); qi.setSelectionRange(qi.value.length, qi.value.length); }
    }
    if (sel.on) main.append(bulkBar(load));
    else main.append(h('button', { class: 'fab', 'aria-label': 'Toevoegen', onclick: () => addDialog(id) }, icon('plus')));
  };
  refresh = () => load().catch(() => {});
  await load();
}
function addDialog(parent) {
  const p = parent ? `&parent=${parent}` : '';
  openDialog((close) => {
    // De foto wordt hier gekozen (klik van de gebruiker nodig) en in het nieuwe-itemscherm herkend.
    const aiI = h('input', { type: 'file', accept: 'image/*', capture: 'environment', style: 'display:none', onchange: (e) => {
      const file = e.target.files[0]; if (!file) return;
      S.aiFile = file; close(); location.hash = `#/new?container=0${p}&ai=1`;
    } });
    const boxI = h('input', { type: 'file', accept: 'image/*', capture: 'environment', style: 'display:none', onchange: (e) => {
      const file = e.target.files[0]; if (!file) return;
      close(); contentsDialog(file, parent);
    } });
    return h('div', { class: 'dlg' }, h('h2', {}, 'Toevoegen'),
      h('a', { class: 'btn primary', href: `#/new?container=0${p}`, onclick: () => close() }, icon('box'), 'Nieuw item'),
      h('a', { class: 'btn', href: `#/new?container=1${p}`, onclick: () => close() }, icon('folder'), 'Nieuwe container (kamer, kast, doos…)'),
      S.ai && h('button', { class: 'btn', onclick: () => aiI.click() }, icon('sparkle'), 'Foto maken, AI vult in'),
      S.ai && h('button', { class: 'btn', onclick: () => boxI.click() }, icon('folder'), 'Foto van een open doos of la (AI)'),
      h('button', { class: 'btn', onclick: () => { close(); serialScan(parent); } }, icon('scan'), 'Scannen in serie (meerdere producten)'),
      aiI, boxI,
      h('button', { class: 'btn ghost', onclick: () => close() }, 'Annuleren'));
  });
}

// ============ zoeken ============
// Tagfilter: de gekozen tags (elk met ×), "Tags…" met de doorzoekbare kiezer en de 3 meest gebruikte hoofdtags om
// toe te voegen; in de kiezer vink je meerdere tags aan. Bij 2+ tags: "Alle tags" (EN, standaard) of "Eén van" (OF).
function tagFilterChips(state, chip, redraw) {
  const active = state.tags.map(Number).map(tagById).filter(Boolean);
  const isOn = (id) => active.some((t) => t.id === id);
  const top = S.tags.filter((t) => !t.parent_id && !isOn(t.id)).sort((a, b) => (b.use_count || 0) - (a.use_count || 0)).slice(0, 3);
  return [
    active.map((t) => h('button', { class: 'chip on', title: 'Tag uit het filter halen', onclick: () => { state.tags = state.tags.filter((x) => Number(x) !== t.id); redraw(); } }, h('span', { class: 'dot', style: `background:${t.color}` }), tagPath(t), ' ×')),
    active.length > 1 && chip(state.tagmode === 'any' ? 'Eén van deze tags' : 'Alle tags samen', false, () => { state.tagmode = state.tagmode === 'any' ? '' : 'any'; }),
    S.tags.length > top.length + active.length && h('button', { class: 'chip', onclick: async () => { const ids = await tagPicker({ selected: active.map((t) => t.id), title: 'Filter op tags' }); if (ids) { state.tags = ids.map(String); redraw(); } } }, icon('tag'), active.length ? 'Tags…' : 'Alle tags…'),
    top.map((t) => chip(active.length ? '+ ' + t.name : t.name, false, () => { state.tags = [...state.tags, String(t.id)]; }, t.color)),
  ];
}

async function viewSearch(q, token) {
  const state = { q: q.q || '', low: q.low === '1', expiring: q.expiring || '', favourite: q.favourite === '1', tags: (q.tag || '').split(',').filter(Boolean), tagmode: q.tagmode === 'any' ? 'any' : '', lent: q.lent === '1', zero: q.zero === '1', cond: (q.condition || '').split(',').filter(Boolean) };
  const barBox = h('div');
  const redraw = () => { sb.classList.toggle('primary', sel.on); barBox.replaceChildren(...flat(bulkBar(redraw))); run().catch(() => {}); };
  const sb = h('button', { class: 'btn icon ghost', 'aria-label': 'Selecteren', title: 'Meerdere selecteren', onclick: () => { sel.on = !sel.on; sel.ids.clear(); redraw(); } }, icon('select'));
  sel.redraw = redraw;
  const main = shell('Zoeken', { tab: 'search', actions: [sb, scanBtn(null)] });
  const results = h('div', { class: 'list' });
  const input = h('input', { type: 'search', placeholder: 'Naam, omschrijving, barcode of tag…', value: state.q, 'aria-label': 'Zoeken' });
  const chipBox = h('div', { class: 'filters' });
  let limit = 200, runNo = 0;
  const run = async (more = false) => {
    if (stale(token)) return; // vertraagde toetsaanslag nadat je al ergens anders heen bent
    const no = ++runNo;
    const p = new URLSearchParams();
    if (state.q) p.set('q', state.q);
    if (state.low) p.set('low', '1');
    if (state.expiring) p.set('expiring', state.expiring);
    if (state.favourite) p.set('favourite', '1');
    if (state.tags.length) p.set('tag', state.tags.join(','));
    if (state.tags.length > 1 && state.tagmode) p.set('tagmode', state.tagmode);
    if (state.lent) p.set('lent', '1');
    if (state.zero) p.set('zero', '1');
    if (state.cond.length) p.set('condition', state.cond.join(','));
    const before = here();
    history.replaceState(null, '', '#/search' + (p.toString() ? '?' + p : ''));
    navStack[navStack.length - 1] = here();
    lastSearch = here();
    if (!more && before !== lastSearch) limit = 200; // andere zoekopdracht: weer vooraan beginnen
    p.set('limit', limit);
    p.set('sort', state.expiring ? 'expires' : 'name');
    const r = await api('GET', '/api/things?' + p);
    if (stale(token) || no !== runNo) return; // een nieuwere zoekopdracht is al onderweg
    const left = r.total - r.things.length;
    const worth = r.value && r.value.total > 0 && h('div', { class: 'filter-note worth' },
      h('span', {}, `${num(r.value.priced)} ${r.value.priced === 1 ? 'item' : 'items'} met een prijs, samen `, h('b', {}, money(r.value.total))));
    results.replaceChildren(...(worth ? [worth] : []), ...(r.things.length ? resultRows(r.things) : [h('div', { class: 'empty' }, 'Niets gevonden.')]),
      ...(left > 0 ? [h('div', { class: 'filter-note' }, icon('search'), h('span', {}, `${num(r.things.length)} van ${num(r.total)} getoond`),
        h('button', { class: 'btn sm ghost', onclick: () => { limit += 500; run(true).catch((e) => toast(e.message, true)); } }, 'Meer tonen'))] : []));
  };
  // Filters in drie nette rijen (Filter, Tags, Staat), elk één regel die opzij scrollt; gekozen filters vooraan.
  // Zodra er zoektekst staat, klappen ze in tot één compacte regel met alleen de gekozen filters (die blijven actief)
  // en een knop "Filters" om alles weer te tonen. Met een lege zoekbalk staat alles weer in beeld.
  let showAll = false;
  const activeCount = () => [state.low, state.expiring, state.favourite, state.lent, state.zero].filter(Boolean).length + state.tags.length + state.cond.length;
  const drawChips = () => {
    const chip = (label, on, fn, dot) => h('button', { class: 'chip' + (on ? ' on' : ''), onclick: () => { fn(); drawChips(); run().catch((e) => toast(e.message, true)); } }, dot && h('span', { class: 'dot', style: `background:${dot}` }), label, on && ' ×');
    const onFirst = (list) => { const l = flat(list); return [...l.filter((c) => c.classList.contains('on')), ...l.filter((c) => !c.classList.contains('on'))]; };
    const general = onFirst([
      chip('Bijna op', state.low, () => { state.low = !state.low; }),
      chip('Verloopt ≤ 30 d', state.expiring === '30', () => { state.expiring = state.expiring === '30' ? '' : '30'; }),
      chip('★ Favoriet', state.favourite, () => { state.favourite = !state.favourite; }),
      chip('Heb ik nog niet', state.zero, () => { state.zero = !state.zero; }),
      chip('Uitgeleend', state.lent, () => { state.lent = !state.lent; })]);
    const tags = flat(tagFilterChips(state, chip, () => { drawChips(); run().catch((e) => toast(e.message, true)); }));
    // Staten staan als vaste tags met een gekleurd bolletje; te combineren met gewone tags.
    const conds = onFirst(CONDITIONS.map(([k, lbl]) => chip(lbl, state.cond.includes(k), () => { state.cond = state.cond.includes(k) ? state.cond.filter((x) => x !== k) : [...state.cond, k]; }, COND_COLOR[k])));
    const n = activeCount();
    if (state.q && !showAll) {
      const on = [...general, ...tags, ...conds].filter((c) => c.classList.contains('on'));
      if (state.tags.length > 1) on.push(h('span', { class: 'chip-note' }, state.tagmode === 'any' ? 'één van' : 'alle samen'));
      chipBox.className = 'filters compact';
      chipBox.replaceChildren(h('div', { class: 'chip-row' },
        h('button', { class: 'chip sm more', 'aria-expanded': 'false', onclick: () => { showAll = true; drawChips(); } }, icon('filter'), n ? `Filters (${n})` : 'Filters'),
        ...on.map((c) => { c.classList.add('sm'); return c; })));
      return;
    }
    const row = (label, kids) => kids.length && h('div', { class: 'chip-row' }, h('span', { class: 'chip-label' }, label), ...kids);
    chipBox.className = 'filters';
    chipBox.replaceChildren(...flat(
      row('Filter', general), row('Tags', tags), row('Staat', conds),
      state.q && h('button', { class: 'chip sm more', 'aria-expanded': 'true', onclick: () => { showAll = false; drawChips(); } }, 'Minder filters')));
  };
  let typed = !!state.q;
  input.addEventListener('input', debounce(() => {
    state.q = input.value.trim();
    if (!!state.q !== typed) { typed = !!state.q; showAll = false; drawChips(); }
    run().catch((e) => toast(e.message, true));
  }, 250));
  main.append(h('div', { class: 'search' }, icon('search'), input), chipBox, results, barBox);
  drawChips();
  refresh = () => run().catch(() => {});
  await run();
  if (!state.q && !q.low && !q.expiring && !q.lent && !q.zero && !q.condition) input.focus();
}

// ============ scannen ============
// Controlegetal van EAN-13/EAN-8/UPC-A: voorkomt half gelezen streepjescodes.
function validEan(code) {
  if (!/^\d{8}$|^\d{12,13}$/.test(code)) return true;
  const d = code.split('').map(Number);
  const check = d.pop();
  const sum = d.reverse().reduce((a, n, i) => a + n * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === check;
}
// Link naar een item/container in deze app (van een eigen QR-label of NFC-tag)?
function ownRoute(text) {
  try {
    const u = new URL(text);
    if (u.origin !== location.origin) return null;
    const m = /^#\/(c|t)\/(\d+)$/.exec(u.hash);
    return m ? `#/${m[1]}/${m[2]}` : null;
  } catch { return null; }
}
function scanDialog({ nfc = false } = {}) {
  return openDialog((close) => {
    const video = h('video', { playsinline: true, muted: true, autoplay: true });
    const wrap = h('div', { class: 'video-wrap' }, video, h('div', { class: 'aim' }));
    const note = h('div', { class: 'meta' }, 'Houd de barcode of QR-code in het kader…');
    const tools = h('div', { class: 'scan-tools' });
    const manual = h('input', { placeholder: 'Of typ de code hier', inputmode: 'text', 'aria-label': 'Code' });
    const ctl = new AbortController();
    let stream = null, done = false;
    const finish = (v) => {
      if (done) return; done = true;
      if (v) navigator.vibrate?.(40);
      stream && stream.getTracks().forEach((t) => t.stop());
      ctl.abort(); close(v);
    };
    close.onCancel = () => finish(undefined); // Esc of terugknop: camera en NFC ook uit
    const nfcNote = nfc && nfcSupported() && h('div', { class: 'nfc-hint' }, icon('nfc'), 'Of houd je telefoon bij een NFC-tag');
    if (nfcNote) readTag(ctl.signal).then((r) => finish({ nfc: r.serial, url: r.url })).catch(() => { if (!done) nfcNote.remove(); });
    (async () => {
      if (!('BarcodeDetector' in window) || !navigator.mediaDevices) {
        note.textContent = 'Camera-scan wordt door deze browser niet ondersteund (bijv. Safari). Typ de code hieronder.'; wrap.style.display = 'none'; return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
        if (done) { stream.getTracks().forEach((t) => t.stop()); return; }
        video.srcObject = stream; await video.play();
        const track = stream.getVideoTracks()[0];
        const caps = track.getCapabilities ? track.getCapabilities() : {};
        if (caps.focusMode && caps.focusMode.includes('continuous')) track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {});
        if (caps.torch) {
          let on = false;
          tools.append(h('button', { class: 'btn sm', type: 'button', onclick: async (e) => {
            on = !on; const b = e.currentTarget;
            try { await track.applyConstraints({ advanced: [{ torch: on }] }); b.classList.toggle('primary', on); } catch { /* */ }
          } }, icon('flash'), 'Lamp'));
        }
        if (caps.zoom && caps.zoom.max > caps.zoom.min) {
          tools.append(h('label', { class: 'zoom' }, 'Zoom', h('input', { type: 'range', min: caps.zoom.min, max: Math.min(caps.zoom.max, caps.zoom.min * 4 || 4), step: caps.zoom.step || 0.1, value: caps.zoom.min,
            oninput: (e) => track.applyConstraints({ advanced: [{ zoom: Number(e.target.value) }] }).catch(() => {}) })));
        }
        const formats = await BarcodeDetector.getSupportedFormats().catch(() => []);
        const want = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'code_93', 'itf', 'codabar', 'qr_code', 'data_matrix', 'aztec', 'pdf417'];
        const det = new BarcodeDetector({ formats: formats.length ? want.filter((f) => formats.includes(f)) : want });
        let last = '', hits = 0;
        const tick = async () => {
          if (done || !video.isConnected) { stream.getTracks().forEach((t) => t.stop()); return; }
          try {
            const codes = await det.detect(video);
            const c = codes.find((x) => x.rawValue && (x.format === 'qr_code' || validEan(x.rawValue)));
            if (c) {
              // 2D-codes zijn betrouwbaar; voor streepjescodes twee keer dezelfde lezing eisen.
              hits = c.rawValue === last ? hits + 1 : 1; last = c.rawValue;
              if (hits >= (['qr_code', 'data_matrix', 'aztec', 'pdf417'].includes(c.format) ? 1 : 2)) return finish(c.rawValue);
            }
          } catch { /* volgende frame */ }
          if (video.requestVideoFrameCallback) video.requestVideoFrameCallback(() => tick()); else setTimeout(tick, 120);
        };
        tick();
      } catch { note.textContent = 'Geen cameratoegang (HTTPS en toestemming nodig). Typ de code hieronder.'; wrap.style.display = 'none'; }
    })();
    return h('form', { class: 'dlg', onsubmit: (e) => { e.preventDefault(); if (manual.value.trim()) finish(manual.value.trim()); } },
      h('h2', {}, 'Scannen'), wrap, tools, note, nfcNote,
      h('div', { class: 'inline' }, manual, h('button', { class: 'btn primary', type: 'submit' }, 'OK')),
      h('div', { class: 'dlg-actions' }, h('button', { class: 'btn', type: 'button', onclick: () => finish(undefined) }, 'Sluiten')));
  });
}
async function scanAndGo(parentId) {
  const res = await scanDialog({ nfc: true });
  if (!res) return;
  const inParent = parentId ? `&parent=${parentId}` : '';
  try {
    if (typeof res === 'object') {
      const own = res.url && ownRoute(res.url);
      if (own) { location.hash = own; return; }
      if (!res.nfc) { toast('Deze NFC-tag heeft geen serienummer en geen link van Mijn Spullen', true); return; }
      const r = await api('GET', `/api/things?nfc=${encodeURIComponent(res.nfc)}`);
      if (r.things.length) { location.hash = r.things[0].is_container ? `#/c/${r.things[0].id}` : `#/t/${r.things[0].id}`; return; }
      const choice = await openDialog((close) => h('div', { class: 'dlg' }, h('h2', {}, 'Nieuwe NFC-tag'),
        h('p', { style: 'margin:0;color:var(--muted)' }, 'Deze tag is nog nergens aan gekoppeld. Wat wil je ermee?'),
        h('div', { class: 'dlg-actions' },
          h('button', { class: 'btn', onclick: () => close() }, 'Niets'),
          h('button', { class: 'btn', onclick: () => close('0') }, 'Nieuw item'),
          h('button', { class: 'btn primary', onclick: () => close('1') }, 'Nieuwe container'))));
      if (choice) location.hash = `#/new?container=${choice}&nfc=${encodeURIComponent(res.nfc)}${inParent}`;
      return;
    }
    const own = ownRoute(res);
    if (own) { location.hash = own; return; }
    const r = await api('GET', `/api/things?barcode=${encodeURIComponent(res)}`);
    if (r.things.length === 1) { location.hash = r.things[0].is_container ? `#/c/${r.things[0].id}` : `#/t/${r.things[0].id}`; return; }
    if (r.things.length > 1) { location.hash = `#/search?q=${encodeURIComponent(res)}`; return; }
    const ok = await confirmDialog('Niet gevonden', `Er is nog niets met code "${res}". Nieuw item aanmaken?`, 'Nieuw item', false);
    if (ok) location.hash = `#/new?container=0&barcode=${encodeURIComponent(res)}${inParent}`;
  } catch (e) { toast(e.message, true); }
}

// ============ locatie kiezen ============
async function pickLocation(excludeId, currentId, onlyContainers) {
  const { nodes } = await apiSaved('/api/tree');
  const kids = new Map();
  nodes.forEach((n) => { const k = n.parent_id || 0; (kids.get(k) || kids.set(k, []).get(k)).push(n); });
  const banned = new Set();
  if (excludeId) { const walk = (i) => { banned.add(i); (kids.get(i) || []).forEach((c) => walk(c.id)); }; walk(excludeId); }
  // Boom standaard ingeklapt (+ om uit te klappen); de weg naar de huidige plek en die plek zelf staan open. Typen filtert.
  const shown = (pid) => (kids.get(pid) || []).filter((n) => !banned.has(n.id) && (!onlyContainers || n.is_container));
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const open = new Set();
  for (let c = byId.get(currentId); c && c.parent_id; c = byId.get(c.parent_id)) open.add(c.parent_id);
  if (byId.has(currentId)) open.add(currentId); // ook wat er op de huidige plek staat (dozen ernaast) meteen zichtbaar
  let filter = '';
  const matches = new Map(); // id → zelf of iets eronder past bij het filter
  const hit = (n) => {
    if (matches.has(n.id)) return matches.get(n.id);
    const r = plain(n.name).includes(filter) || shown(n.id).some(hit);
    matches.set(n.id, r); return r;
  };
  return openDialog((close) => {
    const box = h('div', { class: 'dlg-scroll' });
    const draw = () => {
      matches.clear();
      const rows = filter ? [] : [h('button', { class: 'pick' + (!currentId ? ' cur' : ''), type: 'button', onclick: () => close({ id: null }) }, icon('home'), 'Hoofdniveau (geen locatie)')];
      const walk = (pid, depth) => shown(pid).forEach((n) => {
        if (filter && !hit(n)) return;
        const sub = shown(n.id).length;
        const isOpen = filter ? true : open.has(n.id);
        rows.push(h('div', { class: 'pick-row', style: `padding-left:${depth * 16}px` },
          sub ? h('button', { class: 'tree-tg', type: 'button', 'aria-label': isOpen ? 'Inklappen' : 'Uitklappen', 'aria-expanded': String(isOpen), onclick: () => { if (open.has(n.id)) open.delete(n.id); else open.add(n.id); draw(); } }, isOpen ? '−' : '+') : h('span', { class: 'tree-tg' }),
          h('button', { class: 'pick' + (n.id === currentId ? ' cur' : ''), type: 'button', onclick: () => close({ id: n.id }) }, icon(n.is_container ? 'folder' : 'box'), h('span', { class: 'pick-name' }, n.name), sub && !isOpen ? h('small', {}, String(sub)) : null)));
        if (isOpen) walk(n.id, depth + 1);
      });
      walk(0, 0);
      if (filter && !rows.length) rows.push(h('div', { class: 'empty' }, 'Niets gevonden.'));
      box.replaceChildren(...rows);
    };
    const search = h('input', { type: 'search', placeholder: 'Zoek een plek…', 'aria-label': 'Zoek een plek', oninput: debounce(() => { filter = plain(search.value.trim()); draw(); }, 150) });
    draw();
    setTimeout(() => { const cur = box.querySelector('.pick.cur'); if (cur) cur.scrollIntoView({ block: 'center' }); }, 0);
    return h('div', { class: 'dlg' }, h('h2', {}, 'Kies een locatie'), h('div', { class: 'search' }, icon('search'), search), box, h('div', { class: 'dlg-actions' }, h('button', { class: 'btn', onclick: () => close(undefined) }, 'Annuleren')));
  });
}

// Deel verplaatsen: je hebt er 2 en neemt er 1 mee. Kies hoeveel en waarheen; het origineel gaat omlaag en op de
// nieuwe plek komt een kopie (of het aantal komt bij een gelijknamig item dat daar al ligt).
async function splitDialog(t, preset) {
  const max = t.quantity;
  let qty = max >= 2 ? 1 : max / 2, target = preset, cond = t.condition || null;
  const where = h('span', {}, 'Kies een plek…');
  const showWhere = async (id) => {
    if (id) { const p = (await api('GET', `/api/things/${id}`)).thing; where.textContent = [...p.path, p].map((x) => x.name).join(' › '); } else where.textContent = 'Hoofdniveau';
  };
  if (preset !== undefined) showWhere(preset).catch(() => {});
  const info = h('div', { class: 'meta', style: 'margin:0' });
  const err = h('div', { class: 'error', role: 'alert' });
  const drawInfo = () => {
    const left = Math.round((max - qty) * 1000) / 1000;
    info.textContent = qty > 0 && qty < max ? `Hier blijven er ${num(left)} over.` : `Kies een aantal tussen 0 en ${num(max)}.`;
  };
  const qtyI = h('input', { type: 'number', min: '0', max: String(max), step: 'any', inputmode: 'decimal', value: String(qty), oninput: (e) => { qty = Number(String(e.target.value).replace(',', '.')); drawInfo(); } });
  const locBtn = h('button', { class: 'btn', type: 'button', style: 'justify-content:flex-start;font-weight:500', onclick: async () => {
    const r = await pickLocation(null, t.parent_id, true);
    if (!r) return;
    target = r.id;
    await showWhere(r.id);
  } }, icon('move'), where);
  drawInfo();
  const res = await openDialog((close) => {
    const go = async () => {
      err.textContent = '';
      if (target === undefined) { err.textContent = 'Kies waar het naartoe gaat.'; return; }
      try { close(await api('POST', `/api/things/${t.id}/split`, { quantity: qty, parent_id: target, condition: cond, version: t.version })); } catch (ex) { err.textContent = ex.message; }
    };
    return h('div', { class: 'dlg' }, h('h2', {}, 'Deel verplaatsen'),
      h('p', { style: 'margin:0;color:var(--muted)' }, `Je hebt ${num(max)}× "${t.name}". Hoeveel neem je mee, en waarheen?`),
      h('div', { class: 'field' }, h('label', {}, 'Aantal'), qtyI),
      h('div', { class: 'field' }, h('span', { class: 'label' }, 'Naar'), locBtn),
      h('div', { class: 'field' }, h('span', { class: 'label' }, 'Staat van wat je meeneemt'), condChips(cond, (c) => { cond = c; })),
      info, err,
      h('div', { class: 'dlg-actions' }, h('button', { class: 'btn', onclick: () => close(undefined) }, 'Annuleren'), h('button', { class: 'btn primary', onclick: go }, 'Verplaatsen')));
  });
  if (!res) return;
  const dest = res.target.path.length ? res.target.path[res.target.path.length - 1].name : 'hoofdniveau';
  toast(`${num(qty)} naar ${dest}${res.merged ? ` (daar nu ${num(res.target.quantity)})` : ''}, hier nog ${num(res.thing.quantity)}`, false, { label: 'Bekijken', fn: () => { location.hash = `#/t/${res.target.id}`; } });
  route();
}

// Doosnummers: vrije nummers als tikbare chips, plus waarschuwing als het getypte nummer al bestaat.
const BOX_RE = /^\s*(?:(?:doos|box)\s*#?\s*(\d{1,5})(?!\d)|#?\s*(\d{1,5})\s*$)/i;
const boxNum = (name) => { const m = String(name || '').match(BOX_RE); return m ? Number(m[1] || m[2]) : null; };
const rangeText = ([a, b]) => (a === b ? `${a}` : b === a + 1 ? `${a}, ${b}` : `${a}–${b}`);
function boxNumsView(nums, name, pick, reuse) {
  if (!nums) return null;
  const typed = boxNum(name);
  const taken = typed && nums.boxes[Number(typed)];
  const free = [];
  for (const [a, b] of nums.free) for (let n = a; n <= b && free.length < 8; n++) free.push(n);
  const nFree = nums.free.reduce((s, [a, b]) => s + b - a + 1, 0);
  const chip = (n, lbl) => h('button', { type: 'button', class: 'chip sm' + (Number(typed) === n ? ' on' : ''), onclick: () => pick(n) }, lbl || `Doos ${n}`);
  // Lege dozen (bijv. opgevouwen bewaard): eerst die hergebruiken, dan blijven nummer, foto en label kloppen.
  const empty = reuse ? (nums.empty || []) : [];
  const typedEmpty = taken && empty.find((b) => b.number === Number(typed));
  const reuseChip = (b) => h('button', { type: 'button', class: 'chip sm reuse', title: b.where ? `Staat in ${b.where}` : 'Op het hoofdniveau', onclick: () => reuse(b) },
    b.image_id ? h('img', { src: `/api/images/${b.image_id}?thumb=1`, alt: '', loading: 'lazy' }) : icon('folder'), b.name);
  return [
    taken && h('div', { class: 'box-taken', role: 'status' }, typedEmpty
      ? [`${typedEmpty.name} bestaat al en is leeg. `, h('button', { type: 'button', class: 'btn sm', onclick: () => reuse(typedEmpty) }, 'Hergebruiken')]
      : `Doos ${Number(typed)} bestaat al${taken.length > 1 ? ` (${taken.length}×)` : ''}. Kies een vrij nummer:`),
    empty.length ? h('div', { class: 'meta' }, `Lege dozen (${empty.length})${empty.some((b) => b.folded) ? `, opgevouwen eerst` : ''}. Tik om er een te hergebruiken:`) : null,
    empty.length ? h('div', { class: 'chips' }, ...empty.slice(0, 8).map(reuseChip), empty.length > 8 ? h('span', { class: 'meta' }, `+${empty.length - 8}`) : null) : null,
    h('div', { class: 'meta' }, nums.used.length
      ? `Doosnummers in gebruik: ${nums.used[0]}–${nums.used[nums.used.length - 1]} (${nums.used.length} nummers). ` + (nFree ? `Vrij: ${nums.free.map(rangeText).join(', ')}.` : 'Geen gaten in de reeks.')
      : 'Nog geen genummerde dozen.'),
    h('div', { class: 'chips' }, chip(nums.next, `Doos ${nums.next} (volgende)`), ...free.map((n) => chip(n))),
    nums.doubles.length ? h('div', { class: 'meta' }, `Let op, dubbel in gebruik: ${nums.doubles.map((n) => `Doos ${n}`).join(', ')}.`) : null,
  ];
}

// Lege doos hergebruiken: naar de gekozen plek verplaatsen (als hij daar nog niet staat). Geeft true als het gelukt is.
async function reuseBox(b, parentId, parentName) {
  const to = parentId || null;
  const move = (b.parent_id || null) !== to && b.id !== to;
  if (!await confirmDialog(`${b.name} hergebruiken?`, move
    ? `De doos staat nu in ${b.where || 'het hoofdniveau'} en gaat naar ${parentName || 'het hoofdniveau'}. Nummer, foto en label blijven hetzelfde.`
    : 'Nummer, foto en label blijven hetzelfde.', 'Hergebruiken', false)) return false;
  try {
    if (move) await api('PATCH', `/api/things/${b.id}`, { parent_id: to });
    return true;
  } catch (ex) { toast(ex.message, true); return false; }
}

// ============ item bekijken/bewerken ============
async function viewThing(id, q, token) {
  let t = null;
  if (id) t = (await apiSaved(`/api/things/${id}`)).thing;
  if (stale(token)) return;
  if (t && t.id !== id) { nowReal(`#/t/${t.id}`); return; }
  const isNew = !t;
  const f = isNew
    ? { is_container: q.container === '1', name: '', description: '', notes: '', quantity: 1, min_quantity: '', barcode: q.barcode || '', nfc_id: q.nfc || null, price: '', expires_on: '', favourite: false, condition: null, parent_id: q.parent ? Number(q.parent) : null, tag_ids: [], path: [] }
    : { ...t, min_quantity: t.min_quantity ?? '', barcode: t.barcode || '', price: t.price ?? '', expires_on: t.expires_on || '', lent_to: t.lent_to || '', lent_due: t.lent_due || '' };
  if (isNew && f.parent_id) { const p = (await apiSaved(`/api/things/${f.parent_id}`).catch(() => null)); if (p) f.path = [...p.thing.path, { id: p.thing.id, name: p.thing.name }]; else f.parent_id = null; }
  const pending = []; // foto's voor een nog niet opgeslagen item
  let pendingImageUrl = null; // productfoto uit Open Food Facts, wordt na opslaan overgenomen
  let replaceImageId = null; // bestaand item: de foto waar pendingImageUrl bij het opslaan voor in de plaats komt
  let images = isNew ? [] : t.images.slice();
  let dirty = false;

  // Kwam je hier vanuit een zoekopdracht (Zoeken of het zoekveld op het startscherm), dan gaan terug, opslaan en
  // verwijderen daar weer naartoe, met dezelfde zoektekst, filters en scrollpositie.
  const prev = prevHref();
  const fromSearch = !isNew && !!prev && (prev.startsWith('#/search') || (prev === '#/' && !!homeQ));
  const back = fromSearch ? prev : f.path.length ? `#/c/${f.path[f.path.length - 1].id}` : '#/';
  const main = shell(isNew ? (f.is_container ? 'Nieuwe container' : 'Nieuw item') : f.name, { back: isNew || fromSearch ? back : (t.is_container ? `#/c/${t.id}` : back), tab: fromSearch && prev.startsWith('#/search') ? 'search' : 'home' });
  const bannerBox = h('div');
  const err = h('div', { class: 'error', role: 'alert' });
  const inp = (key, attrs = {}) => h('input', { value: f[key] ?? '', oninput: (e) => { f[key] = e.target.value; dirty = true; }, ...attrs });

  const nameI = inp('name', { required: true, maxlength: 200, placeholder: f.is_container ? 'bijv. Zolder, Kast 2, Doos kabels' : 'bijv. USB-C kabel' });
  const typeSeg = isNew && h('div', { class: 'field' }, h('label', {}, 'Soort'), h('div', { class: 'seg' },
    ['Item', 'Container'].map((lbl, i) => h('button', { type: 'button', class: (i === 1) === f.is_container ? 'on' : '', onclick: (e) => { f.is_container = i === 1; [...e.target.parentElement.children].forEach((b, j) => b.classList.toggle('on', j === i)); itemOnly.forEach((el) => { el.style.display = f.is_container ? 'none' : ''; }); drawBoxHint(); } }, lbl))));

  const locBtn = h('button', { class: 'btn', type: 'button', style: 'justify-content:flex-start;font-weight:500', onclick: async () => {
    const r = await pickLocation(id, f.parent_id, true);
    if (!r) return;
    f.parent_id = r.id; dirty = true;
    if (r.id) { const p = await apiSaved(`/api/things/${r.id}`); f.path = [...p.thing.path, { id: p.thing.id, name: p.thing.name }]; } else f.path = [];
    drawLoc();
  } });
  // Naam is een Lego-setnummer (bijv. 31077 of "Lego 60050")? Dan naam, omschrijving, tag en foto laten invullen.
  const LEGO_RE = /^\s*(?:lego\s*)?#?\s*(\d{4,7}(?:-\d{1,2})?)\s*$/i;
  const legoHint = h('div');
  const drawLego = () => {
    const m = String(f.name || '').match(LEGO_RE);
    legoHint.replaceChildren(...flat(m && h('button', { type: 'button', class: 'btn sm lego-btn', onclick: () => fillLego(m[1]) }, icon('box'), `Lego-set ${m[1]} opzoeken`)));
  };
  nameI.addEventListener('input', drawLego);
  // Lego-tag (of een subtag ervan) en een setnummer in de naam? Dan een klein Lego-icoon achter de naam,
  // dat naar Brickwatch linkt. Zonder link neemt de naam de volle breedte.
  const brickHint = h('a', { class: 'brick-link', target: '_blank', rel: 'noopener' }, h('img', { src: LEGO_HEAD, alt: '' }));
  const drawBrick = () => {
    const n = f.tag_ids.some(isLegoTag) ? legoSetNumber(f.name) : null;
    brickHint.hidden = !n;
    if (n) { brickHint.href = brickwatchUrl(n); brickHint.title = `Set ${n} op Brickwatch`; brickHint.setAttribute('aria-label', `Set ${n} op Brickwatch`); }
  };
  nameI.addEventListener('input', drawBrick);
  let legoPriceSet = null; // prijs die net is opgezocht: die mag een volgende zoekopdracht vervangen, een eigen prijs niet
  const fillLego = async (num) => {
    try {
      const { set } = await api('GET', `/api/lego/${encodeURIComponent(num)}`);
      f.name = `${set.number} ${set.name}`; nameI.value = f.name;
      // Opnieuw opzoeken (bijv. na een typefout) overschrijft wat er stond. Pas bij Opslaan wordt het definitief.
      f.description = set.description; descI.value = set.description;
      let tag = S.tags.find((x) => x.name.toLowerCase() === 'lego');
      if (!tag) { await api('POST', '/api/tags', { name: 'Lego', color: '#e53935' }); await loadTags(); tag = S.tags.find((x) => x.name.toLowerCase() === 'lego'); }
      if (tag && !f.tag_ids.includes(tag.id)) f.tag_ids = [...f.tag_ids, tag.id];
      drawTags();
      if (!f.is_container && (f.price === '' || f.price == null || f.price === legoPriceSet)) {
        f.price = set.price ?? ''; legoPriceSet = f.price; priceI.value = f.price;
      }
      pendingImageUrl = pending.length ? null : set.image_url || null;
      replaceImageId = pendingImageUrl && images.length ? images[0].id : null;
      drawPhotos();
      dirty = true; drawLego();
      toast(`${set.name} (${set.year}, ${set.pieces} onderdelen${set.price != null ? `, adviesprijs ${money(set.price)}` : ''})`);
    } catch (ex) { toast(ex.message, true); }
  };
  const drawLoc = () => locBtn.replaceChildren(icon('move'), f.path.length ? f.path.map((p) => p.name).join(' › ') : 'Hoofdniveau');
  drawLoc();
  // Ligt hetzelfde item (zelfde naam) ook op andere plekken? Toon die onder de locatie, met aantal en totaal.
  const others = (!isNew && t.elsewhere) || [];
  const elsewhere = others.length ? h('div', { class: 'elsewhere' },
    h('div', { class: 'same-head' }, 'Ook elders · ',
      h('b', {}, `${num(others.reduce((s, x) => s + (Number(x.quantity) || 0), Number(t.quantity) || 0))} in totaal`)),
    others.map((x) => h('a', { class: 'elsewhere-row', href: `#/t/${x.id}` },
      h('span', {}, x.path.length ? x.path.map((p) => p.name).join(' › ') : 'Hoofdniveau'), h('b', {}, `${num(x.quantity)}×`)))) : null;

  // Nieuwe container: welke doosnummers zijn nog vrij? Tik op een nummer om de naam "Doos N" in te vullen.
  const boxHint = h('div', { class: 'box-nums' });
  let boxNums = null;
  const drawBoxHint = async () => {
    if (!isNew || !f.is_container) { boxHint.replaceChildren(); return; }
    if (!boxNums) { try { boxNums = await api('GET', '/api/boxes/numbers'); } catch { return; } }
    if (!f.is_container) return;
    boxHint.replaceChildren(...flat(boxNumsView(boxNums, f.name, (n) => { f.name = `Doos ${n}`; nameI.value = f.name; dirty = true; drawBoxHint(); },
      async (b) => {
        const where = f.path.length ? f.path[f.path.length - 1].name : null;
        if (!await reuseBox(b, f.parent_id, where)) return;
        dirty = false; toast(`${b.name} hergebruikt`); goTo(`#/c/${b.id}`);
      })));
  };
  nameI.addEventListener('input', () => { if (boxNums) drawBoxHint(); });

  const scanInto = h('button', { class: 'btn icon', type: 'button', 'aria-label': 'Scan', onclick: async () => { const c = await scanDialog(); if (c) { f.barcode = c; barcodeI.value = c; dirty = true; } } }, icon('scan'));
  const barcodeI = inp('barcode', { maxlength: 100, inputmode: 'text', placeholder: 'EAN / QR / eigen code' });
  const lookupBtn = h('button', { class: 'btn icon', type: 'button', 'aria-label': 'Product opzoeken', title: 'Product opzoeken', onclick: () => lookup(true) }, icon('search'));
  const lookup = async (loud) => {
    const code = String(f.barcode || '').trim();
    if (!/^\d{6,14}$/.test(code)) { if (loud) toast('Opzoeken werkt met een EAN/UPC-streepjescode', true); return; }
    lookupBtn.disabled = true;
    try {
      const { product: p } = await api('GET', `/api/lookup/${code}`);
      if (!p) { if (loud) toast('Niet gevonden in Open Food Facts'); return; }
      if (!f.name || loud) { f.name = p.name; nameI.value = p.name; }
      if (p.description && !f.description) { f.description = p.description; descI.value = p.description; }
      dirty = true;
      if (p.image_url && !images.length && !pending.length) {
        if (isNew) pendingImageUrl = p.image_url;
        else { try { const im = await importPhoto(id, { url: p.image_url }); ownChange(im.thing_version); images.push(im); drawPhotos(); } catch { /* geen foto, geen probleem */ } }
      }
      toast(`Gevonden: ${p.name}${p.image_url && (isNew ? pendingImageUrl : true) ? ' (met productfoto)' : ''}`);
      drawPhotos();
    } catch (ex) { if (loud) toast(ex.message, true); } finally { lookupBtn.disabled = false; }
  };

  const qtyF = h('div', { class: 'field' }, h('label', {}, 'Aantal'), inp('quantity', { type: 'number', min: '0', step: 'any', inputmode: 'decimal' }));
  const minF = h('div', { class: 'field' }, h('label', {}, 'Melden bij ≤'), inp('min_quantity', { type: 'number', min: '0', step: 'any', inputmode: 'decimal', placeholder: 'optioneel' }));
  const priceI = inp('price', { type: 'number', min: '0', step: '0.01', inputmode: 'decimal', placeholder: 'optioneel' });
  const priceF = h('div', { class: 'field' }, h('label', {}, 'Prijs per stuk (€)'), priceI);
  const itemOnly = [qtyF, minF, priceF];
  if (f.is_container) itemOnly.forEach((el) => { el.style.display = 'none'; });

  // tags
  // Gekozen tags als compacte chips; daaronder een paar slimme suggesties (wat er op dezelfde plek
  // vaak op zit, anders de meest gebruikte) en één knop naar de doorzoekbare kiezer.
  const tagBox = h('div', { class: 'tagfield' });
  let suggestPool = [];
  // Directe acties (tags, foto's erbij of eraf) verhogen de versie op de server. Was het alleen onze eigen
  // wijziging (precies één hoger), dan nemen we die versie over zodat "Opslaan" geen onterecht conflict geeft.
  // Heeft iemand anders tussendoor iets gewijzigd, dan klopt de sprong niet en merkt "Opslaan" dat gewoon op.
  const ownChange = (v) => { if (Number.isInteger(v) && v === t.version + 1) t.version = v; };
  // Bestaand item: een tag erbij of eraf slaat meteen op (los van de rest van het formulier).
  const setTags = async (ids) => {
    const prev = f.tag_ids;
    f.tag_ids = ids; drawTags();
    if (isNew) { dirty = true; return; }
    try {
      const r = await change.edit(t, { tag_ids: ids });
      ownChange(r.thing.version);
      t.tag_ids = r.thing.tag_ids;
      toast(doneText(r, 'Tags opgeslagen'));
    } catch (ex) { f.tag_ids = prev; drawTags(); toast(ex.message, true); }
  };
  // Bestaand item: de staat (zoals Nieuw in doos) slaat ook meteen op, net als tags.
  const setCondition = async (c) => {
    const prev = f.condition || null;
    f.condition = c;
    if (isNew) { dirty = true; return; }
    try {
      const r = await change.edit(t, { condition: c });
      ownChange(r.thing.version);
      t.condition = r.thing.condition;
      toast(doneText(r, c ? `Staat: ${condName(c)}` : 'Staat leeggemaakt'));
    } catch (ex) { f.condition = prev; condF.lastChild.replaceWith(condChips(prev, setCondition)); toast(ex.message, true); }
  };
  const drawTags = () => {
    const sel = f.tag_ids.map(tagById).filter(Boolean);
    const sugg = [...suggestPool, ...[...S.tags].sort((a, b) => (b.use_count || 0) - (a.use_count || 0)).map((g) => g.id)]
      .filter((id, i, a) => a.indexOf(id) === i && !f.tag_ids.includes(id)).map(tagById).filter(Boolean).slice(0, 4);
    tagBox.replaceChildren(...flat(
      h('div', { class: 'chips', style: 'margin:0' },
        sel.map((g) => h('button', { type: 'button', class: 'tagchip', style: `background:${g.color};color:${textOn(g.color)}`, title: `${tagPath(g)} weghalen`, onclick: () => setTags(f.tag_ids.filter((x) => x !== g.id)) }, g.name, h('span', { class: 'x' }, '×'))),
        h('button', { type: 'button', class: 'chip', onclick: async () => { const ids = await tagPicker({ selected: f.tag_ids, title: 'Tags kiezen' }); if (ids) setTags(ids); } }, icon(sel.length ? 'tag' : 'plus'), sel.length ? 'Wijzigen' : 'Tags kiezen')),
      sugg.length > 0 && h('div', { class: 'tag-sugg' }, h('span', {}, 'Snel:'),
        sugg.map((g) => h('button', { type: 'button', class: 'chip sm', onclick: () => setTags([...f.tag_ids, g.id]) }, h('span', { class: 'dot', style: `background:${g.color}` }), g.name)))));
    drawBrick();
  };
  drawTags();
  if (f.parent_id) {
    api('GET', `/api/things?parent=${f.parent_id}`).then((r) => {
      const cnt = new Map();
      for (const x of r.things) if (x.id !== f.id) for (const id of x.tag_ids) cnt.set(id, (cnt.get(id) || 0) + 1);
      suggestPool = [...cnt.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id);
      drawTags();
    }).catch(() => {});
  }

  // foto's
  const photoBox = h('div', { class: 'photos' });
  const camI = h('input', { type: 'file', accept: 'image/*', capture: 'environment', style: 'display:none', onchange: (e) => fileI.onchange(e) });
  const fileI = h('input', { type: 'file', accept: 'image/*', multiple: true, style: 'display:none' });
  fileI.onchange = async (e) => {
    for (const file of e.target.files) {
      try {
        if (isNew) pending.push(file);
        else { const im = (await change.photo(t, file)).image; ownChange(im.thing_version); images.push(im); }
      } catch (ex) { toast(ex.message, true); }
    }
    e.target.value = ''; drawPhotos();
  };
  // Niet bij het item in de buurt? Een plaatje van internet kiezen. Bij een nieuw item wacht het op Toevoegen.
  const findImage = async () => {
    const pick = await imageSearchDialog(f.name.trim());
    if (!pick) return;
    if (isNew) { pending.push({ web: pick.url, thumb: pick.thumb }); dirty = true; drawPhotos(); return; }
    photoBox.classList.add('busy');
    try {
      const im = await importPhoto(id, { url: pick.url });
      ownChange(im.thing_version); images.push(im); drawPhotos(); toast('Plaatje toegevoegd');
    } catch (ex) { toast(ex.message, true); } finally { photoBox.classList.remove('busy'); }
  };
  const drawPhotos = () => photoBox.replaceChildren(...flat(
    images.map((im) => im.local ? h('div', { class: 'photo', title: 'Wordt verstuurd zodra er verbinding is' }, h('img', { src: im.local, alt: '' })) : h('div', { class: 'photo' + (im.id === replaceImageId ? ' replaced' : ''), title: im.id === replaceImageId ? 'Wordt bij opslaan vervangen' : null, onclick: () => window.open(`/api/images/${im.id}`, '_blank') },
      h('img', { src: `/api/images/${im.id}?thumb=1`, alt: '' }),
      images.filter((x) => !x.local).length > 1 && h('button', { type: 'button', class: 'cover' + (im === images[0] ? ' on' : ''), 'aria-label': im === images[0] ? 'Hoofdfoto' : 'Maak hoofdfoto', 'aria-pressed': String(im === images[0]), title: im === images[0] ? 'Hoofdfoto' : 'Maak hoofdfoto', onclick: async (e) => { e.stopPropagation(); if (im === images[0]) return; try { ownChange((await api('PUT', `/api/images/${im.id}/cover`)).thing_version); images = [im, ...images.filter((x) => x !== im)]; drawPhotos(); } catch (ex) { toast(ex.message, true); } } }, icon('star')),
      h('button', { type: 'button', 'aria-label': 'Foto verwijderen', onclick: async (e) => { e.stopPropagation(); if (!await confirmDialog('Foto verwijderen?', 'Deze foto wordt definitief verwijderd.')) return; try { ownChange((await api('DELETE', `/api/images/${im.id}`)).thing_version); images = images.filter((x) => x.id !== im.id); if (replaceImageId === im.id) replaceImageId = null; drawPhotos(); } catch (ex) { toast(ex.message, true); } } }, icon('x')))),
    pending.map((file, i) => h('div', { class: 'photo' }, h('img', { src: file.web ? file.thumb : URL.createObjectURL(file), alt: '' }), h('button', { type: 'button', 'aria-label': 'Verwijderen', onclick: () => { pending.splice(i, 1); drawPhotos(); } }, icon('x')))),
    pendingImageUrl && h('div', { class: 'photo pending-url' }, pendingImageUrl.startsWith('https://cdn.rebrickable.com/') ? h('img', { src: pendingImageUrl, alt: '' }) : icon('image'), h('small', {}, replaceImageId ? 'vervangt foto' : 'productfoto'), h('button', { type: 'button', 'aria-label': replaceImageId ? 'Oude foto houden' : 'Niet gebruiken', title: replaceImageId ? 'Oude foto houden' : 'Niet gebruiken', onclick: () => { pendingImageUrl = null; replaceImageId = null; drawPhotos(); } }, icon('x'))),
    h('button', { type: 'button', class: 'addphoto', 'aria-label': 'Foto maken', title: 'Foto maken', onclick: () => camI.click() }, icon('camera')),
    h('button', { type: 'button', class: 'addphoto', 'aria-label': 'Foto uit galerij', title: 'Uit galerij', onclick: () => fileI.click() }, icon('image')),
    h('button', { type: 'button', class: 'addphoto web', 'aria-label': 'Plaatje zoeken op internet', title: 'Plaatje zoeken op internet', onclick: () => findImage() }, icon('search'), h('small', {}, 'Internet')),
    S.ai && !f.is_container && h('button', { type: 'button', class: 'addphoto ai', 'aria-label': 'Herken met AI', title: 'Naam en omschrijving laten voorstellen (AI)', onclick: () => recognize() }, icon('sparkle'), h('small', {}, 'AI'))));
  drawPhotos();

  // AI-fotoherkenning: vult lege velden in en stelt bij een bestaande naam een andere naam voor.
  let recognizing = false;
  const recognize = async () => {
    if (recognizing) return;
    let r;
    const file = pending.find((x) => !x.web); // een plaatje van internet hoeft niet herkend te worden
    if (!file && !images.length) { toast('Maak of kies eerst een foto'); camI.click(); return; }
    recognizing = true; photoBox.classList.add('busy');
    toast('Foto wordt herkend…');
    try {
      if (file) r = await api('POST', '/api/ai/recognize', await shrinkImage(file, 1024, 0.8), { 'Content-Type': 'image/jpeg' });
      else r = await api('POST', `/api/ai/recognize?image_id=${images[0].id}`);
    } catch (ex) { toast(ex.message, true, ex.status === 503 ? { label: 'Opnieuw', fn: () => recognize() } : undefined); return; } finally { recognizing = false; photoBox.classList.remove('busy'); }
    const s = r.suggestion;
    if (!f.description && s.description) { f.description = s.description; descI.value = s.description; }
    const addTags = s.tag_ids.filter((x) => !f.tag_ids.includes(x));
    if (addTags.length) { f.tag_ids = [...f.tag_ids, ...addTags]; drawTags(); }
    if (isNew && s.quantity > 1 && Number(f.quantity) === 1) { f.quantity = s.quantity; qtyF.querySelector('input').value = s.quantity; }
    dirty = true;
    if (!f.name.trim()) { f.name = s.name; nameI.value = s.name; toast(`Herkend: ${s.name}`); }
    else if (f.name.trim() !== s.name) toast(`Voorstel: ${s.name}`, false, { label: 'Gebruiken', fn: () => { f.name = s.name; nameI.value = s.name; dirty = true; } });
    else toast('Naam klopt al');
  };


  const descI = h('input', { value: f.description, maxlength: 2000, oninput: (e) => { f.description = e.target.value; dirty = true; } });
  const nfcField = h('div', { class: 'field' });
  const drawNfc = () => nfcField.replaceChildren(...flat(
    h('span', { class: 'label' }, 'NFC-tag'),
    h('div', { class: 'inline' },
      h('span', { class: 'nfc-state' + (f.nfc_id ? ' on' : '') }, icon('nfc'), f.nfc_id ? `Gekoppeld (${f.nfc_id})` : 'Geen tag gekoppeld'),
      !isNew && nfcSupported() && h('button', { class: 'btn sm', type: 'button', onclick: () => nfcLinkDialog(t).then((r) => { if (r) { f.nfc_id = r.serial; ownChange(r.version); drawNfc(); } }) }, f.nfc_id ? 'Opnieuw' : 'Koppelen'),
      f.nfc_id && h('button', { class: 'btn sm danger', type: 'button', onclick: () => { f.nfc_id = null; dirty = true; drawNfc(); } }, 'Loskoppelen')),
    isNew && !f.nfc_id && nfcSupported() && h('div', { class: 'meta' }, 'Na opslaan kun je hier een tag koppelen.'),
    !nfcSupported() && !f.nfc_id && h('div', { class: 'meta' }, 'NFC werkt in Chrome op Android. Je kunt ook een QR-label printen.')));
  drawNfc();
  // uitlenen + boodschappenlijst (alleen voor items)
  const lendTo = h('input', { value: f.lent_to || '', maxlength: 100, placeholder: 'Naam, bijv. Buurman Henk', oninput: (e) => { f.lent_to = e.target.value; dirty = true; } });
  const lendDue = h('input', { type: 'date', value: f.lent_due || '', oninput: (e) => { f.lent_due = e.target.value; dirty = true; } });
  const lendBox = h('div', { class: 'field' }, h('span', { class: 'label' }, 'Uitgeleend aan'),
    h('div', { class: 'lend-box' },
      h('div', { class: 'grid2' }, lendTo, lendDue),
      !isNew && t.lent_to && h('div', { class: 'switch-row' }, h('span', { class: 'meta', style: 'margin:0' }, `Sinds ${fmtDate(t.lent_at)}${t.lent_due ? ` · terug op ${t.lent_due}` : ''}`),
        h('button', { class: 'btn sm primary', type: 'button', onclick: async () => {
          try { toast(doneText(await change.edit(t, { lent_to: '' }, t.version), `"${t.name}" is terug`)); dirty = false; route(); } catch (ex) { toast(ex.message, true); }
        } }, icon('undo'), 'Is terug'))));
  const listBtn = h('button', { type: 'button', class: 'btn sm' + (f.on_list ? ' primary' : ''), onclick: (e) => { f.on_list = !f.on_list; dirty = true; e.currentTarget.classList.toggle('primary', !!f.on_list); } }, icon('cart'), 'Op de lijst');
  const condF = h('div', { class: 'field' }, h('span', { class: 'label' }, 'Staat'), condChips(f.condition || null, setCondition));
  itemOnly.push(lendBox, listBtn, condF);
  if (f.is_container) [lendBox, listBtn, condF].forEach((el) => { el.style.display = 'none'; });
  const favBtn = h('button', { type: 'button', class: 'btn sm', onclick: (e) => { f.favourite = !f.favourite; dirty = true; e.currentTarget.classList.toggle('primary', f.favourite); } }, icon('star'), 'Favoriet');
  if (f.favourite) favBtn.classList.add('primary');

  // Bestaand item: na het opslaan de opgezochte foto ophalen; de server vervangt de oude pas als dat gelukt is.
  const savePhoto = async () => {
    if (!pendingImageUrl) return true;
    try { await importPhoto(id, { url: pendingImageUrl, replace: replaceImageId }); return true; }
    catch (ex) { toast(`Opgeslagen, maar de foto is niet bijgewerkt: ${ex.message}`, true); return false; }
  };
  const save = async (ev) => {
    ev.preventDefault(); err.textContent = '';
    const body = {
      name: f.name, is_container: f.is_container, description: f.description, notes: f.notes, barcode: f.barcode,
      expires_on: f.expires_on, favourite: f.favourite, parent_id: f.parent_id, tag_ids: f.tag_ids, nfc_id: f.nfc_id || null,
      ...(f.is_container ? {} : { lent_to: f.lent_to || '', lent_due: f.lent_to ? f.lent_due : '', on_list: !!f.on_list, condition: f.condition || null }),
      quantity: f.is_container ? (f.quantity === '' ? 1 : f.quantity) : f.quantity, min_quantity: f.is_container ? '' : f.min_quantity, price: f.is_container ? '' : f.price,
    };
    saveBtn.disabled = true; topSave.disabled = true;
    try {
      if (isNew) {
        const r = await change.create(body);
        for (const file of pending) { try { if (!file.web) await change.photo(r.thing, file); else if (r.queued) toast('Het plaatje van internet kan alleen met verbinding; voeg het later toe', true); else await importPhoto(r.thing.id, { url: file.web }); } catch (ex) { toast(ex.message, true); } }
        if (pendingImageUrl && !pending.length && !r.queued) await importPhoto(r.thing.id, { url: pendingImageUrl }).catch(() => {});
        toast(doneText(r, 'Opgeslagen'));
        goTo(f.is_container ? `#/c/${r.thing.id}` : (f.parent_id ? `#/c/${f.parent_id}` : '#/'));
      } else {
        try {
          const r = await change.edit(t, body, t.version);
          dirty = false; t = r.thing;
          if (await savePhoto()) toast(doneText(r, 'Opgeslagen'));
          goTo(fromSearch ? back : t.is_container ? `#/c/${id}` : (t.parent_id ? `#/c/${t.parent_id}` : '#/'));
        } catch (ex) {
          if (ex.status !== 409) throw ex;
          const choice = await openDialog((close) => h('div', { class: 'dlg' }, h('h2', {}, 'Conflict'),
            h('p', { style: 'margin:0;color:var(--muted)' }, `${ex.data.current.updated_by_name || 'Iemand anders'} heeft dit item zojuist gewijzigd. Wat wil je doen?`),
            h('div', { class: 'dlg-actions' },
              h('button', { class: 'btn', onclick: () => close('reload') }, 'Nieuwste laden'),
              h('button', { class: 'btn primary', onclick: () => close('overwrite') }, 'Mijn versie opslaan'))));
          if (choice === 'reload') { dirty = false; return route(); }
          if (choice === 'overwrite') {
            await change.edit(ex.data.current, body, ex.data.current.version);
            dirty = false; if (await savePhoto()) toast('Opgeslagen'); goTo(back);
          }
        }
      }
    } catch (ex) { err.textContent = ex.message; } finally { saveBtn.disabled = false; topSave.disabled = false; }
  };
  const saveBtn = h('button', { class: 'btn primary', type: 'submit' }, isNew ? 'Toevoegen' : 'Opslaan');

  const form = h('form', { class: 'card', onsubmit: save },
    typeSeg,
    h('div', { class: 'field' }, h('label', {}, 'Naam'), h('div', { class: 'name-row' }, nameI, brickHint), legoHint, boxHint),
    h('div', { class: 'field' }, h('label', {}, 'Omschrijving'), descI),
    h('div', { class: 'field' }, h('span', { class: 'label' }, 'Locatie'), locBtn, elsewhere),
    h('div', { class: 'grid2' }, qtyF, minF),
    h('div', { class: 'field' }, h('label', {}, "Foto's"), photoBox, fileI, camI),
    h('div', { class: 'field' }, h('label', {}, 'Tags'), tagBox),
    condF,
    h('div', { class: 'grid2' }, priceF, h('div', { class: 'field' }, h('label', {}, 'Houdbaar tot'), inp('expires_on', { type: 'date' }))),
    h('div', { class: 'field' }, h('label', {}, 'Barcode / QR'), h('div', { class: 'inline' }, barcodeI, lookupBtn, scanInto)),
    nfcField,
    lendBox,
    h('div', { class: 'field' }, h('label', {}, 'Notities'), h('textarea', { oninput: (e) => { f.notes = e.target.value; dirty = true; } }, f.notes)),
    h('div', { class: 'actions' }, favBtn, listBtn),
    !isNew && h('div', { class: 'meta' }, `Aangemaakt door ${t.created_by_name || 'onbekend'} op ${fmtDate(t.created_at)}`, h('br'), `Laatst gewijzigd door ${t.updated_by_name || 'onbekend'} op ${fmtDate(t.updated_at)}`, t.expires_on ? h('br') : null, t.expires_on ? expiryText(t.expires_on) : null),
    err,
    h('div', { class: 'actions' }, saveBtn,
      !isNew && id > 0 && !t.is_container && t.quantity > 1 && h('button', { class: 'btn', type: 'button', onclick: () => {
        if (dirty) { toast('Sla eerst je wijzigingen op', true); return; }
        splitDialog(t);
      } }, icon('move'), 'Deel verplaatsen'),
      !isNew && h('button', { class: 'btn danger', type: 'button', onclick: async () => {
        const kids = t.child_count, total = t.item_total ?? kids;
        if (!await confirmDialog(`"${t.name}" verwijderen?`, kids ? `Alles wat erin zit gaat mee (${num(total)} item${total === 1 ? '' : 's'} direct erin, plus alles daaronder). Je kunt het 30 dagen terugzetten vanuit de prullenbak.` : 'Je kunt het 30 dagen terugzetten vanuit de prullenbak (Meer → Prullenbak).')) return;
        try {
          const r = await change.remove(t);
          toast(doneText(r, `"${t.name}" naar de prullenbak`), false, { label: 'Ongedaan maken', fn: async () => { try { const x = await r.undo(), back = (x && x.thing) || t; toast('Teruggezet'); location.hash = back.is_container ? `#/c/${back.id}` : `#/t/${back.id}`; } catch (ex) { toast(ex.message, true); } } });
          goTo(back);
        } catch (ex) { toast(ex.message, true); }
      } }, icon('trash'), 'Verwijderen')));
  const labelCard = !isNew && id > 0 && h('div', { class: 'card label-card' },
    h('div', { class: 'qr-mini' }, qrSvg(thingUrl(t))),
    h('div', { class: 'main' }, h('b', {}, 'Label & NFC'), h('div', { class: 'sub' }, 'Scan deze QR-code of tik de NFC-tag aan om hier direct te komen.'),
      h('div', { class: 'actions' }, h('a', { class: 'btn sm', href: `#/labels/${t.id}?only=1` }, icon('print'), 'Label printen'))));
  main.append(bannerBox, form, labelCard);
  // Kleine opslaanknop in de (vaste) bovenbalk, zodat je niet naar onderen hoeft te scrollen.
  const topSave = h('button', { class: 'btn sm primary', type: 'button', onclick: () => form.requestSubmit() }, isNew ? 'Toevoegen' : 'Opslaan');
  document.querySelector('.topbar').append(topSave);
  if (isNew) nameI.focus();
  if (isNew && f.barcode && !f.name) lookup(false);
  drawLego();
  drawBoxHint();
  if (isNew && q.ai && S.aiFile) { pending.push(S.aiFile); S.aiFile = null; drawPhotos(); recognize(); }

  // live: iemand anders wijzigde dit item
  if (!isNew) refresh = async () => {
    try {
      const cur = (await apiSaved(`/api/things/${id}`)).thing;
      if (stale(token)) return;
      if (cur.id !== id) { if (!dirty) nowReal(`#/t/${cur.id}`); return; }
      if (cur.version <= t.version) return; // lager: een bewaarde versie van vóór onze eigen wijziging
      if (!dirty) { route(); return; }
      bannerBox.replaceChildren(h('div', { class: 'banner' }, `${cur.updated_by_name || 'Iemand'} heeft dit item gewijzigd.`, h('button', { class: 'btn sm', onclick: () => route() }, 'Verversen')));
    } catch (ex) { if (ex.status === 404 && !stale(token)) { toast('Dit item is verwijderd', true); location.hash = back; } }
  };
}

// Een nieuw item dat zonder verbinding gemaakt is, heeft na het versturen een echt nummer: het adres stilletjes aanpassen.
function nowReal(href) { navStack[navStack.length - 1] = href; location.replace(href); }

// ============ wachtende wijzigingen ============
const FIELD = { name: 'Naam', description: 'Omschrijving', notes: 'Notities', quantity: 'Aantal', min_quantity: 'Melden bij', price: 'Prijs', barcode: 'Barcode', nfc_id: 'NFC-tag', expires_on: 'Houdbaar tot', favourite: 'Favoriet', is_container: 'Soort', condition: 'Staat', lent_to: 'Uitgeleend aan', lent_due: 'Terug op', on_list: 'Op de lijst', parent_id: 'Locatie', tag_ids: 'Tags' };
const valueText = (f, v, text) => (text ? text : f === 'is_container' ? (v ? 'Container' : 'Item') : f === 'favourite' || f === 'on_list' ? (v ? 'Ja' : 'Nee') : f === 'condition' && v ? condName(v) : v == null || v === '' ? 'Leeg' : typeof v === 'number' ? num(v) : v.length > 120 ? v.slice(0, 120) + '…' : v);
function opText(o) {
  if (o.kind === 'create') return o.body.is_container ? 'Nieuwe container' : 'Nieuw item';
  if (o.kind === 'adjust') return `Aantal ${o.delta > 0 ? '+' : '−'}${num(Math.abs(o.delta))}`;
  if (o.kind === 'photo') return 'Foto erbij';
  if (o.kind === 'delete') return 'Naar de prullenbak';
  return `Gewijzigd: ${Object.keys(o.set).map((f) => (FIELD[f] || f).toLowerCase()).join(', ')}`;
}
function viewSync(token) {
  const draw = () => {
    if (stale(token)) return;
    const main = shell('Wachtende wijzigingen', { back: '#/', tab: 'home' });
    const list = waiting(), ask = openIssues();
    const act = (label, fn, primary) => h('button', { class: 'btn sm' + (primary ? ' primary' : ''), onclick: async (e) => { e.currentTarget.disabled = true; try { await fn(); } catch (ex) { toast(ex.message, true); } draw(); } }, label);
    if (!list.length && !ask.length) { main.append(h('div', { class: 'empty' }, 'Alles is verstuurd.')); return; }
    if (ask.length) main.append(h('div', { class: 'section-title' }, 'Kies zelf'), ...ask.map((i) => {
      const title = i.thing_id > 0 && i.kind !== 'gone' ? h('a', { href: `#/t/${i.thing_id}` }, h('b', {}, i.name)) : h('b', {}, i.name);
      const card = (text, ...btns) => h('div', { class: 'card ask' }, title, h('p', { class: 'meta' }, text), h('div', { class: 'actions' }, btns));
      const ok = () => act('Oké', () => settleIssue(i, false));
      if (i.kind === 'field' && i.place_gone) return card(`De plek waar je dit heen verplaatste bestaat niet meer. Het ligt nu in: ${i.theirs_text}.`, ok());
      if (i.kind === 'field') return card(`Het veld "${FIELD[i.field] || i.field}" is intussen ook ${i.by ? `door ${i.by} ` : ''}gewijzigd. Welke houden we?`,
        act(`Van jou: ${valueText(i.field, i.mine, i.mine_text)}`, () => settleIssue(i, true)), act(`Op de server: ${valueText(i.field, i.theirs, i.theirs_text)}`, () => settleIssue(i, false)));
      if (i.kind === 'delete') return card('Je wilde dit verwijderen, maar het is intussen gewijzigd of er is iets in gelegd.', act('Toch verwijderen', () => settleIssue(i, true)), act('Houden', () => settleIssue(i, false)));
      if (i.kind === 'gone') return card(`Dit item is intussen verwijderd. Niet verwerkt: ${opText(i.op).toLowerCase()}. Terugzetten kan via Meer → Prullenbak.`, ok());
      if (i.kind === 'place') return card('De plek waar je dit neerlegde bestaat niet meer. Het nieuwe item staat nu op het hoofdniveau.', ok());
      return card(`Niet gelukt: ${i.error} (${opText(i.op).toLowerCase()})`, act('Opnieuw proberen', () => settleIssue(i, true)), act('Weggooien', () => settleIssue(i, false)));
    }));
    if (list.length) main.append(h('div', { class: 'section-title' }, 'Nog te versturen'),
      h('p', { class: 'meta', style: 'margin:0 0 10px' }, 'Dit staat alleen nog op dit toestel. Het wordt vanzelf verstuurd zodra de app open is en er verbinding is.'),
      h('div', { class: 'card' }, list.map((o) => h('div', { class: 'userrow' },
        h('div', { class: 'main' }, h('b', {}, (o.snap || o.body || {}).name || 'Item'), h('div', { class: 'sub' }, `${opText(o)} · ${fmtDate(o.at)}`)),
        h('button', { class: 'btn sm danger', 'aria-label': 'Niet versturen', onclick: async () => {
          if (!await confirmDialog('Deze wijziging weggooien?', o.kind === 'create' ? 'Het nieuwe item verdwijnt, met de wijzigingen die je er daarna aan deed.' : 'Hij wordt dan niet verstuurd.', 'Weggooien')) return;
          await discard(o); draw();
        } }, icon('trash'))))),
      h('div', { class: 'actions' }, act('Nu versturen', async () => { await flush(); if (waiting().length) toast('Nog geen verbinding met de server', true); }, true)));
  };
  refresh = draw;
  draw();
}

// ============ boodschappen ============
async function viewShopping(token) {
  const load = async () => {
    const [r, integ] = await Promise.all([api('GET', '/api/things?shopping=1&sort=name&limit=500'), api('GET', '/api/integrations')]);
    if (stale(token)) return;
    const main = shell('Lijst', { back: '#/', tab: 'home' });
    main.append(h('p', { class: 'meta', style: 'margin:0 0 10px' }, 'Alles wat bijna op is (aantal ≤ meldgrens) en wat je zelf op de lijst zette. Na "Gekocht" gaat het aantal omhoog en verdwijnt het van de lijst.'));
    if (!r.things.length) { main.append(h('div', { class: 'empty' }, 'Niets nodig. Zet iets op de lijst via een item, of geef items een meldgrens ("Melden bij ≤").')); return; }
    main.append(h('div', { class: 'list' }, r.things.map((t) => {
      const need = t.min_quantity != null ? Math.max(1, t.min_quantity - t.quantity + 1) : 1;
      return h('div', { class: 'row shop-row' },
        h('div', { class: 'thumb' }, t.cover_image_id ? h('img', { src: `/api/images/${t.cover_image_id}?thumb=1`, loading: 'lazy', alt: '' }) : icon('box')),
        h('a', { class: 'main', href: `#/t/${t.id}`, style: 'text-decoration:none;color:inherit' }, h('div', { class: 'name' }, t.name),
          h('div', { class: 'need' }, `Nog ${num(t.quantity)}${t.min_quantity != null ? ` · melden bij ≤ ${num(t.min_quantity)}` : ' · zelf op de lijst gezet'}${t.path.length ? ` · ${t.path.map((p) => p.name).join(' › ')}` : ''}`)),
        h('button', { class: 'btn sm primary', onclick: async () => {
          const n = await openDialog((close) => {
            const q = h('input', { type: 'number', min: '0', step: 'any', inputmode: 'decimal', value: need });
            return h('form', { class: 'dlg', onsubmit: (e) => { e.preventDefault(); close(Number(q.value)); } }, h('h2', {}, `${t.name} gekocht`),
              h('div', { class: 'field' }, h('label', {}, 'Hoeveel erbij?'), q),
              h('div', { class: 'dlg-actions' }, h('button', { class: 'btn', type: 'button', onclick: () => close() }, 'Annuleren'), h('button', { class: 'btn primary', type: 'submit' }, 'Opslaan')));
          });
          if (n == null || Number.isNaN(n)) return;
          try { await api('POST', `/api/things/${t.id}/bought`, { quantity: n }); toast(`${t.name}: +${num(n)}`); load(); } catch (ex) { toast(ex.message, true); }
        } }, icon('check'), 'Gekocht'));
    })));
    main.append(h('div', { class: 'actions', style: 'margin-top:14px' },
      integ.haConfigured && h('button', { class: 'btn', onclick: async () => { try { const x = await api('POST', '/api/shopping/send'); toast(`${x.sent} producten naar Home Assistant gestuurd`); } catch (ex) { toast(ex.message, true); } } }, icon('home'), 'Stuur naar Home Assistant'),
      h('button', { class: 'btn', onclick: async () => {
        const text = r.things.map((t) => `- ${t.name}`).join('\n');
        try { if (navigator.share) await navigator.share({ title: 'Boodschappen', text }); else { await navigator.clipboard.writeText(text); toast('Lijst gekopieerd'); } } catch { /* geannuleerd */ }
      } }, icon('upload'), 'Delen / kopiëren')));
  };
  refresh = () => load().catch(() => {});
  await load();
}

// ============ prullenbak ============
async function viewTrash(token) {
  const load = async () => {
    const r = await api('GET', '/api/trash');
    if (stale(token)) return;
    const isAdmin = S.me.role === 'admin';
    const main = shell('Prullenbak', { back: '#/more', tab: 'more' });
    main.append(h('p', { class: 'meta', style: 'margin:0 0 10px' }, `Verwijderde spullen blijven hier ${r.days} dagen staan, inclusief alles wat erin zat en de foto's. Terugzetten gebeurt op de oude plek (of op het hoofdniveau als die niet meer bestaat).`));
    if (!r.items.length) { main.append(h('div', { class: 'empty' }, 'De prullenbak is leeg.')); return; }
    main.append(h('div', { class: 'list' }, r.items.map((x) => h('div', { class: 'row trash-row' },
      h('div', { class: 'thumb' }, icon(x.is_container ? 'folder' : 'box')),
      h('div', { class: 'main' }, h('div', { class: 'name' }, x.name), h('div', { class: 'sub' }, `${x.item_count > 1 ? `met ${x.item_count - 1} items · ` : ''}${x.deleted_by || 'iemand'} · ${fmtDate(x.deleted_at)}`)),
      h('button', { class: 'btn sm primary', onclick: async () => { try { await api('POST', `/api/trash/${x.id}/restore`); toast(`"${x.name}" teruggezet`); load(); } catch (ex) { toast(ex.message, true); } } }, icon('undo'), 'Terug'),
      isAdmin && h('button', { class: 'btn sm danger', 'aria-label': 'Definitief verwijderen', onclick: async () => { if (!await confirmDialog(`"${x.name}" definitief verwijderen?`, 'Dit kan niet ongedaan worden gemaakt.')) return; await api('DELETE', `/api/trash/${x.id}`); load(); } }, icon('trash'))))));
    if (isAdmin) main.append(h('div', { class: 'actions', style: 'margin-top:14px' }, h('button', { class: 'btn danger', onclick: async () => { if (!await confirmDialog('Prullenbak legen?', 'Alles hierin wordt definitief verwijderd, inclusief foto\'s.')) return; await api('DELETE', '/api/trash'); load(); } }, icon('trash'), 'Prullenbak legen')));
  };
  refresh = () => load().catch(() => {});
  await load();
}

// ============ doos fotograferen: container + inhoud ============
// AI stelt een naam voor de doos en een lijst met wat erin zit voor; jij vinkt af en past aan, daarna pas opslaan.
async function contentsDialog(file, parentId) {
  let parentName = null;
  if (parentId) { const p = await api('GET', `/api/things/${parentId}`).catch(() => null); if (p && p.thing.is_container) parentName = p.thing.name; else parentId = null; }
  let saved = null;
  await openDialog((close) => {
    const body = h('div', { class: 'dlg-scroll' });
    const actions = h('div', { class: 'dlg-actions' });
    const preview = h('img', { class: 'box-preview', src: URL.createObjectURL(file), alt: '' });
    let rows = [];
    const run = async () => {
      body.replaceChildren(preview, h('p', { class: 'nfc-wait' }, icon('sparkle'), 'De AI bekijkt de foto… (kan even duren)'));
      actions.replaceChildren(h('button', { class: 'btn', onclick: () => close() }, 'Annuleren'));
      let r;
      try { r = await api('POST', '/api/ai/contents', await shrinkImage(file, 1600, 0.85), { 'Content-Type': 'image/jpeg' }); }
      catch (ex) {
        body.replaceChildren(preview, h('div', { class: 'error' }, ex.message));
        actions.replaceChildren(h('button', { class: 'btn', onclick: () => close() }, 'Annuleren'), h('button', { class: 'btn primary', onclick: () => run() }, 'Opnieuw'));
        return;
      }
      draw(r);
    };
    const draw = (r) => {
      // Waar komt het in: een nieuwe container (in de huidige), of direct in de huidige container.
      let mode = 'new';
      const nameI = h('input', { value: r.container.name, maxlength: 200, 'aria-label': 'Naam van de container' });
      const descI = h('input', { value: r.container.description, maxlength: 2000, placeholder: 'optioneel', 'aria-label': 'Omschrijving' });
      const numBox = h('div', { class: 'box-nums' });
      // Een lege doos hergebruiken: de inhoud komt in die doos, die eerst naar de huidige plek verhuist.
      let reused = null;
      const reuseNote = h('p', { class: 'meta', style: 'margin:0' });
      const drawNums = (nums) => numBox.replaceChildren(...flat(boxNumsView(nums, nameI.value, (n) => { reused = null; nameI.value = `Doos ${n}`; reuseNote.textContent = ''; drawNums(nums); },
        (b) => { reused = b; nameI.value = b.name; reuseNote.textContent = `${b.name} wordt hergebruikt${(b.parent_id || null) !== (parentId || null) ? ` en verhuist van ${b.where || 'hoofdniveau'} naar ${parentName || 'hoofdniveau'}` : ''}.`; drawNums(nums); })));
      api('GET', '/api/boxes/numbers').then((nums) => { drawNums(nums); nameI.addEventListener('input', () => { if (reused && nameI.value.trim() !== reused.name) { reused = null; reuseNote.textContent = ''; } drawNums(nums); }); }).catch(() => {});
      const newBox = h('div', {}, h('div', { class: 'field' }, h('label', {}, 'Naam van de doos / la'), nameI, numBox), h('div', { class: 'field' }, h('label', {}, 'Omschrijving'), descI),
        h('p', { class: 'meta', style: 'margin:0' }, `Komt in: ${parentName || 'Hoofdniveau'}`), reuseNote);
      const modeSeg = parentName && h('div', { class: 'seg' }, ...[['new', 'Nieuwe container'], ['here', `Direct in ${parentName}`]].map(([k, lbl], i) =>
        h('button', { type: 'button', class: i === 0 ? 'on' : '', onclick: (e) => { mode = k; [...e.target.parentElement.children].forEach((b) => b.classList.toggle('on', b === e.target)); newBox.style.display = k === 'new' ? '' : 'none'; } }, lbl)));
      const list = h('div', { class: 'box-items' });
      const addRow = (it) => {
        const row = { on: h('input', { type: 'checkbox', checked: true, 'aria-label': 'Meenemen', onchange: () => count() }), name: h('input', { value: it.name, maxlength: 200, 'aria-label': 'Naam' }), qty: h('input', { type: 'number', min: '0', step: 'any', inputmode: 'decimal', value: it.quantity, 'aria-label': 'Aantal' }), desc: it.description || '' };
        rows.push(row);
        list.append(h('div', { class: 'box-item' }, row.on, row.name, row.qty));
      };
      rows = []; r.items.forEach(addRow);
      const saveBtn = h('button', { class: 'btn primary', onclick: () => save() });
      const count = () => { const n = rows.filter((x) => x.on.checked && x.name.value.trim()).length; saveBtn.textContent = `${n} ${n === 1 ? 'ding' : 'spullen'} opslaan`; saveBtn.disabled = !n; };
      list.addEventListener('input', count);
      // Gaat het halverwege mis (geen bereik), dan gaat Opslaan verder waar het bleef: geen tweede doos of dubbele items.
      let madeId = null, n = 0;
      const save = async () => {
        saveBtn.disabled = true;
        try {
          let target = madeId || parentId || null;
          if (madeId) { /* de doos staat er al */ } else if (mode === 'new' && reused) {
            if ((reused.parent_id || null) !== (parentId || null)) await api('PATCH', `/api/things/${reused.id}`, { parent_id: parentId || null });
            target = madeId = reused.id;
            await change.photo(reused, file).catch(() => {}); // komt achter de bestaande foto van de doos
          } else if (mode === 'new') {
            const c = (await api('POST', '/api/things', { name: nameI.value.trim() || 'Doos', description: descI.value.trim(), is_container: true, parent_id: parentId || null })).thing;
            target = madeId = c.id;
            await change.photo(c, file).catch(() => {});
          }
          for (const x of rows) {
            if (x.saved || !x.on.checked || !x.name.value.trim()) continue;
            await api('POST', '/api/things', { name: x.name.value.trim(), quantity: Number(x.qty.value) || 1, description: x.desc, parent_id: target });
            x.saved = true; n++;
          }
          saved = { target, n };
          close();
        } catch (ex) { toast(ex.message, true); saveBtn.disabled = false; }
      };
      body.replaceChildren(preview, modeSeg, newBox,
        h('div', { class: 'section-sub' }, `Gevonden: ${r.items.length}. Vink uit wat niet klopt en pas namen of aantallen aan.`),
        list,
        h('button', { type: 'button', class: 'btn sm', onclick: () => { addRow({ name: '', quantity: 1 }); rows[rows.length - 1].name.focus(); count(); } }, icon('plus'), 'Regel toevoegen'));
      actions.replaceChildren(h('button', { class: 'btn', onclick: () => close() }, 'Annuleren'), saveBtn);
      count();
    };
    run();
    return h('div', { class: 'dlg' }, h('h2', {}, 'Doos met inhoud'), body, actions);
  });
  if (saved) { toast(`${saved.n} spullen opgeslagen`); if (saved.target) location.hash = `#/c/${saved.target}`; else refresh?.(); }
}

// ============ dozenlijst importeren ============
// Sheet (.ods/.csv) met per regel een doosnummer en de inhoud; eerst een voorbeeld, alleen nieuwe dingen worden aangevinkt.
function boxImportDialog() {
  return openDialog((close) => {
    const fileI = h('input', { type: 'file', accept: '.ods,.csv,text/csv', style: 'display:none' });
    const body = h('div', { class: 'dlg-scroll' },
      h('p', { class: 'meta', style: 'margin:0 0 10px' }, 'Een sheet met per regel een doosnummer en in de cellen ernaast wat erin zit (setnummers, namen). De app zoekt bestaande dozen ("Doos 101", "101") en spullen op, en stelt alleen voor wat nog ontbreekt.'),
      h('button', { class: 'btn primary', onclick: () => fileI.click() }, icon('upload'), 'Kies .ods of .csv'));
    const actions = h('div', { class: 'dlg-actions' }, h('button', { class: 'btn', onclick: () => close(false) }, 'Sluiten'));
    fileI.onchange = async () => {
      const file = fileI.files[0]; if (!file) return;
      body.replaceChildren(h('p', { class: 'nfc-wait' }, icon('upload'), 'Vergelijken met wat er al staat…'));
      let p;
      try { p = await api('POST', '/api/import/boxes', file, { 'Content-Type': 'application/octet-stream', 'X-Filename': file.name }); }
      catch (ex) { body.replaceChildren(h('div', { class: 'error' }, ex.message)); return; }
      draw(p);
    };
    const draw = (p) => {
      let parent = p.default_parent;
      const sel = new Map(); // item-object → checkbox
      const all = p.boxes.flatMap((b) => b.items);
      const nNew = all.filter((i) => i.status === 'new').length;
      const parentBtn = h('button', { class: 'btn sm', type: 'button', onclick: async () => { const r = await pickLocation(null, parent && parent.id, true); if (!r) return; if (r.id) { const t = (await api('GET', `/api/things/${r.id}`)).thing; parent = { id: t.id, path: [...t.path, t].map((x) => x.name).join(' › ') }; } else parent = null; drawParent(); } });
      const drawParent = () => parentBtn.replaceChildren(icon('move'), parent ? parent.path : 'Hoofdniveau');
      drawParent();
      const btn = h('button', { class: 'btn primary', onclick: () => apply() });
      const count = () => { const n = [...sel.values()].filter((c) => c.checked).length; btn.textContent = `${n} ${n === 1 ? 'ding' : 'spullen'} importeren`; btn.disabled = !n; };
      const st = { exists: 'al aanwezig', elsewhere: 'staat elders', new: 'nieuw' };
      const cards = p.boxes.map((b) => {
        const fresh = b.items.filter((i) => i.status !== 'exists');
        const head = h('div', { class: 'dup-head' }, h('b', {}, b.existing ? b.existing.name : `Doos ${b.number}`),
          h('span', { class: 'meta' }, [b.existing ? `bestaat · ${b.existing.path}` : 'nieuwe doos', b.mark ? `"${b.mark}" in lijst` : '', b.notes.join(', ')].filter(Boolean).join(' · ')));
        const rows = b.items.map((it) => {
          if (it.status === 'exists') return h('div', { class: 'imp-row done' }, icon('check'), h('div', { class: 'main' }, h('div', { class: 'name' }, it.match.name), h('div', { class: 'sub' }, 'al aanwezig')));
          const cb = h('input', { type: 'checkbox', checked: it.status === 'new', onchange: count });
          sel.set(it, cb);
          return h('label', { class: 'imp-row' }, cb, h('div', { class: 'main' }, h('div', { class: 'name' }, `${it.quantity > 1 ? `${it.quantity}× ` : ''}${it.name}`),
            h('div', { class: 'sub' }, it.status === 'elsewhere' ? `staat al in ${it.match.path} (${it.match.name})` : it.text !== it.name ? `in lijst: ${it.text}` : st.new)));
        });
        if (!b.items.length) rows.push(h('div', { class: 'meta' }, 'Leeg in de lijst.'));
        return h('details', { class: 'card imp-box', open: fresh.length > 0 }, h('summary', {}, head), h('div', {}, rows));
      });
      body.replaceChildren(
        h('p', { style: 'margin:0 0 8px' }, `${p.boxes.length} dozen (${p.boxes.filter((b) => b.existing).length} bestaan al). ${nNew} nieuwe spullen, ${all.filter((i) => i.status === 'exists').length} al aanwezig, ${all.filter((i) => i.status === 'elsewhere').length} staan op een andere plek (niet aangevinkt).`),
        h('div', { class: 'field' }, h('span', { class: 'label' }, 'Nieuwe dozen komen in'), parentBtn),
        ...cards);
      actions.replaceChildren(h('button', { class: 'btn', onclick: () => close(false) }, 'Annuleren'), btn);
      count();
      const apply = async () => {
        btn.disabled = true;
        const boxes = p.boxes.map((b) => ({ number: b.number, existing_id: b.existing && b.existing.id, notes: b.notes, items: b.items.filter((i) => sel.get(i) && sel.get(i).checked) }));
        try { const r = await api('POST', '/api/import/boxes/apply', { parent_id: parent && parent.id, boxes }); toast(`${r.items} spullen en ${r.boxes} nieuwe dozen toegevoegd${r.photos_pending ? `; ${r.photos_pending} foto's worden opgehaald` : ''}`); close(true); }
        catch (ex) { toast(ex.message, true); btn.disabled = false; }
      };
    };
    return h('div', { class: 'dlg' }, h('h2', {}, 'Dozenlijst importeren'), body, fileI, actions);
  });
}

// ============ Lego-sets aanvullen ============
// Spullen die alleen een setnummer als naam hebben: naam, omschrijving, tag Lego en foto uit Rebrickable.
function legoDialog() {
  return openDialog((close) => {
    const body = h('div', { class: 'dlg-scroll' }, h('p', { class: 'nfc-wait' }, icon('box'), 'Lego-database laden…'));
    const actions = h('div', { class: 'dlg-actions' }, h('button', { class: 'btn', onclick: () => close(false) }, 'Sluiten'));
    (async () => {
      let r;
      try { r = await api('GET', '/api/lego-candidates'); } catch (ex) { body.replaceChildren(h('div', { class: 'error' }, ex.message)); return; }
      const found = r.candidates.filter((c) => c.set);
      if (!found.length) { body.replaceChildren(h('p', { class: 'meta' }, r.candidates.length ? `${r.candidates.length} spullen met een nummer als naam, maar geen bekende Lego-sets.` : 'Geen spullen gevonden met alleen een setnummer als naam (bijv. "31077").')); return; }
      const boxes = new Map();
      const btn = h('button', { class: 'btn primary', onclick: async () => {
        const ids = [...boxes].filter(([, cb]) => cb.checked).map(([id]) => id);
        if (!ids.length) return;
        btn.disabled = true; btn.textContent = 'Bezig (foto\'s ophalen)…';
        try { const x = await api('POST', '/api/lego-apply', { ids }); await loadTags(); toast(`${x.updated} sets aangevuld, ${x.photos} foto's`); close(true); }
        catch (ex) { toast(ex.message, true); btn.disabled = false; }
      } }, `${found.length} ${found.length === 1 ? 'set' : 'sets'} aanvullen`);
      body.replaceChildren(
        h('p', { class: 'meta', style: 'margin:0 0 8px' }, 'Naam, omschrijving (thema, jaar, onderdelen), de tag Lego en een foto (als er nog geen is) komen uit de Rebrickable-database.'),
        h('div', { class: 'box-items' }, r.candidates.map((c) => {
          const cb = h('input', { type: 'checkbox', checked: !!c.set, disabled: !c.set, onchange: () => { const n = [...boxes.values()].filter((x) => x.checked).length; btn.textContent = `${n} ${n === 1 ? 'set' : 'sets'} aanvullen`; btn.disabled = !n; } });
          if (c.set) boxes.set(c.id, cb);
          return h('label', { class: 'lego-row' }, cb,
            c.set && c.set.image_url ? h('img', { src: c.set.image_url, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' }) : h('div', { class: 'thumb' }, icon('box')),
            h('div', { class: 'main' }, h('b', {}, c.set ? `${c.set.number} ${c.set.name}` : c.name), h('div', { class: 'sub' }, c.set ? `${c.set.year} · ${c.set.theme} · nu: "${c.name}"` : 'Niet gevonden in de Lego-database')));
        })));
      actions.replaceChildren(h('button', { class: 'btn', onclick: () => close(false) }, 'Annuleren'), btn);
    })();
    return h('div', { class: 'dlg' }, h('h2', {}, 'Lego-sets aanvullen'), body, actions);
  });
}

// ============ fotoherkenning instellen ============
function aiDialog(info) {
  return openDialog((close) => {
    const tokenI = h('input', { type: 'password', autocomplete: 'off', placeholder: info.token_set ? 'Ingesteld (laat leeg om te houden)' : 'Plak hier het token', 'aria-label': 'Token' });
    const entityI = h('input', { value: info.entity, placeholder: 'ai_task.google_ai_task', 'aria-label': 'AI-entiteit' });
    const err = h('div', { class: 'error', role: 'alert' });
    const save = async (body) => {
      err.textContent = '';
      try {
        const r = await api('PUT', '/api/integrations/ai', body);
        if (r.configured) { try { const t = await api('POST', '/api/integrations/ai/test'); toast(`Fotoherkenning staat aan (${t.name})`); } catch (ex) { err.textContent = `Opgeslagen, maar de test mislukte: ${ex.message}`; return; } }
        close(r);
      } catch (ex) { err.textContent = ex.message; }
    };
    return h('div', { class: 'dlg' }, h('h2', {}, 'Fotoherkenning (AI)'),
      h('p', { class: 'meta', style: 'margin:0' }, 'De app laat foto\'s beoordelen door de AI die in Home Assistant is ingesteld. Maak in Home Assistant onder je profiel → Beveiliging een "langlevend toegangstoken" aan (naam: Mijn Spullen) en plak het hieronder. Het token wordt alleen op de server bewaard.'),
      h('div', { class: 'field' }, h('label', {}, 'Home Assistant-token'), tokenI),
      h('div', { class: 'field' }, h('label', {}, 'AI-entiteit'), entityI, h('small', { class: 'meta' }, 'Meerdere mag, gescheiden door komma\'s: is de eerste overbelast, dan probeert de app de volgende.')),
      err,
      h('div', { class: 'dlg-actions' },
        info.token_set && !info.token_from_env && h('button', { class: 'btn danger', onclick: () => save({ token: '' }) }, 'Uitzetten'),
        h('button', { class: 'btn', onclick: () => close(false) }, 'Annuleren'),
        h('button', { class: 'btn primary', onclick: () => save({ ...(tokenI.value.trim() ? { token: tokenI.value.trim() } : {}), entity: entityI.value.trim() }) }, 'Opslaan')));
  });
}

// Brickset-sleutel: tweede bron voor Lego-prijzen. De server controleert de sleutel voordat hij bewaard wordt.
function bricksetDialog(info) {
  return openDialog((close) => {
    const keyI = h('input', { type: 'password', autocomplete: 'off', placeholder: info.stack ? 'Ingesteld via de stack' : info.configured ? 'Ingesteld' : 'Plak hier de sleutel', 'aria-label': 'Sleutel' });
    const err = h('div', { class: 'error', role: 'alert' });
    const save = async (key) => {
      err.textContent = '';
      try { const r = await api('PUT', '/api/integrations/brickset', { key }); toast(r.configured ? 'Brickset werkt' : 'Brickset staat uit'); close(r); } catch (ex) { err.textContent = ex.message; }
    };
    return h('div', { class: 'dlg' }, h('h2', {}, 'Lego-prijzen (Brickset)'),
      h('p', { class: 'meta', style: 'margin:0' }, 'Weigert Brickfact een prijs, dan vraagt de app hem bij Brickset op. Daarvoor is een gratis sleutel nodig: ',
        h('a', { href: 'https://brickset.com/tools/webservices/requestkey', target: '_blank', rel: 'noopener' }, 'sleutel aanvragen'), '. De sleutel wordt alleen op de server bewaard.'),
      h('div', { class: 'field' }, h('label', {}, 'Sleutel (API key)'), keyI), err,
      h('div', { class: 'dlg-actions' },
        info.configured && !info.stack && h('button', { class: 'btn danger', onclick: () => save('') }, 'Uitzetten'),
        h('button', { class: 'btn', onclick: () => close(false) }, 'Annuleren'),
        h('button', { class: 'btn primary', onclick: () => { const k = keyI.value.trim(); if (k) save(k); else err.textContent = 'Plak eerst een sleutel'; } }, 'Opslaan')));
  });
}

// ============ dubbelen ============
async function viewDuplicates(token) {
  const load = async () => {
    const r = await api('GET', '/api/duplicates');
    if (stale(token)) return;
    const isAdmin = S.me.role === 'admin';
    const main = shell('Dubbelen', { back: '#/more', tab: 'more' });
    const byName = r.groups.filter((g) => g.kind === 'name');
    main.append(h('p', { class: 'meta', style: 'margin:0 0 10px' }, 'Spullen met dezelfde naam op dezelfde plek. Kies welke blijft: tags, foto\'s en lege velden van de andere gaan daarheen, de inhoud van containers wordt mee samengevoegd. De overgebleven kopie gaat naar de prullenbak.'));
    if (!r.groups.length) { main.append(h('div', { class: 'empty' }, 'Geen dubbelen gevonden.')); return; }
    if (isAdmin && byName.length > 1) {
      main.append(h('div', { class: 'actions', style: 'margin:0 0 14px' }, h('button', { class: 'btn primary', onclick: async () => {
        if (!await confirmDialog(`${byName.length} groepen in één keer samenvoegen?`, 'Per groep blijft de kopie met de meeste foto\'s. Aantallen worden niet opgeteld. Er wordt eerst een back-up gemaakt.')) return;
        try { const x = await api('POST', '/api/duplicates/merge-all', {}); toast(`${x.merged} dubbelen samengevoegd in ${x.groups} groepen`); load(); } catch (ex) { toast(ex.message, true); }
      } }, icon('link'), `Alles samenvoegen (${byName.length})`)));
    }
    for (const g of r.groups) {
      let keep = g.keep_id;
      const sum = h('input', { type: 'checkbox' });
      const rows = g.things.map((t) => {
        const radio = h('input', { type: 'radio', name: `keep-${g.key}`, checked: t.id === keep, onchange: () => { keep = t.id; } });
        const facts = g.is_container
          ? [`${t.subtree.count} items`, `${t.subtree.images} foto's`]
          : [`aantal ${num(t.quantity)}`, `${t.image_ids.length} foto's`, t.tag_ids.length ? `${t.tag_ids.length} tags` : null, t.barcode && g.kind !== 'barcode' ? 'barcode' : null];
        return h('div', { class: 'row dup-row', onclick: () => { radio.checked = true; keep = t.id; } }, radio,
          h('div', { class: 'thumb' }, t.cover_image_id ? h('img', { src: `/api/images/${t.cover_image_id}?thumb=1`, loading: 'lazy', alt: '' }) : icon(t.is_container ? 'folder' : 'box')),
          h('div', { class: 'main' }, h('div', { class: 'name' }, t.name),
            h('div', { class: 'sub' }, [t.path.map((p) => p.name).join(' › ') || 'Hoofdniveau', ...facts.filter(Boolean)].join(' · '))),
          h('a', { class: 'btn icon ghost', href: `#/${t.is_container ? 'c' : 't'}/${t.id}`, 'aria-label': 'Openen', onclick: (e) => e.stopPropagation() }, icon('chevron')));
      });
      main.append(h('div', { class: 'card dup-card' },
        h('div', { class: 'dup-head' }, h('b', {}, g.name), h('span', { class: 'meta' }, g.kind === 'barcode' ? `zelfde barcode ${g.barcode}` : `${g.things.length}×${g.is_container ? ' container' : ''}`)),
        h('div', { class: 'list' }, rows),
        h('div', { class: 'actions', style: 'margin-top:8px' },
          !g.is_container && h('label', { class: 'check' }, sum, 'Aantallen optellen'),
          h('button', { class: 'btn primary', onclick: async () => {
            try { const x = await api('POST', '/api/duplicates/merge', { keep_id: keep, drop_ids: g.things.map((t) => t.id).filter((id) => id !== keep), sum_quantity: sum.checked }); toast(`${x.merged} samengevoegd`); load(); }
            catch (ex) { toast(ex.message, true); }
          } }, icon('link'), 'Samenvoegen'))));
    }
    if (r.hidden) main.append(h('p', { class: 'meta' }, `${r.hidden} groepen binnen deze containers worden vanzelf mee samengevoegd.`));
  };
  refresh = () => load().catch(() => {});
  await load();
}

// ============ scannen in serie ============
// Camera blijft open: bekende code in deze container → +1, elders → melding, onbekend → nieuw item (met productgegevens).
function serialScan(parentId) {
  return openDialog((close) => {
    const video = h('video', { playsinline: true, muted: true, autoplay: true });
    const wrap = h('div', { class: 'video-wrap' }, video, h('div', { class: 'aim' }));
    const log = h('div', { class: 'serial-log' });
    const note = h('div', { class: 'meta', style: 'margin:0' }, parentId ? 'Scan het ene product na het andere. Bestaand in deze container: +1. Nieuw: wordt hier toegevoegd.' : 'Scan het ene product na het andere. Bestaand: +1. Nieuw: komt op het hoofdniveau.');
    const manual = h('input', { placeholder: 'Of typ een code', inputmode: 'numeric', 'aria-label': 'Code' });
    let stream = null, done = false, count = 0;
    const recent = new Map();
    const add = (cls, text) => { log.prepend(h('div', { class: cls }, text)); };
    const handle = async (code) => {
      const last = recent.get(code);
      if (last && Date.now() - last < 2500) return; // zelfde code die nog voor de camera hangt
      recent.set(code, Date.now());
      navigator.vibrate?.(40);
      try {
        const found = (await api('GET', `/api/things?barcode=${encodeURIComponent(code)}`)).things.filter((x) => !x.is_container);
        const here = found.find((x) => (x.parent_id || null) === (parentId || null));
        if (here) { const r = await api('POST', `/api/things/${here.id}/adjust`, { delta: 1 }); add('', `+1 ${here.name} (nu ${num(r.thing.quantity)})`); count++; return; }
        if (found.length) { add('err', `${found[0].name} staat al in ${found[0].path.map((p) => p.name).join(' › ') || 'het hoofdniveau'}; niet dubbel aangemaakt`); return; }
        const p = (await api('GET', `/api/lookup/${encodeURIComponent(code)}`).catch(() => ({}))).product;
        const t = (await api('POST', '/api/things', { name: p ? p.name : `Onbekend product ${code}`, description: p ? p.description : '', barcode: code, quantity: 1, parent_id: parentId || null })).thing;
        if (p && p.image_url) importPhoto(t.id, { url: p.image_url }).catch(() => {});
        add('new', `Nieuw: ${t.name}`); count++;
      } catch (ex) { add('err', `${code}: ${ex.message}`); }
    };
    const finish = () => { done = true; stream && stream.getTracks().forEach((x) => x.stop()); close(count); if (count) { toast(`${count} gescand`); if (refresh) refresh(); } };
    close.onCancel = finish;
    (async () => {
      if (!('BarcodeDetector' in window) || !navigator.mediaDevices) { wrap.style.display = 'none'; note.textContent = 'Camera-scan werkt niet in deze browser; typ de codes hieronder.'; return; }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
        if (done) { stream.getTracks().forEach((x) => x.stop()); return; }
        video.srcObject = stream; await video.play();
        const track = stream.getVideoTracks()[0];
        const caps = track.getCapabilities ? track.getCapabilities() : {};
        if (caps.focusMode && caps.focusMode.includes('continuous')) track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {});
        const det = new BarcodeDetector({ formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'qr_code'] });
        let lastV = '', hits = 0;
        const tick = async () => {
          if (done || !video.isConnected) { stream.getTracks().forEach((x) => x.stop()); return; }
          try {
            const c = (await det.detect(video)).find((x) => x.rawValue && (x.format === 'qr_code' || validEan(x.rawValue)));
            if (c) { hits = c.rawValue === lastV ? hits + 1 : 1; lastV = c.rawValue; if (hits >= 2) { hits = 0; handle(c.rawValue); } }
          } catch { /* */ }
          setTimeout(tick, 150);
        };
        tick();
      } catch { wrap.style.display = 'none'; note.textContent = 'Geen cameratoegang; typ de codes hieronder.'; }
    })();
    return h('form', { class: 'dlg', onsubmit: (e) => { e.preventDefault(); const v = manual.value.trim(); if (v) { recent.delete(v); handle(v); manual.value = ''; } } },
      h('h2', {}, 'Scannen in serie'), wrap, note, log,
      h('div', { class: 'inline' }, manual, h('button', { class: 'btn', type: 'submit' }, 'Toevoegen')),
      h('div', { class: 'dlg-actions' }, h('button', { class: 'btn primary', type: 'button', onclick: finish }, 'Klaar')));
  });
}

// ============ NFC & labels ============
const thingUrl = (t) => `${location.origin}/#/${t.is_container ? 'c' : 't'}/${t.id}`;

// Tag koppelen: serienummer opslaan én de link op de tag zetten (werkt dan ook zonder dat de app open is).
function nfcLinkDialog(t) {
  return openDialog((close) => {
    const ctl = new AbortController();
    const note = h('p', { class: 'nfc-wait' }, icon('nfc'), 'Houd een NFC-tag tegen de achterkant van je telefoon…');
    const stop = (v) => { ctl.abort(); close(v); };
    close.onCancel = () => ctl.abort(); // anders wordt een tag die je later aantikt alsnog beschreven
    linkTag(thingUrl(t), ctl.signal).then(async ({ serial, wrote, writeError }) => {
      if (!serial && !wrote) { note.textContent = `Kon niet op deze tag schrijven (${writeError ? writeError.message : 'onbekend'}).`; return; }
      try {
        const saved = serial ? (await api('PATCH', `/api/things/${t.id}`, { nfc_id: serial })).thing : null;
        toast(wrote ? 'NFC-tag gekoppeld en beschreven' : 'NFC-tag gekoppeld (alleen-lezen tag: werkt via de scanknop in de app)');
        stop(saved ? { serial, version: saved.version } : undefined);
      } catch (ex) { note.textContent = ex.message; }
    }).catch((e) => {
      if (e.name === 'AbortError') return;
      note.textContent = e.name === 'NotAllowedError' ? 'Geen toestemming voor NFC. Sta NFC toe voor deze site in Chrome.' : `NFC-fout: ${e.message}`;
    });
    return h('div', { class: 'dlg' }, h('h2', {}, 'NFC-tag koppelen'), note,
      h('div', { class: 'meta' }, `Op de tag komt de link naar "${t.name}". Een tag die al bij iets anders hoorde, wordt daar losgekoppeld.`),
      h('div', { class: 'dlg-actions' }, h('button', { class: 'btn', onclick: () => stop(undefined) }, 'Annuleren')));
  });
}

// Label: QR met naam ernaast. Een doos met een nummer ("Doos 104") krijgt een groot nummer dat je op afstand
// leest, met de QR klein in de hoek (eventueel met een NFC-tag erachter).
function label(n) {
  const num = n.is_container ? boxNum(n.name) : null;
  if (num == null) return h('div', { class: 'lbl' }, qrSvg(thingUrl(n), { ecc: 'Q' }),
    h('div', { class: 'lbl-txt' }, h('b', {}, n.name), n.where && h('small', {}, n.where), h('small', { class: 'lbl-id' }, `#${n.id}`)));
  const extra = n.name.replace(BOX_RE, '').trim(); // "Doos 12 kabels" → "kabels"
  return h('div', { class: 'lbl box' },
    h('div', { class: 'lbl-num' }, String(num)),
    h('div', { class: 'lbl-foot' },
      h('div', { class: 'lbl-txt' }, h('b', {}, extra ? `Doos · ${extra}` : 'Doos'), n.where && h('small', {}, n.where)),
      qrSvg(thingUrl(n), { ecc: 'Q' })));
}

async function viewLabels(id, q, token) {
  // ids: alleen deze (uit de selectiebalk), in de volgorde van de lijst.
  const ids = String(q.ids || '').split(',').map(Number).filter((n) => Number.isInteger(n) && n > 0);
  const opts = { items: q.items === '1', size: q.size || 'm', only: q.only === '1', ids: ids.length ? ids.join(',') : '' };
  const load = async () => {
    let list;
    if (opts.only && id) list = [(await api('GET', `/api/things/${id}`)).thing];
    else {
      const { nodes } = await api('GET', '/api/tree');
      const kids = new Map();
      nodes.forEach((n) => { const k = n.parent_id || 0; (kids.get(k) || kids.set(k, []).get(k)).push(n); });
      const byId = new Map(nodes.map((n) => [n.id, n]));
      list = [];
      const walk = (pid) => (kids.get(pid) || []).forEach((n) => { if (n.is_container || opts.items) list.push(n); walk(n.id); });
      if (ids.length) list = ids.map((x) => byId.get(x)).filter(Boolean);
      else {
        if (id && byId.get(id)) list.push(byId.get(id));
        walk(id || 0);
      }
      const names = new Map(nodes.map((n) => [n.id, n]));
      for (const n of list) { const p = []; let c = names.get(n.parent_id); while (c && p.length < 20) { p.unshift(c.name); c = names.get(c.parent_id); } n.where = p.join(' › '); }
    }
    if (stale(token)) return;
    const main = shell('Labels', { back: id ? `#/c/${id}` : '#/', tab: 'home', actions: h('button', { class: 'btn icon ghost', 'aria-label': 'Printen', onclick: () => window.print() }, icon('print')) });
    const setQ = (k, v) => { const p = new URLSearchParams({ ...(opts.items ? { items: '1' } : {}), size: opts.size, ...(opts.only ? { only: '1' } : {}), ...(opts.ids ? { ids: opts.ids } : {}) }); p.set(k, v); if (!v) p.delete(k); location.hash = `#/labels/${id || 0}?${p}`; };
    main.append(
      h('div', { class: 'card noprint' },
        h('p', { style: 'margin:0 0 10px' }, `${list.length} label${list.length === 1 ? '' : 's'}. Print op stickervel of gewoon papier en knip uit. Scannen opent meteen de juiste plek.`),
        h('div', { class: 'chips', style: 'margin:0' },
          [['s', 'Klein'], ['m', 'Middel'], ['l', 'Groot']].map(([k, l]) => h('button', { class: 'chip' + (opts.size === k ? ' on' : ''), onclick: () => setQ('size', k) }, l)),
          !opts.only && !opts.ids && h('button', { class: 'chip' + (opts.items ? ' on' : ''), onclick: () => setQ('items', opts.items ? '' : '1') }, 'Ook items'),
          h('button', { class: 'chip on', onclick: () => window.print() }, icon('print'), 'Printen'))),
      list.length ? h('div', { class: `labels size-${opts.size}` }, list.map((n) => label(n)))
        : h('div', { class: 'empty' }, 'Geen containers om een label voor te maken.'));
  };
  refresh = null;
  await load();
}

// ============ tag-kiezer ============
// Doorzoekbare kiezer: hoofdtags op gebruik gesorteerd, subtags ingeklapt eronder, gekozen tags bovenaan.
// multi: geeft een array met tag-id's terug (of undefined bij annuleren); anders één tag-object.
// ============ Lego-prijzen aanvullen ============
// Adviesprijs bij alle Lego-items zonder prijs. De server werkt door, ook als dit venster dichtgaat.
function legoPriceDialog() {
  return openDialog((close) => {
    const body = h('div', { class: 'dlg-scroll' }, h('p', { class: 'meta' }, 'Laden…'));
    const actions = h('div', { class: 'dlg-actions' });
    const closeBtn = () => h('button', { class: 'btn', onclick: () => close(false) }, 'Sluiten');
    const items = (n) => `${n} ${n === 1 ? 'Lego-item' : 'Lego-items'}`;
    const list = (title, rows) => rows.length > 0 && h('div', {}, h('p', { class: 'meta', style: 'margin:12px 0 4px' }, title),
      rows.map((x) => h('a', { class: 'elsewhere-row', href: `#/t/${x.id}`, onclick: () => close(false) }, h('span', {}, x.name))));
    const draw = (r, started) => {
      const j = r.job;
      if (j && j.running) {
        body.replaceChildren(h('p', {}, `${j.done} van ${j.total} opgezocht, ${j.filled} prijzen ingevuld.`),
          h('p', { class: 'meta' }, 'Je mag dit venster sluiten; het ophalen gaat gewoon door.'));
        actions.replaceChildren(closeBtn());
        setTimeout(async () => { if (body.isConnected) load(true); }, 1500);
        return;
      }
      body.replaceChildren(...flat([
        started && j && h('p', {}, `Klaar: bij ${items(j.filled)} de adviesprijs ingevuld.`),
        started && j && j.error && h('div', { class: 'error' }, `${j.error}. Probeer het later nog eens; wat er al is ingevuld blijft staan.`),
        !started && h('p', { class: 'meta' }, r.count ? `${items(r.count)} zonder prijs. De app vult de adviesprijs in (bron: Brickfact, en Brickset als dat is ingesteld). Prijzen die er al staan blijven staan; lege dozen worden overgeslagen.`
          : 'Alle Lego-items met een duidelijk setnummer hebben al een prijs.'),
        started && j && list('Geen adviesprijs bekend (vaak oudere sets):', j.missing),
        list('Geen duidelijk setnummer in de naam:', r.unclear)]));
      actions.replaceChildren(...flat([closeBtn(), !started && r.count > 0 && h('button', { class: 'btn primary', onclick: async (e) => {
        e.currentTarget.disabled = true;
        try { await api('POST', '/api/lego-prices'); load(true); } catch (ex) { toast(ex.message, true); load(false); }
      } }, 'Prijzen ophalen')]));
    };
    const load = async (started) => {
      try { draw(await api('GET', '/api/lego-prices'), started); } catch (ex) { body.replaceChildren(h('div', { class: 'error' }, ex.message)); actions.replaceChildren(closeBtn()); }
    };
    actions.replaceChildren(closeBtn());
    load(false);
    return h('div', { class: 'dlg' }, h('h2', {}, 'Lego-prijzen aanvullen'), body, actions);
  });
}

// Tag Lego of een subtag daarvan (Lego → Treinen).
function isLegoTag(id) {
  const seen = new Set();
  for (let t = tagById(id); t && !seen.has(t.id); t = t.parent_id ? tagById(t.parent_id) : null) { if (t.name.trim().toLowerCase() === 'lego') return true; seen.add(t.id); }
  return false;
}
function tagPath(t) {
  const names = [t.name]; let p = t.parent_id ? tagById(t.parent_id) : null; const seen = new Set();
  while (p && !seen.has(p.id)) { seen.add(p.id); names.unshift(p.name); p = p.parent_id ? tagById(p.parent_id) : null; }
  return names.join(' › ');
}
function tagChip(g, extra = {}) {
  return h('span', { class: 'tagchip', style: `background:${g.color};color:${textOn(g.color)}`, ...extra }, g.name);
}
// ============ plaatje zoeken op internet ============
// Zoekt meteen op de naam van het item; geeft het gekozen plaatje terug ({ url, thumb }) of niets.
function imageSearchDialog(name) {
  return openDialog((close) => {
    let seq = 0;
    const input = h('input', { type: 'text', value: name, maxlength: 200, placeholder: 'bijv. hamer', 'aria-label': 'Zoekwoord', enterkeyhint: 'search' });
    const status = h('p', { class: 'meta', role: 'status', style: 'margin:0' });
    const grid = h('div', { class: 'imgsearch' });
    const google = h('a', { class: 'btn', target: '_blank', rel: 'noopener noreferrer' }, icon('link'), 'Google');
    const search = async () => {
      const q = input.value.trim(), mine = ++seq;
      google.href = `https://www.google.com/search?udm=2&q=${encodeURIComponent(q)}`;
      grid.replaceChildren();
      if (!q) { status.textContent = 'Typ wat je zoekt, liefst één of twee algemene woorden.'; return; }
      status.textContent = 'Zoeken…';
      try {
        const { results, partial } = await api('GET', `/api/image-search?q=${encodeURIComponent(q)}`);
        if (mine !== seq) return; // intussen al iets anders gezocht
        status.textContent = partial ? 'Wikimedia is nu druk, dus dit is niet alles. Zoek straks opnieuw voor meer.' : results.length ? 'Tik op een plaatje om het te gebruiken.' : 'Niets gevonden. Probeer een algemener woord, zonder merk of maat.';
        grid.replaceChildren(...results.map((r) => h('button', { type: 'button', title: r.title, 'aria-label': r.title, onclick: () => close(r) },
          h('img', { src: r.thumb, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer', onerror: (e) => e.target.parentElement.remove() }))));
      } catch (ex) { if (mine === seq) status.textContent = ex.message; }
    };
    search();
    return h('div', { class: 'dlg' }, h('h2', {}, 'Plaatje zoeken op internet'),
      h('form', { class: 'inline', onsubmit: (e) => { e.preventDefault(); input.blur(); search(); } }, input, h('button', { class: 'btn icon', 'aria-label': 'Zoeken' }, icon('search'))),
      status, grid,
      h('div', { class: 'dlg-actions' }, google, h('button', { class: 'btn', type: 'button', onclick: () => close() }, 'Annuleren')));
  });
}

async function tagPicker({ selected = [], multi = true, title = 'Tags', footer = null } = {}) {
  return openDialog((close) => {
    const chosen = new Set(selected);
    const open = new Set(); // uitgeklapte hoofdtags
    const byUse = (a, b) => (b.use_count || 0) - (a.use_count || 0) || a.name.localeCompare(b.name, 'nl');
    const kids = (pid) => S.tags.filter((t) => (t.parent_id || null) === pid).sort(byUse);
    const known = new Set(S.tags.map((t) => t.id));
    const roots = S.tags.filter((t) => !t.parent_id || !known.has(t.parent_id)).sort(byUse);
    const hasChosenBelow = (t) => kids(t.id).some((k) => chosen.has(k.id) || hasChosenBelow(k));
    S.tags.forEach((t) => { if (hasChosenBelow(t)) open.add(t.id); });

    const input = h('input', { type: 'search', placeholder: 'Zoek of maak een tag…', 'aria-label': 'Zoek tag', autocomplete: 'off' });
    const chosenBox = h('div', { class: 'tp-chosen' });
    const list = h('div', { class: 'dlg-scroll tp-list' });

    const pick = (t) => {
      if (!multi) { close(t); return; }
      if (chosen.has(t.id)) chosen.delete(t.id); else chosen.add(t.id);
      draw();
    };
    const row = (t, depth, label) => {
      const sub = kids(t.id);
      const on = chosen.has(t.id);
      return h('div', { class: 'pick-row', style: depth ? `padding-left:${depth * 22}px` : '' },
        h('button', { type: 'button', class: 'pick' + (on ? ' cur' : ''), onclick: () => pick(t) },
          multi && h('span', { class: 'tp-check' + (on ? ' on' : '') }, on ? icon('check') : null),
          h('span', { class: 'dot', style: `background:${t.color}` }),
          h('span', { class: 'pick-name' }, label || t.name),
          h('small', {}, String(t.use_count || 0))),
        !label && sub.length
          ? h('button', { type: 'button', class: 'tree-tg', 'aria-label': open.has(t.id) ? 'Inklappen' : 'Uitklappen', onclick: () => { if (open.has(t.id)) open.delete(t.id); else open.add(t.id); draw(); } }, open.has(t.id) ? '−' : '+')
          : h('span', { class: 'tree-tg' }));
    };
    const tree = (t, depth, out) => { out.push(row(t, depth)); if (open.has(t.id)) kids(t.id).forEach((k) => tree(k, depth + 1, out)); return out; };

    const draw = () => {
      const q = input.value.trim().toLowerCase();
      if (multi) {
        const sel = [...chosen].map(tagById).filter(Boolean);
        chosenBox.replaceChildren(...(sel.length
          ? sel.map((g) => tagChip(g, { role: 'button', tabindex: '0', title: 'Weghalen', onclick: () => { chosen.delete(g.id); draw(); } }, ))
          : [h('span', { class: 'meta', style: 'margin:0' }, 'Nog geen tags gekozen')]));
        chosenBox.querySelectorAll('.tagchip').forEach((c) => c.append(h('span', { class: 'x' }, '×')));
      }
      let rows;
      if (q) {
        const hits = S.tags.filter((t) => plain(tagPath(t)).includes(plain(q)))
          .sort((a, b) => (b.name.toLowerCase().startsWith(q) - a.name.toLowerCase().startsWith(q)) || byUse(a, b));
        rows = hits.map((t) => row(t, 0, t.parent_id ? tagPath(t) : null));
        if (!S.tags.some((t) => t.name.toLowerCase() === q)) {
          rows.push(h('button', { type: 'button', class: 'pick tp-new', onclick: () => create(input.value.trim()) }, icon('plus'), h('span', { class: 'pick-name' }, `Nieuwe tag "${input.value.trim()}"`)));
        }
        if (!hits.length && rows.length === 1) rows.unshift(h('div', { class: 'meta', style: 'margin:4px 10px' }, 'Geen tag gevonden.'));
      } else {
        rows = roots.flatMap((t) => tree(t, 0, []));
        if (!rows.length) rows = [h('div', { class: 'meta', style: 'margin:4px 10px' }, 'Nog geen tags. Typ een naam om er een te maken.')];
      }
      list.replaceChildren(...rows);
    };
    const create = async (name) => {
      const nid = await tagDialog(null, { name });
      if (!nid) return;
      const t = tagById(nid);
      if (!multi) { close(t); return; }
      chosen.add(nid); input.value = '';
      roots.splice(0, roots.length, ...S.tags.filter((x) => !x.parent_id || !S.tags.some((y) => y.id === x.parent_id)).sort(byUse));
      if (t && t.parent_id) open.add(t.parent_id);
      draw(); input.focus();
    };
    input.addEventListener('input', draw);
    input.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      const q = input.value.trim().toLowerCase();
      if (!q) { if (multi) close([...chosen]); return; }
      const exact = S.tags.find((t) => t.name.toLowerCase() === q);
      const hits = S.tags.filter((t) => plain(tagPath(t)).includes(plain(q)));
      const t = exact || (hits.length === 1 ? hits[0] : null);
      if (t) { pick(t); if (multi) { input.value = ''; draw(); } } else if (!hits.length) create(input.value.trim());
    });
    draw();
    setTimeout(() => input.focus(), 30);
    return h('div', { class: 'dlg' },
      h('h2', {}, title),
      multi && chosenBox,
      h('div', { class: 'search' }, icon('search'), input),
      list,
      footer,
      h('div', { class: 'dlg-actions' },
        h('button', { type: 'button', class: 'btn', onclick: () => close(undefined) }, 'Annuleren'),
        multi && h('button', { type: 'button', class: 'btn primary', onclick: () => close([...chosen]) }, 'Klaar')));
  });
}

// ============ tags ============
async function tagDialog(existing, preset = {}) {
  return openDialog((close) => {
    const name = h('input', { value: existing ? existing.name : (preset.name || ''), required: true, maxlength: 60, placeholder: 'bijv. Elektronica' });
    const color = h('input', { type: 'color', value: existing ? existing.color : '#0f766e', style: 'height:44px;padding:4px' });
    const parent = h('select', {}, h('option', { value: '' }, '— geen (hoofdtag) —'),
      tagsFlat().filter((t) => !existing || t.id !== existing.id).map((t) => h('option', { value: t.id, selected: existing && existing.parent_id === t.id }, ' '.repeat(t.depth * 3) + t.name)));
    const err = h('div', { class: 'error' });
    return h('form', { class: 'dlg', onsubmit: async (e) => {
      e.preventDefault();
      try {
        const body = { name: name.value, color: color.value, parent_id: parent.value || null };
        let nid;
        if (existing) await api('PATCH', `/api/tags/${existing.id}`, body); else nid = (await api('POST', '/api/tags', body)).id;
        await loadTags(); close(nid || existing.id);
      } catch (ex) { err.textContent = ex.message; }
    } },
    h('h2', {}, existing ? 'Tag bewerken' : 'Nieuwe tag'),
    h('div', { class: 'field' }, h('label', {}, 'Naam'), name),
    h('div', { class: 'grid2' }, h('div', { class: 'field' }, h('label', {}, 'Kleur'), color), h('div', { class: 'field' }, h('label', {}, 'Onder'), parent)),
    err,
    h('div', { class: 'dlg-actions' }, h('button', { class: 'btn', type: 'button', onclick: () => close(undefined) }, 'Annuleren'), h('button', { class: 'btn primary', type: 'submit' }, 'Opslaan')));
  });
}
async function viewTags(token) {
  const draw = () => {
    const main = shell('Tags', { tab: 'tags', actions: h('button', { class: 'btn icon ghost', 'aria-label': 'Nieuwe tag', onclick: async () => { if (await tagDialog()) draw(); } }, icon('plus')) });
    const flat = tagsFlat();
    if (!flat.length) { main.append(h('div', { class: 'empty' }, 'Nog geen tags. Tags helpen je dingen te groeperen, bijvoorbeeld "Gereedschap" of "Winter".', h('br'), h('button', { class: 'btn primary', onclick: async () => { if (await tagDialog()) draw(); } }, icon('plus'), 'Eerste tag'))); return; }
    main.append(h('div', { class: 'list' }, flat.map((t) => h('div', { class: 'row', style: `margin-left:${t.depth * 16}px` },
      h('div', { class: 'thumb', style: `background:${t.color};color:${textOn(t.color)}` }, icon('tag')),
      h('a', { class: 'main', href: `#/search?tag=${t.id}`, style: 'text-decoration:none;color:inherit' }, h('div', { class: 'name' }, t.name), h('div', { class: 'sub' }, `${t.use_count} item${t.use_count === 1 ? '' : 's'}`)),
      h('button', { class: 'btn sm', onclick: async () => { if (await tagDialog(t)) draw(); } }, 'Bewerk'),
      h('button', { class: 'btn sm danger', 'aria-label': 'Verwijderen', onclick: async () => { if (!await confirmDialog(`Tag "${t.name}" verwijderen?`, 'De tag wordt van alle items gehaald. De items zelf blijven bestaan.')) return; try { await api('DELETE', `/api/tags/${t.id}`); await loadTags(); draw(); } catch (ex) { toast(ex.message, true); } } }, icon('trash'))))));
  };
  await loadTags();
  if (stale(token)) return;
  draw();
  refresh = async () => { await loadTags().catch(() => {}); if (!stale(token)) draw(); };
}

// ============ Spoolman (filament) ============
function spoolmanResultText(r) {
  const bits = [`${r.created} nieuw`, `${r.updated} bijgewerkt`, `${r.unchanged} gelijk`];
  if (r.removed) bits.push(`${r.removed} gearchiveerd (naar prullenbak)`);
  if (r.gone) bits.push(`${r.gone} niet meer in Spoolman (blijven staan)`);
  return `${r.total} spoelen: ${bits.join(', ')}`;
}
async function spoolmanSync(after) {
  toast('Filament ophalen uit Spoolman…');
  try { const { result } = await api('POST', '/api/integrations/spoolman/sync'); await loadTags(); toast(spoolmanResultText(result)); if (after) after(); }
  catch (ex) { toast(ex.message, true); }
}
function spoolmanDialog(info) {
  return openDialog((close) => {
    let parent = { id: info.parent_id, name: info.parent_name };
    const urlI = h('input', { value: info.url, placeholder: 'http://spoolman:8000', 'aria-label': 'Adres van Spoolman', autocomplete: 'off' });
    const autoI = h('input', { type: 'checkbox', checked: info.auto });
    const mapI = h('textarea', { rows: 4, placeholder: 'Kalax links = Kalax (4L) boekenkast', 'aria-label': 'Plekken koppelen' }, info.map);
    const parentB = h('button', { type: 'button', class: 'btn' }, parent.id ? parent.name : 'Filament (wordt aangemaakt)');
    parentB.onclick = async () => { const r = await pickLocation(null, parent.id, true); if (r && r.id) { const t = await api('GET', `/api/things/${r.id}`); parent = { id: t.thing.id, name: t.thing.name }; parentB.textContent = parent.name; } };
    const err = h('div', { class: 'error', role: 'alert' });
    const save = async (body) => {
      err.textContent = '';
      try { close(await api('PUT', '/api/integrations/spoolman', body)); } catch (ex) { err.textContent = ex.message; }
    };
    return h('div', { class: 'dlg' }, h('h2', {}, 'Spoolman (filament)'),
      h('p', { class: 'meta', style: 'margin:0' }, 'Elke spoel in Spoolman wordt een item met de tag Filament (en het materiaal als subtag). Opnieuw syncen werkt de items bij: resterend gewicht, en het aantal: 1 zolang er filament op zit, 0 als de spoel leeg is. Pas je het aantal hier zelf aan, dan zet de sync het terug. Archiveer je een spoel in Spoolman, dan gaat het item naar de prullenbak.'),
      h('div', { class: 'field' }, h('label', {}, 'Adres van Spoolman'), urlI, h('small', { class: 'meta' }, 'Zoals de server het bereikt, bijv. http://spoolman:8000 (zelfde Docker-netwerk).')),
      h('div', { class: 'field' }, h('label', {}, 'Plek voor nieuw filament'), parentB, h('small', { class: 'meta' }, 'Spoelen zonder bekende plek komen hier, in een doos met de naam van de Spoolman-locatie. Heet een container precies zo als de locatie (of hetzelfde doosnummer, zoals Doos 119), dan gaat de spoel daarheen.')),
      h('div', { class: 'field' }, h('label', {}, 'Plekken koppelen (optioneel)'), mapI, h('small', { class: 'meta' }, 'Eén per regel: Spoolman-locatie = naam (of nummer) van de container in Mijn Spullen.')),
      h('label', { class: 'check' }, autoI, 'Elk uur automatisch syncen'),
      err,
      h('div', { class: 'dlg-actions' },
        info.configured && h('button', { class: 'btn danger', onclick: () => save({ url: '', auto: false }) }, 'Uitzetten'),
        h('button', { class: 'btn', onclick: () => close(false) }, 'Annuleren'),
        h('button', { class: 'btn primary', onclick: () => save({ url: urlI.value.trim(), auto: autoI.checked, map: mapI.value, parent_id: parent.id || null }) }, 'Opslaan')));
  });
}

// ============ meer ============
async function viewMore(token) {
  const draw = async () => {
    const isAdminQ = S.me.role === 'admin';
    const [users, act, tokens, integ, backups, aiInfo, spool, brick] = await Promise.all([api('GET', '/api/users'), api('GET', '/api/activity?limit=25'), api('GET', '/api/tokens'), api('GET', '/api/integrations'),
      isAdminQ ? api('GET', '/api/backups') : null, isAdminQ ? api('GET', '/api/integrations/ai') : null, api('GET', '/api/integrations/spoolman'), isAdminQ ? api('GET', '/api/integrations/brickset') : null]);
    if (stale(token)) return;
    const main = shell('Meer', { tab: 'more' });
    const isAdmin = S.me.role === 'admin';
    const avatarI = h('input', { type: 'file', accept: 'image/*', style: 'display:none', onchange: (e) => { const f = e.target.files[0]; if (f) setAvatar(f, draw); } });
    main.append(
      h('div', { class: 'card' }, h('div', { class: 'userrow' }, h('button', { class: 'avatar-btn', 'aria-label': 'Profielfoto kiezen', title: 'Profielfoto kiezen', onclick: () => avatarI.click() }, avatar(S.me, 56)), h('div', { class: 'main' }, h('b', {}, S.me.display_name), h('div', { class: 'sub' }, `@${S.me.username} · ${S.me.role === 'admin' ? 'beheerder' : 'lid'}`))),
        avatarI,
        h('div', { class: 'actions', style: 'margin-top:10px' },
          h('button', { class: 'btn', onclick: () => avatarI.click() }, icon('camera'), S.me.avatar_at ? 'Andere foto' : 'Profielfoto'),
          S.me.avatar_at && h('button', { class: 'btn', onclick: () => setAvatar(null, draw) }, 'Foto weghalen'),
          h('button', { class: 'btn', onclick: pwDialog }, 'Wachtwoord wijzigen'),
          h('button', { class: 'btn', onclick: async () => {
            const n = waiting().length;
            if (n && !await confirmDialog('Toch uitloggen?', `${changesText(n)} ${n === 1 ? 'is' : 'zijn'} nog niet verstuurd. Ze blijven op dit toestel staan en gaan mee zodra je hier weer inlogt.`, 'Uitloggen', false)) return;
            try { await api('POST', '/api/logout'); } catch { /* */ } S.me = null; location.hash = '#/'; renderAuth('login'); } }, icon('logout'), 'Uitloggen'))),
      h('div', { class: 'section-title' }, 'Themakleur'),
      h('div', { class: 'card' }, themePicker()),
      h('div', { class: 'section-title' }, 'Gebruikers'),
      h('div', { class: 'card' }, users.map((u) => h('div', { class: 'userrow' },
        avatar(u.id === S.me.id ? { ...u, avatar_at: S.me.avatar_at } : u, 36),
        h('div', { class: 'main' }, h('b', {}, u.display_name, u.disabled ? ' (geblokkeerd)' : ''), h('div', { class: 'sub' }, `@${u.username} · ${u.role === 'admin' ? 'beheerder' : 'lid'}`)),
        isAdmin && u.id !== S.me.id && h('button', { class: 'btn sm', onclick: () => userDialog(u).then((ok) => ok && draw()) }, 'Beheer'))),
      isAdmin && h('div', { class: 'actions', style: 'margin-top:10px' }, h('button', { class: 'btn', onclick: () => userDialog().then((ok) => ok && draw()) }, icon('plus'), 'Gebruiker toevoegen'))),
      h('div', { class: 'section-title' }, 'Gegevens'),
      h('div', { class: 'card' }, h('div', { class: 'actions' },
        h('a', { class: 'btn', href: '/api/export.csv', download: true }, icon('download'), 'Exporteer als CSV'),
        h('button', { class: 'btn', onclick: () => importDialog().then((ok) => ok && draw()) }, icon('upload'), 'Importeer CSV'),
        h('button', { class: 'btn', onclick: () => boxImportDialog().then((ok) => ok && draw()) }, icon('upload'), 'Dozenlijst importeren'),
        h('a', { class: 'btn', href: '#/labels/0' }, icon('qr'), 'Labels printen'),
        h('a', { class: 'btn', href: '#/shopping' }, icon('cart'), 'Lijst'),
        h('a', { class: 'btn', href: '#/trash' }, icon('trash'), 'Prullenbak'),
        h('a', { class: 'btn', href: '#/duplicates' }, icon('link'), 'Dubbelen opruimen'),
        h('button', { class: 'btn', onclick: () => legoDialog() }, icon('box'), 'Lego-sets aanvullen'),
        h('button', { class: 'btn', onclick: () => legoPriceDialog() }, icon('box'), 'Lego-prijzen aanvullen'),
        isAdmin && h('button', { class: 'btn', onclick: () => fmsDialog().then((ok) => ok && draw()) }, icon('upload'), 'Find my stuff importeren'))),
      isAdmin && h('div', { class: 'section-title' }, 'Opnieuw beginnen'),
      isAdmin && h('div', { class: 'card' },
        h('p', { class: 'meta', style: 'margin:0 0 8px' }, 'Wist alle containers, items en foto\'s (bijv. na een dubbele import). Er wordt eerst automatisch een back-up gemaakt. Gebruikers blijven bestaan.'),
        h('button', { class: 'btn danger', onclick: () => wipeDialog().then((ok) => ok && draw()) }, icon('trash'), 'Alle spullen wissen')),
      isAdmin && h('div', { class: 'section-title' }, "Back-ups"),
      isAdmin && h('div', { class: 'card' },
        h('p', { class: 'meta', style: 'margin:0 0 8px' }, `Elke nacht om ${backups.config.backupHour}:00 een kopie van de database; de laatste ${backups.config.backupKeep} blijven bewaard (in het volume onder /data/backups). De volledige download bevat ook alle foto's.`),
        backups.backups.slice(0, 5).map((b) => h('div', { class: 'act' }, h('a', { href: `/api/backups/${encodeURIComponent(b.name)}`, download: true }, b.name), h('small', {}, `${(b.size / 1024).toFixed(0)} kB · ${fmtDate(b.created_at)}`))),
        !backups.backups.length && h('div', { class: 'meta' }, 'Nog geen back-ups.'),
        h('div', { class: 'actions', style: 'margin-top:10px' },
          h('button', { class: 'btn', onclick: async () => { try { await api('POST', '/api/backups'); toast('Back-up gemaakt'); draw(); } catch (ex) { toast(ex.message, true); } } }, icon('shield'), 'Nu back-up maken'),
          h('a', { class: 'btn', href: '/api/backup.tar', download: true }, icon('download'), "Volledige back-up (.tar)"))),
      h('div', { class: 'section-title' }, 'Koppelingen'),
      h('div', { class: 'card' },
        h('div', { class: 'userrow' }, h('div', { class: 'thumb' }, icon('home')), h('div', { class: 'main' }, h('b', {}, 'Home Assistant'),
          h('div', { class: 'sub' }, integ.haConfigured ? `Meldingen aan: bijna op, en houdbaarheid ≤ ${integ.notifyDays} dagen (dagelijks om ${integ.notifyHour}:00)` : 'Niet ingesteld (HA_WEBHOOK_URL in de stack)')),
          isAdmin && integ.haConfigured && h('button', { class: 'btn sm', onclick: async () => { try { await api('POST', '/api/integrations/ha/test'); toast('Testmelding verstuurd'); } catch (ex) { toast(ex.message, true); } } }, 'Test')),
        isAdmin && h('div', { class: 'userrow' }, h('div', { class: 'thumb' }, icon('sparkle')), h('div', { class: 'main' }, h('b', {}, 'Fotoherkenning (AI)'),
          h('div', { class: 'sub' }, aiInfo.configured ? `Aan, via ${aiInfo.entity} in Home Assistant` : 'Uit: voeg een Home Assistant-token toe')),
          aiInfo.configured && h('button', { class: 'btn sm', onclick: async () => { try { const r = await api('POST', '/api/integrations/ai/test'); toast(`Verbonden met ${r.name}`); } catch (ex) { toast(ex.message, true); } } }, 'Test'),
          h('button', { class: 'btn sm', onclick: () => aiDialog(aiInfo).then((ok) => { if (ok) { S.ai = ok.configured; draw(); } }) }, aiInfo.configured ? 'Wijzig' : 'Instellen')),
        isAdmin && aiInfo.configured && h('div', { class: 'userrow' }, h('div', { class: 'thumb' }, icon('search')), h('div', { class: 'main' }, h('b', {}, 'Vragen via Home Assistant'),
          h('div', { class: 'sub' }, aiInfo.assist === 'verbonden' ? 'Verbonden: vraag "Waar liggen de batterijen?" aan Assist' : aiInfo.assist === 'geen verbinding' ? 'Geen verbinding, de app probeert het opnieuw' : `Niet verbonden: ${aiInfo.assist}`))),
        (isAdmin || spool.configured) && h('div', { class: 'userrow' }, h('div', { class: 'thumb' }, icon('box')), h('div', { class: 'main' }, h('b', {}, 'Spoolman (filament)'),
          h('div', { class: 'sub' }, spool.configured
            ? `${spool.linked} spoelen gekoppeld${spool.auto ? ', elk uur gesynct' : ''}${spool.last ? ` · laatst ${fmtDate(spool.last.at)}` : ''}`
            : 'Uit: vul het adres van Spoolman in')),
          spool.configured && h('button', { class: 'btn sm', onclick: () => spoolmanSync(draw) }, 'Nu syncen'),
          isAdmin && h('button', { class: 'btn sm', onclick: () => spoolmanDialog(spool).then((ok) => { if (ok) { if (ok.configured && !spool.configured) spoolmanSync(draw); else draw(); } }) }, spool.configured ? 'Wijzig' : 'Instellen')),
        isAdmin && h('div', { class: 'userrow' }, h('div', { class: 'thumb' }, icon('box')), h('div', { class: 'main' }, h('b', {}, 'Lego-prijzen (Brickset)'),
          h('div', { class: 'sub' }, brick.configured ? 'Aan: vult aan wat Brickfact niet geeft' : 'Uit: vraag een gratis sleutel aan')),
          h('button', { class: 'btn sm', onclick: () => bricksetDialog(brick).then((ok) => { if (ok) draw(); }) }, brick.configured ? 'Wijzig' : 'Instellen')),
        h('div', { class: 'section-sub' }, 'API-tokens'),
        h('p', { class: 'meta', style: 'margin:0 0 6px' }, 'Voor Home Assistant, scripts of een app: stuur "Authorization: Bearer <token>" mee. Een token heeft jouw rechten.'),
        tokens.tokens.map((tk) => h('div', { class: 'userrow' }, h('div', { class: 'main' }, h('b', {}, tk.name), h('div', { class: 'sub' }, `${tk.prefix}… · ${tk.last_used_at ? 'laatst gebruikt ' + fmtDate(tk.last_used_at) : 'nog niet gebruikt'}`)),
          h('button', { class: 'btn sm danger', onclick: async () => { if (!await confirmDialog(`Token "${tk.name}" intrekken?`, 'Wat dit token gebruikt, werkt daarna niet meer.', 'Intrekken')) return; await api('DELETE', `/api/tokens/${tk.id}`); draw(); } }, 'Intrekken'))),
        h('div', { class: 'actions', style: 'margin-top:8px' }, h('button', { class: 'btn', onclick: () => tokenDialog().then((ok) => ok && draw()) }, icon('key'), 'Nieuw token'))),
      h('div', { class: 'section-title' }, 'Recente activiteit'),
      h('div', { class: 'card' }, act.activity.length ? act.activity.map((a) => h('div', { class: 'act' }, avatar(a.user_id ? a : null, 28), h('div', {}, a.summary.length > 160 ? `${a.summary.slice(0, 160)}…` : a.summary, h('small', {}, fmtDate(a.at))))) : 'Nog geen activiteit.'),
      h('div', { class: 'ver' }, `Mijn Spullen ${S.version}`));
  };
  refresh = () => draw().catch(() => {});
  await draw();
}
function tokenDialog() {
  return openDialog((close) => {
    const name = h('input', { required: true, maxlength: 60, placeholder: 'bijv. Home Assistant' });
    const err = h('div', { class: 'error' });
    const box = h('div');
    const form = h('form', { class: 'dlg', onsubmit: async (e) => {
      e.preventDefault();
      try {
        const r = await api('POST', '/api/tokens', { name: name.value });
        const out = h('input', { value: r.token, readonly: true, onfocus: (ev) => ev.target.select() });
        box.replaceChildren(h('p', { class: 'meta' }, 'Kopieer het token nu: het wordt hierna nooit meer getoond.'),
          h('div', { class: 'inline' }, out, h('button', { class: 'btn', type: 'button', onclick: async () => { try { await navigator.clipboard.writeText(r.token); toast('Gekopieerd'); } catch { out.select(); } } }, 'Kopieer')),
          h('div', { class: 'dlg-actions' }, h('button', { class: 'btn primary', type: 'button', onclick: () => close(true) }, 'Klaar')));
        form.querySelectorAll('.pre').forEach((el) => el.remove());
      } catch (ex) { err.textContent = ex.message; }
    } },
    h('h2', {}, 'Nieuw API-token'), h('div', { class: 'field pre' }, h('label', {}, 'Waarvoor?'), name), h('div', { class: 'pre' }, err), box,
    h('div', { class: 'dlg-actions pre' }, h('button', { class: 'btn', type: 'button', onclick: () => close() }, 'Annuleren'), h('button', { class: 'btn primary', type: 'submit' }, 'Aanmaken')));
    return form;
  });
}
// Thumbnails maken voor foto's die er nog geen hebben (na een import); draait in de browser.
async function makeMissingThumbs(onProgress) {
  const { ids } = await api('GET', '/api/images-without-thumb');
  let done = 0;
  for (const id of ids) {
    try { await makeThumb(id); } catch { /* volgende */ }
    onProgress(++done, ids.length);
  }
  return ids.length;
}
function fmsDialog() {
  return openDialog((close) => {
    const file = h('input', { type: 'file', accept: '.bckp,.zip,application/zip,application/octet-stream' });
    const attach = h('input', { type: 'checkbox' });
    const out = h('div');
    const err = h('div', { class: 'error' });
    const status = h('p', { class: 'meta', style: 'margin:0' });
    const btn = h('button', { class: 'btn primary', type: 'button' }, 'Uploaden en controleren');
    let busy = false;
    btn.onclick = async () => {
      if (busy) return;
      err.textContent = '';
      const f = file.files[0];
      if (!f) { err.textContent = 'Kies eerst het .bckp-bestand'; return; }
      busy = true; btn.disabled = true;
      status.textContent = `Uploaden (${(f.size / 1048576).toFixed(0)} MB)… dit kan even duren.`;
      try {
        const r = await api('POST', '/api/import/findmystuff', f, { 'Content-Type': 'application/zip' });
        const s = r.summary;
        status.textContent = '';
        out.replaceChildren(
          h('p', { style: 'margin:0' }, `Gevonden: ${s.containers} containers, ${s.items} items, ${s.tags} tags, ${s.images_found} van ${s.images} foto's, ${s.barcodes} barcodes.`),
          h('p', { class: 'meta', style: 'margin:4px 0 0' }, `Bijv. ${r.sample.join(', ')}…`),
          h('p', { class: 'meta', style: 'margin:4px 0 0' }, 'Alles wordt toegevoegd naast wat er al staat; tags met dezelfde naam worden hergebruikt.'),
          r.already_imported && !attach.checked && h('div', { class: 'banner' }, `Deze back-up is al geïmporteerd op ${fmtDate(r.already_imported)}. Nog een keer importeren maakt alles dubbel. Vink hierboven "alleen aanvullen" aan, of wis eerst alles onder Meer.`),
          h('div', { class: 'dlg-actions' },
            h('button', { class: 'btn', type: 'button', onclick: () => close() }, 'Annuleren'),
            h('button', { class: 'btn primary', type: 'button', onclick: async (e) => {
              e.currentTarget.disabled = true;
              status.textContent = 'Importeren…';
              try {
                const { stats } = await api('POST', `/api/import/findmystuff/${r.token}`, { attach_only: attach.checked });
                await loadTags();
                status.textContent = 'Thumbnails maken…';
                await makeMissingThumbs((n, t) => { status.textContent = `Thumbnails maken… ${n}/${t}`; });
                toast(attach.checked ? `Aangevuld: ${stats.imported_images} foto's bij ${stats.matched_things} gevonden spullen` : `Geïmporteerd: ${stats.created_things} spullen, ${stats.imported_images} foto's`);
                close(true);
              } catch (ex) { err.textContent = ex.message; status.textContent = ''; }
            } }, 'Importeren')));
        btn.remove();
      } catch (ex) { err.textContent = ex.message; status.textContent = ''; btn.disabled = false; busy = false; }
    };
    return h('div', { class: 'dlg' }, h('h2', {}, 'Find my stuff importeren'),
      h('p', { class: 'meta', style: 'margin:0' }, 'Kies de back-up uit Find my stuff (.bckp, te vinden in Google Drive onder com.miquelcms.homeorganizer.backups). Containers, items, tags, barcodes, prijzen en foto\'s komen mee.'),
      file, h('label', { class: 'check' }, attach, 'Al eerder geïmporteerd: alleen ontbrekende foto\'s en tags aanvullen'), status, err, out,
      h('div', { class: 'dlg-actions' }, h('button', { class: 'btn', type: 'button', onclick: () => close() }, 'Sluiten'), btn));
  });
}
function wipeDialog() {
  return openDialog((close) => {
    const conf = h('input', { placeholder: 'WISSEN', autocapitalize: 'characters', 'aria-label': 'Bevestiging' });
    const tags = h('input', { type: 'checkbox' });
    const err = h('div', { class: 'error' });
    return h('form', { class: 'dlg', onsubmit: async (e) => {
      e.preventDefault();
      try {
        const r = await api('POST', '/api/wipe', { confirm: conf.value.trim().toUpperCase(), tags: tags.checked });
        toast(`${r.deleted_things} spullen gewist (back-up: ${r.backup})`);
        if (tags.checked) await loadTags();
        close(true);
      } catch (ex) { err.textContent = ex.message; }
    } },
    h('h2', {}, 'Alle spullen wissen?'),
    h('p', { style: 'margin:0;color:var(--muted)' }, 'Alle containers, items en foto\'s worden verwijderd. Vooraf wordt een back-up van de database gemaakt (foto\'s zitten daar niet in). Typ WISSEN om te bevestigen.'),
    h('div', { class: 'field' }, conf), h('label', { class: 'check' }, tags, 'Ook alle tags wissen'), err,
    h('div', { class: 'dlg-actions' }, h('button', { class: 'btn', type: 'button', onclick: () => close() }, 'Annuleren'), h('button', { class: 'btn primary danger', type: 'submit', style: 'background:var(--danger);border-color:var(--danger);color:#fff' }, 'Wissen')));
  });
}
function importDialog() {
  return openDialog((close) => {
    const file = h('input', { type: 'file', accept: '.csv,text/csv,text/plain' });
    const dups = h('input', { type: 'checkbox', checked: true });
    const out = h('div');
    const err = h('div', { class: 'error' });
    let text = null;
    const go = async (dry) => {
      err.textContent = '';
      if (!text) { if (!file.files[0]) { err.textContent = 'Kies eerst een bestand'; return; } text = await file.files[0].text(); }
      try {
        const r = await api('POST', `/api/import.csv?dry=${dry ? 1 : 0}&skip_duplicates=${dups.checked ? 1 : 0}`, new Blob([text], { type: 'text/csv' }), { 'Content-Type': 'text/csv' });
        const sum = `${r.created_items} items en ${r.created_containers} containers${r.created_tags ? `, ${r.created_tags} nieuwe tags` : ''}${r.skipped ? `; ${r.skipped} overgeslagen (bestaan al)` : ''}.`;
        if (dry) {
          out.replaceChildren(h('p', { class: 'meta' }, `${r.rows} regels gelezen (kolommen: ${r.columns.join(', ')}). Dit wordt aangemaakt: ${sum}`),
            r.errors.length ? h('div', { class: 'error' }, r.errors.slice(0, 5).join(' · ')) : null,
            h('div', { class: 'dlg-actions' }, h('button', { class: 'btn', type: 'button', onclick: () => close() }, 'Annuleren'), h('button', { class: 'btn primary', type: 'button', onclick: () => go(false) }, 'Importeren')));
        } else { toast(`Geïmporteerd: ${sum}`); close(true); }
      } catch (ex) { err.textContent = ex.message; }
    };
    file.addEventListener('change', () => { text = null; out.replaceChildren(); });
    return h('div', { class: 'dlg' }, h('h2', {}, 'CSV importeren'),
      h('p', { class: 'meta', style: 'margin:0' }, 'Kolommen die herkend worden: naam, locatie (bijv. "Huis > Zolder > Doos"), type, aantal, minimum, barcode, prijs, houdbaar_tot, tags (gescheiden door |), omschrijving, notities. Een export uit deze app kan er zo weer in.'),
      file, h('label', { class: 'check' }, dups, 'Items die al op dezelfde plek staan overslaan'), err, out,
      h('div', { class: 'dlg-actions' }, h('button', { class: 'btn', type: 'button', onclick: () => close() }, 'Sluiten'), h('button', { class: 'btn primary', type: 'button', onclick: () => go(true) }, 'Controleren')));
  });
}
// ============ themakleur ============
// Een tik kleurt de app meteen; lukt het bewaren niet, dan komt de vorige kleur terug.
function themePicker() {
  const { list, set } = window.appTheme;
  const btns = list.map((t) => h('button', { type: 'button', onclick: () => choose(t.id) }, h('span', { class: 'dot', style: `background:${t.color}` }), t.label));
  const show = (id) => { set(id); list.forEach((t, i) => btns[i].setAttribute('aria-pressed', String(t.id === id))); };
  const choose = async (id) => {
    const before = S.me.theme;
    if (id === before) return;
    S.me.theme = id; show(id);
    try {
      await api('PUT', '/api/me/theme', { theme: id });
      apiSaved('/api/me').catch(() => {}); // ook de bewaarde versie op het toestel bijwerken
    } catch (ex) {
      if (S.me && S.me.theme === id) { S.me.theme = before; show(before); }
      toast(ex.message, true);
    }
  };
  show(S.me.theme);
  return h('div', { class: 'theme-pick', role: 'group', 'aria-label': 'Themakleur' }, btns);
}

// ============ avatars ============
// Rondje met de eerste letter (vaste kleur per gebruiker), of de eigen foto als die er is.
function avatar(u, size = 40) {
  const style = `width:${size}px;height:${size}px;font-size:${Math.round(size * 0.45)}px`;
  if (u && u.avatar_at) return h('img', { class: 'avatar', style, alt: '', src: `/api/avatars/${u.user_id || u.id}?v=${encodeURIComponent(u.avatar_at)}` });
  const name = (u && (u.display_name || u.user || u.username)) || '?';
  let hash = 0;
  for (const ch of String((u && u.username) || name).toLowerCase()) hash = (hash * 31 + ch.codePointAt(0)) >>> 0;
  return h('span', { class: 'avatar', 'aria-hidden': 'true', style: `${style};background:hsl(${hash % 360} 50% 42%)` }, ([...name.trim()][0] || '?').toUpperCase());
}
// Midden uit de foto een vierkant van 256 px snijden.
async function squareAvatar(file) {
  const bmp = await createImageBitmap(file).catch(() => null);
  if (!bmp) throw new Error('Kan deze afbeelding niet lezen');
  const side = Math.min(bmp.width, bmp.height), out = Math.min(256, side);
  const c = document.createElement('canvas');
  c.width = c.height = out;
  c.getContext('2d').drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, out, out);
  bmp.close?.();
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Verkleinen mislukt'))), 'image/jpeg', 0.85));
}
async function setAvatar(file, redraw) {
  try {
    const blob = file ? await squareAvatar(file) : null;
    const r = blob
      ? await fetch('/api/me/avatar', { method: 'PUT', headers: { 'content-type': 'image/jpeg', 'x-requested-with': 'mijn-spullen' }, body: blob }).then(async (x) => { const j = await x.json(); if (!x.ok) throw new Error(j.error || 'Opslaan mislukt'); return j; })
      : await api('DELETE', '/api/me/avatar');
    S.me.avatar_at = r.avatar_at;
    toast(blob ? 'Profielfoto opgeslagen' : 'Profielfoto weggehaald');
    redraw();
  } catch (ex) { toast(ex.message, true); }
}

function pwDialog() {
  return openDialog((close) => {
    const cur = h('input', { type: 'password', autocomplete: 'current-password', required: true });
    const nw = h('input', { type: 'password', autocomplete: 'new-password', required: true, minlength: 8 });
    const err = h('div', { class: 'error' });
    return h('form', { class: 'dlg', onsubmit: async (e) => { e.preventDefault(); try { await api('POST', '/api/me/password', { current: cur.value, password: nw.value }); toast('Wachtwoord gewijzigd'); close(true); } catch (ex) { err.textContent = ex.message; } } },
      h('h2', {}, 'Wachtwoord wijzigen'), h('div', { class: 'field' }, h('label', {}, 'Huidig wachtwoord'), cur), h('div', { class: 'field' }, h('label', {}, 'Nieuw wachtwoord (min. 8 tekens)'), nw), err,
      h('div', { class: 'dlg-actions' }, h('button', { class: 'btn', type: 'button', onclick: () => close() }, 'Annuleren'), h('button', { class: 'btn primary', type: 'submit' }, 'Opslaan')));
  });
}
function userDialog(u) {
  return openDialog((close) => {
    const un = h('input', { value: u ? u.username : '', required: true, disabled: !!u, autocapitalize: 'none' });
    const dn = h('input', { value: u ? u.display_name : '' });
    const pw = h('input', { type: 'password', autocomplete: 'new-password', minlength: 8, required: !u, placeholder: u ? 'leeg laten = niet wijzigen' : '' });
    const role = h('select', {}, h('option', { value: 'member', selected: !u || u.role === 'member' }, 'Lid'), h('option', { value: 'admin', selected: u && u.role === 'admin' }, 'Beheerder'));
    const err = h('div', { class: 'error' });
    const patch = async (body) => { try { await api('PATCH', `/api/users/${u.id}`, body); close(true); } catch (ex) { err.textContent = ex.message; } };
    return h('form', { class: 'dlg', onsubmit: async (e) => {
      e.preventDefault();
      try {
        if (!u) { await api('POST', '/api/users', { username: un.value, display_name: dn.value, password: pw.value }); toast('Gebruiker aangemaakt'); close(true); }
        else { const b = { display_name: dn.value, role: role.value }; if (pw.value) b.password = pw.value; await patch(b); }
      } catch (ex) { err.textContent = ex.message; }
    } },
    h('h2', {}, u ? `Beheer ${u.display_name}` : 'Gebruiker toevoegen'),
    h('div', { class: 'field' }, h('label', {}, 'Gebruikersnaam'), un), h('div', { class: 'field' }, h('label', {}, 'Naam'), dn),
    h('div', { class: 'field' }, h('label', {}, 'Wachtwoord'), pw), u && h('div', { class: 'field' }, h('label', {}, 'Rol'), role), err,
    h('div', { class: 'dlg-actions' },
      u && h('button', { class: 'btn danger', type: 'button', onclick: () => patch({ disabled: !u.disabled }) }, u.disabled ? 'Deblokkeren' : 'Blokkeren'),
      h('button', { class: 'btn', type: 'button', onclick: () => close() }, 'Annuleren'), h('button', { class: 'btn primary', type: 'submit' }, 'Opslaan')));
  });
}

// service worker (alleen app-shell; API blijft altijd online)
if ('serviceWorker' in navigator) {
  // De app start uit het geheugen van het toestel; een nieuwe versie wordt daarna op de achtergrond opgehaald.
  const wasControlled = !!navigator.serviceWorker.controller;
  let touched = false;
  for (const ev of ['pointerdown', 'keydown']) window.addEventListener(ev, () => { touched = true; }, { once: true, capture: true });
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!wasControlled) return; // eerste installatie
    if (!touched) location.reload();
    else toast('Er is een nieuwe versie van de app', false, { label: 'Verversen', fn: () => location.reload() });
  });
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}
boot();
