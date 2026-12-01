# Vista de ruta del chofer

La pantalla `#/entregas/chofer` lee preferencias de la empresa desde `LP.datos.config().vistas.ruta`.
El editor y la sincronización de estas preferencias pertenecen a la Fase A.

```js
config.vistas.ruta = {
  modo: "lista", // "lista" o "zona"
  campos: {
    direccion: true,
    telefono: true,
    saldo: true,
    productos: false,
    notas: true
  }
};
```

| Propiedad          | Comportamiento                                                                                                    | Valor por defecto |
| ------------------ | ----------------------------------------------------------------------------------------------------------------- | ----------------- |
| `modo`             | `lista`: orden de reparto guardado; `zona`: agrupa según `config.zonas`, conservando el orden dentro de cada zona | `lista`           |
| `campos.direccion` | Dirección y enlace al mapa externo; también dirección en el diálogo de entrega                                    | `true`            |
| `campos.telefono`  | Teléfono de la parada                                                                                             | `true`            |
| `campos.saldo`     | Saldo en tarjeta, importe del botón Cobrar y resumen del diálogo de entrega                                       | `true`            |
| `campos.productos` | Descripción y cantidad por línea, sin precios ni costos                                                           | `false`           |
| `campos.notas`     | Aviso del cliente, horario de recepción y nota de entrega                                                         | `true`            |

Los campos admiten booleanos. Una configuración ausente, parcial o inválida conserva los valores por defecto.
La vista agrupada no guarda un orden distinto ni modifica ventas o rutas. Las zonas no configuradas aparecen después de las configuradas.
Se conservan la fecha y el camión seleccionados, la numeración visible es consecutiva y la pantalla general de Entregas mantiene su presentación.
El mapa integrado queda pendiente; el enlace externo existente depende de la visibilidad de la dirección.

Estas opciones controlan presentación, no autorización. Los perfiles y las reglas del servidor siguen limitando las rutas y acciones disponibles.
Ocultar el saldo no revoca el permiso de cobrar: quien lo tenga puede abrir el formulario de pago, que muestra los importes necesarios.

Validación: `node app/pruebas/prueba_ruta_chofer.js` (render real con datos simulados, agrupación, defaults, campos, HTML seguro, permisos y estados vacíos).

## Evidencia de entrega entre dispositivos

Al marcar entregado, el estado, el nombre del receptor y la firma nueva se guardan en la misma transacción local que la operación pendiente de la parada. El diálogo espera ese guardado antes de confirmar. Sin conexión, la operación conserva su identificador para enviarse al recuperar la red.

La evidencia pertenece a `venta.entrega` (`firma`, `firmaNombre`, `recibidoPor`, `entregadoEn`); no sustituye la firma de venta ni la del recibo. Tras sincronizar, otro dispositivo autorizado recibe la evidencia en los datos de la parada y puede abrir **View delivery signature / Ver firma de entrega**. Confirmar sin una firma nueva conserva la anterior; la firma sigue siendo opcional.

El servidor comprueba versión de la parada, permiso y ruta del chofer, empresa y estado de suscripción. Repetir el mismo `op_id` devuelve la respuesta anterior. Los clientes anteriores que envían solo el estado conservan la evidencia existente. Un conflicto se mantiene para revisión en la cola, sin sobrescribir la versión remota.

El PNG se limita a 400 × 1200 píxeles y 200.022 caracteres de data URL; los nombres a 120 caracteres. La hora de captura offline se conserva separada de `registrado_en_servidor`, que asigna el servidor. No son pruebas de identidad del firmante.

### Orden de despliegue

La evidencia la valida el servidor en `routero_private.aplicar` (rama `paradas`) del archivo de esquema `supabase/migrations/20261125000500_routero_esquema.sql` (originalmente migración `20261123000400_routero_entrega_evidencia`). Aplicar primero ese esquema al entorno Routero correspondiente; después publicar el cliente. Nunca aplicar ese esquema al Supabase del piloto. Un servidor anterior rechaza las claves nuevas: no considerar finalizada una entrega entre dispositivos hasta comprobar la cola vacía y la lectura en el segundo dispositivo.

Validación adicional: `app/pruebas/prueba_sync_entidad.js` cubre cola offline, transacción local, reconexión, preservación de firma previa y lectura en otro dispositivo. `supabase/pruebas/pruebas_entrega_evidencia.sql` se ejecuta en PostgreSQL desechable desde `supabase/pruebas/sql.sh`.
