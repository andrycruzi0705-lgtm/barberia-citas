'use strict';

const H = require('./handlers');

const TODOS = ['admin', 'barbero', 'cliente'];
const ADMIN = ['admin'];

// Tabla de endpoints REST y permisos por rol.
// publica: true  -> no requiere sesión.   roles: [...] -> roles autorizados.
module.exports = [
  // Estado del sistema y autenticación
  { metodo: 'GET',  ruta: '/api/salud',          publica: true, handler: H.salud },
  { metodo: 'POST', ruta: '/api/auth/login',     publica: true, handler: H.login },
  { metodo: 'POST', ruta: '/api/auth/registro',  publica: true, handler: H.registro },
  { metodo: 'GET',  ruta: '/api/me',             roles: TODOS, handler: H.me },

  // Catálogos (Supabase)
  { metodo: 'GET',    ruta: '/api/servicios',     roles: TODOS, handler: H.listarServicios },
  { metodo: 'POST',   ruta: '/api/servicios',     roles: ADMIN, handler: H.crearServicio },
  { metodo: 'PUT',    ruta: '/api/servicios/:id', roles: ADMIN, handler: H.actualizarServicio },
  { metodo: 'DELETE', ruta: '/api/servicios/:id', roles: ADMIN, handler: H.eliminarServicio },
  { metodo: 'GET',    ruta: '/api/barberos',      roles: TODOS, handler: H.listarBarberos },
  { metodo: 'GET',    ruta: '/api/usuarios',      roles: ADMIN, handler: H.listarUsuarios },

  // Citas: CRUD híbrido (Supabase + Firestore)
  { metodo: 'GET',    ruta: '/api/disponibilidad', roles: TODOS, handler: H.disponibilidad },
  { metodo: 'GET',    ruta: '/api/citas',          roles: TODOS, handler: H.listarCitas },
  { metodo: 'POST',   ruta: '/api/citas',          roles: ['admin', 'cliente'], handler: H.crearCita },
  { metodo: 'GET',    ruta: '/api/citas/:id',      roles: TODOS, handler: H.obtenerCita },
  { metodo: 'PUT',    ruta: '/api/citas/:id',      roles: TODOS, handler: H.actualizarCita },
  { metodo: 'DELETE', ruta: '/api/citas/:id',      roles: TODOS, handler: H.eliminarCita },

  // Reseñas, notificaciones y actividad (Firestore)
  { metodo: 'GET',    ruta: '/api/resenas',           roles: TODOS, handler: H.listarResenas },
  { metodo: 'POST',   ruta: '/api/resenas',           roles: ['cliente'], handler: H.crearResena },
  { metodo: 'DELETE', ruta: '/api/resenas/:cita_id',  roles: ['admin', 'cliente'], handler: H.eliminarResena },
  { metodo: 'GET',    ruta: '/api/notificaciones',    roles: TODOS, handler: H.listarNotificaciones },
  { metodo: 'PUT',    ruta: '/api/notificaciones/:id/leida', roles: TODOS, handler: H.marcarLeida },
  { metodo: 'GET',    ruta: '/api/actividad',         roles: ADMIN, handler: H.listarActividad },
];
