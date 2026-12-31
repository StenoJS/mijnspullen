// Themakleur per gebruiker. Dit bestand laadt vóór de rest, zodat de app meteen in de goede kleur opent.
// De kleuren zelf staan in style.css onder dezelfde naam; de server bewaart de keuze (server/index.js, THEMES).
(() => {
  const KEY = 'mijn-spullen-thema';
  const list = [ // naam, tekst in de app, kleur van het bolletje en van de statusbalk
    ['groen', 'Groen', '#0f766e'], ['geel', 'Geel', '#facc15'], ['oranje', 'Oranje', '#f97316'], ['roze', 'Roze', '#db2777'],
    ['paars', 'Paars', '#7c3aed'], ['blauw', 'Blauw', '#2563eb'], ['grijs', 'Grijs', '#475569'],
  ].map(([id, label, color]) => ({ id, label, color }));
  const show = (id) => {
    const t = list.find((x) => x.id === id) || list[0];
    document.documentElement.dataset.color = t.id;
    document.querySelector('meta[name="theme-color"]').content = t.color;
    return t.id;
  };
  const set = (id) => { const now = show(id); try { localStorage.setItem(KEY, now); } catch { /* privévenster */ } };
  let saved = null;
  try { saved = localStorage.getItem(KEY); } catch { /* privévenster */ }
  show(saved);
  window.appTheme = { list, set };
})();
