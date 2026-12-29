'use strict';

const TIPI = {
  r: { nome: 'Rifugio', plurale: 'Rifugi', colore: '#b3261e' },
  m: { nome: 'Malga o baita con servizi', plurale: 'Malghe e baite', colore: '#a65a00' },
  b: { nome: 'Bivacco o ricovero', plurale: 'Bivacchi', colore: '#1c5d99' },
  x: { nome: 'Malga, servizi non noti', plurale: 'Malghe senza info', colore: '#6b6f6d' },
};
const PAGINA = 60;
const CHIAVE = 'montagna.v1';
const $ = id => document.getElementById(id);
const largo = matchMedia('(min-width: 800px)');

let posti = [], perId = new Map(), trovati = [], mostrati = PAGINA;
let vista = 'mappa', aperto = null, io = null, timerAvviso;
const tipiAttivi = new Set(['r', 'm', 'b']);
const salvati = leggiSalvati();

/* ---------- Saved places (this device only) ---------- */
function leggiSalvati() {
  try {
    const s = JSON.parse(localStorage.getItem(CHIAVE)) || {};
    return { preferiti: s.preferiti || {}, fatti: s.fatti || {} };
  } catch { return { preferiti: {}, fatti: {} }; }
}
function commuta(gruppo, id) {
  const prima = salvati[gruppo][id];
  if (prima) delete salvati[gruppo][id];
  else salvati[gruppo][id] = new Date().toISOString().slice(0, 10);
  try { localStorage.setItem(CHIAVE, JSON.stringify(salvati)); }
  catch {
    if (prima) salvati[gruppo][id] = prima; else delete salvati[gruppo][id];
    avvisa('Non riesco a salvare: la memoria del browser è piena o bloccata.');
  }
}

/* ---------- Helpers ---------- */
const semplice = s => (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const nomeDi = p => p.n || TIPI[p.t].nome + ' senza nome';
const quotaDi = p => p.q ? (p.qs ? 'circa ' : '') + p.q.toLocaleString('it-IT') + ' m' : 'quota non nota';
function km(a, b) {
  const g = Math.PI / 180, x = (b.lon - a.lon) * g * Math.cos((a.lat + b.lat) / 2 * g), y = (b.lat - a.lat) * g;
  return Math.hypot(x, y) * 6371;
}
function avvisa(testo) {
  clearTimeout(timerAvviso);
  $('avviso').textContent = testo;
  $('avviso').hidden = false;
  timerAvviso = setTimeout(() => { $('avviso').hidden = true; }, 6000);
}
// OSM text is written by anyone: always goes in as text, never as HTML.
function el(tag, attr = {}, ...figli) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attr)) k === 'onclick' ? n.addEventListener('click', v) : n.setAttribute(k, v);
  n.append(...figli.filter(f => f != null));
  return n;
}
function link(url, testo) {
  return el('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, testo);
}
function sito(grezzo) {
  const s = grezzo.split(';')[0].trim();
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(s) ? s : 'https://' + s);
    return /^https?:$/.test(u.protocol) ? u : null;
  } catch { return null; }
}
const PAROLE = {
  Mo: 'lun', Tu: 'mar', We: 'mer', Th: 'gio', Fr: 'ven', Sa: 'sab', Su: 'dom', PH: 'festivi',
  Jan: 'gen', Feb: 'feb', Mar: 'mar.', Apr: 'apr', May: 'mag', Jun: 'giu', Jul: 'lug', Aug: 'ago',
  Sep: 'set', Oct: 'ott', Nov: 'nov', Dec: 'dic', off: 'chiuso', closed: 'chiuso', open: 'aperto',
};
function orari(h) {
  if (h.trim() === '24/7') return 'Sempre aperto';
  return h.replace(/\b[A-Za-z]+\b/g, w => Object.hasOwn(PAROLE, w) ? PAROLE[w] : w).replace(/;\s*/g, '; ').replace(/"/g, '');
}

/* ---------- Map ---------- */
const mappa = L.map('mappa', { zoomControl: false, preferCanvas: true }).setView([45.9, 10.6], 8);
const topo = L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', {
  maxZoom: 17, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>, SRTM | © <a href="https://opentopomap.org">OpenTopoMap</a> (CC-BY-SA)',
}).addTo(mappa);
const strade = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
  maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
});
L.control.layers({ 'Topografica': topo, 'Stradale': strade }, null, { position: 'topright' }).addTo(mappa);
document.querySelector('.leaflet-control-layers-toggle').title = 'Tipo di mappa';
L.control.scale({ imperial: false, position: 'topleft' }).addTo(mappa);
const tela = L.canvas({ tolerance: 8 });
const strato = L.layerGroup().addTo(mappa);
const segnoIo = L.layerGroup().addTo(mappa);
const cerchio = L.circleMarker([0, 0], { radius: 15, color: '#111', weight: 3, fill: false, interactive: false });
const raggio = () => Math.max(3, Math.min(9, mappa.getZoom() - 5));

function disegnaMappa() {
  strato.clearLayers();
  for (const p of trovati) {
    L.circleMarker([p.lat, p.lon], {
      renderer: tela, radius: raggio(), color: '#fff', weight: 1, fillColor: TIPI[p.t].colore, fillOpacity: .95,
    }).on('click', () => apri(p.id)).addTo(strato);
  }
}
mappa.on('zoomend', () => strato.eachLayer(m => m.setRadius(raggio())));
mappa.on('moveend', () => { if ($('ordine').value === 'centro' && largo.matches) { ordina(); disegnaLista(); } });

/* ---------- Search ---------- */
function filtra() {
  const parole = semplice($('cerca').value).split(/\s+/).filter(Boolean);
  const reg = $('regione').value, qmin = +$('qmin').value || 0, qmax = +$('qmax').value || Infinity;
  const contatto = $('contatto').checked, gruppo = salvati[vista];
  const conQuota = qmin > 0 || qmax < Infinity;
  trovati = posti.filter(p =>
    // Saved lists show every type, so a saved place never seems lost.
    (gruppo ? gruppo[p.id] : tipiAttivi.has(p.t)) &&
    (!reg || p.r === reg) &&
    (!conQuota || (p.q >= qmin && p.q <= qmax)) &&
    (!contatto || p.tel || p.web) &&
    parole.every(w => p.testo.includes(w)));
  $('apri-filtri').classList.toggle('attivi', Boolean(reg || conQuota || contatto));
  mostrati = PAGINA;
  ordina(); disegnaLista(); disegnaMappa();
}
function ordina() {
  const o = $('ordine').value, nome = (a, b) => nomeDi(a).localeCompare(nomeDi(b), 'it');
  if (o === 'centro') {
    const c = mappa.getCenter(), qui = { lat: c.lat, lon: c.lng };
    for (const p of trovati) p.km = km(qui, p);
    trovati.sort((a, b) => a.km - b.km);
  } else if (o === 'nome') trovati.sort(nome);
  else trovati.sort((a, b) => !a.q - !b.q || (o === 'alto' ? b.q - a.q : a.q - b.q) || nome(a, b));
}
function disegnaLista() {
  const n = trovati.length;
  $('conta').textContent = n === 1 ? '1 posto' : n.toLocaleString('it-IT') + ' posti';
  const righe = trovati.slice(0, mostrati).map(p => el('li', {},
    el('button', { onclick: () => apri(p.id, true) },
      el('span', { class: 'punto', style: `--c:${TIPI[p.t].colore}` }),
      el('span', {}, el('span', { class: 'nome' }, nomeDi(p)),
        el('small', {}, [TIPI[p.t].nome, quotaDi(p), p.com || p.r, io && 'a ' + km(io, p).toFixed(1).replace('.', ',') + ' km da te'].filter(Boolean).join(', '))))));
  if (!n && posti.length) {
    const filtri = $('cerca').value || $('apri-filtri').classList.contains('attivi');
    righe.push(el('li', { class: 'vuoto' }, salvati[vista] && !filtri
      ? (vista === 'preferiti' ? 'Nessun preferito. Apri un posto e tocca «Salva nei preferiti».' : 'Nessun posto segnato. Apri un posto e tocca «Segna già fatto».')
      : 'Nessun posto trovato. Prova con un’altra parola o azzera i filtri.'));
  }
  $('lista').replaceChildren(...righe);
  $('altri').hidden = n <= mostrati;
}

/* ---------- Place card ---------- */
function apri(id, sposta) {
  const p = perId.get(id);
  if (!p) return;
  aperto = id;
  disegnaScheda(p);
  $('scheda').hidden = false;
  $('scheda').scrollTop = 0;
  $('scheda').focus({ preventScroll: true });
  cerchio.setLatLng([p.lat, p.lon]).addTo(mappa);
  if (sposta && (largo.matches || vista === 'mappa')) mappa.setView([p.lat, p.lon], Math.max(mappa.getZoom(), 13));
  if (!largo.matches && vista === 'mappa') {
    // Keep the tapped place visible above the card.
    const libero = mappa.getSize().y - $('scheda').offsetHeight;
    mappa.panBy([0, mappa.latLngToContainerPoint([p.lat, p.lon]).y - libero / 2]);
  }
}
function chiudi() { aperto = null; $('scheda').hidden = true; cerchio.remove(); }

function disegnaScheda(p) {
  const s = $('scheda'), pos = p.lat + ',' + p.lon;
  s.style.setProperty('--c', TIPI[p.t].colore);
  const segna = (gruppo, si, no) => el('button', {
    'aria-pressed': String(Boolean(salvati[gruppo][p.id])),
    onclick: () => {
      commuta(gruppo, p.id);
      disegnaScheda(p);
      s.querySelector(`[data-g=${gruppo}]`).focus();
      if (salvati[vista]) filtra();
    }, 'data-g': gruppo,
  }, salvati[gruppo][p.id] ? si : no);

  const righe = [];
  const riga = (t, ...v) => righe.push(el('dt', {}, t), el('dd', {}, ...v));
  if (p.h) riga('Apertura', orari(p.h), el('p', { class: 'tenue' }, (p.hd ? `Scheda OSM verificata il ${p.hd}. ` : 'Data di verifica non nota. ') + 'Conferma prima di partire.'));
  else riga('Apertura', p.t === 'b' ? 'Non indicata. Di solito non custodito: verifica accesso e chiavi.' : 'Non nota. Chiedi al gestore.');
  if (p.tel) riga('Telefono', ...p.tel.split(/[;,]/).map(t => t.trim()).filter(Boolean)
    .flatMap((t, i) => [i ? el('br') : null, el('a', { href: 'tel:' + t.replace(/[^\d+]/g, '') }, t)]));
  const u = p.web && sito(p.web);
  if (u) riga('Sito', link(u.href, u.hostname.replace(/^www\./, '')));
  if (p.mail) riga('Email', el('a', { href: 'mailto:' + encodeURIComponent(p.mail.split(';')[0].trim()).replace('%40', '@') }, p.mail));
  if (p.op) riga('Gestione', p.op);
  if (p.posti) riga('Posti', p.posti);
  if (p.inv && p.inv !== 'no') riga('Locale invernale', p.inv === 'yes' ? 'Sì' : p.inv);
  if (p.acc === 'private' || p.acc === 'no') riga('Accesso', 'Privato o non consentito');
  if (p.desc) riga('Note OSM', p.desc);

  s.replaceChildren(
    el('button', { class: 'chiudi', 'aria-label': 'Chiudi scheda', onclick: chiudi }, '×'),
    el('p', { class: 'tipo' }, TIPI[p.t].nome),
    el('h1', {}, nomeDi(p)),
    p.alt ? el('p', { class: 'tenue' }, p.alt) : '',
    el('p', {}, [quotaDi(p), p.com, p.r].filter(Boolean).join(', ')),
    el('div', { class: 'azioni' },
      segna('preferiti', '★ Preferito', '☆ Salva nei preferiti'),
      segna('fatti', '✓ Già fatto', 'Segna già fatto'),
      link(`https://www.komoot.com/plan/@${pos},14z`, 'Zona su Komoot'),
      link('https://www.google.com/maps/dir/?api=1&destination=' + pos, 'Indicazioni in auto'),
      link('https://www.google.com/search?q=' + encodeURIComponent([nomeDi(p), p.com || p.r, 'orari apertura'].join(' ')), 'Cerca orari sul web'),
      el('button', { onclick: () => { vai('mappa'); if (!largo.matches) chiudi(); cerchio.addTo(mappa); mappa.setView([p.lat, p.lon], 14); } }, 'Vedi sulla mappa')),
    el('dl', {}, ...righe),
    link(`https://www.openstreetmap.org/${{ n: 'node', w: 'way', r: 'relation' }[p.id[0]]}/${p.id.slice(1)}`, 'Vedi o correggi su OpenStreetMap'));
}

/* ---------- Views and events ---------- */
function vai(v) {
  const cambiaGruppo = salvati[v] !== salvati[vista];
  vista = v;
  document.body.dataset.vista = v;
  for (const b of document.querySelectorAll('nav button')) b.setAttribute('aria-current', String(b.dataset.vai === v));
  if (cambiaGruppo) filtra(); else { ordina(); disegnaLista(); }
  if (v === 'mappa') mappa.invalidateSize();
}
for (const b of document.querySelectorAll('nav button')) b.addEventListener('click', () => { chiudi(); vai(b.dataset.vai); });

for (const [k, t] of Object.entries(TIPI)) {
  const b = el('button', { 'aria-pressed': String(tipiAttivi.has(k)), 'data-t': k },
    el('span', { class: 'punto', style: `--c:${t.colore}` }), t.plurale);
  b.addEventListener('click', () => {
    tipiAttivi.has(k) ? tipiAttivi.delete(k) : tipiAttivi.add(k);
    b.setAttribute('aria-pressed', String(tipiAttivi.has(k)));
    filtra();
  });
  $('tipi').append(b);
}
let attesa;
for (const id of ['cerca', 'qmin', 'qmax']) $(id).addEventListener('input', () => { clearTimeout(attesa); attesa = setTimeout(filtra, 200); });
$('cerca').addEventListener('keydown', e => {
  if (e.key !== 'Enter') return;
  clearTimeout(attesa); filtra(); e.target.blur();
  if (vista === 'mappa' && !largo.matches) vai('elenco');
});
$('contatto').addEventListener('change', filtra);
$('ordine').addEventListener('change', () => { ordina(); disegnaLista(); });
$('regione').addEventListener('change', () => {
  const r = $('regione').value, zona = posti.filter(p => !r || p.r === r);
  if (zona.length) mappa.fitBounds(zona.map(p => [p.lat, p.lon]));
  filtra();
});
$('azzera').addEventListener('click', () => {
  for (const id of ['cerca', 'regione', 'qmin', 'qmax']) $(id).value = '';
  $('contatto').checked = false;
  filtra();
});
$('apri-filtri').addEventListener('click', () => {
  const chiuso = $('filtri').hidden = !$('filtri').hidden;
  $('apri-filtri').setAttribute('aria-expanded', String(!chiuso));
  mappa.invalidateSize();
});
$('altri').addEventListener('click', () => { mostrati += PAGINA; disegnaLista(); });
$('posizione').addEventListener('click', () => {
  if (!navigator.geolocation) return avvisa('Questo browser non fornisce la posizione.');
  navigator.geolocation.getCurrentPosition(({ coords: c }) => {
    io = { lat: c.latitude, lon: c.longitude };
    segnoIo.clearLayers();
    L.circleMarker([io.lat, io.lon], { radius: 8, color: '#fff', weight: 3, fillColor: '#0a66ff', fillOpacity: 1 }).addTo(segnoIo);
    mappa.setView([io.lat, io.lon], 12);
    ordina(); disegnaLista();
  }, () => avvisa('Posizione non disponibile. Controlla il permesso di localizzazione.'), { enableHighAccuracy: true, timeout: 15000 });
});
addEventListener('keydown', e => { if (e.key === 'Escape' && aperto) chiudi(); });
largo.addEventListener('change', () => mappa.invalidateSize());

/* ---------- Start ---------- */
vai('mappa');
fetch('dati/posti.json').then(r => { if (!r.ok) throw new Error(r.status); return r.json(); }).then(d => {
  posti = d.posti;
  for (const p of posti) {
    p.testo = semplice([p.n, p.alt, p.com].join(' '));
    perId.set(p.id, p);
  }
  for (const r of [...new Set(posti.map(p => p.r))].sort()) $('regione').append(el('option', { value: r }, r));
  mappa.attributionControl.addAttribution('Posti: OSM al ' + new Date(d.aggiornato).toLocaleDateString('it-IT'));
  filtra();
}).catch(e => {
  console.error(e);
  $('conta').textContent = 'Posti non caricati';
  avvisa('Non riesco a caricare i posti. Controlla la connessione e riapri l’app.');
});
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(e => console.warn('Offline non disponibile:', e));
