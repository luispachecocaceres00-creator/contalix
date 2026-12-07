# Lista de seguridad de Contalix

## Ya aplicado en el código
- Contraseñas gestionadas por Supabase Auth (nunca se guardan ni registran en la app).
- Solo la clave pública `anon` en la app; `service_role` nunca.
- Perfil protegido con RLS: cada usuario solo accede a su fila (`supabase/schema.sql`).
- Restricciones CHECK en la base de datos (edad, peso, altura), además de la validación en la app.
- Eliminación de cuenta con reconfirmación de contraseña y borrado en cascada.
- Bloqueo temporal de 60 s tras 5 inicios de sesión fallidos (capa extra; el límite real lo pone Supabase).

## Pendiente de configurar por ti (Supabase, panel web)
- Authentication > Providers > Email: confirmación de correo activada.
- Authentication > Policies: longitud mínima de contraseña 8; protección contra contraseñas filtradas (según tu plan).
- Authentication > Rate Limits: revisar los valores por defecto.
- Ejecutar `schema.sql` y `delete_account.sql`, y comprobar en Table Editor que RLS aparece activado.

## Pendiente al preparar la versión de producción
- Compilar con `flutter build ... --obfuscate --split-debug-info=<carpeta>`.
- Android: `android:allowBackup="false"` en el manifiesto; solo HTTPS.
- Política de privacidad y términos antes de publicar (datos de salud = datos sensibles; Ley 21.719 en Chile).
- Prueba de que un usuario NO puede leer el perfil de otro (con dos cuentas de prueba).
