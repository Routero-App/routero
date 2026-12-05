# Eliminar cuenta y empresa

Implementación en `js/17-cuenta.js`, `js/17-borrado-local.js`, función Edge `eliminar-cuenta` y la sección "Account and company deletion" de `supabase/migrations/20261125000500_routero_esquema.sql` (originalmente migración `20261121000400_routero_eliminar_cuenta`). No se han desplegado funciones ni ejecutado borrados remotos como parte de esta entrega.

## Uso

Configuración → Mi cuenta; cualquier perfil también entra desde el botón de su sesión → Mi cuenta, aunque no tenga Configuración. Sin empresa, el acceso está en el formulario de sesión. Página pública: https://app.routerodispatch.com/legal/eliminar-cuenta.html (para el campo de eliminación en Google Play; se publica con el sitio). No exige aceptar condiciones para ejercer el derecho.

Confirmaciones exactas e independientes: ELIMINAR MI CUENTA / ELIMINAR EMPRESA. La primera afecta todas las empresas del usuario; las de un solo miembro también se eliminan. En empresas compartidas deben quedar gestores activos de equipo y perfiles. Si sale el creador, la propiedad pasa a otro miembro activo que ya tenga ambos permisos; si no existe, se bloquea y se indica asignarlos antes en Equipo. La segunda exige ser el creador/propietario actual y tener equipo:gestionar; no basta llamarse “dueño”.

La cuenta elimina Auth, membresías, invitaciones abiertas a su correo (se emparejan por el correo confirmado de la sesión, sin código; requiere "Confirm email" activado en Supabase Auth) e identificadores estructurados de su actividad. El negocio compartido conserva sus ventas/rutas con referencias de autor nulas. Sus fotos compartidas siguen siendo del negocio: el worker crea una copia con propiedad de servicio, borra la original y la devuelve a la misma ruta mediante API de Storage. El manifiesto y el temporal permiten reintentar si falla un paso. No se modifica la tabla Storage por SQL. Texto libre/documentos que otro negocio haya aportado pueden requerir una revisión de derechos separada; no se promete borrar cualquier mención de una persona en datos de terceros.

Stripe (política de privacidad §8; desde la migración `20261130000100_routero_borrado_stripe`): antes de borrar fotos o datos, el worker cancela de inmediato la suscripción de Stripe de cada empresa que se elimina y pide a Stripe borrar su cliente, salvo que otra empresa que sigue existiendo use ese mismo cliente. Si Stripe ya no lo tiene (404) cuenta como hecho; cualquier otro error, o la falta de STRIPE_SECRET_KEY cuando hay datos de Stripe, detiene el trabajo y el barrido diario reintenta. No hace reembolsos: la Política de reembolsos se aplica a pedido. Salir de una empresa compartida no toca su cobro.

Eliminar empresa borra sus tablas de negocio y fotos, perfiles, membresías, invitaciones, cola e integraciones de Routero; conserva las cuentas Auth de los demás miembros. Routero ya no tiene integración con Google Sheets/Drive (se quitó el 25 nov 2026), así que no hay archivos externos de ese tipo que borrar.

## Estados y seguridad

Solicitud autenticada por getUser en el servidor, JWT capturado del actor y confirmación escrita. La identidad no llega como parámetro confiable. La RPC comprueba de nuevo permisos y propietario. Bloqueos de empresa/membresías/perfiles protegen el último gestor. Se congelan los accesos afectados después de persistir el trabajo; una cuenta en eliminación no puede crear/reabrir membresías.

pendiente → procesando → datos_borrados → completo. Un 202 solo significa **solicitud aceptada**. Lease de diez minutos, progreso por foto, idempotencia y disparo por evento (trigger) y barrido diario para recuperarse de fallos/interrupciones. Un error de Storage impide borrar los datos; un error de Auth impide marcar completo. Una migración futura con otra dependencia FK hará fallar y revertir el paso SQL completo en lugar de saltarse la tabla silenciosamente.

Las RPC de tomar/progreso/datos/completar son exclusivas de service_role; las tablas de trabajos y evidencia no son accesibles al cliente. Los logs solo indican el id opaco de trabajo; no cuerpos, JWT, credenciales ni nombres de fotos. Vigilar solicitudes no completadas, errores y el barrido diario en operación.

## Despliegue (solo routero-pruebas; nunca el piloto)

1. Dejar que la integración aplique el esquema (archivo único de `supabase/migrations/`) a **routero-pruebas** al llegar a `prod`.
2. En Secrets del proyecto de pruebas, crear ROUTERO_BORRADO_WORKER_TOKEN con un valor aleatorio fuerte, independiente de JWT y claves de servicio. Si los pagos con tarjeta están encendidos, la función también necesita STRIPE_SECRET_KEY (la misma que usa crear-checkout); sin ella, una empresa con Stripe no se borra. SUPABASE_URL, SUPABASE_ANON_KEY y SUPABASE_SERVICE_ROLE_KEY son las variables de servidor. Nunca copiarlas a JavaScript, archivos versionados o esta bitácora.
3. Desplegar con `supabase functions deploy eliminar-cuenta --project-ref <project-ref> --no-verify-jwt`. El gateway no verifica JWT porque el worker usa un secreto distinto; el handler verifica getUser para toda petición de usuario y exige el secreto para procesar.
4. Guardar en Vault dos secretos y habilitar pg_net (y pg_cron, solo para el barrido diario) en **pruebas**:
   - `routero_borrado_worker`: el mismo valor de ROUTERO_BORRADO_WORKER_TOKEN.
   - `routero_borrado_url`: `https://<project-ref>.supabase.co/functions/v1/eliminar-cuenta`.

   No hay cron por minuto (regla 10 de AGENTS.md: sin sondeo). La migración `20261205000400_routero_borrado_por_evento` quita `routero-borrados` y crea un trigger en `routero_private.borrados`: al insertar una fila `pendiente` llama al worker con `net.http_post` (asíncrono, sale al confirmar la transacción). Es la única vía de arranque: la función `eliminar-cuenta` responde 202 y no procesa en línea. Ningún UPDATE dispara (la ejecución que tiene el lease termina el trabajo ella misma), así que el worker no se llama a sí mismo. Si falta alguno de los dos secretos, el trigger falla con el mensaje neutro «servicio no disponible» (el detalle queda en el log del servidor) y la solicitud no se crea (no se acepta trabajo que nadie procesaría).

   **Excepción a la regla 10, aprobada por Matías el 4 dic 2026 (Notion #39):** un único barrido diario, `cron.schedule('routero-borrados-diario','17 4 * * *', 'select routero_private.borrado_barrido()')`, que la migración programa sola si existe pg_cron. Sin él, un borrado cuya ejecución murió (fallo de la función, falta STRIPE_SECRET_KEY, error de Storage o Auth) conservaría su lease de diez minutos sin que llegue otro evento y quedaría atascado. El barrido envía una petición por cada trabajo sin lease vigente (máximo 50 por barrido; cada petición toma el más antiguo) (y al menos una al día, porque `routero_borrado_tomar` también purga evidencia y pagos vencidos). Consecuencia: un fallo se reintenta como mucho una vez al día, no cada minuto; vigilarlo en operación.

5. **Antes de habilitar solicitudes**, acordar la política con el responsable/asesor legal. Configurar desde SQL administrativo la fila de routero_private.politica_borrado: unico=true, evidencia_dias = plazo aprobado (0 si no debe retenerse), fundamento = explicación pública aprobada. No hay valor por omisión ni plazo legal inventado. Sin esta fila, las solicitudes se rechazan sin congelar ni borrar datos. No usar el plazo de dos días de las pruebas. Plazo elegido por Matías (30 nov 2026): **2 años (730 días)**, el que promete la política de privacidad §7 desde la versión 2026-11-30. No está cargado en ninguna base; correrlo solo con su visto bueno y después de los pasos 1 a 4, porque esta fila enciende el borrado:

   ```sql
   insert into routero_private.politica_borrado(unico, evidencia_dias, fundamento)
   values (true, 730, 'Guardamos qué versión de los términos y de la política de privacidad aceptó y cuándo, durante 2 años después de terminada la cuenta, como prueba ante disputas sobre lo aceptado; luego se borra (política de privacidad, sección 7).')
   on conflict (unico) do update set evidencia_dias = excluded.evidencia_dias, fundamento = excluded.fundamento;
   ```

6. Verificar en un proyecto desechable todos los pasos: Auth eliminado, fotos borradas/conservadas según destino, fallos de Storage/Auth y recuperación por el barrido diario. No crear cuentas de prueba en el Supabase del piloto ni usar cuentas reales para esta verificación.
7. Completar documentos legales, canal de privacidad y ciclo de respaldos antes de publicar como producto definitivo. Ver `docs/auditoria/LEGAL_PENDIENTES.md` y `app/app-nativa/TIENDAS.md`.

No basta subir el cambio a `prod` para activar el proceso: requiere desplegar la función, secretos de Vault y política aprobada.

## Qué se conserva y cuánto

- Historial comercial de empresas compartidas: permanece para ese negocio, sin la identidad de la cuenta eliminada en referencias/atributos estructurados de autor. Sus plazos y bases legales deben acordarse en los contratos de tratamiento; la eliminación de la empresa sí elimina esos datos del servicio activo.
- Evidencia de aceptación: solo si la política aprobada requiere un plazo mayor que cero. Se traslada a routero_private.evidencia_retenida: identificador pseudónimo, empresa/contexto, decisiones, versiones/huellas de documentos, método y fechas ya existentes, sin añadir correo/IP/documentos de identidad. Vence a los días aprobados desde la solicitud. La ejecución periódica la elimina; no se usa para prestar el servicio ni se expone a usuarios. Documentos contractuales públicos sin información personal permanecen versionados.
- Registros de pago de la suscripción (política de privacidad §7, desde la migración `20261130000200_routero_borrado_pagos_retenidos`; Matías, 30 nov 2026): al eliminar una empresa, cada pago de `routero_private.suscripcion_pagos` se copia a `routero_private.pagos_retenidos` (monto, moneda, fecha, referencia de factura e id opaco de la empresa; sin nombres, correos ni quién pagó) con vencimiento a los 6 años de la solicitud. La ejecución periódica del worker borra los vencidos. Ningún cliente puede leer la tabla.
- Prevención de abuso de la prueba gratuita (`routero_private.pruebas_usadas`, sección "Free trial control" del archivo de esquema; originalmente migración 20261123000300): NO se borra al eliminar empresa ni cuenta, a propósito (si se borrara, "borrar y volver a crear" renovaría la prueba). Solo guarda huellas SHA-256 con sal secreta (no hay correo, nombre, id de usuario ni IP legibles, ni clave foránea hacia Auth): la huella de la cuenta y la del correo normalizado (sección "Security hardening" del esquema, originalmente migración 20261123000800; Gmail sin puntos ni +etiqueta) se conservan sin límite, de modo que borrar la cuenta y registrarse otra vez con el mismo correo no renueva la prueba; la de la IP se anula a los 180 días. Está declarado en `app/legal/privacidad.md` secciones 3, 7 y 8. Si Matías decide lo contrario, basta una migración nueva que vacíe la tabla; la regla "una prueba por cuenta" dejaría de poder aplicarse.
- Trabajo de borrado: identificadores mínimos, alcance y fechas durante el proceso; al completar se vacía el manifiesto de objetos y el registro se elimina a los 30 días para recuperación/idempotencia operativa. Ese plazo es técnico y está declarado, no una obligación legal.
- Contraseña, tokens y perfil Auth: borrado duro por Auth Admin, no desactivación ni soft delete. Supabase puede mantener un JWT hasta su expiración; las membresías congeladas y el bloqueo de nuevas membresías impiden acceso al negocio durante ese tiempo.
- Copias de respaldo del proveedor: plazo/rotación todavía pendiente de decisión; no se afirma que desaparezcan inmediatamente. Si se restaura un respaldo, deben reaplicarse las eliminaciones antes de abrir acceso. La configuración comercial sigue bloqueada por los pendientes legales.
- Dispositivo actual: eliminación de sus bases de empresa y caché privada de fotos. Al eliminar cuenta se limpian todas las copias Routero del dispositivo compartido (se advierte), sin tocar la base del piloto. Otros dispositivos deben limpiar sus copias cuando se revoque la sesión; no hay borrado remoto garantizado de equipos desconectados ni de respaldos descargados por el cliente.

## Pruebas

Node: núcleo Edge simulado, orden Storage → datos → Auth, recuperación, autenticación, token del actor y limpieza de la pestaña (nada queda en el dispositivo). SQL: propietario/último gestor, aislamiento, evidencia con vencimiento, lease, datos con dependencias y separación empresa/cuenta. Chrome: index/dist, página pública, confirmaciones/cancelación, bloqueo del último gestor, vendedor con acceso a su cuenta y limpieza IndexedDB; Auth y Edge siempre simulados.

Fuentes técnicas: https://supabase.com/docs/guides/auth/managing-user-data · https://supabase.com/docs/reference/javascript/auth-admin-deleteuser · https://supabase.com/docs/reference/javascript/storage-from-copy · https://supabase.com/docs/reference/javascript/storage-from-move · https://supabase.com/docs/reference/javascript/storage-from-remove .
