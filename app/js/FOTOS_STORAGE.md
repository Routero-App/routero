# Fotos privadas de Routero

Las fotos elegidas en Catálogo se reducen con el mecanismo existente (300 px,
máximo 60 KB). Al guardar, quedan junto con la operación en IndexedDB.
La cola sube primero el archivo y guarda su referencia antes de llamar a la RPC
del catálogo. Al recuperar la conexión se reintenta con la misma ruta.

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

La descarga autenticada se guarda en una base IndexedDB independiente,
`routero-fotos`, separada por empresa, usuario y referencia. Se puede ver una
foto descargada sin internet. Un cambio de cuenta o empresa no comparte esa
copia. Como los otros datos offline de la app, una copia ya descargada puede
seguir disponible para esa cuenta sin conexión. No se crean URLs públicas.
Sin espacio para cachear, se conserva el marcador y se intenta otra vez
al pintar o recuperar la red. El catálogo nunca espera la descarga.

El almacenamiento de fotos (bucket, políticas y validaciones) está en la sección
"Photos (Storage)" de `supabase/migrations/20261125000500_routero_esquema.sql`
(originalmente migración `20261119000200_routero_fotos_storage`), solo para
Routero en el proyecto de pruebas. No ejecuta operaciones en ningún Supabase.
No se cambia el backend ni la configuración del piloto.

Las fotos del paquete local se suben cuando se guarda su producto/presentación
en Routero. No se importa automáticamente el catálogo de una empresa a otra.
Los enlaces HTTPS existentes siguen disponibles mediante `fotoUrl`.
Quitar o reemplazar una referencia conserva el objeto antiguo: hace falta una
limpieza administrativa futura de archivos huérfanos, con periodo de gracia
para operaciones offline, sin borrar referencias usadas.

Validación (desde la raíz del repositorio): `node app/pruebas/correr.js`, `node app/build.js`,
`supabase/pruebas/sql.sh` en PostgreSQL desechable y `python app/pruebas/e2e_fotos_storage.py`.
La última prueba simula Storage y dos dispositivos; la prueba SQL verifica RLS
y RPC, no ejecuta el servicio HTTP real de Storage. La integración final contra
el servicio de pruebas queda para después de revisar y subir el cambio.
