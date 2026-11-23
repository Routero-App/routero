# Cobro con Stripe Checkout (DISEÑO, no implementado)

Estado: **apagado**. `pagosHabilitados` es `false` en `legal/config.json` y en `sitio-venta/config.json`. No hay código contra Stripe, ni claves, ni funciones desplegadas. Este documento es el plan para cuando Matías decida abrir el cobro. Hasta entonces "Buy a plan" lleva al alta (`APP_URL/?crear=1`) y los precios de la web se marcan como no definitivos.

## Principios

- **Stripe Checkout alojado por Stripe**: los datos de tarjeta nunca pasan por Routero ni por esta web (la CSP de la web ni siquiera permite scripts).
- **El cobro solo ocurre en la web, nunca dentro de las apps de iPhone/Android** (las apps de las tiendas solo inician sesión; el texto de los Términos ya lo dice). Las apps no muestran precios ni enlaces de compra.
- **Sin claves en el repositorio.** `STRIPE_SECRET_KEY` y `STRIPE_WEBHOOK_SECRET` viven como *secrets* de Supabase (`supabase secrets set ...`); se empieza en **modo de prueba** de Stripe.
- **Nada se cobra sin acuerdo expreso** (Términos §5) y la prueba de 14 días nunca se convierte sola en plan de pago: la sesión de Checkout es la aceptación.
- Un pago atrasado nunca borra datos: pasa a solo lectura tras la gracia (ya implementado en `routero_private`, ver `SUSCRIPCIONES.md`).

## Flujo

```
Persona dueña (sesión iniciada, permiso config:empresa)
  └─ app.routerodispatch.com → Configuración → Mi plan → "Buy a plan"
       └─ Edge Function  crear-checkout   (JWT del usuario)
            · comprueba membresía y permiso config:empresa de la empresa
            · lee el plan en routero_private.planes (activo, visible_en_web, precio no nulo)
            · crea la Checkout Session (mode=subscription, price = stripe_price_id del plan)
            · client_reference_id = empresa_id ; metadata = {empresa_id, plan_id, plan_version}
            · subscription_data.metadata = lo mismo ; success_url/cancel_url = APP_URL/#/plan
            · reutiliza customer = suscripciones.stripe_customer_id si ya existe
            · devuelve { url }  → la app redirige a Stripe
       └─ Stripe cobra y llama al webhook
  └─ Edge Function  stripe-webhook   (sin JWT; autenticada por la firma de Stripe)
       · verifica la firma con STRIPE_WEBHOOK_SECRET sobre el cuerpo SIN modificar
       · idempotencia: inserta event.id en routero_private.stripe_eventos (único); si ya existe, responde 200 sin hacer nada
       · llama a routero_private.activar_suscripcion(...) (SQL, security definer, solo service role)
```

Para quien compra desde la web de venta sin cuenta: primero crea la cuenta (`?crear=1`) y compra desde dentro de la app. Así la suscripción siempre queda atada a una empresa existente.

## Eventos del webhook y su efecto

| Evento de Stripe | Efecto en `routero_private` |
|---|---|
| `checkout.session.completed` | Guarda `stripe_customer_id` y `stripe_subscription_id` en la suscripción de la empresa (`client_reference_id`). No activa por sí solo. |
| `invoice.paid` | Estado `activa`, plan = el del precio, `proximo_cobro` = fin del periodo pagado (`period_end`); registra el pago (id = id de la factura, monto en centavos) y el evento de auditoría. |
| `invoice.payment_failed` | Solo registra el fallo y avisa al operador. El vencimiento lo decide el servidor con `proximo_cobro` + días de gracia del plan (ya existente); no se cambia el estado a mano. |
| `customer.subscription.updated` | Cambio de plan o cantidad de personas adicionales: actualiza plan y límite. |
| `customer.subscription.deleted` | Estado `cancelada` al final del periodo (solo lectura; los datos se conservan). |

Todas las operaciones llevan una operación idempotente (UUID derivado de `event.id`) y quedan en la auditoría existente.

## Lo que falta construir (migraciones y funciones nuevas)

1. Migración nueva (nunca editar una aplicada): `stripe_price_id` en `routero_private.planes` (lo edita el operador), `stripe_customer_id` / `stripe_subscription_id` en `suscripciones`, tabla `routero_private.stripe_eventos(id text primary key, recibido timestamptz)`, y la función `routero_private.activar_suscripcion`.
2. Edge Functions `crear-checkout`, `stripe-webhook` y `portal` (Billing Portal para cambiar tarjeta o cancelar).
3. Botón "Buy a plan" en Mi plan (`js/19-facturacion.js`), apagado mientras `pagos_habilitados` sea `false` (el servidor ya devuelve ese campo en `routero_catalogo_planes`).
4. Persona adicional (USD 10/mes) y puesta en marcha asistida (USD 99): hoy solo son texto; para cobrarlas hay que crear sus precios en Stripe (cantidad y pago único).

## Lista previa a encender el cobro

- [ ] Precios y límites **definitivos** (hoy `sitio-venta/datos/planes.json` los marca `definitivo:false`); crear Products/Prices en Stripe con esos montos.
- [ ] Documentos legales publicados (`legal/config.json` → `publicado:true`, sin `[PENDIENTE]`; `herramientas/generar-legales.js` ya se niega a publicar con pendientes) y Términos/Reembolsos actualizados para el cobro en línea, como ya prometen.
- [ ] Cuenta de Stripe a nombre de Matías como persona natural; decisión de impuestos (cobro de impuesto sobre ventas de software en NJ/NY/PA, Stripe Tax o no) con un contador.
- [ ] Probar en modo de prueba con Stripe CLI (`stripe listen --forward-to .../stripe-webhook`, tarjetas de prueba, evento repetido, firma inválida, pago fallido) y pruebas SQL de idempotencia y de que un usuario sin `config:empresa` no puede crear sesiones.
- [ ] Pasar `pagosHabilitados` a `true` solo después de lo anterior; en la web poner `BUY_URL` (si se quiere una página propia de compra) o dejar que "Buy a plan" abra la app en Mi plan.
