'use strict';

// Servidor web: sirve la interfaz (carpeta public/) y expone la API REST (/api/*).
// Toda la lógica está en src/; este archivo solo conecta Express con el núcleo.

const fs = require('fs');
const path = require('path');
const express = require('express');
const { crearNucleo } = require('./src/nucleo');

function leerCuentaFirebase() {
  let crudo = process.env.FIREBASE_SERVICE_ACCOUNT; // JSON completo (así se configura en Render)
  if (!crudo) {
    const archivo = path.resolve(__dirname, process.env.FIREBASE_KEY_FILE || 'serviceAccountKey.json');
    if (!fs.existsSync(archivo)) {
      console.error(`No se encontró la llave de Firebase (${archivo}).\n`
        + 'Pon serviceAccountKey.json en esta carpeta o define FIREBASE_SERVICE_ACCOUNT.');
      process.exit(1);
    }
    crudo = fs.readFileSync(archivo, 'utf8');
  }
  const cuenta = JSON.parse(crudo);
  cuenta.private_key = cuenta.private_key.replace(/\\n/g, '\n'); // por si el panel escapó los saltos de línea
  return cuenta;
}

function cargarRepos() {
  if (process.argv.includes('--demo')) {
    console.log('MODO DEMO: datos en memoria, sin nube. Solo para probar la interfaz en tu computadora.');
    return require('./src/repos/memoria').crearMemoria();
  }
  const faltan = ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY'].filter((k) => !process.env[k]);
  if (faltan.length) {
    console.error(`Faltan variables de entorno: ${faltan.join(', ')}.\nCopia .env.example a .env y complétalo.`);
    process.exit(1);
  }
  const { crearRepoSql } = require('./src/repos/sql');
  const { crearRepoNoSql } = require('./src/repos/nosql');
  return {
    sql: crearRepoSql({
      url: process.env.SUPABASE_URL,
      serviceKey: process.env.SUPABASE_SERVICE_ROLE_KEY,
      anonKey: process.env.SUPABASE_ANON_KEY,
    }),
    nosql: crearRepoNoSql({ cuenta: leerCuentaFirebase() }),
  };
}

const nucleo = crearNucleo(cargarRepos());
const app = express();

app.disable('x-powered-by');
app.use((req, res, next) => {
  res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'same-origin' });
  next();
});
app.use(express.json({ limit: '100kb' }));

app.all('/api/*', async (req, res) => {
  const r = await nucleo.ejecutar({
    metodo: req.method, ruta: req.path, query: req.query, headers: req.headers, body: req.body,
  });
  console.log(`${req.method} ${req.path} -> ${r.status}`);
  res.status(r.status).json(r.body);
});

app.use(express.static(path.join(__dirname, 'public')));

// JSON mal formado y otros errores de Express
app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
  const status = err.status || 500;
  res.status(status).json({ error: status === 400 ? 'JSON inválido' : 'Error interno del servidor' });
});

const PUERTO = process.env.PORT || 3000;
app.listen(PUERTO, () => console.log(`Servidor listo en http://localhost:${PUERTO}`));
