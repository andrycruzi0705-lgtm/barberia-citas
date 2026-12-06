'use strict';

// Capa de datos no relacional: Firebase Firestore con firebase-admin.
// Colecciones: resenas, notificaciones y actividad. Cada documento guarda
// usuario_id / cita_id / barbero_id, que son las llaves de correlación con Supabase.

const admin = require('firebase-admin');
const { ErrorNegocio } = require('../errores');

const { Timestamp } = admin.firestore;

const aISO = (v) => (v && typeof v.toDate === 'function' ? v.toDate().toISOString() : v);
const leer = (doc) => ({ id: doc.id, ...doc.data(), creado_en: aISO(doc.data().creado_en) });
const masNuevoPrimero = (a, b) => String(b.creado_en).localeCompare(String(a.creado_en));

function crearRepoNoSql({ cuenta }) {
  admin.initializeApp({ credential: admin.credential.cert(cuenta) });
  const db = admin.firestore();

  return {
    async ping() {
      await db.listCollections();
    },

    // ---- notificaciones
    async crearNotificacion(doc) {
      const ref = await db.collection('notificaciones').add({ ...doc, creado_en: Timestamp.now() });
      return ref.id;
    },
    async listarNotificaciones(usuario_id) {
      // Solo filtro por igualdad (no requiere índice compuesto); se ordena aquí
      const snap = await db.collection('notificaciones').where('usuario_id', '==', usuario_id).get();
      return snap.docs.map(leer).sort(masNuevoPrimero).slice(0, 50);
    },
    async marcarLeida(id, usuario_id) {
      const ref = db.collection('notificaciones').doc(id);
      const doc = await ref.get();
      // Si la notificación es de otra persona se responde como si no existiera
      if (!doc.exists || doc.data().usuario_id !== usuario_id) {
        throw new ErrorNegocio('NO_ENCONTRADO', 'La notificación no existe');
      }
      await ref.update({ leida: true });
    },

    // ---- actividad (bitácora)
    async registrarActividad({ usuario_id, accion, detalle }) {
      await db.collection('actividad').add({ usuario_id, accion, detalle, creado_en: Timestamp.now() });
    },
    async listarActividad(limite) {
      const snap = await db.collection('actividad').orderBy('creado_en', 'desc').limit(limite).get();
      return snap.docs.map(leer);
    },

    // ---- reseñas (un documento por cita: resena_cita_<id>)
    async crearResena(doc) {
      const ref = db.collection('resenas').doc(`resena_cita_${doc.cita_id}`);
      try {
        await ref.create({ ...doc, creado_en: Timestamp.now() });
      } catch (e) {
        if (e.code === 6) throw new ErrorNegocio('DUPLICADO', 'Esta cita ya tiene una reseña');
        throw e;
      }
      return leer(await ref.get());
    },
    async obtenerResena(cita_id) {
      const doc = await db.collection('resenas').doc(`resena_cita_${cita_id}`).get();
      return doc.exists ? leer(doc) : null;
    },
    async listarResenas({ barbero_id } = {}) {
      let q = db.collection('resenas');
      if (barbero_id) q = q.where('barbero_id', '==', barbero_id);
      const snap = await q.get();
      return snap.docs.map(leer).sort(masNuevoPrimero);
    },
    async eliminarResena(cita_id) {
      await db.collection('resenas').doc(`resena_cita_${cita_id}`).delete();
    },

    // Borra toda la huella de una cita al eliminarla definitivamente de SQL
    async eliminarPorCita(cita_id) {
      const consultas = await Promise.all([
        db.collection('notificaciones').where('datos_cita.cita_id', '==', cita_id).get(),
        db.collection('actividad').where('detalle.cita_id', '==', cita_id).get(),
        db.collection('resenas').where('cita_id', '==', cita_id).get(),
      ]);
      const batch = db.batch();
      consultas.forEach((snap) => snap.docs.forEach((d) => batch.delete(d.ref)));
      await batch.commit();
    },
  };
}

module.exports = { crearRepoNoSql };
