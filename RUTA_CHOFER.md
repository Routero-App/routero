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

| Propiedad | Comportamiento | Valor por defecto |
| --- | --- | --- |
| `modo` | `lista`: orden de reparto guardado; `zona`: agrupa según `config.zonas`, conservando el orden dentro de cada zona | `lista` |
| `campos.direccion` | Dirección y enlace al mapa externo; también dirección en el diálogo de entrega | `true` |
| `campos.telefono` | Teléfono de la parada | `true` |
| `campos.saldo` | Saldo en tarjeta, importe del botón Cobrar y resumen del diálogo de entrega | `true` |
| `campos.productos` | Descripción y cantidad por línea, sin precios ni costos | `false` |
| `campos.notas` | Aviso del cliente, horario de recepción y nota de entrega | `true` |

Los campos admiten booleanos. Una configuración ausente, parcial o inválida conserva los valores por defecto.
La vista agrupada no guarda un orden distinto ni modifica ventas o rutas. Las zonas no configuradas aparecen después de las configuradas.
Se conservan la fecha y el camión seleccionados, la numeración visible es consecutiva y la pantalla general de Entregas mantiene su presentación.
El mapa integrado queda pendiente; el enlace externo existente depende de la visibilidad de la dirección.

Estas opciones controlan presentación, no autorización. Los perfiles y las reglas del servidor siguen limitando las rutas y acciones disponibles.
Ocultar el saldo no revoca el permiso de cobrar: quien lo tenga puede abrir el formulario de pago, que muestra los importes necesarios.

Validación: `node pruebas/prueba_ruta_chofer.js` (render real con datos simulados, agrupación, defaults, campos, HTML seguro, permisos y estados vacíos).
