'use strict';

// Bases de datos EN MEMORIA con la misma interfaz que repos/sql.js y repos/nosql.js.
// Solo sirven para las pruebas automáticas y para "npm run demo" (probar la interfaz
// sin conectarse a la nube). El sistema real usa Supabase y Firestore.

const { ErrorNegocio } = require('../errores');
const U = require('../util');

const PASSWORD_DEMO = 'Barberia#2026';

function crearMemoria({ hoy = U.hoy() } = {}) {
  const suma = (dias) => {
    const [y, m, d] = hoy.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d + dias)).toISOString().slice(0, 10);
  };
  const ahora = () => new Date().toISOString();

  // ------------------------------------------------------------------ SQL
  const roles = [
    { id_rol: 1, nombre_rol: 'admin' }, { id_rol: 2, nombre_rol: 'barbero' }, { id_rol: 3, nombre_rol: 'cliente' },
  ];
  const usuarios = [
    ['a0000000-0000-4000-8000-000000000001', 'Mariana', 'López Ruiz', 'admin@barberia.test', '5512340001', 1],
    ['b0000000-0000-4000-8000-000000000001', 'Luis', 'Ramírez Soto', 'luis@barberia.test', '5512340011', 2],
    ['b0000000-0000-4000-8000-000000000002', 'Diego', 'Torres Vega', 'diego@barberia.test', '5512340012', 2],
    ['b0000000-0000-4000-8000-000000000003', 'Marco', 'Hernández Díaz', 'marco@barberia.test', '5512340013', 2],
    ['c0000000-0000-4000-8000-000000000001', 'Carlos', 'Mendoza Parra', 'carlos@correo.test', '5598760001', 3],
    ['c0000000-0000-4000-8000-000000000002', 'Sofía', 'Vargas León', 'sofia@correo.test', '5598760002', 3],
    ['c0000000-0000-4000-8000-000000000003', 'Jorge', 'Salinas Cano', 'jorge@correo.test', '5598760003', 3],
    ['c0000000-0000-4000-8000-000000000004', 'Valeria', 'Cruz Ibarra', 'valeria@correo.test', '5598760004', 3],
    ['c0000000-0000-4000-8000-000000000005', 'Ricardo', 'Peña Montes', 'ricardo@correo.test', '5598760005', 3],
  ].map(([id_usuario, nombre, apellidos, correo, telefono, id_rol]) => (
    { id_usuario, nombre, apellidos, correo, telefono, id_rol, creado_en: ahora() }));
  const barberos = [
    { id_barbero: 1, id_usuario: usuarios[1].id_usuario, especialidad: 'Corte clásico y fade', hora_inicio: '10:00', hora_fin: '19:00', activo: true },
    { id_barbero: 2, id_usuario: usuarios[2].id_usuario, especialidad: 'Barba y perfilado', hora_inicio: '11:00', hora_fin: '20:00', activo: true },
    { id_barbero: 3, id_usuario: usuarios[3].id_usuario, especialidad: 'Corte moderno y color', hora_inicio: '10:00', hora_fin: '18:00', activo: true },
  ];
  const servicios = [
    [1, 'Corte clásico', 'Corte a tijera o máquina con acabado clásico', 30, 150],
    [2, 'Corte fade', 'Corte degradado con máquina y navaja', 45, 180],
    [3, 'Arreglo de barba', 'Perfilado y recorte de barba', 30, 120],
    [4, 'Corte + barba', 'Paquete de corte y arreglo de barba', 60, 250],
    [5, 'Afeitado clásico', 'Afeitado con toalla caliente y navaja', 30, 140],
    [6, 'Tinte', 'Aplicación de color con lavado incluido', 90, 400],
  ].map(([id_servicio, nombre_servicio, descripcion, duracion_min, precio]) => (
    { id_servicio, nombre_servicio, descripcion, duracion_min, precio, activo: true }));
  const U_ = (n) => usuarios[n].id_usuario; // 4..8 = clientes
  const citas = [
    [1, U_(4), 1, 1, suma(-10), '10:00', 'completada'],
    [2, U_(5), 2, 3, suma(-10), '12:00', 'completada'],
    [3, U_(6), 3, 2, suma(-9), '11:00', 'completada'],
    [4, U_(7), 1, 4, suma(-8), '16:00', 'completada'],
    [5, U_(8), 2, 5, suma(-7), '13:00', 'cancelada'],
    [6, U_(4), 3, 6, suma(-6), '15:00', 'completada'],
    [7, U_(5), 1, 2, hoy, '10:30', 'confirmada'],
    [8, U_(6), 2, 4, hoy, '17:00', 'confirmada'],
    [9, U_(7), 3, 1, suma(1), '12:00', 'pendiente'],
    [10, U_(8), 1, 3, suma(1), '10:00', 'pendiente'],
  ].map(([id_cita, id_cliente, id_barbero, id_servicio, fecha, hora, estado]) => (
    { id_cita, id_cliente, id_barbero, id_servicio, fecha, hora: `${hora}:00`, estado }));
  const pagos = citas.filter((c) => c.estado !== 'cancelada').map((c, i) => ({
    id_pago: i + 1, id_cita: c.id_cita,
    monto: servicios.find((s) => s.id_servicio === c.id_servicio).precio,
    metodo: ['efectivo', 'tarjeta', 'transferencia'][i % 3],
    estado_pago: c.estado === 'completada' ? 'pagado' : 'pendiente',
    fecha_pago: c.estado === 'completada' ? ahora() : null,
  }));
  const contrasenas = new Map();   // correo -> contraseña de cuentas registradas
  const sesiones = new Map();      // token -> id_usuario
  let sigCita = 11; let sigPago = pagos.length + 1; let sigServicio = 7; let sigToken = 1;

  const rolDe = (u) => roles.find((r) => r.id_rol === u.id_rol).nombre_rol;
  const nombreDe = (id) => { const u = usuarios.find((x) => x.id_usuario === id); return `${u.nombre} ${u.apellidos}`; };
  const perfil = (u) => {
    const rol = rolDe(u);
    const b = rol === 'barbero' ? barberos.find((x) => x.id_usuario === u.id_usuario) : null;
    return {
      id_usuario: u.id_usuario, nombre: u.nombre, apellidos: u.apellidos, correo: u.correo,
      telefono: u.telefono, rol, id_barbero: b ? b.id_barbero : null,
    };
  };
  const vista = (c) => {
    const s = servicios.find((x) => x.id_servicio === c.id_servicio);
    const b = barberos.find((x) => x.id_barbero === c.id_barbero);
    const p = pagos.find((x) => x.id_cita === c.id_cita);
    return {
      id_cita: c.id_cita, fecha: c.fecha, hora: c.hora, estado: c.estado,
      id_cliente: c.id_cliente, cliente: nombreDe(c.id_cliente),
      id_barbero: c.id_barbero, barbero: nombreDe(b.id_usuario),
      id_servicio: c.id_servicio, servicio: s.nombre_servicio, duracion_min: s.duracion_min,
      monto: p ? p.monto : null, metodo: p ? p.metodo : null, estado_pago: p ? p.estado_pago : null,
    };
  };
  const ocupa = (c, id_barbero, fecha, hora, ignorar) =>
    c.id_cita !== ignorar && c.estado !== 'cancelada' && c.id_barbero === id_barbero && c.fecha === fecha && c.hora === hora;
  const aBarbero = (b) => ({
    id_barbero: b.id_barbero, id_usuario: b.id_usuario, nombre: nombreDe(b.id_usuario),
    especialidad: b.especialidad, hora_inicio: b.hora_inicio, hora_fin: b.hora_fin, activo: b.activo,
  });

  const sql = {
    async ping() {},

    async iniciarSesion(correo, password) {
      const u = usuarios.find((x) => x.correo === correo);
      const valida = u && (contrasenas.get(correo) ?? PASSWORD_DEMO) === password;
      if (!valida) throw new ErrorNegocio('CREDENCIALES', 'Correo o contraseña incorrectos');
      const token = `tok_${sigToken++}`;
      sesiones.set(token, u.id_usuario);
      return token;
    },
    async usuarioPorToken(token) {
      const id = sesiones.get(token);
      const u = id && usuarios.find((x) => x.id_usuario === id);
      return u ? perfil(u) : null;
    },
    async registrarCliente({ nombre, apellidos, correo, telefono, password }) {
      if (usuarios.some((u) => u.correo === correo)) throw new ErrorNegocio('DUPLICADO', 'Ya existe una cuenta con ese correo');
      const u = {
        id_usuario: `d0000000-0000-4000-8000-${String(usuarios.length + 1).padStart(12, '0')}`,
        nombre, apellidos, correo, telefono, id_rol: 3, creado_en: ahora(),
      };
      usuarios.push(u);
      contrasenas.set(correo, password);
      return perfil(u);
    },
    async listarUsuarios() {
      return usuarios.map((u) => ({ ...perfil(u), creado_en: u.creado_en }))
        .map(({ id_barbero, ...resto }) => resto);
    },

    async listarServicios({ soloActivos }) {
      return servicios.filter((s) => !soloActivos || s.activo).map((s) => ({ ...s }));
    },
    async crearServicio(c) {
      if (servicios.some((s) => s.nombre_servicio === c.nombre_servicio)) throw new ErrorNegocio('DUPLICADO', 'Ya existe un servicio con ese nombre');
      const s = { id_servicio: sigServicio++, descripcion: null, activo: true, ...c };
      servicios.push(s);
      return { ...s };
    },
    async actualizarServicio(id, c) {
      const s = servicios.find((x) => x.id_servicio === id);
      if (!s) throw new ErrorNegocio('NO_ENCONTRADO', 'El servicio no existe');
      if (c.nombre_servicio && servicios.some((x) => x !== s && x.nombre_servicio === c.nombre_servicio)) {
        throw new ErrorNegocio('DUPLICADO', 'Ya existe un servicio con ese nombre');
      }
      Object.assign(s, c);
      return { ...s };
    },
    async eliminarServicio(id) {
      const i = servicios.findIndex((x) => x.id_servicio === id);
      if (i < 0) throw new ErrorNegocio('NO_ENCONTRADO', 'El servicio no existe');
      if (citas.some((c) => c.id_servicio === id)) {
        throw new ErrorNegocio('REFERENCIADO', 'El servicio tiene citas registradas: desactívalo en lugar de eliminarlo');
      }
      servicios.splice(i, 1);
    },

    async listarBarberos({ soloActivos }) {
      return barberos.filter((b) => !soloActivos || b.activo).map(aBarbero);
    },
    async obtenerBarbero(id) {
      const b = barberos.find((x) => x.id_barbero === id);
      return b ? aBarbero(b) : null;
    },

    async listarCitas(f) {
      return citas.filter((c) => Object.entries(f).every(([k, v]) => c[k] === v))
        .map(vista)
        .sort((a, b) => `${b.fecha} ${b.hora}`.localeCompare(`${a.fecha} ${a.hora}`));
    },
    async obtenerCita(id) {
      const c = citas.find((x) => x.id_cita === id);
      return c ? vista(c) : null;
    },
    // Replica las reglas de la función SQL crear_cita_con_pago
    async crearCita({ id_cliente, id_barbero, id_servicio, fecha, hora, metodo }) {
      const b = barberos.find((x) => x.id_barbero === id_barbero);
      if (!b || !b.activo) throw new ErrorNegocio('REGLA', `El barbero ${id_barbero} no existe o no está activo`);
      if (hora < b.hora_inicio || hora >= b.hora_fin) {
        throw new ErrorNegocio('REGLA', `La hora ${hora}:00 está fuera del horario del barbero (${b.hora_inicio}:00 a ${b.hora_fin}:00)`);
      }
      if (fecha < hoy) throw new ErrorNegocio('REGLA', 'No se pueden reservar citas en fechas pasadas');
      const s = servicios.find((x) => x.id_servicio === id_servicio && x.activo);
      if (!s) throw new ErrorNegocio('REGLA', `El servicio ${id_servicio} no existe o no está activo`);
      if (!usuarios.some((u) => u.id_usuario === id_cliente)) throw new ErrorNegocio('REGLA', 'El cliente, el barbero o el servicio no existen');
      if (citas.some((c) => ocupa(c, id_barbero, fecha, `${hora}:00`))) {
        throw new ErrorNegocio('DUPLICADO', 'Ese horario ya está ocupado con otra cita');
      }
      const c = { id_cita: sigCita++, id_cliente, id_barbero, id_servicio, fecha, hora: `${hora}:00`, estado: 'pendiente' };
      citas.push(c);
      pagos.push({ id_pago: sigPago++, id_cita: c.id_cita, monto: s.precio, metodo, estado_pago: 'pendiente', fecha_pago: null });
      return c.id_cita;
    },
    async actualizarCita(id, cambios) {
      const c = citas.find((x) => x.id_cita === id);
      const nuevo = { ...c, ...cambios };
      if (cambios.hora) nuevo.hora = `${cambios.hora}:00`;
      if (nuevo.estado !== 'cancelada' && citas.some((o) => ocupa(o, nuevo.id_barbero, nuevo.fecha, nuevo.hora, id))) {
        throw new ErrorNegocio('DUPLICADO', 'Ese horario ya está ocupado con otra cita');
      }
      Object.assign(c, nuevo);
    },
    async eliminarCita(id) {
      const i = citas.findIndex((x) => x.id_cita === id);
      if (i >= 0) citas.splice(i, 1);
      const j = pagos.findIndex((p) => p.id_cita === id);
      if (j >= 0) pagos.splice(j, 1);
    },
    async marcarPagado(id_cita) {
      const p = pagos.find((x) => x.id_cita === id_cita);
      if (p) { p.estado_pago = 'pagado'; p.fecha_pago = ahora(); }
    },
    async horasOcupadas(id_barbero, fecha) {
      return citas.filter((c) => c.estado !== 'cancelada' && c.id_barbero === id_barbero && c.fecha === fecha).map((c) => c.hora);
    },
  };

  // ------------------------------------------------------------------ NoSQL
  const col = { notificaciones: new Map(), resenas: new Map(), actividad: new Map() };
  let sigDoc = 1;
  const sembrar = (coleccion, id, doc) => col[coleccion].set(id, doc);
  const iso = (dias, hora = '12:00:00') => `${suma(dias)}T${hora}Z`;
  const cli = (n) => usuarios[n].id_usuario;

  sembrar('resenas', 'resena_cita_1', { usuario_id: cli(4), cita_id: 1, barbero_id: 1, calificacion: 5, comentario: 'Excelente corte y muy puntual.', puntuaciones: { puntualidad: 5, trato: 5, resultado: 5 }, creado_en: iso(-10, '17:00:00') });
  sembrar('resenas', 'resena_cita_2', { usuario_id: cli(5), cita_id: 2, barbero_id: 2, calificacion: 4, comentario: 'La barba quedó muy bien perfilada.', puntuaciones: { puntualidad: 4, trato: 5, resultado: 4 }, creado_en: iso(-10, '19:00:00') });
  sembrar('resenas', 'resena_cita_3', { usuario_id: cli(6), cita_id: 3, barbero_id: 3, calificacion: 5, comentario: 'El fade quedó exactamente como lo pedí.', puntuaciones: { puntualidad: 5, trato: 4, resultado: 5 }, creado_en: iso(-9, '18:00:00') });
  sembrar('notificaciones', 'notif_cita_4', { usuario_id: cli(7), tipo: 'cita_completada', mensaje: 'Gracias por tu visita. Cuéntanos qué te pareció tu servicio.', leida: false, datos_cita: { cita_id: 4, fecha: suma(-8), hora: '16:00', servicio: 'Corte + barba', barbero: 'Luis Ramírez Soto' }, creado_en: iso(-8, '23:00:00') });
  sembrar('notificaciones', 'notif_cita_7', { usuario_id: cli(5), tipo: 'cita_confirmada', mensaje: 'Tu cita fue confirmada.', leida: false, datos_cita: { cita_id: 7, fecha: hoy, hora: '10:30', servicio: 'Corte fade', barbero: 'Luis Ramírez Soto' }, creado_en: iso(-1, '16:00:00') });
  sembrar('actividad', 'act_01', { usuario_id: cli(4), accion: 'inicio_sesion', detalle: { rol: 'cliente' }, creado_en: iso(-10, '15:50:00') });
  sembrar('actividad', 'act_02', { usuario_id: cli(8), accion: 'cita_cancelada', detalle: { cita_id: 5, motivo: 'Cambio de planes', cancelada_por: 'cliente' }, creado_en: iso(-8, '14:55:00') });

  const crecer = (doc) => ({ ...doc, creado_en: ahora() });
  const comoLista = (m) => [...m.entries()].map(([id, d]) => ({ id, ...d }));
  const nuevoPrimero = (a, b) => String(b.creado_en).localeCompare(String(a.creado_en));

  const nosql = {
    async ping() {},

    async crearNotificacion(doc) { const id = `notif_${sigDoc++}`; col.notificaciones.set(id, crecer(doc)); return id; },
    async listarNotificaciones(usuario_id) {
      return comoLista(col.notificaciones).filter((n) => n.usuario_id === usuario_id).sort(nuevoPrimero).slice(0, 50);
    },
    async marcarLeida(id, usuario_id) {
      const n = col.notificaciones.get(id);
      if (!n || n.usuario_id !== usuario_id) throw new ErrorNegocio('NO_ENCONTRADO', 'La notificación no existe');
      n.leida = true;
    },

    async registrarActividad({ usuario_id, accion, detalle }) {
      col.actividad.set(`act_${sigDoc++}`, crecer({ usuario_id, accion, detalle }));
    },
    async listarActividad(limite) { return comoLista(col.actividad).sort(nuevoPrimero).slice(0, limite); },

    async crearResena(doc) {
      const id = `resena_cita_${doc.cita_id}`;
      if (col.resenas.has(id)) throw new ErrorNegocio('DUPLICADO', 'Esta cita ya tiene una reseña');
      col.resenas.set(id, crecer(doc));
      return { id, ...col.resenas.get(id) };
    },
    async obtenerResena(cita_id) {
      const id = `resena_cita_${cita_id}`;
      return col.resenas.has(id) ? { id, ...col.resenas.get(id) } : null;
    },
    async listarResenas({ barbero_id } = {}) {
      return comoLista(col.resenas).filter((r) => !barbero_id || r.barbero_id === barbero_id).sort(nuevoPrimero);
    },
    async eliminarResena(cita_id) { col.resenas.delete(`resena_cita_${cita_id}`); },

    async eliminarPorCita(cita_id) {
      for (const [id, d] of col.notificaciones) if (d.datos_cita && d.datos_cita.cita_id === cita_id) col.notificaciones.delete(id);
      for (const [id, d] of col.actividad) if (d.detalle && d.detalle.cita_id === cita_id) col.actividad.delete(id);
      for (const [id, d] of col.resenas) if (d.cita_id === cita_id) col.resenas.delete(id);
    },
  };

  // `datos` expone el estado interno para las pruebas (no lo usa la aplicación)
  return { sql, nosql, datos: { citas, pagos, servicios, col } };
}

module.exports = { crearMemoria, PASSWORD_DEMO };
