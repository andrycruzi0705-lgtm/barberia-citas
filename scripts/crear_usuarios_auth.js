'use strict';

// Crea en Supabase Auth una cuenta de acceso para cada usuario de la tabla "usuarios".
// Se ejecuta una sola vez:  npm run usuarios-auth
// Todas las cuentas reciben la contraseña definida en PASSWORD_DEMO (archivo .env).

const { createClient } = require('@supabase/supabase-js');

const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, PASSWORD_DEMO } = process.env;
if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY || !PASSWORD_DEMO) {
  console.error('Faltan SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY o PASSWORD_DEMO en el archivo .env');
  process.exit(1);
}
if (PASSWORD_DEMO.length < 8) {
  console.error('PASSWORD_DEMO debe tener al menos 8 caracteres.');
  process.exit(1);
}

(async () => {
  const sb = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY,
    { auth: { persistSession: false, autoRefreshToken: false } });

  const { data: usuarios, error } = await sb.from('usuarios')
    .select('correo, nombre, apellidos, id_rol, roles(nombre_rol)').order('id_rol');
  if (error) { console.error('No se pudo leer la tabla usuarios:', error.message); process.exit(1); }

  let creadas = 0; let existentes = 0; let fallidas = 0;
  for (const u of usuarios) {
    const { error: e } = await sb.auth.admin.createUser({
      email: u.correo, password: PASSWORD_DEMO, email_confirm: true,
    });
    const rol = u.roles.nombre_rol.padEnd(8);
    if (!e) { creadas++; console.log(`  creada    ${rol} ${u.correo}`); }
    else if (/already|registered|exists/i.test(e.message)) { existentes++; console.log(`  ya existe ${rol} ${u.correo}`); }
    else { fallidas++; console.error(`  ERROR     ${rol} ${u.correo}: ${e.message}`); }
  }
  console.log(`\nListo: ${creadas} creadas, ${existentes} ya existían, ${fallidas} con error.`);
  if (fallidas) process.exitCode = 1;
})();
