'use strict';

/* Interfaz web del sistema de citas. JavaScript puro: solo habla con la API (/api/*),
   nunca con las bases de datos. El token de sesión de Supabase Auth se guarda en sessionStorage. */

const $ = (s, el = document) => el.querySelector(s);
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const dinero = (n) => Number(n).toLocaleString('es-MX', { style: 'currency', currency: 'MXN' });
const hhmm = (h) => String(h).slice(0, 5);
const fechaBonita = (f) => f.split('-').reverse().join('/');
const fechaHora = (iso) => new Date(iso).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' });
const estrellas = (n) => '★'.repeat(n) + '☆'.repeat(5 - n);
const hoyLocal = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

function guardado(clave, valor) {
  try {
    if (valor === undefined) return sessionStorage.getItem(clave);
    if (valor === null) sessionStorage.removeItem(clave); else sessionStorage.setItem(clave, valor);
  } catch { /* el navegador puede bloquear el almacenamiento */ }
  return null;
}

const S = { token: guardado('token'), user: null, barberos: null, citas: new Map() };

/* ------------------------------------------------------------------ utilidades de interfaz */

function aviso(texto, tipo = 'info') {
  const el = document.createElement('div');
  el.className = `aviso ${tipo}`;
  el.setAttribute('role', 'status');
  el.textContent = texto;
  $('#avisos').appendChild(el);
  setTimeout(() => el.remove(), tipo === 'error' ? 6500 : 4000);
}

function abrirModal({ titulo, cuerpo, pie = '' }) {
  const d = $('#modal');
  $('#modal-titulo').textContent = titulo;
  $('#modal-cuerpo').innerHTML = cuerpo;
  $('#modal-pie').innerHTML = pie;
  if (!d.open) d.showModal();
  return d;
}
const cerrarModal = () => { const d = $('#modal'); if (d.open) d.close(); };

// Escribe un texto si el elemento sigue en pantalla (la persona pudo cambiar de vista mientras se esperaba la API)
const poner = (selector, texto) => { const el = $(selector); if (el) el.textContent = texto; };

$('#modal').addEventListener('click', (e) => {
  if (e.target.closest('[data-cerrar]') || e.target === $('#modal')) cerrarModal();
});

function confirmar(texto, { si = 'Confirmar', peligro = false, extra = '' } = {}) {
  return new Promise((resolver) => {
    const d = abrirModal({
      titulo: 'Confirmar',
      cuerpo: `<p>${esc(texto)}</p>${extra}`,
      pie: `<button type="button" class="btn btn-outline-secondary" data-no>Volver</button>
            <button type="button" class="btn ${peligro ? 'btn-danger' : 'btn-oro'}" data-si>${esc(si)}</button>`,
    });
    let hecho = false;
    const fin = (v) => {
      if (hecho) return;
      hecho = true;
      d.removeEventListener('click', alClic);
      d.removeEventListener('close', alCerrar);
      resolver(v);
      cerrarModal();
    };
    const alClic = (e) => {
      if (e.target.closest('[data-si]')) fin(true);
      else if (e.target.closest('[data-no]')) fin(false);
    };
    const alCerrar = () => fin(false);
    d.addEventListener('click', alClic);
    d.addEventListener('close', alCerrar);
  });
}

async function api(ruta, { metodo = 'GET', body } = {}) {
  const r = await fetch(`/api${ruta}`, {
    method: metodo,
    headers: { 'Content-Type': 'application/json', ...(S.token ? { Authorization: `Bearer ${S.token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  let datos = null;
  try { datos = await r.json(); } catch { /* respuesta sin cuerpo */ }
  if (r.status === 401 && S.token) {
    cerrarSesion();
    throw new Error('Tu sesión expiró. Inicia sesión de nuevo.');
  }
  if (!r.ok) throw new Error((datos && datos.error) || `Error ${r.status}`);
  if (datos && datos.aviso) aviso(datos.aviso, 'error');
  return datos;
}

async function cargarBarberos(forzar = false) {
  if (!S.barberos || forzar) S.barberos = await api('/barberos');
  return S.barberos;
}

async function estadoNube(claro = false) {
  let e = { supabase: false, firestore: false };
  try { e = await (await fetch('/api/salud')).json(); } catch { /* sin conexión con el servidor */ }
  const p = (ok, nombre, motor) => `<span><i class="punto ${ok ? 'ok' : 'mal'}"></i>${nombre} (${motor})</span>`;
  return `<div class="nube ${claro ? 'claro' : ''}">${p(e.supabase, 'Supabase', 'SQL')}${p(e.firestore, 'Firestore', 'NoSQL')}</div>`;
}

/* ------------------------------------------------------------------ sesión */

function cerrarSesion() {
  guardado('token', null);
  Object.assign(S, { token: null, user: null, barberos: null });
  S.citas.clear();
  pintarLogin();
}

async function pintarLogin(modo = 'entrar') {
  const entrar = modo === 'entrar';
  $('#app').innerHTML = `
    <div class="acceso"><div class="acceso-caja">
      <div class="marca"><div class="logo">✂</div><h1>Barbería</h1><p>Reserva tu cita en línea</p></div>
      <div class="tarjeta">
        <div class="pestanas">
          <button type="button" data-modo="entrar" class="${entrar ? 'activa' : ''}">Ingresar</button>
          <button type="button" data-modo="registro" class="${entrar ? '' : 'activa'}">Crear cuenta</button>
        </div>
        ${entrar ? `
        <form id="f-login" class="formulario" novalidate>
          <div><label for="l-correo">Correo</label><input id="l-correo" type="email" class="form-control" autocomplete="username" required></div>
          <div><label for="l-pass">Contraseña</label><input id="l-pass" type="password" class="form-control" autocomplete="current-password" required></div>
          <div class="error-form" id="l-error" role="alert"></div>
          <button class="btn btn-oro" type="submit">Ingresar</button>
        </form>` : `
        <form id="f-registro" class="formulario" novalidate>
          <div class="fila2">
            <div><label for="r-nombre">Nombre</label><input id="r-nombre" class="form-control" autocomplete="given-name" required></div>
            <div><label for="r-apellidos">Apellidos</label><input id="r-apellidos" class="form-control" autocomplete="family-name" required></div>
          </div>
          <div><label for="r-correo">Correo</label><input id="r-correo" type="email" class="form-control" autocomplete="email" required></div>
          <div><label for="r-tel">Teléfono (10 dígitos)</label><input id="r-tel" type="tel" inputmode="numeric" class="form-control" autocomplete="tel"></div>
          <div><label for="r-pass">Contraseña (mínimo 8 caracteres)</label><input id="r-pass" type="password" class="form-control" autocomplete="new-password" required></div>
          <div class="error-form" id="r-error" role="alert"></div>
          <button class="btn btn-oro" type="submit">Crear cuenta</button>
        </form>`}
      </div>
      <div id="estado-login"></div>
    </div></div>`;

  document.querySelectorAll('.pestanas button').forEach((b) => b.addEventListener('click', () => pintarLogin(b.dataset.modo)));
  estadoNube().then((h) => { const c = $('#estado-login'); if (c) c.innerHTML = h; });

  if (entrar) {
    $('#f-login').addEventListener('submit', async (e) => {
      e.preventDefault();
      const boton = e.submitter; boton.disabled = true;
      try {
        const r = await api('/auth/login', { metodo: 'POST', body: { correo: $('#l-correo').value, password: $('#l-pass').value } });
        S.token = r.token; S.user = r.usuario; guardado('token', r.token);
        await iniciarApp();
      } catch (err) { poner('#l-error', err.message); boton.disabled = false; }
    });
  } else {
    $('#f-registro').addEventListener('submit', async (e) => {
      e.preventDefault();
      const boton = e.submitter; boton.disabled = true;
      const datos = {
        nombre: $('#r-nombre').value, apellidos: $('#r-apellidos').value, correo: $('#r-correo').value,
        telefono: $('#r-tel').value, password: $('#r-pass').value,
      };
      try {
        await api('/auth/registro', { metodo: 'POST', body: datos });
        const r = await api('/auth/login', { metodo: 'POST', body: { correo: datos.correo, password: datos.password } });
        S.token = r.token; S.user = r.usuario; guardado('token', r.token);
        aviso('¡Cuenta creada! Ya puedes reservar tu primera cita.', 'ok');
        await iniciarApp();
      } catch (err) { poner('#r-error', err.message); boton.disabled = false; }
    });
  }
}

/* ------------------------------------------------------------------ estructura principal */

const MENU = {
  cliente: [['citas', 'Mis citas'], ['nueva', 'Nueva cita'], ['resenas', 'Reseñas'], ['notif', 'Notificaciones']],
  barbero: [['citas', 'Mi agenda'], ['resenas', 'Reseñas'], ['notif', 'Notificaciones']],
  admin: [['citas', 'Citas'], ['nueva', 'Nueva cita'], ['servicios', 'Servicios'], ['usuarios', 'Usuarios'], ['resenas', 'Reseñas'], ['actividad', 'Actividad']],
};

async function iniciarApp() {
  await cargarBarberos(true);
  $('#app').innerHTML = `
    <header class="barra"><div class="barra-in">
      <div class="logo-mini">✂</div><span class="titulo">Barbería · Citas</span>
      <div class="usuario"><span id="nombre-usuario"></span><span class="rol" id="rol-usuario"></span>
        <button type="button" class="btn btn-sm btn-outline-light" id="salir">Salir</button></div>
    </div>
    <nav class="menu"><div class="menu-in" id="menu"></div></nav></header>
    <main id="contenido"></main>
    <footer id="pie-app"></footer>`;
  $('#nombre-usuario').textContent = `${S.user.nombre} ${S.user.apellidos}`;
  $('#rol-usuario').textContent = S.user.rol;
  $('#salir').addEventListener('click', cerrarSesion);
  $('#menu').innerHTML = MENU[S.user.rol].map(([k, t]) =>
    `<a data-vista="${k}">${esc(t)}${k === 'notif' ? '<span class="insignia" id="insignia" hidden>0</span>' : ''}</a>`).join('');
  $('#menu').addEventListener('click', (e) => { const a = e.target.closest('[data-vista]'); if (a) mostrar(a.dataset.vista); });
  estadoNube(true).then((h) => { const f = $('#pie-app'); if (f) f.innerHTML = h; });
  actualizarInsignia();
  mostrar('citas');
}

async function mostrar(vista) {
  document.querySelectorAll('#menu [data-vista]').forEach((a) => a.classList.toggle('active', a.dataset.vista === vista));
  const c = $('#contenido');
  c.innerHTML = '<div class="vacio">Cargando…</div>';
  try { await VISTAS[vista](c); } catch (e) { c.innerHTML = `<div class="alert alert-danger">${esc(e.message)}</div>`; }
}

async function actualizarInsignia() {
  try {
    if (S.user.rol === 'admin') return;
    const n = (await api('/notificaciones')).filter((x) => !x.leida).length;
    const i = $('#insignia');
    if (i) { i.textContent = n; i.hidden = n === 0; }
  } catch { /* la insignia es opcional */ }
}

/* ------------------------------------------------------------------ selector de horarios */

async function selectorHorario(cont, { id_barbero, fecha, alElegir }) {
  const n = (cont._n = (cont._n || 0) + 1); // evita que una respuesta lenta pise a una más reciente
  alElegir(null);
  const barbero = (await cargarBarberos()).find((b) => b.id_barbero === Number(id_barbero));
  if (!barbero || !fecha) { cont.innerHTML = '<p class="mini m-0">Elige barbero y fecha para ver los horarios.</p>'; return; }
  if (fecha < hoyLocal()) { cont.innerHTML = '<p class="text-danger small m-0">Esa fecha ya pasó.</p>'; return; }
  cont.innerHTML = '<p class="mini m-0">Cargando horarios…</p>';
  const { ocupadas } = await api(`/disponibilidad?id_barbero=${barbero.id_barbero}&fecha=${fecha}`);
  if (cont._n !== n) return;

  const ahora = new Date();
  const minutosAhora = ahora.getHours() * 60 + ahora.getMinutes();
  const [h1, m1] = barbero.hora_inicio.split(':').map(Number);
  const [h2, m2] = barbero.hora_fin.split(':').map(Number);
  const botones = [];
  for (let t = h1 * 60 + m1; t + 30 <= h2 * 60 + m2; t += 30) {
    const h = `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
    const pasada = fecha === hoyLocal() && t <= minutosAhora;
    const ocupada = ocupadas.includes(h);
    botones.push(`<button type="button" class="slot" data-h="${h}" ${pasada || ocupada ? 'disabled' : ''}
      title="${ocupada ? 'Ocupado' : pasada ? 'Ya pasó' : 'Disponible'}">${h}</button>`);
  }
  cont.innerHTML = `<div class="slots">${botones.join('')}</div>
    <p class="ayuda mt-2 mb-0">Atiende de ${barbero.hora_inicio} a ${barbero.hora_fin}. Los horarios tachados no están disponibles.</p>`;
  cont.onclick = (e) => {
    const b = e.target.closest('.slot');
    if (!b || b.disabled) return;
    cont.querySelectorAll('.slot').forEach((s) => s.classList.remove('sel'));
    b.classList.add('sel');
    alElegir(b.dataset.h);
  };
}

/* ------------------------------------------------------------------ citas */

const etiquetaEstado = (e) => `<span class="etiqueta e-${e}">${e}</span>`;

function accionesDe(c) {
  const rol = S.user.rol;
  const activa = c.estado === 'pendiente' || c.estado === 'confirmada';
  const a = [['ver', 'Ver', 'outline-secondary']];
  if (activa) {
    a.push(['reprogramar', 'Reprogramar', 'outline-primary']);
    if (rol !== 'cliente' && c.estado === 'pendiente') a.push(['confirmar', 'Confirmar', 'success']);
    if (rol !== 'cliente' && c.estado === 'confirmada' && c.fecha <= hoyLocal()) a.push(['completar', 'Completar', 'success']);
    a.push(['cancelar', 'Cancelar', 'outline-danger']);
  }
  if (rol === 'cliente' && c.estado === 'completada') a.push(['resenar', 'Reseñar', 'warning']);
  if (rol === 'admin') a.push(['eliminar', 'Eliminar', 'danger']);
  return a.map(([k, t, estilo]) => `<button type="button" class="btn btn-sm btn-${estilo}" data-accion="${k}" data-id="${c.id_cita}">${t}</button>`).join('');
}

async function vistaCitas(c) {
  const rol = S.user.rol;
  const titulo = rol === 'cliente' ? 'Mis citas' : rol === 'barbero' ? 'Mi agenda' : 'Todas las citas';
  c.innerHTML = `
    <div class="encabezado"><h2>${titulo}</h2>
      <div class="d-flex gap-2 align-items-center">
        ${rol === 'admin' ? `<select id="f-estado" class="form-select form-select-sm" aria-label="Filtrar por estado">
          <option value="">Todos los estados</option><option>pendiente</option><option>confirmada</option><option>completada</option><option>cancelada</option></select>` : ''}
        ${rol !== 'barbero' ? '<button type="button" class="btn btn-oro btn-sm" id="ir-nueva">+ Nueva cita</button>' : ''}
      </div></div>
    <div class="tarjeta p-0"><div class="tabla-scroll" id="tabla-citas"></div></div>`;

  async function cargar() {
    const estado = $('#f-estado') ? $('#f-estado').value : '';
    const lista = await api(`/citas${estado ? `?estado=${estado}` : ''}`);
    S.citas = new Map(lista.map((x) => [x.id_cita, x]));
    $('#tabla-citas').innerHTML = lista.length ? `
      <table class="table table-hover align-middle">
        <thead><tr><th>#</th><th>Fecha</th><th>Hora</th>${rol !== 'cliente' ? '<th>Cliente</th>' : ''}${rol !== 'barbero' ? '<th>Barbero</th>' : ''}
          <th>Servicio</th><th>Precio</th><th>Estado</th><th>Pago</th><th>Acciones</th></tr></thead>
        <tbody>${lista.map((x) => `<tr>
          <td>${x.id_cita}</td><td>${fechaBonita(x.fecha)}</td><td>${hhmm(x.hora)}</td>
          ${rol !== 'cliente' ? `<td>${esc(x.cliente)}</td>` : ''}${rol !== 'barbero' ? `<td>${esc(x.barbero)}</td>` : ''}
          <td>${esc(x.servicio)}</td><td>${x.monto == null ? '—' : dinero(x.monto)}</td>
          <td>${etiquetaEstado(x.estado)}</td>
          <td>${x.estado_pago ? `<span class="etiqueta ${x.estado_pago === 'pagado' ? 'e-pagado' : 'e-pendiente'}">${x.estado_pago}</span>` : '—'}</td>
          <td><div class="acciones">${accionesDe(x)}</div></td></tr>`).join('')}</tbody></table>`
      : '<div class="vacio">No hay citas para mostrar.</div>';
  }

  $('#tabla-citas').addEventListener('click', (e) => {
    const b = e.target.closest('[data-accion]');
    if (b) accionCita(b.dataset.accion, Number(b.dataset.id), cargar);
  });
  if ($('#f-estado')) $('#f-estado').addEventListener('change', () => cargar().catch((er) => aviso(er.message, 'error')));
  if ($('#ir-nueva')) $('#ir-nueva').addEventListener('click', () => mostrar('nueva'));
  await cargar();
}

async function accionCita(accion, id, recargar) {
  const c = S.citas.get(id);
  try {
    if (accion === 'ver') return await detalleCita(id);
    if (accion === 'reprogramar') return reprogramar(c, recargar);
    if (accion === 'resenar') return modalResena(c, recargar);

    if (accion === 'cancelar') {
      const ok = await confirmar(`¿Cancelar la cita #${id} del ${fechaBonita(c.fecha)} a las ${hhmm(c.hora)}?`, {
        si: 'Cancelar cita', peligro: true,
        extra: '<label for="motivo" class="mt-2 small">Motivo (opcional)</label><input id="motivo" class="form-control" maxlength="200" placeholder="Ej. Cambio de planes">',
      });
      if (!ok) return null;
      const motivo = $('#motivo') ? $('#motivo').value : '';
      await api(`/citas/${id}${motivo ? `?motivo=${encodeURIComponent(motivo)}` : ''}`, { metodo: 'DELETE' });
      aviso('Cita cancelada. Se registró el aviso en Firestore.', 'ok');
    } else if (accion === 'confirmar' || accion === 'completar') {
      const estado = accion === 'confirmar' ? 'confirmada' : 'completada';
      const ok = await confirmar(`¿Marcar la cita #${id} como ${estado}?`, { si: accion === 'confirmar' ? 'Confirmar' : 'Completar' });
      if (!ok) return null;
      await api(`/citas/${id}`, { metodo: 'PUT', body: { estado } });
      aviso(`Cita ${estado}.`, 'ok');
    } else if (accion === 'eliminar') {
      const ok = await confirmar(`¿Eliminar DEFINITIVAMENTE la cita #${id}? Se borrarán su pago en Supabase y sus notificaciones, bitácora y reseña en Firestore.`, { si: 'Eliminar', peligro: true });
      if (!ok) return null;
      await api(`/citas/${id}?definitivo=true`, { metodo: 'DELETE' });
      aviso('Cita eliminada de ambas bases de datos.', 'ok');
    }
    await recargar();
    actualizarInsignia();
  } catch (e) { aviso(e.message, 'error'); }
  return null;
}

async function detalleCita(id) {
  const d = await api(`/citas/${id}`);
  const r = d.resena;
  abrirModal({
    titulo: `Cita #${d.id_cita}`,
    cuerpo: `
      <div class="bloque" style="margin-top:0"><h3><span class="origen sql">Supabase · SQL</span> Cita y pago</h3>
        <dl class="datos">
          <dt>Fecha y hora</dt><dd>${fechaBonita(d.fecha)} a las ${hhmm(d.hora)}</dd>
          <dt>Estado</dt><dd>${etiquetaEstado(d.estado)}</dd>
          <dt>Cliente</dt><dd>${esc(d.cliente)}</dd>
          <dt>Barbero</dt><dd>${esc(d.barbero)}</dd>
          <dt>Servicio</dt><dd>${esc(d.servicio)} · ${d.duracion_min} min</dd>
          <dt>Pago</dt><dd>${d.monto == null ? '—' : `${dinero(d.monto)} · ${esc(d.metodo)} · ${esc(d.estado_pago)}`}</dd>
        </dl></div>
      <div class="bloque"><h3><span class="origen nosql">Firestore · NoSQL</span> Reseña</h3>
        ${r ? `<div class="estrellas">${estrellas(r.calificacion)}</div>
          <p class="my-2">${esc(r.comentario) || '<span class="mini">Sin comentario</span>'}</p>
          <div class="mini">Puntualidad ${r.puntuaciones.puntualidad} · Trato ${r.puntuaciones.trato} · Resultado ${r.puntuaciones.resultado}</div>`
        : '<p class="mini m-0">Esta cita todavía no tiene reseña.</p>'}
      </div>`,
    pie: '<button type="button" class="btn btn-outline-secondary" data-cerrar>Cerrar</button>',
  });
}

function reprogramar(c, recargar) {
  let hora = null;
  abrirModal({
    titulo: `Reprogramar cita #${c.id_cita}`,
    cuerpo: `<p class="mini">${esc(c.servicio)} con ${esc(c.barbero)}. Actual: ${fechaBonita(c.fecha)} a las ${hhmm(c.hora)}.</p>
      <form id="f-rep" class="formulario" novalidate>
        <div><label for="rep-fecha">Nueva fecha</label><input id="rep-fecha" type="date" class="form-control" min="${hoyLocal()}" value="${c.fecha}"></div>
        <div><label>Horario disponible</label><div id="rep-slots"></div></div>
      </form>`,
    pie: `<button type="button" class="btn btn-outline-secondary" data-cerrar>Volver</button>
          <button type="submit" form="f-rep" class="btn btn-oro">Guardar cambio</button>`,
  });
  const pintar = () => selectorHorario($('#rep-slots'), {
    id_barbero: c.id_barbero, fecha: $('#rep-fecha').value, alElegir: (h) => { hora = h; },
  }).catch((e) => aviso(e.message, 'error'));
  $('#rep-fecha').addEventListener('change', pintar);
  pintar();
  $('#f-rep').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!hora) return aviso('Elige un horario disponible.', 'error');
    try {
      await api(`/citas/${c.id_cita}`, { metodo: 'PUT', body: { fecha: $('#rep-fecha').value, hora } });
      cerrarModal();
      aviso('Cita reprogramada. Se avisó en Firestore.', 'ok');
      await recargar();
    } catch (err) { aviso(err.message, 'error'); }
    return null;
  });
}

function modalResena(c, recargar) {
  const opciones = (sel = 5) => [5, 4, 3, 2, 1].map((n) => `<option value="${n}" ${n === sel ? 'selected' : ''}>${estrellas(n)}</option>`).join('');
  abrirModal({
    titulo: `Reseña de la cita #${c.id_cita}`,
    cuerpo: `<p class="mini">${esc(c.servicio)} con ${esc(c.barbero)} · ${fechaBonita(c.fecha)}</p>
      <form id="f-res" class="formulario" novalidate>
        <div><label for="res-cal">Calificación general</label><select id="res-cal" class="form-select">${opciones()}</select></div>
        <div class="fila2">
          <div><label for="res-pun">Puntualidad</label><select id="res-pun" class="form-select">${opciones()}</select></div>
          <div><label for="res-tra">Trato</label><select id="res-tra" class="form-select">${opciones()}</select></div>
        </div>
        <div><label for="res-resu">Resultado</label><select id="res-resu" class="form-select">${opciones()}</select></div>
        <div><label for="res-com">Comentario</label><textarea id="res-com" class="form-control" rows="3" maxlength="500" placeholder="Cuéntanos cómo te fue"></textarea></div>
      </form>`,
    pie: `<button type="button" class="btn btn-outline-secondary" data-cerrar>Volver</button>
          <button type="submit" form="f-res" class="btn btn-oro">Publicar reseña</button>`,
  });
  $('#f-res').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('/resenas', {
        metodo: 'POST',
        body: {
          cita_id: c.id_cita, calificacion: Number($('#res-cal').value), comentario: $('#res-com').value,
          puntuaciones: { puntualidad: Number($('#res-pun').value), trato: Number($('#res-tra').value), resultado: Number($('#res-resu').value) },
        },
      });
      cerrarModal();
      aviso('¡Gracias! Tu reseña se guardó en Firestore.', 'ok');
      await recargar();
    } catch (err) { aviso(err.message, 'error'); }
    return null;
  });
}

async function vistaNueva(c) {
  const rol = S.user.rol;
  const [servicios, barberos, usuarios] = await Promise.all([
    api('/servicios'), cargarBarberos(), rol === 'admin' ? api('/usuarios') : Promise.resolve([]),
  ]);
  const clientes = usuarios.filter((u) => u.rol === 'cliente');
  let hora = null;
  c.innerHTML = `
    <div class="encabezado"><h2>Nueva cita</h2></div>
    <div class="tarjeta" style="max-width:640px"><form id="f-nueva" class="formulario" novalidate>
      ${rol === 'admin' ? `<div><label for="n-cliente">Cliente</label><select id="n-cliente" class="form-select">
        <option value="">Elige un cliente…</option>${clientes.map((u) => `<option value="${u.id_usuario}">${esc(u.nombre)} ${esc(u.apellidos)}</option>`).join('')}</select></div>` : ''}
      <div><label for="n-serv">Servicio</label><select id="n-serv" class="form-select">
        ${servicios.map((s) => `<option value="${s.id_servicio}">${esc(s.nombre_servicio)} · ${s.duracion_min} min · ${dinero(s.precio)}</option>`).join('')}</select></div>
      <div><label for="n-barb">Barbero</label><select id="n-barb" class="form-select">
        ${barberos.map((b) => `<option value="${b.id_barbero}">${esc(b.nombre)} — ${esc(b.especialidad || '')}</option>`).join('')}</select></div>
      <div><label for="n-fecha">Fecha</label><input id="n-fecha" type="date" class="form-control" min="${hoyLocal()}"></div>
      <div><label>Horario disponible</label><div id="n-slots"></div></div>
      <div><label for="n-metodo">Método de pago</label><select id="n-metodo" class="form-select">
        <option value="efectivo">Efectivo</option><option value="tarjeta">Tarjeta</option><option value="transferencia">Transferencia</option></select></div>
      <div class="error-form" id="n-error" role="alert"></div>
      <button class="btn btn-oro" type="submit">Reservar cita</button>
    </form></div>`;

  const pintar = () => selectorHorario($('#n-slots'), {
    id_barbero: $('#n-barb').value, fecha: $('#n-fecha').value, alElegir: (h) => { hora = h; },
  }).catch((e) => aviso(e.message, 'error'));
  $('#n-barb').addEventListener('change', pintar);
  $('#n-fecha').addEventListener('change', pintar);
  pintar();

  $('#f-nueva').addEventListener('submit', async (e) => {
    e.preventDefault();
    const error = (t) => poner('#n-error', t);
    error('');
    if (rol === 'admin' && !$('#n-cliente').value) return error('Elige el cliente de la cita.');
    if (!$('#n-fecha').value) return error('Elige una fecha.');
    if (!hora) return error('Elige un horario disponible.');
    const boton = e.submitter; boton.disabled = true;
    try {
      await api('/citas', {
        metodo: 'POST',
        body: {
          id_servicio: Number($('#n-serv').value), id_barbero: Number($('#n-barb').value), fecha: $('#n-fecha').value, hora,
          metodo: $('#n-metodo').value, ...(rol === 'admin' ? { id_cliente: $('#n-cliente').value } : {}),
        },
      });
      aviso('¡Cita reservada! Se guardó en Supabase y se avisó en Firestore.', 'ok');
      await mostrar('citas');
    } catch (err) { error(err.message); pintar(); boton.disabled = false; }
    return null;
  });
}

/* ------------------------------------------------------------------ administración */

async function vistaServicios(c) {
  c.innerHTML = `
    <div class="encabezado"><h2>Servicios</h2><button type="button" class="btn btn-oro btn-sm" id="nuevo-serv">+ Nuevo servicio</button></div>
    <div class="tarjeta p-0"><div class="tabla-scroll" id="tabla-serv"></div></div>`;
  async function cargar() {
    const lista = await api('/servicios');
    S.servicios = new Map(lista.map((s) => [s.id_servicio, s]));
    $('#tabla-serv').innerHTML = `<table class="table table-hover align-middle">
      <thead><tr><th>#</th><th>Servicio</th><th>Descripción</th><th>Duración</th><th>Precio</th><th>Estado</th><th>Acciones</th></tr></thead>
      <tbody>${lista.map((s) => `<tr><td>${s.id_servicio}</td><td><strong>${esc(s.nombre_servicio)}</strong></td><td>${esc(s.descripcion || '')}</td>
        <td>${s.duracion_min} min</td><td>${dinero(s.precio)}</td>
        <td>${s.activo ? '<span class="etiqueta e-completada">activo</span>' : '<span class="etiqueta e-cancelada">inactivo</span>'}</td>
        <td><div class="acciones">
          <button type="button" class="btn btn-sm btn-outline-primary" data-s="editar" data-id="${s.id_servicio}">Editar</button>
          <button type="button" class="btn btn-sm btn-outline-secondary" data-s="activar" data-id="${s.id_servicio}">${s.activo ? 'Desactivar' : 'Activar'}</button>
          <button type="button" class="btn btn-sm btn-danger" data-s="eliminar" data-id="${s.id_servicio}">Eliminar</button></div></td></tr>`).join('')}</tbody></table>`;
  }
  $('#nuevo-serv').addEventListener('click', () => modalServicio(null, cargar));
  $('#tabla-serv').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-s]');
    if (!b) return;
    const s = S.servicios.get(Number(b.dataset.id));
    try {
      if (b.dataset.s === 'editar') modalServicio(s, cargar);
      if (b.dataset.s === 'activar') {
        await api(`/servicios/${s.id_servicio}`, { metodo: 'PUT', body: { activo: !s.activo } });
        aviso(`Servicio ${s.activo ? 'desactivado' : 'activado'}.`, 'ok');
        await cargar();
      }
      if (b.dataset.s === 'eliminar' && await confirmar(`¿Eliminar el servicio "${s.nombre_servicio}"?`, { si: 'Eliminar', peligro: true })) {
        await api(`/servicios/${s.id_servicio}`, { metodo: 'DELETE' });
        aviso('Servicio eliminado.', 'ok');
        await cargar();
      }
    } catch (err) { aviso(err.message, 'error'); }
  });
  await cargar();
}

function modalServicio(s, recargar) {
  abrirModal({
    titulo: s ? `Editar servicio #${s.id_servicio}` : 'Nuevo servicio',
    cuerpo: `<form id="f-serv" class="formulario" novalidate>
      <div><label for="s-nombre">Nombre</label><input id="s-nombre" class="form-control" maxlength="60" value="${esc(s ? s.nombre_servicio : '')}"></div>
      <div><label for="s-desc">Descripción</label><input id="s-desc" class="form-control" maxlength="300" value="${esc(s ? s.descripcion || '' : '')}"></div>
      <div class="fila2">
        <div><label for="s-dur">Duración (min)</label><input id="s-dur" type="number" min="1" max="480" class="form-control" value="${s ? s.duracion_min : 30}"></div>
        <div><label for="s-precio">Precio (MXN)</label><input id="s-precio" type="number" min="0" step="0.01" class="form-control" value="${s ? s.precio : ''}"></div>
      </div>
      <div class="error-form" id="s-error" role="alert"></div></form>`,
    pie: `<button type="button" class="btn btn-outline-secondary" data-cerrar>Volver</button>
          <button type="submit" form="f-serv" class="btn btn-oro">Guardar</button>`,
  });
  $('#f-serv').addEventListener('submit', async (e) => {
    e.preventDefault();
    const body = {
      nombre_servicio: $('#s-nombre').value, descripcion: $('#s-desc').value,
      duracion_min: Number($('#s-dur').value), precio: $('#s-precio').value === '' ? null : Number($('#s-precio').value),
    };
    try {
      await api(s ? `/servicios/${s.id_servicio}` : '/servicios', { metodo: s ? 'PUT' : 'POST', body });
      cerrarModal();
      aviso('Servicio guardado en Supabase.', 'ok');
      await recargar();
    } catch (err) { poner('#s-error', err.message); }
    return null;
  });
}

async function vistaUsuarios(c) {
  const lista = await api('/usuarios');
  c.innerHTML = `<div class="encabezado"><h2>Usuarios</h2><span class="mini">${lista.length} registrados en Supabase</span></div>
    <div class="tarjeta p-0"><div class="tabla-scroll"><table class="table table-hover align-middle">
      <thead><tr><th>Nombre</th><th>Correo</th><th>Teléfono</th><th>Rol</th><th>Id de usuario (llave de correlación)</th></tr></thead>
      <tbody>${lista.map((u) => `<tr><td>${esc(u.nombre)} ${esc(u.apellidos)}</td><td>${esc(u.correo)}</td><td>${esc(u.telefono || '—')}</td>
        <td><span class="rol">${esc(u.rol)}</span></td><td><code class="json">${esc(u.id_usuario)}</code></td></tr>`).join('')}</tbody></table></div></div>`;
}

async function vistaActividad(c) {
  const lista = await api('/actividad');
  c.innerHTML = `<div class="encabezado"><h2>Actividad del sistema</h2><span class="mini"><span class="origen nosql">Firestore</span> colección actividad · últimos ${lista.length} registros</span></div>
    <div class="tarjeta p-0"><div class="tabla-scroll"><table class="table table-hover align-middle">
      <thead><tr><th>Fecha</th><th>Usuario</th><th>Acción</th><th>Detalle (documento anidado)</th></tr></thead>
      <tbody>${lista.map((a) => `<tr><td>${fechaHora(a.creado_en)}</td><td>${esc(a.usuario)}</td><td><strong>${esc(a.accion)}</strong></td>
        <td><code class="json">${esc(JSON.stringify(a.detalle))}</code></td></tr>`).join('')}</tbody></table></div></div>`;
}

/* ------------------------------------------------------------------ reseñas y notificaciones */

async function vistaResenas(c) {
  const barberos = await cargarBarberos();
  c.innerHTML = `<div class="encabezado"><h2>Reseñas</h2>
    <select id="f-barbero" class="form-select form-select-sm" style="width:auto" aria-label="Filtrar por barbero">
      <option value="">Todos los barberos</option>${barberos.map((b) => `<option value="${b.id_barbero}">${esc(b.nombre)}</option>`).join('')}</select></div>
    <div id="lista-resenas"></div>`;
  async function cargar() {
    const b = $('#f-barbero').value;
    const lista = await api(`/resenas${b ? `?barbero_id=${b}` : ''}`);
    $('#lista-resenas').innerHTML = lista.length ? `<div class="rejilla">${lista.map((r) => `
      <div class="tarjeta"><div class="d-flex justify-content-between align-items-start">
        <div><div class="estrellas">${estrellas(r.calificacion)}</div><strong>${esc(r.barbero)}</strong></div>
        <span class="mini">Cita #${r.cita_id}</span></div>
        <p class="my-2">${esc(r.comentario) || '<span class="mini">Sin comentario</span>'}</p>
        <div class="mini">Puntualidad ${r.puntuaciones.puntualidad} · Trato ${r.puntuaciones.trato} · Resultado ${r.puntuaciones.resultado}</div>
        <div class="d-flex justify-content-between align-items-center mt-2"><span class="mini">${fechaHora(r.creado_en)}</span>
          ${r.mia || S.user.rol === 'admin' ? `<button type="button" class="btn btn-sm btn-outline-danger" data-borrar="${r.cita_id}">Eliminar</button>` : ''}</div>
      </div>`).join('')}</div>` : '<div class="tarjeta vacio">Todavía no hay reseñas.</div>';
  }
  $('#f-barbero').addEventListener('change', () => cargar().catch((e) => aviso(e.message, 'error')));
  $('#lista-resenas').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-borrar]');
    if (!b || !(await confirmar('¿Eliminar esta reseña de Firestore?', { si: 'Eliminar', peligro: true }))) return;
    try { await api(`/resenas/${b.dataset.borrar}`, { metodo: 'DELETE' }); aviso('Reseña eliminada.', 'ok'); await cargar(); } catch (err) { aviso(err.message, 'error'); }
  });
  await cargar();
}

async function vistaNotif(c) {
  c.innerHTML = '<div class="encabezado"><h2>Notificaciones</h2><span class="mini"><span class="origen nosql">Firestore</span> colección notificaciones</span></div><div class="tarjeta p-0" id="lista-notif"></div>';
  async function cargar() {
    const lista = await api('/notificaciones');
    $('#lista-notif').innerHTML = lista.length ? lista.map((n) => `
      <div class="notif ${n.leida ? '' : 'nueva'}"><div>
        <p><strong>${esc(n.tipo.replace(/_/g, ' '))}</strong></p><p>${esc(n.mensaje)}</p>
        <span class="mini">${fechaHora(n.creado_en)}${n.datos_cita ? ` · Cita #${n.datos_cita.cita_id} · ${esc(n.datos_cita.servicio)}` : ''}</span></div>
        ${n.leida ? '' : `<button type="button" class="btn btn-sm btn-outline-secondary" data-leida="${esc(n.id)}">Marcar leída</button>`}</div>`).join('')
      : '<div class="vacio">No tienes notificaciones.</div>';
    actualizarInsignia();
  }
  $('#lista-notif').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-leida]');
    if (!b) return;
    try { await api(`/notificaciones/${encodeURIComponent(b.dataset.leida)}/leida`, { metodo: 'PUT' }); await cargar(); } catch (err) { aviso(err.message, 'error'); }
  });
  await cargar();
}

const VISTAS = {
  citas: vistaCitas, nueva: vistaNueva, servicios: vistaServicios, usuarios: vistaUsuarios,
  resenas: vistaResenas, notif: vistaNotif, actividad: vistaActividad,
};

/* ------------------------------------------------------------------ arranque */

(async function arrancar() {
  if (!S.token) return pintarLogin();
  try {
    S.user = await api('/me');
    return await iniciarApp();
  } catch {
    if (S.token) cerrarSesion(); // si fue un 401, api() ya cerró la sesión
    return null;
  }
})();
