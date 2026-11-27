// Del Sur Propiedades (El Taller Ep. 11): the structure of their own site (delsurpropiedades.cl), for the phone.
// Their menu (Comprar ▾ · Arrendar ▾ · Soy propietario · Nosotras · Club Del Sur), their home in their order (portada,
// "¿Vendes o arriendas?", destacados, Mapa Del Sur, ¿Por qué elegirnos?, ¡Atrévete!), their pages. What changes: what
// was a dropdown is something you see (photo tiles, a map of the zones, a price histogram), and the code is always
// top right: empty everywhere, the listing's code inside a listing. /3257 opens listing 3257.
// Data: /data/propiedades.json (src/worker.js: the last good read of their site), /data/destacados.json (their "Nuestros destacados").

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const BASE = '/';
const UF = 41300; // only to compare prices written in $ with the ones in UF (their site says the $ is referencial)
const POR_PAGINA = 20;
const TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';

const TIPOS = [
  ['casas', 'Casas'], ['departamentos', 'Departamentos'], ['parcelas', 'Parcelas'], ['terrenos', 'Terrenos Urbanos'],
  ['campos', 'Campos'], ['oficinas', 'Oficinas'], ['comerciales', 'Propiedades Comerciales'], ['industrial', 'Industrial'],
];
const tipoDe = (slug) => TIPOS.find(([s]) => s === slug)?.[1];
const slugDe = (tipo) => TIPOS.find(([, t]) => t === tipo)?.[0];
const CORTO = { 'Terrenos Urbanos': 'Terrenos', 'Propiedades Comerciales': 'Comerciales' };
// Their "Sector" dropdown: Puerto Varas, Llanquihue, Frutillar, Puerto Montt, Otros.
const SECTORES = ['Puerto Varas', 'Frutillar', 'Llanquihue', 'Puerto Montt'];
// Their price dropdown (in millions of pesos), as quick picks under the histogram.
const ATAJOS = {
  venta: [[null, 70e6, 'hasta $70 M'], [null, 170e6, 'hasta $170 M'], [null, 350e6, 'hasta $350 M'], [350e6, null, 'más de $350 M']],
  arriendo: [[null, 600e3, 'hasta $600 mil'], [null, 1e6, 'hasta $1 M'], [null, 2e6, 'hasta $2 M'], [2e6, null, 'más de $2 M']],
};
const EJEMPLOS = {
  venta: ['Casa con vista al lago para una familia', 'Parcela con bosque cerca de Puerto Varas', 'Depto en el centro, hasta UF 6.000'],
  arriendo: ['Casa para arrendar con 3 dormitorios', 'Depto amoblado en el centro', 'Local comercial en Puerto Varas'],
};

let todas = [];
let porId = new Map();
let destacados = [];
let club = [];
let config = { wa: '56990992056', demo: '' };
let mapas = []; // Leaflet maps of the current view (removed when the view changes)

// ——— small helpers ———
const fmt = (n) => Math.round(n).toLocaleString('es-CL');
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const mini = (p) => p?.mini || p?.fotos?.[0] || '/img/logo.jpg';
const enUF = (p) => p.uf ?? (p.clp ? p.clp / UF : null);
const enPesos = (p) => p.clp ?? (p.uf ? p.uf * UF : null);
const precioTxt = (p) => (p.uf ? `UF ${fmt(p.uf)}` : p.clp ? `$ ${fmt(p.clp)}` : 'Consultar');
function corto(v, moneda) {
  if (v == null) return '';
  if (moneda === 'uf') return v >= 10000 ? `UF ${fmt(v / 1000)} mil` : `UF ${fmt(v >= 1000 ? Math.round(v / 100) * 100 : v)}`;
  if (v >= 1e6) return `$ ${(v / 1e6).toLocaleString('es-CL', { maximumFractionDigits: v < 1e7 ? 1 : 0 })} M`;
  return `$ ${fmt(v / 1000)} mil`;
}
const pinTxt = (p) => (p.uf ? (p.uf >= 1000 ? `UF ${(p.uf / 1000).toLocaleString('es-CL', { maximumFractionDigits: 1 })}k` : `UF ${fmt(p.uf)}`) : corto(enPesos(p), 'clp'));

function waLink(texto) {
  const pre = config.demo ? `[Demo ${config.demo}] ` : '';
  return `https://wa.me/${config.wa}?text=${encodeURIComponent(pre + texto)}`;
}

const favs = (() => {
  let ids = [];
  try { ids = JSON.parse(localStorage.getItem('delsur-favoritos') || '[]'); } catch {}
  const guardar = () => { try { localStorage.setItem('delsur-favoritos', JSON.stringify(ids)); } catch {} };
  return {
    tiene: (id) => ids.includes(id),
    todos: () => ids.slice(),
    cambiar(id) { ids = ids.includes(id) ? ids.filter((x) => x !== id) : [id, ...ids]; guardar(); return ids.includes(id); },
  };
})();

const ICONOS = {
  construido: '<path d="M4 20V9l8-5 8 5v11h-6v-6h-4v6z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>',
  terreno: '<path d="M3 17l5-9 4 6 3-4 6 7z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>',
  dormitorios: '<path d="M3 18v-7h18v7M3 14h18M6 11V8h5v3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>',
  banos: '<path d="M4 12h16v2a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5zM7 12V6a2 2 0 0 1 4 0" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>',
  corazon: '<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>',
  compartir: '<path d="M12 3v12M7 8l5-5 5 5M5 13v6h14v-6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
  wa: '<path d="M12 3a9 9 0 0 0-7.8 13.5L3 21l4.6-1.2A9 9 0 1 0 12 3zm4.4 12.4c-.2.5-1.1 1-1.6 1-.4.1-.9.1-1.5-.1-3-1.1-4.9-4.1-5-4.3-.2-.2-1.2-1.6-1.2-3s.8-2.2 1.1-2.5c.3-.3.6-.3.8-.3h.6c.2 0 .4 0 .6.5l.8 2c.1.2.1.4 0 .5l-.4.6-.4.4c-.1.2-.3.3-.1.6.2.3.8 1.3 1.7 2.1 1.2 1 2.1 1.3 2.4 1.5.3.1.5.1.6-.1l.9-1c.2-.3.4-.2.6-.1l1.9.9c.3.1.5.2.5.3.1.2.1.7-.2 1.4z" fill="currentColor"/>',
};
const icono = (n, cls = '') => `<svg class="ico ${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICONOS[n]}</svg>`;

function datos(p, { largo = false } = {}) {
  const d = [
    p.construido && ['construido', `${fmt(p.construido)} m²`, 'Construido'],
    p.terreno && ['terreno', `${fmt(p.terreno)} m²`, 'Terreno'],
    p.dormitorios && ['dormitorios', fmt(p.dormitorios), 'Dormitorios'],
    p.banos && ['banos', fmt(p.banos), 'Baños'],
  ].filter(Boolean);
  return d.map(([i, v, nom]) => `<span>${icono(i)}<b>${v}</b>${largo ? `<small>${nom}</small>` : ''}</span>`).join('');
}

// ——— the code, top right ———
// Empty everywhere; inside a listing it holds that listing's code. Typing shows the listing before opening it.
const cod = $('#cod');
const codPop = $('#codPop');
function codigoActual(id) {
  cod.value = id || '';
  $('#codigo').classList.toggle('lleno', !!id);
  codPop.hidden = true;
}
function previaCodigo() {
  const v = cod.value.replace(/\D/g, '');
  if (!v) { codPop.hidden = true; return; }
  const p = porId.get(v);
  if (p) {
    codPop.innerHTML = `<a href="${BASE}${p.id}" class="cod-prop"><img src="${esc(mini(p))}" alt=""><span><small>Cód. ${p.id} · ${esc(p.comuna)}</small>
      <b>${esc(p.titulo)}</b><i>${precioTxt(p)}</i></span><em>Abrir</em></a>`;
  } else if (v.length >= 4) {
    codPop.innerHTML = `<p>No hay una propiedad publicada con el código <b>${esc(v)}</b>.</p>`;
  } else {
    const n = todas.filter((x) => x.id.startsWith(v)).length;
    codPop.innerHTML = `<p>${n ? `${n} códigos empiezan con ${esc(v)}…` : `Ningún código empieza con ${esc(v)}.`}</p>`;
  }
  codPop.hidden = false;
}
cod.addEventListener('input', () => { if (cod.value.length > 5) cod.value = cod.value.slice(0, 5); previaCodigo(); });
cod.addEventListener('focus', () => { cod.select(); if (cod.value && !$('#codigo').classList.contains('lleno')) previaCodigo(); });
cod.addEventListener('blur', () => setTimeout(() => { codPop.hidden = true; }, 180));
cod.addEventListener('wheel', () => cod.blur(), { passive: true });
$('#codigo').addEventListener('submit', (e) => {
  e.preventDefault();
  const v = cod.value.replace(/\D/g, '');
  if (porId.has(v)) { cod.blur(); ir(`${BASE}${v}`); } else previaCodigo();
});

// ——— the menu: theirs, with photos and counts instead of a dropdown ———
function pintarMenu() {
  const grupo = (op, ruta) => {
    const ps = todas.filter((p) => p.operacion === op);
    return TIPOS.map(([slug, tipo]) => {
      const de = ps.filter((p) => p.tipo === tipo);
      if (!de.length) return '';
      return `<a href="${BASE}${ruta}/${slug}"><img src="${esc(mini(de.find((p) => p.mini) || de[0]))}" alt="" loading="lazy"><span>${esc(tipo)}</span><small>${de.length}</small></a>`;
    }).join('');
  };
  const nv = todas.filter((p) => p.operacion === 'venta').length;
  const na = todas.length - nv;
  $('#menuIn').innerHTML = `
    <details open><summary>Comprar <small>${nv}</small></summary><div class="menu-tipos">${grupo('venta', 'comprar')}</div>
      <a class="menu-todas" href="${BASE}comprar">Ver las ${nv} en venta →</a></details>
    <details><summary>Arrendar <small>${na}</small></summary><div class="menu-tipos">${grupo('arriendo', 'arrendar')}</div>
      <a class="menu-todas" href="${BASE}arrendar">Ver las ${na} en arriendo →</a></details>
    <a class="menu-link" href="${BASE}propietario">Soy propietario</a>
    <a class="menu-link" href="${BASE}nosotras">Nosotras</a>
    <a class="menu-link" href="${BASE}club">Club Del Sur</a>
    <a class="menu-link" href="${BASE}preguntas">Preguntas frecuentes</a>
    <a class="menu-link" href="${BASE}favoritos">Favoritos <small id="nFav"></small></a>
    <a class="wa grande" href="${waLink('Hola, vengo de su página. ')}" target="_blank" rel="noopener">${icono('wa')} Escríbenos por WhatsApp</a>
    <p class="menu-pie">San José 308, of. 6 · Puerto Varas<br><a href="tel:+56990992056">+56 9 9099 2056</a> · <a href="mailto:info@delsurpropiedades.com">info@delsurpropiedades.com</a></p>`;
}
function menu(abierto) {
  $('#menu').hidden = !abierto;
  $('#menuBtn').setAttribute('aria-expanded', String(abierto));
  document.body.classList.toggle('quieto', abierto);
  if (abierto) { const n = favs.todos().length; $('#nFav').textContent = n || ''; }
}
$('#menuBtn').addEventListener('click', () => menu($('#menu').hidden));
$('#menu').addEventListener('click', (e) => { if (e.target.id === 'menu') menu(false); });

// ——— one card ———
function carta(p, { porque } = {}) {
  const fotos = [mini(p), ...(p.fotos || []).slice(1, 5)];
  const fav = favs.tiene(p.id);
  return `<article class="carta">
    <div class="carta-fotos">
      <div class="tira">${fotos.map((f, i) => `<a href="${BASE}${p.id}" tabindex="${i ? -1 : 0}"><img src="${esc(f)}" alt="" loading="lazy"></a>`).join('')}</div>
      <span class="cod-chip">Cód. ${p.id}</span>
      <button class="fav ${fav ? 'on' : ''}" data-fav="${p.id}" aria-label="${fav ? 'Quitar de favoritos' : 'Agregar a favoritos'}">${icono('corazon')}</button>
      ${fotos.length > 1 ? `<span class="puntos">${fotos.map((_, i) => `<i class="${i ? '' : 'on'}"></i>`).join('')}</span>` : ''}
    </div>
    <a class="carta-txt" href="${BASE}${p.id}">
      ${porque ? `<p class="porque">${esc(porque)}</p>` : ''}
      <h3>${esc(p.titulo)}</h3>
      <p class="donde">${esc(p.tipo)} · ${esc(p.comuna)}</p>
      <p class="precio">${precioTxt(p)}${p.uf && p.clp ? `<small>$ ${fmt(p.clp)}</small>` : ''}</p>
      <div class="datos">${datos(p)}</div>
    </a>
  </article>`;
}
// The photo strip's dots follow the swipe.
document.addEventListener('scroll', (e) => {
  const t = e.target;
  if (!(t instanceof Element) || !t.classList.contains('tira')) return;
  const i = Math.round(t.scrollLeft / t.clientWidth);
  $$('.puntos i', t.parentElement).forEach((d, k) => d.classList.toggle('on', k === i));
}, { capture: true, passive: true });

// ——— the pages ———
function vista(html, titulo) {
  mapas.forEach((m) => m.remove());
  mapas = [];
  $('#vista').innerHTML = html;
  document.title = titulo ? `${titulo} · Del Sur Propiedades` : 'Del Sur Propiedades · Puerto Varas';
}

// Home, in their order.
function inicio() {
  codigoActual('');
  const nv = todas.filter((p) => p.operacion === 'venta').length;
  const na = todas.length - nv;
  const venta = todas.filter((p) => p.operacion === 'venta');
  const tiles = TIPOS.map(([slug, tipo]) => {
    const de = venta.filter((p) => p.tipo === tipo);
    if (!de.length) return '';
    const foto = de.find((p) => p.id === { casas: '2633', parcelas: '2078', departamentos: '2934' }[slug] && p.mini) || de.find((p) => p.mini) || de[0];
    return `<a class="tile" href="${BASE}comprar/${slug}"><img src="${esc(mini(foto))}" alt="" loading="lazy"><span><b>${esc(CORTO[tipo] || tipo)}</b><small>${de.length}</small></span></a>`;
  }).join('');
  const arriendo = TIPOS.map(([slug, tipo]) => {
    const n = todas.filter((p) => p.operacion === 'arriendo' && p.tipo === tipo).length;
    return n ? `<a href="${BASE}arrendar/${slug}">${esc(CORTO[tipo] || tipo)} <small>${n}</small></a>` : '';
  }).join('');
  const dest = destacados.map((p) => carta(p)).join('');
  vista(`
    <section class="portada">
      <img class="portada-foto" src="/img/lago.webp" alt="El lago Llanquihue frente a Puerto Varas">
      <div class="portada-txt">
        <p class="sobre">¿Buscando un pedacito de sur?</p>
        <h1>¡Aquí en <em>Puerto Varas</em> te ayudamos!</h1>
        <div class="portada-botones">
          <a class="boton naranjo" href="${BASE}comprar">Compra <small>${nv}</small></a>
          <a class="boton blanco" href="${BASE}arrendar">Arrienda <small>${na}</small></a>
        </div>
      </div>
    </section>

    <section class="bloque codigo-grande">
      <form id="codGrande" autocomplete="off">
        <label for="codG">¿Viste un código en Instagram?</label>
        <div><input id="codG" type="number" inputmode="numeric" placeholder="Ej. 3257" aria-label="Código"><button>Ver</button></div>
      </form>
    </section>

    <section class="bloque">
      <h2 class="titulo">Compra un lugar <em>en la décima región</em></h2>
      <div class="tiles">${tiles}</div>
      <p class="arriendo-linea"><b>Arrienda:</b> ${arriendo}</p>
    </section>

    <section class="bloque">
      <a class="vendes" href="${BASE}propietario">
        <span><small>¿Vendes o arriendas?</small><b>Aquí nos hacemos cargo</b></span><i>→</i>
      </a>
    </section>

    <section class="bloque">
      <p class="script">Lo mejor de lo mejor aquí</p>
      <h2 class="titulo">Nuestros destacados</h2>
      <div class="carrusel">${dest}</div>
    </section>

    <section class="bloque">
      <h2 class="titulo">¿Dónde? <em>Toca una zona</em></h2>
      <div class="zonas-mapa" id="mapaInicio"></div>
      <p class="mapa-nota">Propiedades en venta por sector. Puerto Octay, Cochamó, Chiloé y las demás, en <a href="${BASE}comprar?zona=Otros">Otros</a>.</p>
    </section>

    <section class="bloque">
      <div class="regalo">
        <div><p class="script">¡Aquí te dejamos un regalo!</p>
          <h2>Mapa Del Sur</h2>
          <p>Recibe el mapa con nuestros datos favoritos de Puerto Varas.</p>
          <a class="boton naranjo" href="${waLink('Hola, quiero el Mapa Del Sur con sus favoritos de Puerto Varas. Mi mail es ')}" target="_blank" rel="noopener">Pídelo aquí</a></div>
      </div>
    </section>

    <section class="bloque">
      <h2 class="titulo">¿Por qué elegirnos?</h2>
      <div class="porque-3">
        <div><b>Somos <em>expertas</em></b><p>Desde el año 2000 conectando a las personas con las propiedades que buscan. Más de 2.000 clientes han confiado en nosotras.</p></div>
        <div><b>Nos hacemos <em>cargo</em></b><p>El compromiso es entregarte una asesoría rápida, proactiva, guiada e informada en cada parte del proceso.</p></div>
        <div><b>Nos apasiona <em>nuestra ciudad</em></b><p>Somos fieles promotoras de Puerto Varas y nos interesa ser un aporte en su crecimiento.</p></div>
      </div>
    </section>

    <section class="atrevete">
      <img src="/img/atrevete.webp" alt="" loading="lazy">
      <div><h2>¡Atrévete!</h2><p>Ahora es cuando. Invierte en el sur.</p><a class="boton naranjo" href="${BASE}comprar/parcelas">Ver parcelas</a></div>
    </section>`);
  $('#codGrande').addEventListener('submit', (e) => {
    e.preventDefault();
    const v = $('#codG').value.replace(/\D/g, '');
    if (porId.has(v)) ir(`${BASE}${v}`);
    else { $('#codG').value = ''; $('#codG').placeholder = `${v || 'Ese'}: no está`; }
  });
  mapaZonas($('#mapaInicio'), { op: 'venta', zona: null, alTocar: (z) => ir(`${BASE}comprar?zona=${encodeURIComponent(z)}`) });
}

// ——— zones: a map of the lake with a bubble per comuna (their "Sector" dropdown, seen) ———
const zonaDe = (p) => (SECTORES.includes(p.comuna) ? p.comuna : p.comuna === 'Alerce, Puerto Varas' ? 'Puerto Varas' : 'Otros');
let centros = {};

// Their four sectors as bubbles on the lake (label to the side with room), everything else in one "Otros" bubble.
const LADO = { 'Puerto Varas': 'der', 'Puerto Montt': 'der', Llanquihue: 'izq', Frutillar: 'izq' };

function mapaZonas(el, { op, zona, base, alTocar }) {
  if (!window.L || !el) return;
  const ps = base || todas.filter((p) => p.operacion === op);
  const cuenta = new Map([...SECTORES, 'Otros'].map((z) => [z, 0]));
  for (const p of ps) cuenta.set(zonaDe(p), cuenta.get(zonaDe(p)) + 1);
  const m = L.map(el, { zoomControl: false, attributionControl: true, dragging: false, touchZoom: false, scrollWheelZoom: false,
    doubleClickZoom: false, boxZoom: false, keyboard: false, zoomSnap: 0.1 });
  mapas.push(m);
  L.tileLayer(TILES, { maxZoom: 18, attribution: '© OpenStreetMap' }).addTo(m);
  m.fitBounds(SECTORES.map((z) => centros[z]).filter(Boolean), { paddingTopLeft: [70, 40], paddingBottomRight: [70, 40] });
  const max = Math.max(1, ...cuenta.values());
  const marca = (n, on) => `burbuja ${on ? 'on' : ''} ${zona && !on ? 'apagada' : ''} ${n ? '' : 'cero'}`;
  for (const z of SECTORES) {
    const n = cuenta.get(z);
    const t = Math.round(30 + 28 * Math.sqrt(n / max));
    const icon = L.divIcon({ className: '', iconSize: [t, t], html: `<button class="${marca(n, zona === z)} ${LADO[z]}" style="width:${t}px;height:${t}px" aria-label="${esc(z)}: ${n}">
      <b>${n}</b><span>${esc(z)}</span></button>` });
    // zIndexOffset: the small ones on top of the big ones
    L.marker(centros[z], { icon, keyboard: false, zIndexOffset: (max - n) * 10 }).on('click', () => alTocar(zona === z ? null : z)).addTo(m);
  }
  // The rest of their listings (Puerto Octay, Cochamó, Chiloé, Pucón…) don't fit on the lake: one bubble in the corner.
  const otros = L.control({ position: 'topright' });
  otros.onAdd = () => {
    const d = L.DomUtil.create('button', `${marca(cuenta.get('Otros'), zona === 'Otros')} otros`);
    d.innerHTML = `<b>${cuenta.get('Otros')}</b><span>Otros</span>`;
    L.DomEvent.on(d, 'click', (e) => { L.DomEvent.stop(e); alTocar(zona === 'Otros' ? null : 'Otros'); });
    return d;
  };
  otros.addTo(m);
  setTimeout(() => mapas.includes(m) && m.invalidateSize(), 60); // unless it was already redrawn or left
}

// ——— Comprar / Arrendar: their listing page, filters you see ———
const filtro = { op: 'venta', tipo: null, zona: null, desde: null, hasta: null, dorm: 0, orden: 'menor', moneda: 'uf', vista: 'lista', mostrar: POR_PAGINA, ia: null };
function leerFiltros(op, slug) {
  const q = new URLSearchParams(location.search);
  const num = (k) => (q.get(k) ? Number(q.get(k)) : null);
  Object.assign(filtro, {
    op, tipo: tipoDe(slug) || null, zona: [...SECTORES, 'Otros'].includes(q.get('zona')) ? q.get('zona') : null, desde: num('desde'), hasta: num('hasta'), dorm: Number(q.get('dorm') || 0),
    orden: q.get('orden') || 'menor', moneda: op === 'arriendo' ? 'clp' : (q.get('valor') === 'pesos' ? 'clp' : 'uf'),
    vista: q.get('vista') === 'mapa' ? 'mapa' : 'lista', mostrar: POR_PAGINA, ia: null,
  });
}
function escribirFiltros() {
  const q = new URLSearchParams();
  if (filtro.zona) q.set('zona', filtro.zona);
  if (filtro.desde != null) q.set('desde', Math.round(filtro.desde));
  if (filtro.hasta != null) q.set('hasta', Math.round(filtro.hasta));
  if (filtro.dorm) q.set('dorm', filtro.dorm);
  if (filtro.orden !== 'menor') q.set('orden', filtro.orden);
  if (filtro.op === 'venta' && filtro.moneda === 'clp') q.set('valor', 'pesos');
  if (filtro.vista === 'mapa') q.set('vista', 'mapa');
  const ruta = `${BASE}${filtro.op === 'venta' ? 'comprar' : 'arrendar'}${filtro.tipo ? `/${slugDe(filtro.tipo)}` : ''}`;
  const url = `${ruta}${q.size ? `?${q}` : ''}`;
  if (url !== location.pathname + location.search) history.replaceState({}, '', url);
}

// Prices are kept in pesos (desde/hasta), shown in UF or $.
const valorDe = (p) => enPesos(p);
const enZona = (p) => !filtro.zona || zonaDe(p) === filtro.zona;
const enPrecio = (p) => {
  if (filtro.desde == null && filtro.hasta == null) return true;
  const v = valorDe(p);
  return v != null && (filtro.desde == null || v >= filtro.desde) && (filtro.hasta == null || v <= filtro.hasta);
};
// Bedrooms only count where there are bedrooms to count (Casas, Departamentos, or every type).
const conPiezas = () => !filtro.tipo || ['Casas', 'Departamentos'].includes(filtro.tipo);
const enDorm = (p) => !filtro.dorm || !conPiezas() || (p.dormitorios || 0) >= filtro.dorm;
function filtradas({ sinTipo, sinZona, sinPrecio } = {}) {
  return todas.filter((p) => p.operacion === filtro.op && (sinTipo || !filtro.tipo || p.tipo === filtro.tipo)
    && (sinZona || enZona(p)) && (sinPrecio || enPrecio(p)) && enDorm(p));
}
function ordenadas(ps) {
  const v = (p) => valorDe(p) ?? 1e15;
  if (filtro.orden === 'mayor') return ps.sort((a, b) => v(b) - v(a));
  if (filtro.orden === 'recientes') return ps.sort((a, b) => Number(b.id) - Number(a.id));
  return ps.sort((a, b) => v(a) - v(b));
}

// The histogram: log-spaced edges rounded to round numbers (in pesos), the same edges the slider moves on.
function bordes(op) {
  const [lo, hi, n] = op === 'venta' ? [25e6, 5e9, 26] : [250e3, 7e6, 18];
  const redondo = (x) => { const e = 10 ** Math.floor(Math.log10(x) - 1); return Math.round(x / e) * e; };
  const b = [];
  for (let i = 0; i <= n; i++) b.push(redondo(lo * (hi / lo) ** (i / n)));
  return b;
}
const cercano = (b, v) => b.reduce((m, x, i) => (Math.abs(Math.log(x / v)) < Math.abs(Math.log(b[m] / v)) ? i : m), 0);
const mostrarPrecio = (pesos) => (filtro.moneda === 'uf' ? corto(pesos / UF, 'uf') : corto(pesos, 'clp'));

function buscar(op, slug) {
  leerFiltros(op, slug);
  codigoActual('');
  const titulo = op === 'venta' ? 'Comprar' : 'Arrendar';
  vista(`
    <section class="buscar">
      <div class="buscar-cabeza">
        <h1>${titulo}<small id="subtitulo"></small></h1>
        <div class="seg" role="tablist">
          <a href="${BASE}comprar" class="${op === 'venta' ? 'on' : ''}">Comprar</a>
          <a href="${BASE}arrendar" class="${op === 'arriendo' ? 'on' : ''}">Arrendar</a>
        </div>
      </div>

      <div class="filtro">
        <h2>Tipo</h2>
        <div class="tipos" id="fTipos"></div>
      </div>

      <div class="filtro">
        <h2>Zona <small id="zonaTxt"></small></h2>
        <div class="zonas-mapa chico" id="fMapa"></div>
        <div class="chips" id="fZonas"></div>
      </div>

      <div class="filtro">
        <div class="filtro-cabeza"><h2>Precio <small id="precioTxt"></small></h2>
          ${op === 'venta' ? `<div class="seg mini" id="fMoneda"><button data-moneda="uf">UF</button><button data-moneda="clp">Pesos</button></div>` : '<span class="al-mes">al mes</span>'}</div>
        <div class="histo" id="fHisto"></div>
        <div class="rango" id="fRango"><input type="range" id="rDesde" aria-label="Desde"><input type="range" id="rHasta" aria-label="Hasta"></div>
        <div class="rango-fin"><span id="rMin"></span><span id="rMax"></span></div>
        <div class="chips atajos" id="fAtajos"></div>
      </div>

      <div class="filtro" id="fDormBox">
        <h2>Dormitorios</h2>
        <div class="chips" id="fDorm"></div>
      </div>

      <details class="filtro ia">
        <summary>✎ O cuéntanos con tus palabras qué buscas</summary>
        <form id="iaForm"><textarea id="iaTexto" rows="2" placeholder="${esc(EJEMPLOS[op][0])}…"></textarea><button id="iaBtn">Buscar</button></form>
        <div class="chips" id="iaEjemplos">${EJEMPLOS[op].map((e) => `<button type="button">${esc(e)}</button>`).join('')}</div>
      </details>

      <div class="resultados" id="resultados">
        <div class="res-cabeza">
          <p id="cuantas"></p>
          <select id="fOrden" aria-label="Ordenar por">
            <option value="menor">Menor precio</option><option value="mayor">Mayor precio</option><option value="recientes">Recientes</option>
          </select>
          <div class="seg mini" id="fVista"><button data-vista="lista">Lista</button><button data-vista="mapa">Mapa</button></div>
        </div>
        <div id="iaRespuesta" class="ia-respuesta" hidden></div>
        <div id="resMapa" class="res-mapa" hidden><div id="resMapaIn"></div><div class="res-previa" id="resPrevia" hidden></div></div>
        <div class="grilla" id="grilla"></div>
        <button class="boton borde mas" id="mas" hidden>Ver más</button>
        <a class="avisame" id="avisame" target="_blank" rel="noopener">${icono('wa')} ¿No está la tuya? Avísenme cuando llegue una así</a>
      </div>
    </section>`, titulo);

  // events of this page
  $('#fTipos').addEventListener('click', (e) => {
    const b = e.target.closest('[data-tipo]'); if (!b) return;
    filtro.tipo = filtro.tipo === b.dataset.tipo || !b.dataset.tipo ? null : b.dataset.tipo;
    cambio();
  });
  $('#fZonas').addEventListener('click', (e) => {
    const b = e.target.closest('[data-zona]'); if (!b) return;
    filtro.zona = filtro.zona === b.dataset.zona || !b.dataset.zona ? null : b.dataset.zona;
    cambio();
  });
  $('#fDorm').addEventListener('click', (e) => {
    const b = e.target.closest('[data-dorm]'); if (!b) return;
    const n = Number(b.dataset.dorm); filtro.dorm = filtro.dorm === n ? 0 : n; cambio();
  });
  $('#fAtajos').addEventListener('click', (e) => {
    const b = e.target.closest('[data-atajo]'); if (!b) return;
    const [d, h] = ATAJOS[filtro.op][Number(b.dataset.atajo)];
    const igual = filtro.desde === d && filtro.hasta === h;
    filtro.desde = igual ? null : d; filtro.hasta = igual ? null : h; cambio();
  });
  $('#fMoneda')?.addEventListener('click', (e) => {
    const b = e.target.closest('[data-moneda]'); if (!b) return;
    filtro.moneda = b.dataset.moneda; cambio({ mapa: false });
  });
  const B = bordes(op);
  const rD = $('#rDesde'); const rH = $('#rHasta');
  for (const r of [rD, rH]) { r.min = 0; r.max = B.length - 1; r.step = 1; }
  const deslizar = (cual) => {
    let d = Number(rD.value); let h = Number(rH.value);
    if (d > h - 1) { if (cual === 'd') d = Math.max(0, h - 1); else h = Math.min(B.length - 1, d + 1); rD.value = d; rH.value = h; }
    filtro.desde = d === 0 ? null : B[d];
    filtro.hasta = h === B.length - 1 ? null : B[h];
    cambio({ mapa: false, deslizando: true });
  };
  rD.addEventListener('input', () => deslizar('d'));
  rH.addEventListener('input', () => deslizar('h'));
  rD.addEventListener('change', () => cambio());
  rH.addEventListener('change', () => cambio());
  $('#fOrden').addEventListener('change', (e) => { filtro.orden = e.target.value; cambio({ mapa: false }); });
  $('#fVista').addEventListener('click', (e) => {
    const b = e.target.closest('[data-vista]'); if (!b) return;
    filtro.vista = b.dataset.vista; cambio({ mapa: false });
    $('#resultados').scrollIntoView({ block: 'start' });
  });
  $('#mas').addEventListener('click', () => { filtro.mostrar += POR_PAGINA; pintarResultados(); });
  $('#iaForm').addEventListener('submit', (e) => { e.preventDefault(); const v = $('#iaTexto').value.trim(); if (v) buscarIA(v); });
  $('#iaTexto').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('#iaForm').requestSubmit(); } });
  $('#iaEjemplos').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { $('#iaTexto').value = b.textContent; buscarIA(b.textContent); } });

  cambio({ primera: true });
}

function cambio({ mapa = true, deslizando = false, primera = false } = {}) {
  if (!primera) { filtro.mostrar = POR_PAGINA; filtro.ia = null; }
  pintarTipos(); pintarZonas(mapa || primera); pintarPrecio(deslizando); pintarDorm(); pintarResultados();
  escribirFiltros();
  $('#subtitulo').textContent = filtro.tipo ? ` · ${CORTO[filtro.tipo] || filtro.tipo}` : '';
  document.title = `${filtro.op === 'venta' ? 'Comprar' : 'Arrendar'}${filtro.tipo ? ` ${filtro.tipo.toLowerCase()}` : ''} · Del Sur Propiedades`;
}

function pintarTipos() {
  const base = filtradas({ sinTipo: true });
  const deOp = todas.filter((p) => p.operacion === filtro.op);
  const n = (t) => base.filter((p) => p.tipo === t).length;
  $('#fTipos').innerHTML = `<button class="tipo todas ${filtro.tipo ? '' : 'on'}" data-tipo=""><span class="img"><b>${base.length}</b></span><span class="nom">Todas</span></button>`
    + TIPOS.filter(([, t]) => deOp.some((p) => p.tipo === t)).map(([, t]) => {
      const de = deOp.filter((p) => p.tipo === t);
      const foto = de.find((p) => p.mini) || de[0];
      const k = n(t);
      return `<button class="tipo ${filtro.tipo === t ? 'on' : ''} ${k ? '' : 'cero'}" data-tipo="${esc(t)}">
        <span class="img"><img src="${esc(mini(foto))}" alt="" loading="lazy"><i>${k}</i></span><span class="nom">${esc(CORTO[t] || t)}</span></button>`;
    }).join('');
}

function pintarZonas(conMapa) {
  const base = filtradas({ sinZona: true });
  const n = (z) => base.filter((p) => zonaDe(p) === z).length;
  $('#fZonas').innerHTML = `<button class="${filtro.zona ? '' : 'on'}" data-zona="">Todas</button>`
    + [...SECTORES, 'Otros'].map((z) => `<button class="${filtro.zona === z ? 'on' : ''}" data-zona="${esc(z)}">${esc(z)}<small>${n(z)}</small></button>`).join('');
  $('#zonaTxt').textContent = filtro.zona ? `· ${filtro.zona}` : '';
  if (conMapa) {
    mapas.filter((m) => m.getContainer().id === 'fMapa').forEach((m) => m.remove());
    mapas = mapas.filter((m) => m.getContainer().id !== 'fMapa');
    mapaZonas($('#fMapa'), { op: filtro.op, zona: filtro.zona, base, alTocar: (z) => { filtro.zona = z; cambio(); } });
  }
}

function pintarPrecio(deslizando) {
  const B = bordes(filtro.op);
  const base = filtradas({ sinPrecio: true });
  const cuenta = new Array(B.length - 1).fill(0);
  for (const p of base) {
    const v = valorDe(p); if (v == null) continue;
    let i = B.findIndex((b, k) => k < B.length - 1 && v < B[k + 1]);
    if (i < 0) i = B.length - 2;
    cuenta[i]++;
  }
  const max = Math.max(1, ...cuenta);
  const d = filtro.desde == null ? 0 : cercano(B, filtro.desde);
  const h = filtro.hasta == null ? B.length - 1 : cercano(B, filtro.hasta);
  $('#fHisto').innerHTML = cuenta.map((c, i) => `<i class="${i >= d && i < h ? 'on' : ''}" style="height:${c ? 6 + Math.round((c / max) * 94) : 2}%" title="${mostrarPrecio(B[i])}–${mostrarPrecio(B[i + 1])}: ${c}"></i>`).join('');
  if (!deslizando) { $('#rDesde').value = d; $('#rHasta').value = h; }
  const libre = filtro.desde == null && filtro.hasta == null;
  $('#precioTxt').textContent = libre ? '· cualquiera'
    : `· ${filtro.desde == null ? 'hasta' : mostrarPrecio(filtro.desde)}${filtro.desde != null && filtro.hasta != null ? ' – ' : filtro.desde != null ? ' o más' : ' '}${filtro.hasta == null ? '' : mostrarPrecio(filtro.hasta)}`;
  $('#rMin').textContent = mostrarPrecio(B[0]);
  $('#rMax').textContent = `${mostrarPrecio(B[B.length - 1])} +`;
  $('#fAtajos').innerHTML = ATAJOS[filtro.op].map(([a, b, nom], i) => {
    const txt = filtro.moneda === 'uf' ? nom.replace(/\$[\d,.]+ (M|mil)/, () => corto((b ?? a) / UF, 'uf')) : nom;
    return `<button class="${filtro.desde === a && filtro.hasta === b ? 'on' : ''}" data-atajo="${i}">${esc(txt)}</button>`;
  }).join('');
  $$('#fMoneda button').forEach((b) => b.classList.toggle('on', b.dataset.moneda === filtro.moneda));
}

function pintarDorm() {
  $('#fDormBox').hidden = !conPiezas();
  $('#fDorm').innerHTML = [1, 2, 3, 4].map((n) => `<button class="${filtro.dorm === n ? 'on' : ''}" data-dorm="${n}">${n}+</button>`).join('');
}

function lista() {
  if (filtro.ia) return filtro.ia.propiedades.map((x) => [porId.get(String(x.id)), x.porque]).filter(([p]) => p);
  return ordenadas(filtradas()).map((p) => [p, null]);
}

function pintarResultados() {
  const ps = lista();
  $('#cuantas').innerHTML = filtro.ia ? `<b>${ps.length}</b> para lo que buscas` : `<b>${fmt(ps.length)}</b> ${ps.length === 1 ? 'propiedad' : 'propiedades'}`;
  $('#fOrden').value = filtro.orden;
  $$('#fVista button').forEach((b) => b.classList.toggle('on', b.dataset.vista === filtro.vista));
  const enMapa = filtro.vista === 'mapa';
  $('#resMapa').hidden = !enMapa;
  $('#avisame').href = waLink(`Hola, estoy buscando ${filtro.op === 'venta' ? 'comprar' : 'arrendar'}${filtro.tipo ? ` ${filtro.tipo.toLowerCase()}` : ''}${filtro.zona ? ` en ${filtro.zona}` : ''}${$('#precioTxt').textContent.includes('cualquiera') ? '' : ` (${$('#precioTxt').textContent.slice(2)})`}. ¿Me avisan cuando llegue algo así?`);
  if (enMapa) {
    $('#grilla').innerHTML = ''; $('#mas').hidden = true;
    mapaResultados(ps.map(([p]) => p));
    return;
  }
  $('#grilla').innerHTML = ps.length ? ps.slice(0, filtro.mostrar).map(([p, porque]) => carta(p, { porque })).join('')
    : '<p class="vacio">Nada con esos filtros. Suelta alguno, o cuéntanos qué buscas.</p>';
  $('#mas').hidden = ps.length <= filtro.mostrar;
  if (!$('#mas').hidden) $('#mas').textContent = `Ver más (${ps.length - filtro.mostrar})`;
}

// The results on the map: one pin with the price per listing, a number where they pile up (most say only their comuna).
let resMapa = null;
let enResMapa = [];
let capa = null;
function mapaResultados(ps) {
  if (!window.L) return;
  if (!resMapa || !document.body.contains(resMapa.getContainer())) {
    resMapa = L.map('resMapaIn', { zoomControl: false });
    mapas.push(resMapa);
    L.control.zoom({ position: 'topright' }).addTo(resMapa);
    L.tileLayer(TILES, { maxZoom: 18, attribution: '© OpenStreetMap' }).addTo(resMapa);
    resMapa.on('zoomend', agrupar);
    resMapa.on('click', () => { $('#resPrevia').hidden = true; });
  }
  enResMapa = ps.filter((p) => p.lat != null);
  $('#resPrevia').hidden = true;
  setTimeout(() => {
    resMapa.invalidateSize();
    const cerca = enResMapa.filter((p) => Math.abs(p.lat + 41.32) < 0.75 && Math.abs(p.lng + 72.98) < 1);
    const ver = cerca.length ? cerca : enResMapa;
    if (ver.length) resMapa.fitBounds(ver.map((p) => [p.lat, p.lng]), { padding: [40, 40], maxZoom: 14 });
    else resMapa.setView([-41.3178, -72.98291], 11);
    agrupar();
  }, 40);
}
function agrupar() {
  if (capa) capa.remove();
  capa = L.layerGroup().addTo(resMapa);
  const celdas = new Map();
  for (const p of enResMapa) {
    const pt = resMapa.project([p.lat, p.lng], resMapa.getZoom());
    const k = `${Math.floor(pt.x / 64)},${Math.floor(pt.y / 34)}`;
    if (!celdas.has(k)) celdas.set(k, []);
    celdas.get(k).push(p);
  }
  for (const g of celdas.values()) {
    const lat = g.reduce((s, p) => s + p.lat, 0) / g.length;
    const lng = g.reduce((s, p) => s + p.lng, 0) / g.length;
    const html = g.length === 1 ? `<span class="pin-precio">${esc(pinTxt(g[0]))}</span>` : `<span class="pin-grupo">${g.length}</span>`;
    L.marker([lat, lng], { icon: L.divIcon({ className: 'pin', html, iconSize: null }) })
      .on('click', (e) => { L.DomEvent.stopPropagation(e); previa(g); }).addTo(capa);
  }
}
function previa(g) {
  const mismo = g.every((p) => p.lat === g[0].lat && p.lng === g[0].lng);
  if (g.length > 1 && !mismo && resMapa.getZoom() < 15) {
    resMapa.fitBounds(g.map((p) => [p.lat, p.lng]), { padding: [60, 60], maxZoom: 16 });
    return;
  }
  const r = $('#resPrevia');
  r.innerHTML = `${g.length > 1 ? `<p>${g.length} propiedades aquí${g[0].aprox === 'comuna' ? ` · ${esc(g[0].comuna)} (ubicación referencial)` : ''}</p>` : ''}
    <div class="previa-fila">${g.map((p) => `<a href="${BASE}${p.id}"><img src="${esc(mini(p))}" alt="" loading="lazy">
      <span><small>Cód. ${p.id}</small><b>${esc(p.titulo)}</b><i>${precioTxt(p)}</i></span></a>`).join('')}</div>`;
  r.hidden = false;
}

// "Cuéntanos qué buscas": the AI search (src/worker.js → busca).
async function buscarIA(texto) {
  const btn = $('#iaBtn');
  btn.disabled = true; btn.textContent = 'Buscando…';
  const r = $('#iaRespuesta');
  try {
    const res = await fetch('/api/busca', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ texto, operacion: filtro.op }) });
    const j = await res.json();
    if (!res.ok) throw new Error(j.error || 'No resultó.');
    filtro.ia = j; filtro.vista = 'lista';
    r.innerHTML = `<p>${esc(j.respuesta)}</p><button type="button" class="boton borde" id="iaLimpia">Ver todas otra vez</button>`;
    r.hidden = false;
    $('#iaLimpia').onclick = () => { filtro.ia = null; r.hidden = true; pintarResultados(); };
    pintarResultados();
    $('#resultados').scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (e) {
    r.innerHTML = `<p>${esc(e.message)}</p>`; r.hidden = false;
  } finally {
    btn.disabled = false; btn.textContent = 'Buscar';
  }
}

// ——— one listing: its own page (their "properties/view"), the code top right ———
function ficha(id) {
  const p = porId.get(id);
  if (!p) { codigoActual(''); return noEsta(id); }
  codigoActual(p.id);
  const fotos = p.fotos?.length ? p.fotos : [mini(p)];
  const op = p.operacion === 'venta' ? 'comprar' : 'arrendar';
  const volver = `${BASE}${op}/${slugDe(p.tipo) || ''}`.replace(/\/$/, '');
  const similares = todas.filter((x) => x.id !== p.id && x.operacion === p.operacion && x.tipo === p.tipo)
    .map((x) => [x, Math.abs(Math.log((enPesos(x) || 1) / (enPesos(p) || 1))) + (x.comuna === p.comuna ? 0 : 0.4)])
    .sort((a, b) => a[1] - b[1]).slice(0, 8).map(([x]) => x);
  const largo = (p.descripcion || '').length > 520;
  const msj = `Hola, me interesa la propiedad ${p.id}: ${p.titulo} (${precioTxt(p)}). ${location.origin}${BASE}${p.id}`;
  vista(`
    <article class="ficha">
      <div class="galeria-caja">
        <div class="galeria" id="galeria">${fotos.map((f, i) => `<img src="${esc(f)}" alt="" ${i ? '' : `style="background-image:url('${esc(mini(p))}')"`} ${i > 1 ? 'loading="lazy"' : ''}>`).join('')}</div>
        <a class="g-volver" href="${volver}" aria-label="Volver">←</a>
        <span class="g-contador" id="contador">1 / ${fotos.length}</span>
      </div>
      <div class="ficha-cuerpo">
        <p class="ficha-kicker"><span class="cod-chip grande">Cód. ${p.id}</span>${p.operacion === 'venta' ? 'En venta' : 'En arriendo'} · <a href="${volver}">${esc(p.tipo)}</a></p>
        <h1>${esc(p.titulo)}</h1>
        <p class="donde">${esc(p.comuna)}</p>
        <p class="precio grande">${precioTxt(p)}${p.uf && p.clp ? `<small>$ ${fmt(p.clp)} · valor en pesos referencial</small>` : ''}</p>
        <div class="datos largos">${datos(p, { largo: true })}</div>
        <div class="desc ${largo ? 'corta' : ''}" id="desc">${esc(p.descripcion)}</div>
        ${largo ? '<button class="leer" id="leer">Leer todo</button>' : ''}
        ${p.lat != null ? `<h2>Ubicación <small>referencial${p.aprox === 'comuna' ? `: ${esc(p.comuna)}` : ''}</small></h2>
          <div class="ficha-mapa" id="fichaMapa"></div>
          <a class="link" href="https://www.google.com/maps?q=${encodeURIComponent(p.lugar || `${p.lat},${p.lng}`)}" target="_blank" rel="noopener">Ver en Google Maps →</a>` : ''}
        <a class="link" href="${esc(p.url)}" target="_blank" rel="noopener">Ver en delsurpropiedades.cl →</a>
      </div>
      ${similares.length ? `<section class="bloque"><h2 class="titulo">Parecidas <em>${esc(CORTO[p.tipo] || p.tipo).toLowerCase()} en ${p.operacion}</em></h2>
        <div class="carrusel">${similares.map((x) => carta(x)).join('')}</div></section>` : ''}
      <div class="accion">
        <a class="wa grande" href="${waLink(msj)}" target="_blank" rel="noopener">${icono('wa')} Me interesa</a>
        <button class="redondo fav ${favs.tiene(p.id) ? 'on' : ''}" data-fav="${p.id}" aria-label="Favorito">${icono('corazon')}</button>
        <button class="redondo" id="compartir" aria-label="Compartir">${icono('compartir')}</button>
      </div>
    </article>`, p.titulo);
  document.body.classList.add('con-accion');
  const g = $('#galeria');
  g.addEventListener('scroll', () => { $('#contador').textContent = `${Math.round(g.scrollLeft / g.clientWidth) + 1} / ${fotos.length}`; }, { passive: true });
  $('#leer')?.addEventListener('click', (e) => { $('#desc').classList.remove('corta'); e.target.remove(); });
  $('#compartir').onclick = async () => {
    const url = `${location.origin}${BASE}${p.id}`;
    try { if (navigator.share) await navigator.share({ title: `${p.titulo} · Cód. ${p.id}`, url }); else { await navigator.clipboard.writeText(url); $('#compartir').classList.add('ok'); } } catch {}
  };
  if (p.lat != null && window.L) {
    const m = L.map('fichaMapa', { zoomControl: false, dragging: !L.Browser.mobile, scrollWheelZoom: false, tap: false });
    mapas.push(m);
    L.tileLayer(TILES, { maxZoom: 18, attribution: '© OpenStreetMap' }).addTo(m);
    const exacto = p.aprox !== 'comuna';
    m.setView([p.lat, p.lng], exacto ? 14 : 12);
    L.circle([p.lat, p.lng], { radius: exacto ? 400 : 2500, color: '#e56220', weight: 2, fillOpacity: 0.15 }).addTo(m);
    setTimeout(() => mapas.includes(m) && m.invalidateSize(), 60); // unless it was already redrawn or left
  }
}

function noEsta(id) {
  vista(`<section class="pagina"><p class="script">Ups</p><h1>No hay una propiedad con el código ${esc(id)}</h1>
    <p>Puede que ya se haya vendido o arrendado. Escríbenos y te contamos, o mira lo que está publicado.</p>
    <p><a class="boton naranjo" href="${BASE}comprar">Ver propiedades en venta</a></p>
    <p><a class="wa grande" href="${waLink(`Hola, busqué el código ${id} en su página y no aparece. `)}" target="_blank" rel="noopener">${icono('wa')} Preguntar por el ${esc(id)}</a></p></section>`, `Código ${id}`);
}

// ——— their other pages ———
// Soy propietario (JP, Ep. 12, 11:20: "esa parálisis … se transforma en acción cuando nosotros le proponemos al usuario
// algo que hacer"): instead of a blank form, one question at a time (vendo o arriendo, qué es, dónde, piezas y baños),
// then the 3 of their own listings most like yours, what those ask, and a WhatsApp already written.
const PREGUNTAS = [
  ['quiero', '¿Vendes o arriendas?', () => [['vender', 'Vendo'], ['arrendar', 'Arriendo']]],
  ['tipo', '¿Qué es?', () => [['Casas', 'Una casa'], ['Departamentos', 'Un depto'], ['Parcelas', 'Una parcela'],
    ['Terrenos Urbanos', 'Un terreno'], ['Campos', 'Un campo'], ['Propiedades Comerciales', 'Un local']]],
  ['comuna', '¿Dónde está?', (r) => {
    const n = {};
    todas.filter((p) => p.tipo === r.tipo).forEach((p) => { n[p.comuna] = (n[p.comuna] || 0) + 1; });
    const top = Object.keys(n).sort((a, b) => n[b] - n[a]).slice(0, 5);
    return [...top.map((c) => [c, c, n[c]]), ['otra', 'Otra']];
  }],
  ['dormitorios', '¿Cuántos dormitorios?', () => [[1, '1'], [2, '2'], [3, '3'], [4, '4'], [5, '5 o más'], [null, 'No estoy seguro']], (r) => conPiezasTipo(r.tipo)],
  ['banos', '¿Y baños?', () => [[1, '1'], [2, '2'], [3, '3'], [4, '4 o más'], [null, 'No estoy seguro']], (r) => conPiezasTipo(r.tipo)],
];
const conPiezasTipo = (t) => !t || ['Casas', 'Departamentos'].includes(t);
const NOMBRE = { Casas: 'una casa', Departamentos: 'un departamento', Parcelas: 'una parcela', 'Terrenos Urbanos': 'un terreno', Campos: 'un campo', 'Propiedades Comerciales': 'un local' };

function parecidas(r) {
  const op = r.quiero === 'arrendar' ? 'arriendo' : 'venta';
  let ps = todas.filter((p) => p.operacion === op && p.tipo === r.tipo && enPesos(p));
  if (ps.length < 3) ps = todas.filter((p) => p.tipo === r.tipo && enPesos(p));
  const d = (a, b) => (a == null || b == null ? 0.6 : Math.abs(a - b));
  const puntos = (p) => (r.comuna === 'otra' ? (SECTORES.includes(p.comuna) ? 1.5 : 0) : p.comuna === r.comuna ? 0 : 3)
    + d(r.dormitorios, p.dormitorios) + 0.8 * d(r.banos, p.banos);
  return ps.map((p) => [puntos(p), p]).sort((a, b) => a[0] - b[0]).slice(0, 3).map(([, p]) => p);
}

function propietario() {
  codigoActual('');
  vista(`<section class="pagina">
    <p class="script">¿Vendes o arriendas?</p>
    <h1>Aquí nos hacemos cargo</h1>
    <p class="sub">Contesta cinco preguntas con un toque y te mostramos cuáles de nuestras propiedades se parecen a la tuya.</p>
    <div class="tuya paso-a-paso" id="tuya"></div>
    <h2 class="como">Cómo lo hacemos</h2>
    <ol class="pasos">
      <li><b>Nos cuentas</b> qué propiedad tienes y qué quieres hacer.</li>
      <li><b>Te enviamos</b> una orden de venta o arriendo para completar con los datos.</li>
      <li><b>Vamos a verla</b>: te asesoramos con el precio y sacamos las fotos.</li>
      <li><b>La publicamos</b> y te acompañamos en todo el proceso.</li>
    </ol>
    <dl class="claro">
      <div><dt>Comisión por venta</dt><dd>2% + IVA del valor de venta</dd></div>
      <div><dt>Comisión por arriendo</dt><dd>50% + IVA de un mes, una sola vez</dd></div>
      <div><dt>Exclusividad</dt><dd>No la pedimos (si vendes en exclusiva, hay beneficios)</dd></div>
      <div><dt>¿Cuánto demora?</dt><dd>Una venta, entre 3 y 6 meses aprox.</dd></div>
    </dl>
  </section>`, 'Soy propietario');
  const r = {};
  const caja = $('#tuya');
  const siguiente = () => PREGUNTAS.find(([k, , , si]) => !(k in r) && (!si || si(r)));
  const resumen = () => [r.quiero && (r.quiero === 'vender' ? 'Vendo' : 'Arriendo'), NOMBRE[r.tipo],
    r.comuna && (r.comuna === 'otra' ? 'en otra comuna' : `en ${r.comuna}`), r.dormitorios && `${r.dormitorios} dorm.`, r.banos && `${r.banos} baños`].filter(Boolean);
  function pintar() {
    const q = siguiente();
    const hecho = resumen();
    const n = PREGUNTAS.filter(([, , , si]) => !si || si(r)).length;
    const i = Object.keys(r).length;
    caja.innerHTML = `<div class="progreso">${Array.from({ length: n }, (_, k) => `<i class="${k < i ? 'on' : ''}"></i>`).join('')}</div>
      ${hecho.length ? `<p class="hecho">${hecho.map(esc).join(' · ')} <button type="button" class="volver">Cambiar</button></p>` : ''}
      ${q ? `<h2>${q[1]}</h2><div class="chips grandes">${q[2](r).map(([v, t, c]) =>
        `<button type="button" data-v="${esc(JSON.stringify(v))}">${esc(t)}${c ? ` <small>${c}</small>` : ''}</button>`).join('')}</div>` : ''}`;
    $('.volver', caja)?.addEventListener('click', () => { Object.keys(r).forEach((k) => delete r[k]); pintar(); });
    if (!q) return resultado();
    $$('.chips button', caja).forEach((b) => b.addEventListener('click', () => {
      b.classList.add('on');
      r[q[0]] = JSON.parse(b.dataset.v);
      setTimeout(pintar, 260);
    }));
  }
  function resultado() {
    caja.insertAdjacentHTML('beforeend', '<p class="buscando">Buscando propiedades parecidas a la tuya…</p>');
    setTimeout(() => {
      const ps = parecidas(r);
      const moneda = ps.every((p) => p.uf) ? 'uf' : 'clp';
      const vals = ps.map((p) => (moneda === 'uf' ? enUF(p) : enPesos(p))).sort((a, b) => a - b);
      const rango = vals.length ? (vals[0] === vals[vals.length - 1] ? corto(vals[0], moneda) : `entre ${corto(vals[0], moneda)} y ${corto(vals[vals.length - 1], moneda)}`) : '';
      const piezas = [r.dormitorios && `${r.dormitorios} dormitorios`, r.banos && `${r.banos} ${r.banos > 1 ? 'baños' : 'baño'}`].filter(Boolean).join(' y ');
      const que = `${r.quiero} ${NOMBRE[r.tipo]} ${r.comuna === 'otra' ? 'fuera de las comunas de la lista' : `en ${r.comuna}`}${piezas ? ` de ${piezas}` : ''}`;
      const msj = `Hola, quiero ${que}. Vi en su página que las parecidas se publican ${rango} (códigos ${ps.map((p) => p.id).join(', ')}). ¿Cuándo pueden venir a verla?`;
      $('.buscando', caja).remove();
      caja.insertAdjacentHTML('beforeend', `<div class="parecidas">
        <h2>Estas 3 son las más parecidas a la tuya</h2>
        ${rango ? `<p class="valor-ref"><small>Las parecidas se publican</small><b>${esc(rango)}</b></p>` : ''}
        <p class="nota-precio">Es lo que se pide hoy por propiedades como la tuya en nuestra página, no una tasación: el precio lo vemos juntas cuando vamos a verla.</p>
        <div class="lista">${ps.map((p) => carta(p)).join('')}</div>
        <label>Tu mensaje, ya escrito<textarea id="tuyaMsj" rows="5">${esc(msj)}</textarea></label>
        <a class="wa grande" id="tuyaWa" href="${waLink(msj)}" target="_blank" rel="noopener">${icono('wa')} Enviar por WhatsApp</a>
      </div>`);
      $('#tuyaMsj').addEventListener('input', (e) => { $('#tuyaWa').href = waLink(e.target.value); });
      $('.parecidas', caja).scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 1100);
  }
  pintar();
}

function nosotras() {
  codigoActual('');
  vista(`<section class="pagina">
    <img class="equipo" src="/img/equipo.webp" alt="El equipo de Del Sur Propiedades: siete mujeres sentadas en la escalera de una casa de tejuelas">
    <p class="script">Alejandra y Francisca</p>
    <h1>Nosotras</h1>
    <p>Nuestra oficina partió hace más de 20 años, y poco a poco fue creciendo, siendo hoy un equipo de siete mujeres. Nos gusta
      considerarnos como un puente entre personas: asesoramos, intermediamos y facilitamos los procesos en la venta y arriendo de
      propiedades (sí, y somos expertas), pero entendemos que muchas veces tu búsqueda va mucho más allá de una propiedad. Hay una
      cuota de aventura, nuevos proyectos, emprendimientos, cambios, dudas.</p>
    <p>Nuestro compromiso es hacer que esta experiencia sea lo más llevadera, cercana y amigable posible.</p>
    <h2>5 cosas que deberías saber de nosotras</h2>
    <ol class="cinco">
      <li><b>Somos buenas para los datos.</b> Y nos encanta compartirlos. ¡Hasta hicimos un mapa con nuestros favoritos!</li>
      <li><b>Nos gusta anticiparnos.</b> Somos un equipo atento y proactivo que día a día trabaja para facilitarle la vida a nuestros clientes.</li>
      <li><b>Creemos en las personas.</b> Y sabemos que ahí está nuestro valor. Generamos relaciones de confianza con nuestros clientes.</li>
      <li><b>Nos movemos rápido.</b> Estamos en constante búsqueda de propiedades y lugares que se adapten a las nuevas formas de vida.</li>
      <li><b>Nos encantan los asados con amigos.</b> Las sobremesas, el cafecito de la mañana… ¡y cualquier ocasión que nos permita celebrar!</li>
    </ol>
    <p class="dir">San José 308, oficina 6 (piso 2) · Lunes a viernes 09.00–18.00 · Sábado 10.15–13.30</p>
    <a class="wa grande" href="${waLink('Hola, vengo de su página. ')}" target="_blank" rel="noopener">${icono('wa')} Escríbenos por WhatsApp</a>
  </section>`, 'Nosotras');
}

function clubDelSur() {
  codigoActual('');
  vista(`<section class="pagina">
    <p class="script">Llegas al sur con red</p>
    <h1>Club Del Sur</h1>
    <p class="sub">Las marcas de la zona con las que trabajamos, y sus descuentos para clientes Del Sur.</p>
    <div class="club">${club.filter((a) => a.foto).map((a) => `<a href="${esc(a.link)}" target="_blank" rel="noopener">
      <img src="${esc(a.foto)}" alt="" loading="lazy"><div><b>${esc(a.nombre)}</b><span>${esc(a.beneficio)}</span></div></a>`).join('')}</div>
  </section>`, 'Club Del Sur');
}

const FAQ = [
  ['¿Cómo pongo en venta o arriendo mi propiedad con ustedes?', 'Nosotras te enviaremos una orden de venta para completar con todos los datos de la propiedad. Luego de eso visitamos el lugar, te asesoramos con el precio y sacamos fotos. ¡Con eso ya estamos listos para publicar tu propiedad!'],
  ['¿Ustedes tasan la propiedad?', 'Una vez que decides vender o arrendar tu propiedad a través de Del Sur Propiedades, vamos a visitarla para evaluar el mejor precio.'],
  ['¿Qué documentos se necesitan para arrendar una propiedad?', 'Para arrendar la propiedad, se necesita el informe de Dicom Platinum 360, las últimas 3 liquidaciones de sueldo y las últimas 12 cotizaciones.'],
  ['¿Ustedes financian la compra?', 'No, no financiamos. Asesoramos, gestionamos y te acompañamos durante todo el proceso de compraventa.'],
  ['¿Cuánto tiempo es el mínimo de arriendo?', 'Normalmente el mínimo es de 12 meses.'],
  ['¿Cuánto demora aproximadamente el proceso de venta?', 'El proceso se demora aproximadamente entre 3 y 6 meses, dependiendo de si se compra al contado o a través de un crédito bancario.'],
  ['¿Cuánto es la comisión de corretaje que debo pagar en la venta o arriendo?', 'En el caso de la venta, es de un 2% + IVA del valor de la venta, y en el caso del arriendo, es de un 50% + IVA de un mes de arriendo.'],
  ['¿En caso de arrendar, la comisión se paga solo una vez?', 'Sí, sólo una vez, antes de la entrega de la propiedad.'],
  ['¿Ustedes hacen administración?', 'No, nosotras no hacemos administración, es decir que una vez arrendada la propiedad, el contacto es directo entre arrendatario y propietario.'],
  ['¿Pasos para arrendar a distancia?', 'Si quieres arrendar una propiedad y no puedes viajar a conocerla antes, podemos agendar una video-visita. Siempre recomendamos visitar la propiedad personalmente, pero si no es posible, y te gusta la propiedad después de la visita virtual, sólo te pedimos la firma de un documento donde asumes la responsabilidad de arrendar una propiedad sin haberla visitado en persona. Luego el proceso de arriendo es el habitual.'],
  ['¿Piden exclusividad?', 'Nosotras no pedimos exclusividad, pero sí tenemos algunos beneficios si vendes en exclusiva con Del Sur Propiedades.'],
  ['¿Qué pasa si desisto de la firma de un contrato de arriendo?', 'Si te arrepientes de firmar un contrato de arriendo estando ya el compromiso verbal y el pago del mes de garantía, sólo se te devuelve la mitad de ese mes. La otra mitad es para el propietario como compensación por el tiempo que su propiedad no se siguió ofreciendo.'],
  ['¿Quién paga los gastos de una compraventa?', 'Lo habitual es que el comprador pague los gastos notariales y los de la inscripción de la propiedad en el Conservador de Bienes, mientras que el vendedor paga los documentos necesarios para el estudio de títulos de la propiedad.'],
  ['¿Ustedes redactan la escritura?', 'Nosotras no redactamos escrituras. Las escrituras las redacta un abogado contratado por la parte compradora. Nos encargamos de entregarle la documentación necesaria para realizar el estudio de títulos y la escritura de compraventa. Si lo necesitas, podemos recomendarte abogados. En caso de comprar con crédito bancario, el que redacta la escritura es un abogado del banco que te financia.'],
  ['¿Para qué sirven los reglamentos de copropiedad?', 'Para normar un criterio común, para fijar el estándar que se le quiere dar a la urbanización y para ordenar la convivencia, ya que lo que está escrito en un reglamento se asume conocido y se debe respetar. Por ejemplo, si se autorizan o no negocios comerciales como cabañas, restaurantes, etc. dentro de una subdivisión.'],
  ['¿Por qué comprar o arrendar con corredora y no de forma directa?', 'El servicio que entregamos se ve reflejado en el apoyo en la búsqueda de propiedades, ofreciendo una amplia variedad de opciones con diferentes características, transparencia y acompañamiento en cada paso del proceso; nos aseguramos de que se cumplan las condiciones ofrecidas y asesoramos mediante un conocimiento global de la ciudad. Para el propietario, ofrecemos rapidez en el arriendo por la amplia red de clientes que tenemos, asesoría en el precio, revisión de antecedentes de interesados y nos hacemos cargo de la recepción y entrega de la propiedad. En caso de venta, gestionamos la documentación necesaria, nos anteponemos a posibles escenarios y logramos así aumentar la fluidez de la transacción y reducir la incertidumbre que puede producir este proceso en las partes compradora y vendedora.'],
];
function preguntas() {
  codigoActual('');
  vista(`<section class="pagina"><h1>Preguntas frecuentes</h1>
    <div class="faq">${FAQ.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('')}</div>
    <p>¿Otra pregunta?</p><a class="wa grande" href="${waLink('Hola, tengo una pregunta: ')}" target="_blank" rel="noopener">${icono('wa')} Escríbenos</a></section>`, 'Preguntas frecuentes');
}

function favoritos() {
  codigoActual('');
  const ps = favs.todos().map((id) => porId.get(id)).filter(Boolean);
  vista(`<section class="pagina ancha"><h1>Favoritos</h1>
    ${ps.length ? `<p class="sub">Guardadas en este teléfono.</p><div class="grilla">${ps.map((p) => carta(p)).join('')}</div>
      <a class="wa grande" href="${waLink(`Hola, me interesan estas propiedades: ${ps.map((p) => p.id).join(', ')}.`)}" target="_blank" rel="noopener">${icono('wa')} Preguntar por las ${ps.length}</a>`
      : `<p class="sub">Toca el ${icono('corazon', 'en-linea')} en una propiedad para guardarla aquí.</p><a class="boton naranjo" href="${BASE}comprar">Ver propiedades</a>`}
  </section>`, 'Favoritos');
}

// ——— router ———
function mostrar() {
  document.body.classList.remove('con-accion');
  menu(false);
  const r = location.pathname.slice(BASE.length).replace(/\/$/, '');
  const [a, b] = r.split('/');
  if (/^\d+$/.test(a)) ficha(a);
  else if (a === 'comprar') buscar('venta', b);
  else if (a === 'arrendar') buscar('arriendo', b);
  else if (a === 'propietario') propietario();
  else if (a === 'nosotras') nosotras();
  else if (a === 'club') clubDelSur();
  else if (a === 'preguntas') preguntas();
  else if (a === 'favoritos') favoritos();
  else inicio();
}

function ir(url) {
  history.pushState({}, '', url);
  mostrar();
  window.scrollTo(0, 0);
}

document.addEventListener('click', (e) => {
  const fav = e.target.closest('[data-fav]');
  if (fav) {
    e.preventDefault();
    const on = favs.cambiar(fav.dataset.fav);
    $$(`[data-fav="${fav.dataset.fav}"]`).forEach((b) => b.classList.toggle('on', on));
    return;
  }
  const a = e.target.closest('a[href]');
  if (!a || a.target === '_blank' || e.metaKey || e.ctrlKey || e.shiftKey) return;
  const u = new URL(a.href, location.href);
  if (u.origin !== location.origin || !u.pathname.startsWith(BASE)) return;
  e.preventDefault();
  if (a.closest('#menu')) menu(false);
  ir(u.pathname + u.search);
});
window.addEventListener('popstate', mostrar);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') menu(false); });

// ——— start ———
(async () => {
  const [d, dest, cl, cfg, com] = await Promise.all([
    fetch('/data/propiedades.json').then((r) => r.json()),
    fetch('/data/destacados.json').then((r) => r.json()).catch(() => ({ codigos: [] })),
    fetch('/data/club.json').then((r) => r.json()).catch(() => ({ alianzas: [] })),
    fetch('/api/config').then((r) => (r.ok ? r.json() : null)).catch(() => null),
    fetch('/data/comunas.json').then((r) => r.json()).catch(() => ({})),
  ]);
  todas = d.propiedades;
  porId = new Map(todas.map((p) => [p.id, p]));
  destacados = dest.codigos.map((c) => porId.get(c)).filter(Boolean);
  club = cl.alianzas || [];
  centros = com;
  if (cfg?.wa) config = cfg;
  $('#leido').textContent = new Date(`${d.leido}T12:00`).toLocaleDateString('es-CL', { day: 'numeric', month: 'long', year: 'numeric' });
  pintarMenu();
  mostrar();
})();
