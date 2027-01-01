'use strict';
// Vragen vanuit Home Assistant (Assist, spraak): de app luistert via de WebSocket-API van HA naar het event
// mijn_spullen_vraag {id, vraag} en stuurt mijn_spullen_antwoord {id, antwoord, gevonden} terug. Zo is het token dat
// de fotoherkenning al gebruikt genoeg, en hoeft er in HA geen adres of token van de app te staan.
const ASK = 'mijn_spullen_vraag', REPLY = 'mijn_spullen_antwoord';

// conn() → { url, token }; answer(vraag) → { answer, found }
function createAssist({ conn, answer, log = console, retry = [5000, 15000, 60000], pingMs = 30000, replyDelay = 150 }) {
  let ws = null, timer = null, ping = null, fails = 0, status = 'uit', running = false;

  function stopSocket() {
    clearTimeout(timer); clearInterval(ping); timer = ping = null;
    const old = ws; ws = null;
    if (old) { try { old.close(); } catch { /* al dicht */ } }
  }
  function connect() {
    stopSocket();
    if (!running) return;
    const { url, token } = conn();
    if (!url || !token) { status = 'uit'; return; }
    status = 'verbinden';
    let sock, seq = 0, subId = 0, alive = true, refused = false;
    const send = (o) => { const id = ++seq; sock.send(JSON.stringify({ id, ...o })); return id; };
    const lost = (why) => {
      if (ws !== sock) return; // bewust vervangen of gestopt
      stopSocket();
      if (refused) return; // verkeerd token of te weinig rechten: pas opnieuw na een nieuw token
      if (status === 'verbonden') log.warn(`Home Assistant-vragen: verbinding weg (${why}), opnieuw verbinden`);
      status = 'geen verbinding';
      timer = setTimeout(connect, retry[Math.min(fails++, retry.length - 1)]);
      timer.unref?.();
    };
    const refuse = (why) => { refused = true; status = why; log.warn(`Home Assistant-vragen: ${why}`); stopSocket(); };
    try { sock = new WebSocket(`${url.replace(/^http/, 'ws')}/api/websocket`); } catch (e) { status = 'geen verbinding'; log.warn(`Home Assistant-vragen: ${e.message}`); return; }
    ws = sock;
    sock.onmessage = (ev) => {
      if (ws !== sock) return;
      alive = true;
      let m; try { m = JSON.parse(ev.data); } catch { return; }
      if (m.type === 'auth_required') sock.send(JSON.stringify({ type: 'auth', access_token: token }));
      else if (m.type === 'auth_invalid') refuse('token geweigerd');
      else if (m.type === 'auth_ok') subId = send({ type: 'subscribe_events', event_type: ASK });
      else if (m.type === 'result' && m.id === subId) {
        if (!m.success) return refuse('het token is niet van een beheerder');
        status = 'verbonden'; fails = 0;
        log.log('Home Assistant-vragen: verbonden');
      } else if (m.type === 'result' && !m.success) log.warn(`Home Assistant-vragen: antwoord niet aangenomen (${m.error && m.error.message})`);
      else if (m.type === 'event' && m.id === subId) {
        const d = (m.event && m.event.data) || {};
        if (d.id == null) return;
        let r;
        try { r = answer(String(d.vraag || '').slice(0, 200)); } catch (e) { log.error('Home Assistant-vragen:', e); r = { answer: 'Er ging iets mis in Mijn Spullen.', found: false }; }
        // Het HA-script begint pas ná het versturen van de vraag te wachten: even tijd geven, anders mist het het antwoord.
        setTimeout(() => { if (ws === sock && sock.readyState === 1) send({ type: 'fire_event', event_type: REPLY, event_data: { id: d.id, antwoord: r.answer, gevonden: r.found } }); }, replyDelay);
      }
    };
    sock.onclose = () => lost('gesloten');
    sock.onerror = () => lost('fout');
    // Een stilgevallen verbinding (HA herstart, netwerk weg) merk je alleen door te pingen. Vangt ook een hangende start op.
    ping = setInterval(() => {
      if (!alive) return lost('geen antwoord');
      alive = false;
      if (status === 'verbonden') send({ type: 'ping' });
    }, pingMs);
    ping.unref?.();
  }
  return {
    start() { running = true; fails = 0; connect(); },
    stop() { running = false; stopSocket(); status = 'uit'; },
    restart() { if (running) { fails = 0; connect(); } },
    status: () => status,
  };
}
module.exports = { createAssist };
