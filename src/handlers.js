'use strict';

// Lógica de la API. Cada handler recibe { user, params, query, body, repos }
// y devuelve { status, body }. Los datos críticos van a Supabase (repos.sql) y
// los datos flexibles o de alto volumen a Firestore (repos.nosql). La llave de
// correlación entre ambos motores es usuario_id / cita_id / barbero_id.

const { ErrorApi } = require('./errores');
const U = require('./util');

const ok = (body, status = 200) => ({ status, body });
const conAviso = (body, aviso) => (aviso ? { ...body, aviso } : body);

const ESTADOS = ['pendiente', 'confirmada', 'cancelada', 'completada'];
const EDITABLES = ['pendiente', 'confirmada'];
const METODOS_PAGO = ['efectivo', 'tarjeta', 'transferencia'];
const AVISO_FIRESTORE = 'La operación se guardó en Supabase, pero no se pudo registrar la notificación o la bitácora en Firestore.';

// Los efectos en Firestore (notificaciones y bitácora) ocurren DESPUÉS de guardar en SQL.
// Si Firestore falla, el dato crítico ya está a salvo y solo se devuelve un aviso.
async function efectos(fn) {
  try { await fn(); return null; } catch (e) {
    console.error('[Firestore]', e.message);
    return AVISO_FIRESTORE;
  }
}

const bitacora = (ctx, accion, detalle) =>
  ctx.repos.nosql.registrarActividad({ usuario_id: ctx.user.id_usuario, accion, detalle });

function idParam(ctx, nombre = 'id') {
  const n = U.entero(ctx.params[nombre]);
  if (n === null || n <= 0) throw new ErrorApi(400, 'Identificador inválido');
  return n;
}

// ---------------------------------------------------------------- sistema y sesión

async function salud(ctx) {
  const prueba = (p) => p.then(() => true, () => false);
  const [supabase, firestore] = await Promise.all([
    prueba(ctx.repos.sql.ping()), prueba(ctx.repos.nosql.ping()),
  ]);
  return ok({ api: true, supabase, firestore }, supabase && firestore ? 200 : 503);
}

async function login(ctx) {
  const correo = U.correo(ctx.body.correo);
  const { password } = ctx.body;
  if (!correo || typeof password !== 'string' || !password) {
    throw new ErrorApi(400, 'Escribe tu correo y tu contraseña');
  }
  const token = await ctx.repos.sql.iniciarSesion(correo, password);
  const user = await ctx.repos.sql.usuarioPorToken(token);
  if (!user) throw new ErrorApi(403, 'Tu cuenta de acceso no está ligada a un usuario del sistema');
  await efectos(() => bitacora({ ...ctx, user }, 'inicio_sesion', { rol: user.rol }));
  return ok({ token, usuario: user });
}

async function registro(ctx) {
  const b = ctx.body;
  const nombre = U.texto(b.nombre, 80);
  const apellidos = U.texto(b.apellidos, 80);
  const correo = U.correo(b.correo);
  const telefono = b.telefono ? String(b.telefono).replace(/\D/g, '') : null;
  if (!nombre || !apellidos) throw new ErrorApi(400, 'Nombre y apellidos son obligatorios');
  if (!correo) throw new ErrorApi(400, 'Escribe un correo válido');
  if (telefono && !/^\d{10}$/.test(telefono)) throw new ErrorApi(400, 'El teléfono debe tener 10 dígitos');
  if (typeof b.password !== 'string' || b.password.length < 8) {
    throw new ErrorApi(400, 'La contraseña debe tener al menos 8 caracteres');
  }
  const usuario = await ctx.repos.sql.registrarCliente({
    nombre, apellidos, correo, telefono, password: b.password,
  });
  await efectos(() => ctx.repos.nosql.registrarActividad({
    usuario_id: usuario.id_usuario, accion: 'registro', detalle: { rol: 'cliente' },
  }));
  return ok({ usuario }, 201);
}

const me = async (ctx) => ok(ctx.user);

// ---------------------------------------------------------------- catálogos (SQL)

const listarServicios = async (ctx) =>
  ok(await ctx.repos.sql.listarServicios({ soloActivos: ctx.user.rol !== 'admin' }));

function validarServicio(b, parcial) {
  const c = {};
  if (!parcial || b.nombre_servicio !== undefined) {
    const n = U.texto(b.nombre_servicio, 60);
    if (!n) throw new ErrorApi(400, 'El nombre del servicio es obligatorio');
    c.nombre_servicio = n;
  }
  if (b.descripcion !== undefined) c.descripcion = U.texto(b.descripcion, 300);
  if (!parcial || b.duracion_min !== undefined) {
    const d = U.entero(b.duracion_min);
    if (d === null || d <= 0 || d > 480) throw new ErrorApi(400, 'La duración debe ser un entero entre 1 y 480 minutos');
    c.duracion_min = d;
  }
  if (!parcial || b.precio !== undefined) {
    const p = U.numero(b.precio);
    if (p === null || p < 0 || p > 99999) throw new ErrorApi(400, 'El precio debe ser un número entre 0 y 99,999');
    c.precio = Math.round(p * 100) / 100;
  }
  if (b.activo !== undefined) {
    if (typeof b.activo !== 'boolean') throw new ErrorApi(400, 'El campo activo debe ser verdadero o falso');
    c.activo = b.activo;
  }
  return c;
}

async function crearServicio(ctx) {
  return ok(await ctx.repos.sql.crearServicio(validarServicio(ctx.body, false)), 201);
}

async function actualizarServicio(ctx) {
  const id = idParam(ctx);
  const cambios = validarServicio(ctx.body, true);
  if (!Object.keys(cambios).length) throw new ErrorApi(400, 'No hay cambios que guardar');
  return ok(await ctx.repos.sql.actualizarServicio(id, cambios));
}

async function eliminarServicio(ctx) {
  await ctx.repos.sql.eliminarServicio(idParam(ctx));
  return ok({ ok: true });
}

const listarBarberos = async (ctx) =>
  ok(await ctx.repos.sql.listarBarberos({ soloActivos: ctx.user.rol !== 'admin' }));

const listarUsuarios = async (ctx) => ok(await ctx.repos.sql.listarUsuarios());

async function disponibilidad(ctx) {
  const id_barbero = U.entero(ctx.query.id_barbero);
  const { fecha } = ctx.query;
  if (!id_barbero || !U.esFecha(fecha)) throw new ErrorApi(400, 'Indica id_barbero y fecha (AAAA-MM-DD)');
  const horas = await ctx.repos.sql.horasOcupadas(id_barbero, fecha);
  return ok({ id_barbero, fecha, ocupadas: horas.map(U.hhmm) });
}

// ---------------------------------------------------------------- citas (SQL + NoSQL)

async function cargarCita(ctx, id) {
  const cita = await ctx.repos.sql.obtenerCita(id);
  if (!cita) throw new ErrorApi(404, 'La cita no existe');
  const { user } = ctx;
  const permitido = user.rol === 'admin'
    || (user.rol === 'cliente' && cita.id_cliente === user.id_usuario)
    || (user.rol === 'barbero' && user.id_barbero != null && cita.id_barbero === user.id_barbero);
  if (!permitido) throw new ErrorApi(403, 'No tienes acceso a esta cita');
  return cita;
}

function validarFechaHora(fecha, hora) {
  if (!U.esFecha(fecha)) throw new ErrorApi(400, 'La fecha debe tener el formato AAAA-MM-DD');
  if (!U.esHora(hora)) throw new ErrorApi(400, 'La hora debe tener el formato HH:MM');
  const hoy = U.hoy();
  if (fecha < hoy) throw new ErrorApi(400, 'No se pueden reservar citas en fechas pasadas');
  if (fecha === hoy && U.hhmm(hora) <= U.ahoraHHMM()) throw new ErrorApi(400, 'Ese horario de hoy ya pasó');
}

async function validarHorarioBarbero(ctx, id_barbero, hora) {
  const b = await ctx.repos.sql.obtenerBarbero(id_barbero);
  if (!b || !b.activo) throw new ErrorApi(400, 'El barbero no existe o no está activo');
  if (U.hhmm(hora) < U.hhmm(b.hora_inicio) || U.hhmm(hora) >= U.hhmm(b.hora_fin)) {
    throw new ErrorApi(400, `El barbero atiende de ${U.hhmm(b.hora_inicio)} a ${U.hhmm(b.hora_fin)}`);
  }
}

// Guarda una notificación para el cliente y, si quien actúa no es el barbero, también para él
async function avisar(ctx, cita, tipo, paraCliente, paraBarbero) {
  const datos = {
    cita_id: cita.id_cita, fecha: cita.fecha, hora: U.hhmm(cita.hora),
    servicio: cita.servicio, barbero: cita.barbero,
  };
  const nueva = (usuario_id, mensaje) => ctx.repos.nosql.crearNotificacion({
    usuario_id, tipo, mensaje, leida: false, datos_cita: datos,
  });
  await nueva(cita.id_cliente, paraCliente);
  const actuaElBarbero = ctx.user.rol === 'barbero' && ctx.user.id_barbero === cita.id_barbero;
  if (!actuaElBarbero) {
    const b = await ctx.repos.sql.obtenerBarbero(cita.id_barbero);
    if (b) await nueva(b.id_usuario, paraBarbero);
  }
}

async function listarCitas(ctx) {
  const { user, query } = ctx;
  const f = {};
  if (user.rol === 'cliente') f.id_cliente = user.id_usuario;
  else if (user.rol === 'barbero') {
    if (user.id_barbero == null) return ok([]);
    f.id_barbero = user.id_barbero;
  } else if (query.id_cliente) {
    if (!U.UUID.test(String(query.id_cliente))) throw new ErrorApi(400, 'id_cliente inválido');
    f.id_cliente = String(query.id_cliente);
  }
  if (query.estado) {
    if (!ESTADOS.includes(query.estado)) throw new ErrorApi(400, 'Estado inválido');
    f.estado = query.estado;
  }
  if (query.fecha) {
    if (!U.esFecha(query.fecha)) throw new ErrorApi(400, 'La fecha debe tener el formato AAAA-MM-DD');
    f.fecha = query.fecha;
  }
  return ok(await ctx.repos.sql.listarCitas(f));
}

// LEER: la cita sale de Supabase y su reseña de Firestore, cruzadas por cita_id
async function obtenerCita(ctx) {
  const id = idParam(ctx);
  const cita = await cargarCita(ctx, id);
  let resena = null;
  let aviso = null;
  try { resena = await ctx.repos.nosql.obtenerResena(id); } catch (e) {
    console.error('[Firestore]', e.message);
    aviso = 'No se pudo leer la reseña desde Firestore.';
  }
  return ok(conAviso({ ...cita, resena }, aviso));
}

// CREAR: cita + pago en una transacción SQL; luego notificaciones y bitácora en Firestore
async function crearCita(ctx) {
  const { user, body } = ctx;
  const id_barbero = U.entero(body.id_barbero);
  const id_servicio = U.entero(body.id_servicio);
  if (!id_barbero || !id_servicio) throw new ErrorApi(400, 'Elige un barbero y un servicio');
  validarFechaHora(body.fecha, body.hora);
  const metodo = body.metodo || 'efectivo';
  if (!METODOS_PAGO.includes(metodo)) throw new ErrorApi(400, 'Método de pago inválido');

  let id_cliente = user.id_usuario;
  if (user.rol === 'admin') {
    id_cliente = String(body.id_cliente || '');
    if (!U.UUID.test(id_cliente)) throw new ErrorApi(400, 'Elige el cliente de la cita');
  }

  const id = await ctx.repos.sql.crearCita({
    id_cliente, id_barbero, id_servicio, fecha: body.fecha, hora: U.hhmm(body.hora), metodo,
  });
  const cita = await ctx.repos.sql.obtenerCita(id);
  const cuando = U.fechaLarga(cita.fecha, cita.hora);
  const aviso = await efectos(async () => {
    await avisar(ctx, cita, 'cita_creada',
      `Recibimos tu solicitud de cita para el ${cuando}. Está pendiente de confirmación.`,
      `Nueva cita de ${cita.cliente} para el ${cuando} (${cita.servicio}).`);
    await bitacora(ctx, 'cita_creada', { cita_id: id, servicio: cita.servicio, barbero: cita.barbero });
  });
  return ok(conAviso({ cita }, aviso), 201);
}

async function cancelar(ctx, cita, motivoCrudo) {
  if (!EDITABLES.includes(cita.estado)) throw new ErrorApi(400, `No se puede cancelar una cita ${cita.estado}`);
  const motivo = U.texto(motivoCrudo, 200) || 'Sin motivo';
  await ctx.repos.sql.actualizarCita(cita.id_cita, { estado: 'cancelada' });
  const nueva = await ctx.repos.sql.obtenerCita(cita.id_cita);
  const cuando = U.fechaLarga(cita.fecha, cita.hora);
  const aviso = await efectos(async () => {
    await avisar(ctx, cita, 'cita_cancelada',
      `Tu cita del ${cuando} fue cancelada.`,
      `La cita de ${cita.cliente} del ${cuando} fue cancelada.`);
    await bitacora(ctx, 'cita_cancelada', { cita_id: cita.id_cita, motivo, cancelada_por: ctx.user.rol });
  });
  return ok(conAviso({ cita: nueva }, aviso));
}

// ACTUALIZAR: reprogramar (fecha/hora) y/o cambiar estado (confirmar, completar, cancelar)
async function actualizarCita(ctx) {
  const id = idParam(ctx);
  const cita = await cargarCita(ctx, id);
  const { user, body } = ctx;
  if (!EDITABLES.includes(cita.estado)) {
    throw new ErrorApi(400, `No se puede modificar una cita ${cita.estado}`);
  }
  if (body.estado === 'cancelada') return cancelar(ctx, cita, body.motivo);

  const cambios = {};
  let estadoNuevo = null;
  if (body.estado !== undefined) {
    if (user.rol === 'cliente') throw new ErrorApi(403, 'Los clientes solo pueden reprogramar o cancelar sus citas');
    if (!['confirmada', 'completada'].includes(body.estado)) throw new ErrorApi(400, 'Estado inválido');
    if (body.estado === cita.estado) throw new ErrorApi(400, `La cita ya está ${cita.estado}`);
    if (body.estado === 'completada' && cita.fecha > U.hoy()) {
      throw new ErrorApi(400, 'No se puede completar una cita que aún no ocurre');
    }
    estadoNuevo = body.estado;
    cambios.estado = estadoNuevo;
  }

  let reprogramada = false;
  if (body.fecha !== undefined || body.hora !== undefined) {
    const fecha = body.fecha ?? cita.fecha;
    const hora = body.hora ?? U.hhmm(cita.hora);
    validarFechaHora(fecha, hora);
    if (fecha === cita.fecha && U.hhmm(hora) === U.hhmm(cita.hora)) {
      throw new ErrorApi(400, 'La cita ya tiene esa fecha y hora');
    }
    await validarHorarioBarbero(ctx, cita.id_barbero, hora);
    cambios.fecha = fecha;
    cambios.hora = U.hhmm(hora);
    reprogramada = true;
  }
  if (!Object.keys(cambios).length) throw new ErrorApi(400, 'No hay cambios que guardar');

  await ctx.repos.sql.actualizarCita(id, cambios);
  if (estadoNuevo === 'completada') await ctx.repos.sql.marcarPagado(id);
  const nueva = await ctx.repos.sql.obtenerCita(id);

  const aviso = await efectos(async () => {
    if (reprogramada) {
      const cuando = U.fechaLarga(nueva.fecha, nueva.hora);
      await avisar(ctx, nueva, 'cita_reprogramada',
        `Tu cita fue reprogramada para el ${cuando}.`,
        `La cita de ${nueva.cliente} fue reprogramada para el ${cuando}.`);
      await bitacora(ctx, 'cita_reprogramada', {
        cita_id: id,
        anterior: { fecha: cita.fecha, hora: U.hhmm(cita.hora) },
        nueva: { fecha: nueva.fecha, hora: U.hhmm(nueva.hora) },
      });
    }
    if (estadoNuevo === 'confirmada') {
      const cuando = U.fechaLarga(nueva.fecha, nueva.hora);
      await avisar(ctx, nueva, 'cita_confirmada',
        `Tu cita fue confirmada para el ${cuando}.`,
        `Se confirmó la cita de ${nueva.cliente} para el ${cuando}.`);
      await bitacora(ctx, 'cita_confirmada', { cita_id: id, confirmada_por: user.rol });
    }
    if (estadoNuevo === 'completada') {
      await avisar(ctx, nueva, 'cita_completada',
        'Gracias por tu visita. Cuéntanos qué te pareció tu servicio.',
        `La cita de ${nueva.cliente} se marcó como completada.`);
      await bitacora(ctx, 'cita_completada', { cita_id: id, completada_por: user.rol });
    }
  });
  return ok(conAviso({ cita: nueva }, aviso));
}

// ELIMINAR: por defecto cancela la cita (borrado lógico). Con ?definitivo=true (solo admin)
// borra la cita y su pago en SQL y toda su huella en Firestore.
async function eliminarCita(ctx) {
  const id = idParam(ctx);
  const cita = await cargarCita(ctx, id);
  if (String(ctx.query.definitivo) !== 'true') return cancelar(ctx, cita, ctx.query.motivo);

  if (ctx.user.rol !== 'admin') throw new ErrorApi(403, 'Solo el administrador puede eliminar citas definitivamente');
  await ctx.repos.sql.eliminarCita(id);
  const aviso = await efectos(async () => {
    await ctx.repos.nosql.eliminarPorCita(id);
    await bitacora(ctx, 'cita_eliminada', { cita_id: id, cliente: cita.cliente });
  });
  return ok(conAviso({ ok: true }, aviso));
}

// ---------------------------------------------------------------- reseñas (NoSQL)

async function crearResena(ctx) {
  const b = ctx.body;
  const cita_id = U.entero(b.cita_id);
  if (!cita_id) throw new ErrorApi(400, 'Indica la cita que quieres reseñar');
  const calificacion = U.entero(b.calificacion);
  if (!calificacion || calificacion < 1 || calificacion > 5) throw new ErrorApi(400, 'La calificación debe ser de 1 a 5');

  const cita = await ctx.repos.sql.obtenerCita(cita_id);
  if (!cita) throw new ErrorApi(404, 'La cita no existe');
  if (cita.id_cliente !== ctx.user.id_usuario) throw new ErrorApi(403, 'Solo puedes reseñar tus propias citas');
  if (cita.estado !== 'completada') throw new ErrorApi(400, 'Solo se pueden reseñar citas completadas');

  const entrada = b.puntuaciones && typeof b.puntuaciones === 'object' ? b.puntuaciones : {};
  const puntuaciones = {};
  for (const k of ['puntualidad', 'trato', 'resultado']) {
    const v = entrada[k] === undefined ? calificacion : U.entero(entrada[k]);
    if (!v || v < 1 || v > 5) throw new ErrorApi(400, `La puntuación de ${k} debe ser de 1 a 5`);
    puntuaciones[k] = v;
  }

  const resena = await ctx.repos.nosql.crearResena({
    usuario_id: ctx.user.id_usuario, cita_id, barbero_id: cita.id_barbero, calificacion,
    comentario: U.texto(b.comentario, 500) || '', puntuaciones,
  });
  const aviso = await efectos(() => bitacora(ctx, 'resena_creada', { cita_id, calificacion }));
  return ok(conAviso({ resena }, aviso), 201);
}

async function listarResenas(ctx) {
  const filtro = {};
  if (ctx.query.barbero_id) {
    const n = U.entero(ctx.query.barbero_id);
    if (!n) throw new ErrorApi(400, 'barbero_id inválido');
    filtro.barbero_id = n;
  }
  const [lista, barberos] = await Promise.all([
    ctx.repos.nosql.listarResenas(filtro), ctx.repos.sql.listarBarberos({ soloActivos: false }),
  ]);
  const nombres = new Map(barberos.map((b) => [b.id_barbero, b.nombre]));
  return ok(lista.map((r) => ({
    ...r, barbero: nombres.get(r.barbero_id) || `Barbero ${r.barbero_id}`, mia: r.usuario_id === ctx.user.id_usuario,
  })));
}

async function eliminarResena(ctx) {
  const cita_id = idParam(ctx, 'cita_id');
  const r = await ctx.repos.nosql.obtenerResena(cita_id);
  if (!r) throw new ErrorApi(404, 'La reseña no existe');
  if (ctx.user.rol !== 'admin' && r.usuario_id !== ctx.user.id_usuario) {
    throw new ErrorApi(403, 'Solo puedes eliminar tus propias reseñas');
  }
  await ctx.repos.nosql.eliminarResena(cita_id);
  const aviso = await efectos(() => bitacora(ctx, 'resena_eliminada', { cita_id }));
  return ok(conAviso({ ok: true }, aviso));
}

// ---------------------------------------------------------------- notificaciones y actividad (NoSQL)

const listarNotificaciones = async (ctx) =>
  ok(await ctx.repos.nosql.listarNotificaciones(ctx.user.id_usuario));

async function marcarLeida(ctx) {
  const id = String(ctx.params.id);
  if (!/^[\w-]{1,100}$/.test(id)) throw new ErrorApi(400, 'Identificador inválido');
  await ctx.repos.nosql.marcarLeida(id, ctx.user.id_usuario);
  return ok({ ok: true });
}

async function listarActividad(ctx) {
  const [lista, usuarios] = await Promise.all([
    ctx.repos.nosql.listarActividad(100), ctx.repos.sql.listarUsuarios(),
  ]);
  const nombres = new Map(usuarios.map((u) => [u.id_usuario, `${u.nombre} ${u.apellidos}`]));
  return ok(lista.map((a) => ({ ...a, usuario: nombres.get(a.usuario_id) || 'Usuario desconocido' })));
}

module.exports = {
  salud, login, registro, me,
  listarServicios, crearServicio, actualizarServicio, eliminarServicio, listarBarberos, listarUsuarios,
  disponibilidad, listarCitas, obtenerCita, crearCita, actualizarCita, eliminarCita,
  crearResena, listarResenas, eliminarResena, listarNotificaciones, marcarLeida, listarActividad,
};
