# Recibos en Google Drive

El proceso servidor lee las tareas de recibos de PostgreSQL y usa el mismo generador de La Popular Ventas. Guarda un PDF por venta nueva confirmada en la base compartida. El nombre lleva la dirección normalizada y la fecha local de Philadelphia, por ejemplo `100-Calle-Jose.2026-11-13.pop.pdf`. Una venta sin dirección usa `sin-direccion`. Las ventas con la misma dirección y fecha tienen archivos independientes.

1. Aplica las migraciones en orden, incluida `20261113000300_drive_payload.sql`, antes de las ventas de prueba. Esa migración adjunta los pagos aplicados en la misma confirmación.
2. Sigue la configuración OAuth y de base de datos del proceso servidor. Habilita la API de Google Drive. Para el piloto configura `LP_ENABLE_DRIVE=1` y `GOOGLE_DRIVE_FOLDER_ID` con el ID de una carpeta de prueba privada. Usa una identidad con acceso de escritura. Para una carpeta existente en Mi unidad, el alcance `drive.file` requiere conceder acceso a la carpeta a la aplicación con Google Picker. Usar el ID de una carpeta existente por sí solo no concede ese acceso. El proceso incluido usa OAuth con el usuario autorizado para la carpeta. [Alcances de Google Drive](https://developers.google.com/workspace/drive/api/guides/api-specific-auth)
3. En `integraciones/`, ejecuta `npm ci`, instala el navegador con `npx playwright install chromium` y lanza `npm start`. En Linux puede ser necesario `npx playwright install --with-deps chromium`. Programa el mismo comando periódicamente en el servidor.
4. Confirma dos ventas ficticias con la misma dirección y fecha y comprueba que haya dos PDF. Vuelve a ejecutar el proceso y comprueba que siguen siendo dos. Verifica que un cobro parcial muestra el saldo correcto en el PDF. Las cotizaciones, los datos DEMO y las ventas de la importación inicial no producen recibos. Después del piloto, el destino autorizado es [La Popular - Recibos de pedidos](https://drive.google.com/drive/folders/1f_vyq7R1jsbO6JoRP07dFixydZCBb-bj).

El proceso reserva y guarda un ID de archivo antes de enviar los bytes. Si se interrumpe la subida, consulta ese mismo ID y verifica que corresponde a la venta y la carpeta. Un PDF que se movió o envió a la papelera deja la tarea pendiente para revisión. El proceso no cambia permisos ni envía el archivo al cliente. [Reintentos con IDs pregenerados](https://developers.google.com/workspace/drive/api/guides/manage-uploads#use_a_pre-generated_id_to_upload_files)

El PDF refleja la venta y sus pagos al confirmarse. Los pagos, firmas y cambios posteriores no sustituyen ese archivo. Las tareas previas a la tercera migración pueden carecer del detalle de pagos. Revisa esas tareas antes de activar Drive en una base de piloto existente. Si el PDF supera 5 MB, la tarea queda pendiente.

Prueba sin credenciales con `node pruebas/prueba_drive.js`. Con Chromium instalado, agrega la variable `LP_TEST_PDF=1` para verificar también el PDF real de una venta ficticia.

