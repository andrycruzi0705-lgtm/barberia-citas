# Barbería · Sistema de citas (Supabase + Firestore + Node.js)

Arquitectura híbrida: **Supabase (PostgreSQL)** guarda usuarios, servicios, citas y pagos (transacciones ACID).
**Firestore (NoSQL)** guarda reseñas, notificaciones y actividad. Una API Node.js/Express las une y sirve la interfaz web.


