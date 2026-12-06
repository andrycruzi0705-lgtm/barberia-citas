'use strict';

// Genera vista_previa.html: UN solo archivo con toda la interfaz y la API funcionando
// dentro del navegador, con datos de demostración en memoria. Sirve para ver y probar
// el sistema con doble clic, sin servidor, sin Supabase y sin Firebase.
// Uso:  npm run vista-previa

const fs = require('fs');
const path = require('path');

const raiz = path.join(__dirname, '..');
const leer = (ruta) => fs.readFileSync(path.join(raiz, ruta), 'utf8');
const sinCierreScript = (js) => js.replace(/<\/script/gi, '<\\/script');

const MODULOS = {
  errores: 'src/errores.js', util: 'src/util.js', handlers: 'src/handlers.js',
  rutas: 'src/rutas.js', nucleo: 'src/nucleo.js', memoria: 'src/repos/memoria.js',
};

const definiciones = Object.entries(MODULOS).map(([nombre, ruta]) =>
  `M[${JSON.stringify(nombre)}] = function (module, exports, require, process) {\n${leer(ruta)}\n};`).join('\n');

const puente = `
(function () {
  const M = {};
${definiciones}
  const cache = {};
  function req(nombre) {
    const k = nombre.split('/').pop().replace(/\\.js$/, '');
    if (!M[k]) throw new Error('Módulo no incluido en la vista previa: ' + nombre);
    if (!cache[k]) {
      const m = { exports: {} };
      cache[k] = m;
      M[k](m, m.exports, req, { env: {}, argv: [] });
    }
    return cache[k].exports;
  }
  const nucleo = req('nucleo').crearNucleo(req('memoria').crearMemoria());
  const fetchReal = window.fetch.bind(window);

  // La interfaz llama a /api/...; aquí esas llamadas se resuelven dentro del navegador
  window.fetch = async function (url, opciones) {
    opciones = opciones || {};
    const u = new URL(String(url), 'http://vista.previa');
    if (!u.pathname.startsWith('/api/')) return fetchReal(url, opciones);
    let body = {};
    try { body = opciones.body ? JSON.parse(opciones.body) : {}; } catch (e) { body = {}; }
    const headers = {};
    Object.entries(opciones.headers || {}).forEach(([k, v]) => { headers[k.toLowerCase()] = v; });
    await new Promise((r) => setTimeout(r, 60)); // simula el viaje por la red
    const r = await nucleo.ejecutar({
      metodo: (opciones.method || 'GET').toUpperCase(), ruta: u.pathname,
      query: Object.fromEntries(u.searchParams), headers, body,
    });
    return new Response(JSON.stringify(r.body), { status: r.status, headers: { 'Content-Type': 'application/json' } });
  };
})();`;

const estiloExtra = `
.vista-previa { position: fixed; left: 12px; bottom: 12px; z-index: 60; max-width: min(380px, calc(100vw - 24px));
  background: #fff8e8; border: 1px solid var(--oro); border-radius: 10px; font-size: .82rem; box-shadow: 0 6px 20px rgba(0,0,0,.2); }
.vista-previa summary { cursor: pointer; padding: 8px 12px; font-weight: 700; color: #7a5b00; }
.vista-previa div { padding: 0 12px 10px; color: var(--texto); line-height: 1.45; }
.vista-previa code { background: #f3eee5; padding: 1px 5px; border-radius: 4px; }`;

const aviso = `<details class="vista-previa"><summary>Modo demostración (sin nube)</summary><div>
  Los datos viven solo en esta página y se reinician al recargar. No usa Supabase ni Firestore.<br>
  Contraseña de todas las cuentas: <code>Barberia#2026</code><br>
  <strong>admin</strong> <code>admin@barberia.test</code><br>
  <strong>barbero</strong> <code>luis@barberia.test</code><br>
  <strong>cliente</strong> <code>carlos@correo.test</code></div></details>`;

let html = leer('public/index.html');
const cambios = [
  ['<link href="estilos.css" rel="stylesheet">', `<style>\n${leer('public/estilos.css')}\n${estiloExtra}\n</style>`],
  ['<script src="app.js"></script>',
    `${aviso}\n<script>${sinCierreScript(puente)}</script>\n<script>${sinCierreScript(leer('public/app.js'))}</script>`],
];
for (const [buscar, poner] of cambios) {
  if (!html.includes(buscar)) throw new Error(`No se encontró en index.html: ${buscar}`);
  html = html.replace(buscar, () => poner);
}
html = html.replace('<title>Barbería · Sistema de citas</title>', '<title>Barbería · Vista previa</title>');

const salida = path.join(raiz, 'vista_previa.html');
fs.writeFileSync(salida, html);
console.log(`Generado ${salida} (${Math.round(html.length / 1024)} KB)`);
