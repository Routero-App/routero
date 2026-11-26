# La Popular Ventas 1.2.0 · piloto privado

Claude mantiene la dirección del proyecto. Este paquete parte de los dos ZIP v1.1.0 del traspaso anterior. Se compararon los archivos comunes y coincidieron. El código original conserva su PWA, el formato de recibo, la impresión y los flujos de venta, pagos e inventario. El ZIP del sitio se vuelve a generar desde este código.

## 1. Supabase y los iPads

El piloto conserva el modelo actual de colecciones y centavos enteros. PostgreSQL guarda una copia compartida con revisión, un registro de IDs de operaciones confirmadas y una señal de Realtime que contiene únicamente el número de revisión. Cada acción local guarda los datos y su cola en la misma transacción de IndexedDB. Al volver la conexión, la app reenvía la cola en orden. También consulta al volver a primer plano y cada 15 segundos como recuperación si se perdió la señal. El borrador, el vendedor seleccionado y los ajustes de impresión quedan en el dispositivo.

**Límite del piloto.** Se envía la copia completa de las colecciones con cada operación. Si otro iPad avanzó la revisión mientras hay cambios pendientes, el servidor rechaza el envío y la app conserva la cola. Descargar la copia desde el aviso, pausar cambios en ese dispositivo y conciliar con el encargado. Los tickets y recibos generados mientras hay pendientes conservan la numeración local y son provisionales. Pueden coincidir con los de otro iPad. Antes de un uso general, Claude debe llevar las operaciones a entidades con versiones y asignar números definitivos en el servidor o reservar rangos por iPad. Hasta entonces, usar un solo iPad para emitir comprobantes definitivos y probar concurrencia con datos ficticios. La misma limitación se aplica a inventario y cobros concurrentes.

### Configuración del piloto

1. Abrir [el panel de Supabase](https://supabase.com/dashboard). Si hay una sesión abierta, comprobar en el menú de cuenta que corresponde al titular. Completar personalmente el registro o la recuperación oficial con el correo autorizado si hace falta. Las credenciales y la verificación se introducen en Supabase.
2. Crear un proyecto privado de prueba. En SQL Editor ejecutar los archivos en orden dentro de `supabase/migrations`. En Authentication deshabilitar el registro público y crear una identidad distinta por iPad desde el panel. Estas identidades solo habilitan dispositivos y tienen el mismo acceso a los datos de la app. Dar acceso mediante SQL con el UUID que muestra Authentication.
   
   ```sql
   insert into lp_private.devices (user_id, label)
     values ('UUID-DEL-USUARIO-DE-AUTH', 'iPad piloto 1');
   ```

   Para retirar el acceso en línea, ejecutar `update lp_private.devices set enabled = false where user_id = 'UUID';` y retirar o borrar el almacenamiento del iPad gestionado. La revocación de servidor no borra la copia que ya está almacenada para uso sin conexión.
3. Completar `js/supabase-config.js` con la URL del proyecto y la clave **publishable**. Las claves secretas y de administración se quedan en el servidor. Ejecutar `node build.js` y publicar únicamente `dist/sitio/` en un origen HTTPS con acceso privado. El catálogo de arranque de la versión original trae fichas de clientes en JavaScript. El ZIP del sitio entregado ya trae una semilla reducida al cliente genérico. Para regenerarlo desde el ZIP de código, ejecutar antes `node herramientas/semilla-privada.js` en una copia de publicación. Usar un perfil y origen dedicados. El HTML autónomo mantiene el modo local.
4. En Safari reciente, usar el mismo origen e instalación en cada prueba. Abrir el botón de sincronización del encabezado. En el primer dispositivo, importar el respaldo de prueba antes de vincular y marcar **Publicar los datos de este iPad como base inicial**. En el segundo, exportar su respaldo local y marcar que se puede usar la base compartida. Los iPads deben usar identidades distintas. Para cambiar el destino Supabase, usar un origen de pruebas nuevo y un respaldo preparado para ese destino.
5. Probar una venta con pago e inventario desde el primer iPad. Verificar que aparece en el segundo y que mantiene el saldo y los movimientos. Poner un iPad en modo avión, hacer una venta, cerrar y reabrir, volver a conectar y comprobar que se publica una vez. Repetir con ambos iPads editando sin conexión y comprobar el aviso y la descarga del conflicto. Verificar impresión, firma, reparto y estado de cobro. Deshabilitar una identidad y comprobar que ya no puede leer ni confirmar en Supabase. Ejecutar `node pruebas/correr.js` para las pruebas locales.

### Paso de datos reales

Exportar cada iPad desde el origen actual. Guardar copias intactas. En una copia local, retirar DEMO con la herramienta de la app para revertir su inventario. Conciliar manualmente clientes y variantes, ventas y sus pagos, referencias de ticket y recibo, y existencias por variante. El importador existente combina por ID y puede omitir IDs repetidos entre iPads. Confirmar totales de ventas, saldos y conteo de existencias antes de publicar el respaldo único. Para detener el piloto, exportar también los iPads con pendientes y detener el envío en el servidor deshabilitando sus identidades. Conservar el proyecto y los respaldos hasta cerrar la conciliación.

## 2. Clientes La Popular

La [hoja Clientes La Popular](https://docs.google.com/spreadsheets/d/1JuPU0crquYOzYOh_LFMmzrZaRLE2y_-oOBJnm1Zl6Qg/edit) usa cinco bloques en Semana. «Ordenó» está en D/L/T/AB/AJ y «Cajas» en G/O/W/AE/AM. «Último pedido» está en F de Clientes. Queda por validar cómo relaciona el detalle de la pestaña Orden con cada marca de Semana. Trabajar primero en una copia editable y registrar la correspondencia entre ID de cliente de la app y un ID persistente de la hoja. Al leer «Ordenó», guardar un pedido pendiente con un ID estable de la hoja o con cliente y semana si se confirma que hay uno solo por cliente y semana. Si falta el detalle, abrir un borrador editable y conservar el borrador existente. La lectura programada cubre cambios por fórmula. Los activadores de edición sirven para cambios manuales. [Activadores de Apps Script](https://developers.google.com/apps-script/guides/triggers/installable)

La segunda migración registra en una cola privada la fecha de la última venta válida cuando cambian las ventas de un cliente, incluso tras una anulación. El proceso servidor debe leer esa cola, verificar el ID antes de escribir en F, serializar por cliente y confirmar solo la revisión procesada. La fecha se convierte a America/New_York. Si no queda una venta válida en la app, conservar el valor histórico de la hoja hasta decidir cómo conciliarlo. Quedan pendientes ese proceso, el lector de Semana, la interfaz de pedidos entrantes y la autorización de Google.

## 3. Recibos PDF en Drive

La misma migración encola un recibo por venta nueva confirmada después de la importación inicial. La tarea trae la venta y la configuración de la empresa. El proceso servidor pendiente debe renderizar a PDF reutilizando `LP.recibo.lineasVenta` y `LP.recibo.html`, obtener un ID de archivo de Drive y guardar ese ID en la cola antes de subir. Si la subida se interrumpe, comprobar el mismo ID y reintentar. Usar la fecha de America/New_York y el nombre `123-Main-St.2026-11-13.pop.pdf`, normalizando la dirección. Archivos con el mismo nombre conservan IDs distintos. El destino acordado es [La Popular - Recibos de pedidos](https://drive.google.com/drive/folders/1f_vyq7R1jsbO6JoRP07dFixydZCBb-bj). El proceso necesita autorización de escritura para esa carpeta y debe actualizar su estado de forma independiente al guardado de la venta. [Subidas a Drive](https://developers.google.com/workspace/drive/api/guides/manage-uploads)

## 4. Ventas y catálogo

El código conserva el botón para copiar el catálogo activo a WhatsApp sin precios, los reportes por día, vendedor, zona y producto, el listado de clientes inactivos y «Lo mismo de la vez pasada» como borrador editable. El catálogo conserva las fotos por URL HTTPS. Cargar las fotos reales cuando estén disponibles.

## 5. Reparto

La vista existente conserva ruta por fecha y camión, mapa de cada parada y estados de entrega. «Cobrado» refleja los pagos registrados, incluidos los abonos. Los cambios locales de entrega y cobro pasan por el mismo almacén y la misma cola del piloto. Validar con dos iPads y datos ficticios antes del uso operativo.

## Verificación de esta entrega

Pasaron las pruebas de Node y el empaquetado. Las dos migraciones y `supabase/pruebas/sync.sql` pasaron en PostgreSQL 18 local con las identidades y la publicación de Supabase simuladas. Quedan por comprobar Safari en dos iPads, el servicio Realtime del proyecto alojado y las escrituras en Google.
