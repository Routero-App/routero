# Fotos privadas de Routero

Las fotos elegidas en Catálogo se reducen con el mecanismo existente (300 px,
máximo 60 KB). Al guardar, quedan junto con la operación en la cola en memoria.
La cola sube primero el archivo y guarda su referencia antes de llamar a la RPC
del catálogo. Si falla la red se reintenta con la misma ruta en el siguiente envío.

El bucket privado `routero-fotos` separa los archivos por
`<empresa UUID>/<productos|variantes>/<entidad UUID>/<op_id UUID>.<webp|jpeg|png>`.
La tabla del catálogo guarda `foto: "storage:<ruta>"`, nunca los bytes ni un
enlace firmado que pueda vencer. `routero_cambios_desde` transmite esa referencia
a los demás dispositivos. Las fotos del producto y de cada presentación se
sincronizan de forma independiente; quitar una foto envía la cadena vacía.

Los miembros activos leen únicamente los archivos de su empresa. Subir exige
`catalogo:editar`. No hay sobrescritura ni borrado desde los clientes, incluso
si otro bucket tiene una política permisiva. El servidor comprueba que cada
referencia pertenece a la misma empresa y entidad y que el archivo ya existe.
El bucket limita tamaño y tipos; SVG no está permitido.

La descarga autenticada se guarda solo en memoria, separada por empresa,
usuario y referencia; al recargar se vuelve a descargar (la app es solo en
línea: nada queda en el dispositivo). Un cambio de cuenta o empresa no comparte
esa copia. No se crean URLs públicas. Si una descarga falla se conserva el
marcador y se intenta otra vez al pintar o recuperar la red. El catálogo nunca
espera la descarga.

El almacenamiento de fotos (bucket, políticas y validaciones) está en la sección
"Photos (Storage)" de `supabase/migrations/20261125000500_routero_esquema.sql`
(originalmente migración `20261119000200_routero_fotos_storage`), solo para
Routero en el proyecto de pruebas. No ejecuta operaciones en ningún Supabase.
No se cambia el backend ni la configuración del piloto.

Las fotos del paquete local se suben cuando se guarda su producto/presentación
en Routero. No se importa automáticamente el catálogo de una empresa a otra.
No hay fotos por enlace a otro sitio (`fotoUrl` se quitó el 2026-12-20): la CSP solo deja ver fotos propias.
Quitar o reemplazar una referencia conserva el objeto antiguo: hace falta una
limpieza administrativa futura de archivos huérfanos, con periodo de gracia
para operaciones aún en cola, sin borrar referencias usadas.

Validación (desde la raíz del repositorio): `node app/pruebas/correr.js`, `node app/build.js`,
`supabase/pruebas/sql.sh` en PostgreSQL desechable y `node app/pruebas/e2e_fotos_storage.mts`.
La última prueba simula Storage y dos dispositivos; la prueba SQL verifica RLS
y RPC, no ejecuta el servicio HTTP real de Storage. La integración final contra
el servicio de pruebas queda para después de revisar y subir el cambio.

## Logo de la empresa (20261205000700)

El logo ya no viaja como bytes dentro de `config.marca.logo`. Usa el mismo bucket
privado `routero-fotos`, con la ruta `<empresa UUID>/logo/<uuid>.<webp|jpeg|png>`
(el nombre es un UUID nuevo en cada subida: nada se sobrescribe ni se borra).
`empresas.marca.logo` (y `config.marca.logo` en el dispositivo) guarda
`"storage:<ruta>"` o la cadena vacía; nunca bytes ni enlaces.

- Subir exige `config:empresa` y el prefijo de la propia empresa (política de
  `storage.objects` vía `foto_acceso_sin_plan`); no depende del módulo `fotos` del
  plan, solo de que la empresa no esté en solo lectura. Leer: cualquier miembro activo.
- `routero_guardar_marca` (`guardar_marca`) acepta `logo` vacío o
  `storage:<esta empresa>/logo/<uuid>.<ext>` con el objeto ya subido; si no, `22023`
  (otra empresa, carpeta de fotos, data URL, enlace https, objeto ausente). Una ruta de
  logo tampoco sirve como foto de producto (`validar_foto_fila` exige la carpeta de la tabla).
- Cliente: `LP.marca.subirLogoElegido(archivo)` reduce la imagen (PNG/JPEG, 400 x 160 px
  máx., ≤ 60 KB, el límite del bucket), la sube y devuelve la referencia (se sube al
  elegirla; un logo que se elige y no se guarda queda huérfano, igual que una foto
  reemplazada). `LP.fotosStorage.cargarLogo(ref)` lo descarga con la sesión a la misma
  memoria de las fotos (por empresa, usuario y referencia; al recargar se vuelve a
  descargar). Encabezado, vistas previas y recibo lo leen de ahí
  (`logoEnMemoria`, síncrono). No hay URLs públicas ni copia en el dispositivo.
- Camino viejo eliminado: ni `05-marca.js`, ni `recibo.js`, ni el asistente, Configuración
  o Personalizar aceptan un logo en bytes o un enlace; `completarMarca` (01-almacen.js)
  lo vacía al cargar.
- Migración de datos: `20261205000700_routero_logo_storage.sql` deja en `''` (y apaga
  `logoEnRecibo`) todo `empresas.marca.logo` que no sea una referencia de logo propia.
  No había datos reales; quien tenía logo debe elegirlo de nuevo.
- Pruebas: `supabase/pruebas/pruebas_logo_storage.sql`, `app/pruebas/prueba_logo.js` y
  `app/pruebas/e2e_logo.mts` (grupo `completo`).
