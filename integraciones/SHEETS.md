# Clientes La Popular · prueba de integración

El proceso de Google usa el mismo acceso servidor que la cola de recibos. Habilite Google Sheets API y el alcance `https://www.googleapis.com/auth/spreadsheets`. Configure `GOOGLE_SHEET_ID` con el ID de **una copia de prueba**, sin el enlace completo. Autorice a la identidad del proceso a editar esa copia. Aplique la migración `20261113000400_sheets_inbox.sql` junto con las demás. [Permisos de Sheets](https://developers.google.com/workspace/sheets/api/scopes)

## Preparar la copia

1. En **Clientes**, agregue `ID La Popular` en **AA1**. Complete AA en las filas de prueba con los IDs existentes en el catálogo de clientes de la app. Configure AA como texto. Para el emparejamiento, copie nombre y dirección tal como aparecen en Semana. El proceso ignora diferencias de mayúsculas y espacios, y pide revisar coincidencias ambiguas. Mantenga AA dentro de los rangos al ordenar o mover filas de Clientes.
2. En **Semana**, configure **AN1** como texto sin formato y escriba la fecha ISO del lunes de la semana visible, por ejemplo `2026-11-09`. Cambie esta fecha al avanzar la semana, después de limpiar las marcas de la anterior. El proceso no importa marcas cuando la fecha es de otra semana.
3. En **Clientes**, confirme que las celdas de **F** sean fechas editables con formato de fecha, y déjelas vacías para las pruebas. El proceso escribe fechas de Filadelfia como valores de fecha y mantiene el valor existente si es posterior. Si queda una fórmula o texto, la tarea espera revisión. Cuando una anulación deja una fecha anterior o ningún pedido válido, se conserva el historial de la hoja. El encargado puede revisar y corregir esa fecha a mano.
4. Reserve los cambios de estructura de la hoja para momentos en que el proceso esté detenido. La escritura comprueba la ficha y el ID justo antes de actualizar F. Google Sheets no ofrece aquí una condición atómica para vincular esa escritura a una fila que otro editor esté moviendo al mismo tiempo.

## Ensayar el recorrido

1. Con el primer iPad vinculado al proyecto de prueba, marque **Ordenó** en una fila de Semana con un cliente de prueba. Escriba un total de cajas. Ejecute el proceso de Google o espere a su siguiente ejecución programada.
2. En **Inicio → Pedidos de la hoja**, abra el pedido. Aparecerá un borrador con el cliente, la fecha de la hoja y el total de cajas informado. Agregue los productos antes de guardar la venta. La pestaña **🛒 Orden** es una plantilla para un solo cliente que usa `TODAY()`. Falta un ID compartido con Semana para asociar sus líneas de forma segura.
3. Guarde la venta y espere a que el iPad sincronice. El pedido desaparece de la lista al quedar ligado a ese ticket. Compruebe que reaparece el mismo resultado al ejecutar el proceso otra vez y que F contiene la fecha correcta.
4. Pruebe una marca duplicada y una sin correspondencia. El proceso omite esas marcas y registra un aviso. El identificador del pedido combina hoja, fecha del bloque y cliente. Una segunda marca para el mismo cliente y día requiere revisar la hoja. Una marca que se quita después de importar conserva el pedido pendiente para revisión y no borra datos. Si se anula un ticket vinculado, el pedido sigue registrado como atendido para evitar que se abra otro ticket por error.
5. Pruebe con ambos iPads. Los dos pueden abrir el mismo pedido, pero Supabase acepta un solo ticket confirmado para él. Verifique el estado del ticket en Supabase antes de entregar o imprimir un comprobante definitivo.

Prueba local con datos ficticios y Google simulado: `node pruebas/prueba_sheets.js`.
