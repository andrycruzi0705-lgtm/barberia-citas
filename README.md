# Barbería · Sistema de citas (Supabase + Firestore + Node.js)

Arquitectura híbrida: **Supabase (PostgreSQL)** guarda usuarios, servicios, citas y pagos (transacciones ACID).
**Firestore (NoSQL)** guarda reseñas, notificaciones y actividad. Una API Node.js/Express las une y sirve la interfaz web.

## 0. Solo quiero ver la interfaz
Haz doble clic en `vista_previa.html`. Funciona sin instalar nada (datos de demostración en memoria).
Contraseña de todas las cuentas: `Barberia#2026`
- admin: `admin@barberia.test`
- barbero: `luis@barberia.test`
- cliente: `carlos@correo.test`

## 1. Ejecutar la versión real (PowerShell)
```powershell
cd app
npm install
copy .env.example .env      # luego edita .env con tus llaves
npm run usuarios-auth       # crea las cuentas en Supabase Auth (una sola vez)
npm start                   # abre http://localhost:3000
```

### Qué va en `.env`
- `SUPABASE_URL`: Project Settings → API → Project URL
- `SUPABASE_SERVICE_ROLE_KEY`: Project Settings → API Keys → service_role (secreta)
- `FIREBASE_SERVICE_ACCOUNT`: el JSON completo de la cuenta de servicio en UNA línea, **o** deja el archivo `serviceAccountKey.json` en esta carpeta
- `PASSWORD_DEMO`: contraseña de las cuentas demo (cámbiala antes de publicar)

**Nunca** subas `.env` ni `serviceAccountKey.json` a GitHub (ya están en `.gitignore`) ni los pegues en un chat.

Si Supabase rechaza los correos `.test`, ejecuta en el editor SQL:
```sql
UPDATE usuarios SET correo = replace(correo, '.test', '.com');
```

## 2. Otros comandos
- `npm run demo`: servidor local con datos en memoria (sin nube)
- `npm test`: 25 pruebas automáticas de la lógica de la API
- `npm run vista-previa`: regenera `vista_previa.html`

## 3. Estructura
- `server.js`: adaptador Express
- `src/`: lógica (rutas, handlers, repositorios SQL / NoSQL / memoria)
- `public/`: interfaz (HTML + CSS + JS, Bootstrap por CDN)
- `firestore.rules`: reglas que niegan todo acceso directo; el acceso es solo por la API
- `test/`: pruebas
