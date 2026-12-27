# Driver's route view

The `#/entregas/chofer` screen reads the company's preferences from `LP.datos.config().vistas.ruta`.
The editor and the sync of these preferences belong to Phase A.

```js
config.vistas.ruta = {
  modo: "lista", // "lista" or "zona"
  campos: {
    direccion: true,
    telefono: true,
    saldo: true,
    notas: true
  }
};
```

The keys are stored company settings, so they stay Spanish.

| Property           | Behavior                                                                                                | Default |
| ------------------ | ------------------------------------------------------------------------------------------------------- | ------- |
| `modo`             | `lista`: the saved delivery order; `zona`: groups by `config.zonas`, keeping the order inside each zone | `lista` |
| `campos.direccion` | Address and link to the external map; also the address in the delivery dialog                           | `true`  |
| `campos.telefono`  | The stop's phone number                                                                                 | `true`  |
| `campos.saldo`     | Balance on the card, the amount on the Collect button and the summary in the delivery dialog            | `true`  |
| `campos.notas`     | The customer's notice, receiving hours and the delivery note                                            | `true`  |

The fields take booleans. A missing, partial or invalid configuration keeps the defaults.
The grouped view doesn't store a different order or change sales or routes. Zones that aren't configured appear after the configured ones.
The selected date and truck are kept, the visible numbering is consecutive and the general Deliveries screen keeps its layout.
The built-in map is still pending; the existing external link depends on the address being visible.

Every stop always lists its products with their cases, without prices or costs: the driver can't open the ticket, and the load list
only gives the truck's totals. It is not an option (Dec 26 2026). The same list is on the general Deliveries screen for whoever can't edit
the route, and on the printed route sheet (thermal and Letter).

These options control presentation, not authorization. Profiles and the server's rules still limit the available routes and actions.
Hiding the balance doesn't revoke the permission to collect: whoever has it can open the payment form, which shows the amounts needed.

Validation: `node app/tests/test_driver_route.js` (real render with simulated data, grouping, defaults, fields, safe HTML, permissions and empty states).

## Delivery evidence across devices

When marking delivered, the status, the receiver's name and the new signature are applied in memory together with the stop's operation, which goes out to the server right away. If the network drops, the operation keeps its identifier and is sent when it comes back (as long as the tab stays open).

The evidence belongs to `venta.entrega` (`firma`, `firmaNombre`, `recibidoPor`, `entregadoEn`); it doesn't replace the sale's signature.
On the receipt (preview, print and share) it fills the blank signature space of a delivered ticket whose sale was not signed; it doesn't print if the company
turned off the signature line or deliveries. After syncing, another authorized device receives the evidence in the stop's data and can open **View delivery signature / Ver firma de entrega**. Confirming without a new signature keeps the previous one; the signature stays optional.

The server checks the stop's version, the permission and the driver's route, the company and the subscription status. Repeating the same `op_id` returns the previous answer. Older clients that send only the status keep the existing evidence. A conflict is kept for review in the queue, without overwriting the remote version.

The PNG is limited to 400 × 1200 pixels and 200,022 characters of data URL; names to 120 characters. The capture time on the device is kept apart from `registrado_en_servidor`, which the server assigns. They are not proof of the signer's identity.

### Deployment order

The server validates the evidence in `routero_private.aplicar` (`paradas` branch) of the schema file `supabase/migrations/20261125000500_routero_esquema.sql` (originally migration `20261123000400_routero_entrega_evidencia`). Apply that schema first to the matching Routero environment; then publish the client. Never apply that schema to the pilot's Supabase. An older server refuses the new keys: don't consider a cross-device delivery finished until the queue is empty and the second device reads it.

Additional validation: `app/tests/test_entity_sync.js` covers the queue without network, reconnection, keeping a previous signature and reading on another device. `supabase/tests/test_delivery_evidence.sql` runs on a disposable PostgreSQL from `supabase/tests/sql.sh`.
