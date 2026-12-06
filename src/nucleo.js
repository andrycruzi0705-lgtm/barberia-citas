'use strict';

const { ErrorApi, ErrorNegocio, STATUS } = require('./errores');
const RUTAS = require('./rutas');

// Convierte "/api/citas/:id" en una expresión regular con sus nombres de parámetro
const compiladas = RUTAS.map((def) => {
  const nombres = [];
  const patron = def.ruta.replace(/:([a-z_]+)/gi, (_, n) => { nombres.push(n); return '([^/]+)'; });
  return { def, nombres, regex: new RegExp(`^${patron}/?$`) };
});

function coincidir(metodo, ruta) {
  let existe = false;
  for (const r of compiladas) {
    const m = r.regex.exec(ruta);
    if (!m) continue;
    existe = true;
    if (r.def.metodo !== metodo) continue;
    const params = {};
    r.nombres.forEach((n, i) => {
      try { params[n] = decodeURIComponent(m[i + 1]); } catch { throw new ErrorApi(400, 'Ruta inválida'); }
    });
    return { def: r.def, params };
  }
  if (existe) throw new ErrorApi(405, 'Método no permitido');
  return null;
}

// El núcleo recibe una petición ya "aplanada" y devuelve { status, body }.
// Express (server.js) y las pruebas usan exactamente este mismo código.
function crearNucleo(repos) {
  async function ejecutar({ metodo, ruta, query = {}, headers = {}, body = {} }) {
    try {
      const m = coincidir(metodo, ruta);
      if (!m) throw new ErrorApi(404, 'Ruta no encontrada');

      let user = null;
      if (!m.def.publica) {
        const token = /^Bearer\s+(.+)$/i.exec(headers.authorization || '')?.[1];
        if (!token) throw new ErrorApi(401, 'Inicia sesión para continuar');
        user = await repos.sql.usuarioPorToken(token);
        if (!user) throw new ErrorApi(401, 'Sesión inválida o expirada');
        if (m.def.roles && !m.def.roles.includes(user.rol)) {
          throw new ErrorApi(403, `El rol "${user.rol}" no tiene permiso para esta acción`);
        }
      }

      const cuerpo = body && typeof body === 'object' && !Array.isArray(body) ? body : {};
      return await m.def.handler({ user, params: m.params, query, body: cuerpo, headers, repos });
    } catch (e) {
      if (e instanceof ErrorApi) return { status: e.status, body: { error: e.message } };
      if (e instanceof ErrorNegocio) return { status: STATUS[e.codigo] || 400, body: { error: e.message } };
      console.error('[Error interno]', e);
      return { status: 500, body: { error: 'Error interno del servidor' } };
    }
  }

  return { ejecutar };
}

module.exports = { crearNucleo };
