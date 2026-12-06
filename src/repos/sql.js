'use strict';

// Capa de datos relacional: Supabase (PostgreSQL) con supabase-js.
// Usa la llave service_role, que solo vive en el servidor (variables de entorno).

const { createClient } = require('@supabase/supabase-js');
const { ErrorNegocio } = require('../errores');

const OPCIONES = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
const hhmm = (h) => String(h).slice(0, 5);

function crearRepoSql({ url, serviceKey, anonKey }) {
  const sb = createClient(url, serviceKey, OPCIONES);

  // Traduce códigos de error de PostgreSQL a errores de negocio entendibles
  function fallar(error, m = {}) {
    const c = error.code;
    if (c === '23505') throw new ErrorNegocio('DUPLICADO', m.duplicado || 'Ya existe un registro con esos datos');
    if (c === '23503') {
      if (m.referenciado) throw new ErrorNegocio('REFERENCIADO', m.referenciado);
      throw new ErrorNegocio('REGLA', m.fk || 'Los datos hacen referencia a un registro que no existe');
    }
    if (c === '23502' || c === '23514') throw new ErrorNegocio('REGLA', m.check || 'Los datos no cumplen las reglas de la base de datos');
    if (c === 'P0001') throw new ErrorNegocio('REGLA', error.message); // RAISE EXCEPTION de crear_cita_con_pago
    throw new Error(`Supabase: ${error.message}`);
  }

  const aBarbero = (b) => ({
    id_barbero: b.id_barbero,
    id_usuario: b.id_usuario,
    nombre: `${b.usuarios.nombre} ${b.usuarios.apellidos}`,
    especialidad: b.especialidad,
    hora_inicio: hhmm(b.hora_inicio),
    hora_fin: hhmm(b.hora_fin),
    activo: b.activo,
  });
  const COLUMNAS_BARBERO = 'id_barbero, id_usuario, especialidad, hora_inicio, hora_fin, activo, usuarios(nombre, apellidos)';

  return {
    async ping() {
      const { error } = await sb.from('roles').select('id_rol').limit(1);
      if (error) throw new Error(error.message);
    },

    // ---- sesión (Supabase Auth)
    async iniciarSesion(correo, password) {
      // Instancia desechable: signInWithPassword guarda la sesión en el cliente y
      // contaminaría al cliente principal (que debe seguir usando service_role).
      const temporal = createClient(url, anonKey || serviceKey, OPCIONES);
      const { data, error } = await temporal.auth.signInWithPassword({ email: correo, password });
      if (error) {
        if (error.status === 400 || /invalid|credentials/i.test(error.message)) {
          throw new ErrorNegocio('CREDENCIALES', 'Correo o contraseña incorrectos');
        }
        throw new Error(`Supabase Auth: ${error.message}`);
      }
      return data.session.access_token;
    },

    async usuarioPorToken(token) {
      const { data, error } = await sb.auth.getUser(token);
      const email = data?.user?.email?.toLowerCase();
      if (error || !email) return null;
      const { data: u, error: e2 } = await sb.from('usuarios')
        .select('id_usuario, nombre, apellidos, correo, telefono, roles(nombre_rol)')
        .eq('correo', email).maybeSingle();
      if (e2) throw new Error(`Supabase: ${e2.message}`);
      if (!u) return null;
      const rol = u.roles.nombre_rol;
      let id_barbero = null;
      if (rol === 'barbero') {
        const { data: b } = await sb.from('barberos').select('id_barbero').eq('id_usuario', u.id_usuario).maybeSingle();
        id_barbero = b ? b.id_barbero : null;
      }
      return {
        id_usuario: u.id_usuario, nombre: u.nombre, apellidos: u.apellidos, correo: u.correo,
        telefono: u.telefono, rol, id_barbero,
      };
    },

    async registrarCliente({ nombre, apellidos, correo, telefono, password }) {
      const { data: rol, error: e0 } = await sb.from('roles').select('id_rol').eq('nombre_rol', 'cliente').single();
      if (e0) throw new Error(`Supabase: ${e0.message}`);
      const { data: creado, error: e1 } = await sb.auth.admin.createUser({
        email: correo, password, email_confirm: true,
      });
      if (e1) {
        if (/already|registered|exists/i.test(e1.message)) {
          throw new ErrorNegocio('DUPLICADO', 'Ya existe una cuenta con ese correo');
        }
        throw new ErrorNegocio('REGLA', e1.message);
      }
      const fila = { id_usuario: creado.user.id, nombre, apellidos, correo, telefono, id_rol: rol.id_rol };
      const { error: e2 } = await sb.from('usuarios').insert(fila);
      if (e2) {
        await sb.auth.admin.deleteUser(creado.user.id); // deshace el alta en Auth
        fallar(e2, { duplicado: 'Ya existe una cuenta con ese correo' });
      }
      return { id_usuario: fila.id_usuario, nombre, apellidos, correo, telefono, rol: 'cliente', id_barbero: null };
    },

    async listarUsuarios() {
      const { data, error } = await sb.from('usuarios')
        .select('id_usuario, nombre, apellidos, correo, telefono, creado_en, roles(nombre_rol)').order('nombre');
      if (error) fallar(error);
      return data.map((u) => ({
        id_usuario: u.id_usuario, nombre: u.nombre, apellidos: u.apellidos, correo: u.correo,
        telefono: u.telefono, creado_en: u.creado_en, rol: u.roles.nombre_rol,
      }));
    },

    // ---- servicios
    async listarServicios({ soloActivos }) {
      let q = sb.from('servicios').select('*').order('id_servicio');
      if (soloActivos) q = q.eq('activo', true);
      const { data, error } = await q;
      if (error) fallar(error);
      return data;
    },
    async crearServicio(c) {
      const { data, error } = await sb.from('servicios').insert(c).select().single();
      if (error) fallar(error, { duplicado: 'Ya existe un servicio con ese nombre' });
      return data;
    },
    async actualizarServicio(id, c) {
      const { data, error } = await sb.from('servicios').update(c).eq('id_servicio', id).select().maybeSingle();
      if (error) fallar(error, { duplicado: 'Ya existe un servicio con ese nombre' });
      if (!data) throw new ErrorNegocio('NO_ENCONTRADO', 'El servicio no existe');
      return data;
    },
    async eliminarServicio(id) {
      const { data, error } = await sb.from('servicios').delete().eq('id_servicio', id).select('id_servicio');
      if (error) fallar(error, { referenciado: 'El servicio tiene citas registradas: desactívalo en lugar de eliminarlo' });
      if (!data.length) throw new ErrorNegocio('NO_ENCONTRADO', 'El servicio no existe');
    },

    // ---- barberos
    async listarBarberos({ soloActivos }) {
      let q = sb.from('barberos').select(COLUMNAS_BARBERO).order('id_barbero');
      if (soloActivos) q = q.eq('activo', true);
      const { data, error } = await q;
      if (error) fallar(error);
      return data.map(aBarbero);
    },
    async obtenerBarbero(id) {
      const { data, error } = await sb.from('barberos').select(COLUMNAS_BARBERO).eq('id_barbero', id).maybeSingle();
      if (error) fallar(error);
      return data ? aBarbero(data) : null;
    },

    // ---- citas (la vista vista_citas ya une las 6 tablas)
    async listarCitas(f) {
      let q = sb.from('vista_citas').select('*');
      for (const [k, v] of Object.entries(f)) q = q.eq(k, v);
      const { data, error } = await q.order('fecha', { ascending: false }).order('hora', { ascending: false });
      if (error) fallar(error);
      return data;
    },
    async obtenerCita(id) {
      const { data, error } = await sb.from('vista_citas').select('*').eq('id_cita', id).maybeSingle();
      if (error) fallar(error);
      return data;
    },
    async crearCita({ id_cliente, id_barbero, id_servicio, fecha, hora, metodo }) {
      // Función SQL transaccional: inserta la cita y su pago, o no inserta nada
      const { data, error } = await sb.rpc('crear_cita_con_pago', {
        p_id_cliente: id_cliente, p_id_barbero: id_barbero, p_id_servicio: id_servicio,
        p_fecha: fecha, p_hora: hora, p_metodo: metodo,
      });
      if (error) {
        fallar(error, {
          duplicado: 'Ese horario ya está ocupado con otra cita',
          fk: 'El cliente, el barbero o el servicio no existen',
        });
      }
      return data;
    },
    async actualizarCita(id, cambios) {
      const { error } = await sb.from('citas').update(cambios).eq('id_cita', id);
      if (error) fallar(error, { duplicado: 'Ese horario ya está ocupado con otra cita' });
    },
    async eliminarCita(id) {
      const { error } = await sb.from('citas').delete().eq('id_cita', id); // pagos se borra en cascada
      if (error) fallar(error);
    },
    async marcarPagado(id_cita) {
      const { error } = await sb.from('pagos')
        .update({ estado_pago: 'pagado', fecha_pago: new Date().toISOString() }).eq('id_cita', id_cita);
      if (error) fallar(error);
    },
    async horasOcupadas(id_barbero, fecha) {
      const { data, error } = await sb.from('citas').select('hora')
        .eq('id_barbero', id_barbero).eq('fecha', fecha).neq('estado', 'cancelada');
      if (error) fallar(error);
      return data.map((c) => c.hora);
    },
  };
}

module.exports = { crearRepoSql };
