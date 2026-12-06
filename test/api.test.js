'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { crearMemoria, PASSWORD_DEMO } = require('../src/repos/memoria');
const { crearNucleo } = require('../src/nucleo');
const U = require('../src/util');

const HOY = U.hoy();
const suma = (dias) => {
  const [y, m, d] = HOY.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + dias)).toISOString().slice(0, 10);
};
const CARLOS = 'c0000000-0000-4000-8000-000000000001';
const SOFIA = 'c0000000-0000-4000-8000-000000000002';

function iniciar() {
  const mem = crearMemoria();
  const nucleo = crearNucleo(mem);
  const llamar = (metodo, ruta, { token, body, query } = {}) => nucleo.ejecutar({
    metodo, ruta, query: query || {}, headers: token ? { authorization: `Bearer ${token}` } : {}, body: body || {},
  });
  const entrar = async (correo) => {
    const r = await llamar('POST', '/api/auth/login', { body: { correo, password: PASSWORD_DEMO } });
    assert.equal(r.status, 200, `login de ${correo}`);
    return r.body.token;
  };
  return { mem, llamar, entrar };
}

const notifsDe = (mem, usuario) => [...mem.datos.col.notificaciones.values()].filter((n) => n.usuario_id === usuario);
const actividad = (mem, accion) => [...mem.datos.col.actividad.values()].filter((a) => a.accion === accion);

// ------------------------------------------------------------------ sesión y permisos

test('login correcto devuelve token y perfil; deja huella en la bitácora de Firestore', async () => {
  const { mem, llamar } = iniciar();
  const r = await llamar('POST', '/api/auth/login', { body: { correo: 'carlos@correo.test', password: PASSWORD_DEMO } });
  assert.equal(r.status, 200);
  assert.equal(r.body.usuario.rol, 'cliente');
  assert.ok(r.body.token);
  assert.equal(actividad(mem, 'inicio_sesion').length, 2); // 1 de la semilla + este
});

test('login con contraseña incorrecta o sin datos falla', async () => {
  const { llamar } = iniciar();
  assert.equal((await llamar('POST', '/api/auth/login', { body: { correo: 'carlos@correo.test', password: 'mala' } })).status, 401);
  assert.equal((await llamar('POST', '/api/auth/login', { body: {} })).status, 400);
});

test('sin token o con token inválido no se accede a la API', async () => {
  const { llamar } = iniciar();
  assert.equal((await llamar('GET', '/api/citas')).status, 401);
  assert.equal((await llamar('GET', '/api/citas', { token: 'falso' })).status, 401);
});

test('rutas inexistentes dan 404 y métodos no permitidos 405; /api/salud es pública', async () => {
  const { llamar } = iniciar();
  assert.equal((await llamar('GET', '/api/nada')).status, 404);
  assert.equal((await llamar('PATCH', '/api/citas')).status, 405);
  const s = await llamar('GET', '/api/salud');
  assert.deepEqual(s.body, { api: true, supabase: true, firestore: true });
});

test('permisos por rol: el cliente no administra ni ve la bitácora; el barbero no crea citas', async () => {
  const { llamar, entrar } = iniciar();
  const cliente = await entrar('carlos@correo.test');
  const barbero = await entrar('luis@barberia.test');
  assert.equal((await llamar('POST', '/api/servicios', { token: cliente, body: { nombre_servicio: 'X', duracion_min: 10, precio: 1 } })).status, 403);
  assert.equal((await llamar('GET', '/api/actividad', { token: cliente })).status, 403);
  assert.equal((await llamar('GET', '/api/usuarios', { token: barbero })).status, 403);
  const r = await llamar('POST', '/api/citas', { token: barbero, body: { id_barbero: 1, id_servicio: 1, fecha: suma(3), hora: '12:00' } });
  assert.equal(r.status, 403);
});

test('registro crea un cliente que luego puede iniciar sesión; valida duplicados y contraseña', async () => {
  const { llamar } = iniciar();
  const datos = { nombre: 'Nuevo', apellidos: 'Cliente', correo: 'nuevo@correo.test', telefono: '55 1234 5678', password: 'secreta123' };
  const r = await llamar('POST', '/api/auth/registro', { body: datos });
  assert.equal(r.status, 201);
  assert.equal(r.body.usuario.rol, 'cliente');
  const l = await llamar('POST', '/api/auth/login', { body: { correo: 'nuevo@correo.test', password: 'secreta123' } });
  assert.equal(l.status, 200);
  assert.equal((await llamar('POST', '/api/auth/registro', { body: datos })).status, 409);
  assert.equal((await llamar('POST', '/api/auth/registro', { body: { ...datos, correo: 'otro@correo.test', password: '123' } })).status, 400);
  assert.equal((await llamar('POST', '/api/auth/registro', { body: { ...datos, correo: 'otro@correo.test', telefono: '123' } })).status, 400);
});

// ------------------------------------------------------------------ lectura de citas

test('cada rol ve solo lo que le corresponde', async () => {
  const { llamar, entrar } = iniciar();
  const ids = async (correo) => (await llamar('GET', '/api/citas', { token: await entrar(correo) })).body.map((c) => c.id_cita).sort((a, b) => a - b);
  assert.deepEqual(await ids('carlos@correo.test'), [1, 6]);
  assert.deepEqual(await ids('luis@barberia.test'), [1, 4, 7, 10]);
  assert.equal((await ids('admin@barberia.test')).length, 10);
});

test('el admin filtra por estado; un estado inválido da 400', async () => {
  const { llamar, entrar } = iniciar();
  const admin = await entrar('admin@barberia.test');
  const r = await llamar('GET', '/api/citas', { token: admin, query: { estado: 'cancelada' } });
  assert.deepEqual(r.body.map((c) => c.id_cita), [5]);
  assert.equal((await llamar('GET', '/api/citas', { token: admin, query: { estado: 'otro' } })).status, 400);
});

test('el detalle de una cita une SQL con la reseña de Firestore y respeta la propiedad', async () => {
  const { llamar, entrar } = iniciar();
  const carlos = await entrar('carlos@correo.test');
  const r = await llamar('GET', '/api/citas/1', { token: carlos });
  assert.equal(r.status, 200);
  assert.equal(r.body.servicio, 'Corte clásico');
  assert.equal(r.body.resena.calificacion, 5);
  assert.equal((await llamar('GET', '/api/citas/2', { token: carlos })).status, 403); // cita de otra persona
  assert.equal((await llamar('GET', '/api/citas/999', { token: carlos })).status, 404);
  assert.equal((await llamar('GET', '/api/citas/abc', { token: carlos })).status, 400);
  const sinResena = await llamar('GET', '/api/citas/6', { token: carlos });
  assert.equal(sinResena.body.resena, null);
});

// ------------------------------------------------------------------ crear

test('crear cita: guarda cita y pago en SQL; notificaciones y bitácora en Firestore', async () => {
  const { mem, llamar, entrar } = iniciar();
  const sofia = await entrar('sofia@correo.test');
  const r = await llamar('POST', '/api/citas', { token: sofia, body: { id_barbero: 2, id_servicio: 4, fecha: suma(3), hora: '12:00', metodo: 'tarjeta' } });
  assert.equal(r.status, 201);
  assert.equal(r.body.cita.estado, 'pendiente');
  assert.equal(r.body.cita.monto, 250);
  assert.equal(r.body.cita.metodo, 'tarjeta');
  assert.equal(r.body.aviso, undefined);
  assert.equal(notifsDe(mem, SOFIA).filter((n) => n.tipo === 'cita_creada').length, 1);
  const barberoDiego = 'b0000000-0000-4000-8000-000000000002';
  assert.equal(notifsDe(mem, barberoDiego).filter((n) => n.tipo === 'cita_creada').length, 1);
  assert.equal(actividad(mem, 'cita_creada').length, 1);
});

test('crear cita valida horario ocupado, fuera de horario, fecha pasada y datos', async () => {
  const { llamar, entrar } = iniciar();
  const sofia = await entrar('sofia@correo.test');
  const crear = (cuerpo) => llamar('POST', '/api/citas', { token: sofia, body: { id_barbero: 1, id_servicio: 1, fecha: suma(3), hora: '12:00', ...cuerpo } });
  assert.equal((await crear({})).status, 201);
  const repetida = await crear({});
  assert.equal(repetida.status, 409);
  assert.match(repetida.body.error, /ocupado/);
  assert.equal((await crear({ hora: '08:00' })).status, 400);
  assert.equal((await crear({ fecha: suma(-1) })).status, 400);
  assert.equal((await crear({ fecha: '2026-02-30' })).status, 400);
  assert.equal((await crear({ hora: '25:00' })).status, 400);
  assert.equal((await crear({ id_servicio: 99 })).status, 400);
  assert.equal((await crear({ metodo: 'bitcoin' })).status, 400);
  assert.equal((await crear({ id_barbero: undefined })).status, 400);
});

test('el admin debe indicar el cliente al crear una cita', async () => {
  const { llamar, entrar } = iniciar();
  const admin = await entrar('admin@barberia.test');
  const base = { id_barbero: 3, id_servicio: 1, fecha: suma(4), hora: '11:00' };
  assert.equal((await llamar('POST', '/api/citas', { token: admin, body: base })).status, 400);
  const r = await llamar('POST', '/api/citas', { token: admin, body: { ...base, id_cliente: CARLOS } });
  assert.equal(r.status, 201);
  assert.equal(r.body.cita.id_cliente, CARLOS);
});

test('disponibilidad lista las horas ocupadas y ya no cuenta las canceladas', async () => {
  const { llamar, entrar } = iniciar();
  const sofia = await entrar('sofia@correo.test');
  const dia = suma(5);
  await llamar('POST', '/api/citas', { token: sofia, body: { id_barbero: 1, id_servicio: 1, fecha: dia, hora: '13:30' } });
  let d = await llamar('GET', '/api/disponibilidad', { token: sofia, query: { id_barbero: '1', fecha: dia } });
  assert.deepEqual(d.body.ocupadas, ['13:30']);
  const id = (await llamar('GET', '/api/citas', { token: sofia, query: { fecha: dia } })).body[0].id_cita;
  await llamar('DELETE', `/api/citas/${id}`, { token: sofia });
  d = await llamar('GET', '/api/disponibilidad', { token: sofia, query: { id_barbero: '1', fecha: dia } });
  assert.deepEqual(d.body.ocupadas, []);
  assert.equal((await llamar('GET', '/api/disponibilidad', { token: sofia, query: { id_barbero: '1' } })).status, 400);
});

// ------------------------------------------------------------------ actualizar

test('reprogramar: el cliente mueve su cita, se avisa en Firestore y no puede chocar con otra', async () => {
  const { mem, llamar, entrar } = iniciar();
  const sofia = await entrar('sofia@correo.test');
  const nueva = suma(6);
  const r = await llamar('PUT', '/api/citas/7', { token: sofia, body: { fecha: nueva, hora: '15:00' } });
  assert.equal(r.status, 200);
  assert.equal(r.body.cita.fecha, nueva);
  assert.equal(r.body.cita.hora, '15:00:00');
  assert.equal(notifsDe(mem, SOFIA).filter((n) => n.tipo === 'cita_reprogramada').length, 1);
  assert.deepEqual(actividad(mem, 'cita_reprogramada')[0].detalle.nueva, { fecha: nueva, hora: '15:00' });

  const jorge = await entrar('jorge@correo.test');
  await llamar('POST', '/api/citas', { token: jorge, body: { id_barbero: 1, id_servicio: 1, fecha: suma(7), hora: '10:00' } });
  const choque = await llamar('PUT', '/api/citas/7', { token: sofia, body: { fecha: suma(7), hora: '10:00' } });
  assert.equal(choque.status, 409);
  assert.equal((await llamar('PUT', '/api/citas/7', { token: sofia, body: { fecha: nueva, hora: '15:00' } })).status, 400); // sin cambios
  assert.equal((await llamar('PUT', '/api/citas/7', { token: sofia, body: { fecha: nueva, hora: '21:00' } })).status, 400); // fuera de horario
  assert.equal((await llamar('PUT', '/api/citas/7', { token: sofia, body: { fecha: suma(-2), hora: '15:00' } })).status, 400); // pasada
});

test('un cliente no puede cambiar el estado ni tocar citas ajenas o terminadas', async () => {
  const { llamar, entrar } = iniciar();
  const sofia = await entrar('sofia@correo.test');
  assert.equal((await llamar('PUT', '/api/citas/7', { token: sofia, body: { estado: 'confirmada' } })).status, 403);
  assert.equal((await llamar('PUT', '/api/citas/8', { token: sofia, body: { fecha: suma(3), hora: '12:00' } })).status, 403);
  assert.equal((await llamar('PUT', '/api/citas/2', { token: sofia, body: { fecha: suma(3), hora: '12:00' } })).status, 400); // completada
});

test('el barbero confirma y completa sus citas; completar marca el pago como pagado', async () => {
  const { mem, llamar, entrar } = iniciar();
  const luis = await entrar('luis@barberia.test');
  const conf = await llamar('PUT', '/api/citas/10', { token: luis, body: { estado: 'confirmada' } });
  assert.equal(conf.body.cita.estado, 'confirmada');
  assert.equal((await llamar('PUT', '/api/citas/10', { token: luis, body: { estado: 'completada' } })).status, 400); // es futura
  const comp = await llamar('PUT', '/api/citas/7', { token: luis, body: { estado: 'completada' } });
  assert.equal(comp.body.cita.estado, 'completada');
  assert.equal(comp.body.cita.estado_pago, 'pagado');
  assert.equal(notifsDe(mem, SOFIA).filter((n) => n.tipo === 'cita_completada').length, 1);
  const ajena = await llamar('PUT', '/api/citas/8', { token: luis, body: { estado: 'completada' } }); // cita de Diego
  assert.equal(ajena.status, 403);
});

// ------------------------------------------------------------------ cancelar y eliminar

test('cancelar libera el horario, avisa y ya no permite más cambios', async () => {
  const { mem, llamar, entrar } = iniciar();
  const sofia = await entrar('sofia@correo.test');
  const r = await llamar('DELETE', '/api/citas/7', { token: sofia, query: { motivo: 'Cambio de planes' } });
  assert.equal(r.status, 200);
  assert.equal(r.body.cita.estado, 'cancelada');
  assert.equal(actividad(mem, 'cita_cancelada').at(-1).detalle.cancelada_por, 'cliente');
  assert.equal(actividad(mem, 'cita_cancelada').at(-1).detalle.motivo, 'Cambio de planes');
  assert.equal((await llamar('DELETE', '/api/citas/7', { token: sofia })).status, 400);
  // el mismo horario vuelve a estar disponible
  const jorge = await entrar('jorge@correo.test');
  const otra = await llamar('POST', '/api/citas', { token: jorge, body: { id_barbero: 1, id_servicio: 2, fecha: HOY, hora: '10:30' } });
  // si la hora de hoy ya pasó el API la rechaza (400); si no, la acepta (201). Nunca 409.
  assert.notEqual(otra.status, 409);
});

test('eliminar definitivo: solo admin; borra cita y pago en SQL y la huella en Firestore', async () => {
  const { mem, llamar, entrar } = iniciar();
  const carlos = await entrar('carlos@correo.test');
  const admin = await entrar('admin@barberia.test');
  assert.equal((await llamar('DELETE', '/api/citas/1', { token: carlos, query: { definitivo: 'true' } })).status, 403);
  const r = await llamar('DELETE', '/api/citas/1', { token: admin, query: { definitivo: 'true' } });
  assert.equal(r.status, 200);
  assert.equal(mem.datos.citas.some((c) => c.id_cita === 1), false);
  assert.equal(mem.datos.pagos.some((p) => p.id_cita === 1), false);
  assert.equal(mem.datos.col.resenas.has('resena_cita_1'), false);
  assert.equal(actividad(mem, 'cita_eliminada').length, 1);
  assert.equal((await llamar('GET', '/api/citas/1', { token: admin })).status, 404);
});

test('si Firestore falla, la cita queda guardada en SQL y se devuelve un aviso', async () => {
  const mem = crearMemoria();
  mem.nosql.crearNotificacion = async () => { throw new Error('Firestore caído'); };
  const nucleo = crearNucleo(mem);
  const llamar = (m, r, o = {}) => nucleo.ejecutar({ metodo: m, ruta: r, query: {}, headers: o.token ? { authorization: `Bearer ${o.token}` } : {}, body: o.body || {} });
  const l = await llamar('POST', '/api/auth/login', { body: { correo: 'sofia@correo.test', password: PASSWORD_DEMO } });
  const r = await llamar('POST', '/api/citas', { token: l.body.token, body: { id_barbero: 2, id_servicio: 1, fecha: suma(3), hora: '12:00' } });
  assert.equal(r.status, 201);
  assert.match(r.body.aviso, /Firestore/);
  assert.equal(mem.datos.citas.length, 11);
});

// ------------------------------------------------------------------ reseñas (Firestore)

test('reseñas: solo el dueño de una cita completada, una sola vez, con datos válidos', async () => {
  const { mem, llamar, entrar } = iniciar();
  const carlos = await entrar('carlos@correo.test');
  const sofia = await entrar('sofia@correo.test');
  const reseñar = (token, body) => llamar('POST', '/api/resenas', { token, body });

  const r = await reseñar(carlos, { cita_id: 6, calificacion: 4, comentario: 'Muy bien', puntuaciones: { trato: 5 } });
  assert.equal(r.status, 201);
  assert.deepEqual(r.body.resena.puntuaciones, { puntualidad: 4, trato: 5, resultado: 4 });
  assert.equal(r.body.resena.barbero_id, 3);
  assert.equal(actividad(mem, 'resena_creada').length, 1);

  assert.equal((await reseñar(carlos, { cita_id: 6, calificacion: 4 })).status, 409);   // repetida
  assert.equal((await reseñar(sofia, { cita_id: 6, calificacion: 4 })).status, 403);    // ajena
  assert.equal((await reseñar(sofia, { cita_id: 7, calificacion: 4 })).status, 400);    // no completada
  assert.equal((await reseñar(carlos, { cita_id: 6, calificacion: 9 })).status, 400);
  assert.equal((await reseñar(carlos, { cita_id: 99, calificacion: 3 })).status, 404);
  assert.equal((await reseñar(carlos, { cita_id: 6, calificacion: 3, puntuaciones: { trato: 0 } })).status, 400);
});

test('reseñas: listado por barbero con nombre y marca de propiedad; borrado por dueño o admin', async () => {
  const { llamar, entrar } = iniciar();
  const carlos = await entrar('carlos@correo.test');
  const sofia = await entrar('sofia@correo.test');
  const admin = await entrar('admin@barberia.test');

  const todas = await llamar('GET', '/api/resenas', { token: carlos });
  assert.equal(todas.body.length, 3);
  assert.equal(todas.body.find((r) => r.cita_id === 1).mia, true);
  assert.equal(todas.body.find((r) => r.cita_id === 2).mia, false);
  const deLuis = await llamar('GET', '/api/resenas', { token: carlos, query: { barbero_id: '1' } });
  assert.deepEqual(deLuis.body.map((r) => r.cita_id), [1]);
  assert.equal(deLuis.body[0].barbero, 'Luis Ramírez Soto');

  assert.equal((await llamar('DELETE', '/api/resenas/1', { token: sofia })).status, 403);
  assert.equal((await llamar('DELETE', '/api/resenas/1', { token: carlos })).status, 200);
  assert.equal((await llamar('DELETE', '/api/resenas/1', { token: carlos })).status, 404);
  assert.equal((await llamar('DELETE', '/api/resenas/2', { token: admin })).status, 200);
});

// ------------------------------------------------------------------ notificaciones y actividad

test('notificaciones: cada quien ve y marca solo las suyas', async () => {
  const { llamar, entrar } = iniciar();
  const sofia = await entrar('sofia@correo.test');
  const carlos = await entrar('carlos@correo.test');
  const mias = await llamar('GET', '/api/notificaciones', { token: sofia });
  assert.deepEqual(mias.body.map((n) => n.id), ['notif_cita_7']);
  assert.equal((await llamar('PUT', '/api/notificaciones/notif_cita_7/leida', { token: carlos })).status, 404);
  assert.equal((await llamar('PUT', '/api/notificaciones/notif_cita_7/leida', { token: sofia })).status, 200);
  assert.equal((await llamar('GET', '/api/notificaciones', { token: sofia })).body[0].leida, true);
  assert.equal((await llamar('PUT', '/api/notificaciones/a%2Fb/leida', { token: sofia })).status, 400);
});

test('la bitácora solo la ve el admin, con el nombre del usuario', async () => {
  const { llamar, entrar } = iniciar();
  const admin = await entrar('admin@barberia.test');
  const r = await llamar('GET', '/api/actividad', { token: admin });
  assert.equal(r.status, 200);
  assert.ok(r.body.every((a) => a.usuario && a.accion));
  assert.ok(r.body.some((a) => a.usuario === 'Carlos Mendoza Parra'));
});

// ------------------------------------------------------------------ servicios (SQL)

test('servicios: el admin hace CRUD completo; el cliente solo ve los activos', async () => {
  const { llamar, entrar } = iniciar();
  const admin = await entrar('admin@barberia.test');
  const carlos = await entrar('carlos@correo.test');

  const nuevo = await llamar('POST', '/api/servicios', { token: admin, body: { nombre_servicio: 'Mascarilla', descripcion: 'Facial', duracion_min: 20, precio: 99.5 } });
  assert.equal(nuevo.status, 201);
  const id = nuevo.body.id_servicio;
  assert.equal((await llamar('POST', '/api/servicios', { token: admin, body: { nombre_servicio: 'Mascarilla', duracion_min: 20, precio: 99.5 } })).status, 409);
  assert.equal((await llamar('POST', '/api/servicios', { token: admin, body: { nombre_servicio: 'Malo', duracion_min: 0, precio: 10 } })).status, 400);
  assert.equal((await llamar('POST', '/api/servicios', { token: admin, body: { nombre_servicio: 'Malo', duracion_min: 10, precio: -5 } })).status, 400);

  const edit = await llamar('PUT', `/api/servicios/${id}`, { token: admin, body: { precio: 120, activo: false } });
  assert.equal(edit.body.precio, 120);
  assert.equal((await llamar('GET', '/api/servicios', { token: carlos })).body.some((s) => s.id_servicio === id), false);
  assert.equal((await llamar('GET', '/api/servicios', { token: admin })).body.some((s) => s.id_servicio === id), true);
  assert.equal((await llamar('PUT', `/api/servicios/${id}`, { token: admin, body: {} })).status, 400);

  assert.equal((await llamar('DELETE', '/api/servicios/1', { token: admin })).status, 409); // tiene citas
  assert.equal((await llamar('DELETE', `/api/servicios/${id}`, { token: admin })).status, 200);
  assert.equal((await llamar('DELETE', `/api/servicios/${id}`, { token: admin })).status, 404);
});

test('las cuerpos mal formados no rompen la API', async () => {
  const { llamar, entrar } = iniciar();
  const admin = await entrar('admin@barberia.test');
  const r = await llamar('POST', '/api/servicios', { token: admin, body: null });
  assert.equal(r.status, 400);
  const lista = await llamar('POST', '/api/citas', { token: admin, body: [1, 2] });
  assert.equal(lista.status, 400);
});
