# Proceso de Google para el piloto privado

Ejecutar este proceso en un servidor privado con Node 22 o superior. Aplicar todas las migraciones en orden. Configurar los secretos en el entorno del servidor y dejar la PWA con su clave publicable. Para el primer ensayo usar una copia editable de la hoja, una carpeta privada de prueba y un proyecto Supabase de prueba.

## Instalación

Desde esta carpeta, ejecutar:

```text
npm ci
npx playwright install chromium
npm start
```

En Linux, el alojamiento también necesita las bibliotecas del sistema de Chromium. Se puede preparar la imagen con `npx playwright install --with-deps chromium`.

Variables de servidor:

| Variable | Valor |
|---|---|
| `DATABASE_URL` | Conexión PostgreSQL con TLS verificado. Usar conexión directa o pooler en modo sesión para el bloqueo del proceso. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REFRESH_TOKEN` | Credenciales OAuth y autorización sin conexión de la identidad de Google del proceso. |
| `LP_ENABLE_SHEETS` | `1` para habilitar la lectura de Semana y la actualización de Clientes. |
| `GOOGLE_SHEET_ID` | ID de la copia editable para el piloto. |
| `LP_ENABLE_DRIVE` | `1` para habilitar los recibos. |
| `GOOGLE_DRIVE_FOLDER_ID` | ID de la carpeta de recibos de prueba. |

Conceder acceso a esos destinos a una identidad de Google dedicada. Habilitar las APIs de Drive y Sheets en el proyecto de Google Cloud. Usar OAuth con acceso sin conexión. Para Drive, preferir el permiso por archivo `drive.file` y abrir la carpeta con el mismo cliente OAuth usando Google Picker. Para Sheets se puede usar el mismo permiso si la copia de la hoja también se abrió con ese cliente. Si se elige un permiso más amplio para Sheets, limitar la cuenta dedicada a los archivos del piloto. No guardar los secretos en archivos del sitio ni enviarlos por chat. [OAuth de Google](https://developers.google.com/identity/protocols/oauth2/web-server) · [Permisos de Drive](https://developers.google.com/workspace/drive/api/guides/api-specific-auth) · [Permisos de Sheets](https://developers.google.com/workspace/sheets/api/scopes)

Programar `npm start` cada minuto. Cada ejecución procesa un ciclo y termina. Si todavía se está ejecutando un ciclo, el bloqueo de PostgreSQL evita que otro publique a la vez. El proceso conserva los trabajos pendientes cuando una API falla. Los registros de salida omiten cuerpos de API, credenciales y datos del cliente. Consultar [SHEETS.md](SHEETS.md) y [DRIVE.md](DRIVE.md) para preparar los destinos y probar cada flujo.

El operador puede consultar el estado sin imprimir los datos de los clientes:

```sql
select kind, count(*) as pendientes, min(revision) as primera_revision
from lp_private.google_outbox
where completed_at is null
group by kind;
```
