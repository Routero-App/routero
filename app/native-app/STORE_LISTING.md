# Fichas de las tiendas — Routero (Apple App Store y Google Play)

Borrador listo para copiar en App Store Connect y Play Console. Idioma principal: **inglés**; segundo: español. Fecha: 23 nov 2026; revisada el 23 dic 2026 (la app necesita internet: se quitó «sin conexión»).
Regla de esta ficha: **solo se menciona lo que la app hace hoy** (comprobado en el código). Nada de datos de La Popular. Los límites de caracteres son los vigentes
a la fecha de esta guía (Apple: nombre 30, subtítulo 30, palabras clave 100, texto promocional 170, descripción 4000; Google: nombre 30, descripción corta 80, completa 4000);
**confírmelos en el formulario al pegar**.

> Nota, 26 nov 2026: las rutas de esta ficha (`legal/`, `js/`, `tests/`, `native-app/`) son relativas a `app/` (reorganización del repositorio del 26 nov; mapa en el `README.md` de la raíz). Desde el 27 nov, `js/` y `iconos/` viven en `app/public/`.
> **DECIDED by Matías (Nov 23, 2026): payments happen ONLY on the website (https://routerodispatch.com). No Apple or Google commissions.**
> The iOS and Android apps are "consumption only": no prices, plans, upgrade prompts, or buttons/links to buy anywhere in the native apps; customers sign in with an
> account they paid for on the website. This avoids Apple IAP (Guideline 3.1.1) and Google Play Billing, which are only required when purchases happen inside the app.
> Already enforced in code: `pagosHabilitados: false` and the plan comparison / billing screens are hidden inside the native app (`js/18-subscriptions.js`,
> `js/19-billing.js`). The store descriptions below must never mention price, "free", "free trial", or how to pay. Any new screen that mentions plans or payment
> must also be hidden when `LP.nativo.activo` is true.

---

## 1. English (primary)

| Field                                        | Value                                                                                                                                                                        |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| App name (both stores, max 30)               | **Routero**                                                                                                                                                                  |
| Apple subtitle (max 30)                      | **Wholesale sales & delivery** (26)                                                                                                                                          |
| Google short description (max 80)            | **Sales, receipts, inventory and deliveries for wholesale distributors.** (69)                                                                                               |
| Apple promotional text (max 170)             | Ring up sales, print receipts, track stock and plan the day's deliveries. The truck and the office see the same numbers. Built for small distributors and their teams. (166) |
| Category                                     | Apple: **Business** (secondary: Productivity). Google: **Business**                                                                                                          |
| Keywords (Apple, max 100, comma-separated)   | `distributor,wholesale,delivery,route,invoice,receipt,inventory,POS,sales,driver,thermal printer` (95)                                                                       |
| Age rating                                   | Apple 4+ (no objectionable content; the app is for business use). Google: answer the questionnaire "No" to everything; target audience 18+ (not for children)                |
| Copyright (Apple)                            | `2026 Matias Velasquez`                                                                                                                                                      |
| Support URL                                  | `https://routerodispatch.com/contact/` (public contact page with `routero.support@gmail.com`; Spanish: `https://routerodispatch.com/es/contact/`)                            |
| Privacy policy URL                           | `https://app.routerodispatch.com/legal/privacidad.html` (bilingual page; final text must be published first, see STORES.md)                                                  |
| Account deletion URL (Google Play, required) | `https://app.routerodispatch.com/legal/eliminar-cuenta.html`                                                                                                                 |
| Contact email                                | `routero.support@gmail.com`                                                                                                                                                  |
| Marketing URL (optional)                     | leave empty                                                                                                                                                                  |

### Full description (English)

```
Routero is a sales and delivery app for wholesale distributors and their teams: ring up orders, print receipts, keep track of stock and organize each day's deliveries from a phone or tablet.

SELL
• Point of sale with tickets and quotes, by case or presentation (size, flavor, pack).
• Customer-specific prices and notes on each order.
• Receipts you can preview on screen, share as a picture or print, in 3-inch or 4-inch thermal format.

KEEP YOUR CUSTOMERS AND CATALOG
• Customer list with contact, address, delivery zone and balance.
• Product catalog with presentations (size, flavor, units per case), prices and photos you add yourself.
• Import products and customers from a CSV file.

STOCK AND DELIVERIES
• Inventory: receive goods, adjust stock, see what is low.
• Delivery planning by day and truck, a loading list, a route sheet and a driver mode.
• Mark orders as delivered or not delivered, with an optional customer signature.

COLLECTIONS
• Record cash, check, Zelle or card payments you receive and see who owes you and for how long. Routero records payments; it does not process them.

BUILT FOR THE FIELD
• Everyone sees the same numbers: each sale, payment and delivery is saved to your company's account as it happens (needs Wi-Fi or mobile data).
• Print receipts to Star Micronics Bluetooth printers through the free Star PassPRNT app.
• Roles and permissions for owners, dispatch, sales reps and drivers, each seeing only what they need.
• Several companies under one account. English and Spanish.
• Delete your account and company data from Settings → My account.

Routero needs an account created by your business (sign in with your email and password). Sample test data can be loaded to practice and deleted with one tap.
```

(≈1,950 characters. Do not add prices, "free", or "start your trial": see the decision above.)

### What's new (first version)

`First release of Routero.` (the same text goes to both stores, and Apple rejects naming other platforms: 2.3.10)

---

## 2. Español (segundo idioma)

| Campo                              | Valor                                                                                                                                                                        |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Nombre                             | **Routero**                                                                                                                                                                  |
| Subtítulo Apple (máx. 30)          | **Ventas y reparto mayorista** (26)                                                                                                                                          |
| Descripción corta Google (máx. 80) | **Ventas, recibos, inventario y entregas para distribuidores mayoristas.** (70)                                                                                              |
| Texto promocional Apple            | Registre ventas, imprima recibos, controle el inventario y organice las entregas del día. El camión y la oficina ven los mismos números. Para pequeños distribuidores. (166) |
| Categoría                          | Negocios                                                                                                                                                                     |
| Palabras clave (máx. 100)          | `distribuidor,mayorista,entregas,ruta,factura,recibo,inventario,punto de venta,ventas,chofer,pedidos`                                                                        |
| URLs                               | las mismas de arriba (la política de privacidad es bilingüe)                                                                                                                 |

### Descripción completa (español)

```
Routero es una app de ventas y reparto para distribuidores mayoristas y sus equipos: registre pedidos, imprima recibos, controle el inventario y organice las entregas de cada día desde el teléfono o la tableta.

VENDA
• Punto de venta con tickets y cotizaciones, por caja o presentación (tamaño, sabor, paquete).
• Precios especiales por cliente y notas en cada pedido.
• Recibos con vista previa en pantalla, para compartir como imagen o imprimir, en formato térmico de 3 o 4 pulgadas.

CLIENTES Y CATÁLOGO
• Lista de clientes con contacto, dirección, zona de entrega y saldo.
• Catálogo de productos con presentaciones (tamaño, sabor, unidades por caja), precios y fotos que usted mismo agrega.
• Importe productos y clientes desde un archivo CSV.

INVENTARIO Y ENTREGAS
• Inventario: reciba mercancía, ajuste existencias y vea lo que se está acabando.
• Entregas por día y camión, lista de carga, hoja de ruta y modo chofer.
• Marque pedidos como entregados o no entregados, con firma opcional del cliente.

COBROS
• Registre pagos en efectivo, cheque, Zelle o tarjeta que usted recibe y vea quién le debe y desde cuándo. Routero registra los pagos; no los procesa.

PENSADA PARA EL CAMPO
• Todos ven los mismos números: cada venta, pago y entrega se guarda en la cuenta de su empresa en el momento (necesita Wi-Fi o datos móviles).
• Imprima recibos en impresoras Bluetooth Star Micronics con la app gratuita Star PassPRNT.
• Perfiles y permisos para dueños, despacho, vendedores y choferes: cada uno ve solo lo que necesita.
• Varias empresas en una misma cuenta. Inglés y español.
• Elimine su cuenta y los datos de su empresa en Configuración → Mi cuenta.

Routero requiere una cuenta creada por su negocio (inicie sesión con su correo y contraseña). Puede cargar datos de prueba para practicar y borrarlos con un toque.
```

---

## 3. Notas para el revisor (App Review Information / Acceso a la app)

**Cuenta de demostración — cómo crearla sin datos reales**

1. Correo dedicado: use un alias del correo de soporte, p. ej. `routero.support+review@gmail.com` (llega a la misma bandeja; es un correo real y se puede confirmar). Contraseña larga, **sin** verificación en dos pasos.
2. En la web de producción (o en la app) → crear cuenta → confirmar el correo → "Create my company" con un nombre inventado, p. ej. **"Harbor Fresh Supply (review)"**. La cuenta queda como dueña.
3. **Importante:** el material de prueba ("Load test data" / "Skip — show me sample data") vive **solo en el dispositivo** que lo carga; no se sincroniza. Un revisor que entre desde otro teléfono verá la empresa **vacía**. Dos soluciones (hacer ambas):
   - Decirle al revisor, en las notas, que toque **Home → "Load test data"** (carga productos, clientes, ventas y cobros inventados en su propio dispositivo, sin servidor).
   - Opcional, mejor: desde su dispositivo, con esta misma cuenta, **crear a mano** 8–10 productos y 5 clientes inventados (no marcados "Test") para que se sincronicen y el revisor los vea al entrar. Nada de precios, nombres ni catálogo de La Popular.
4. No cambie la contraseña ni borre la empresa mientras dure la revisión. Credenciales: **solo** en App Store Connect (Notas de revisión) y Play Console (Acceso a la app), nunca en el repositorio. El servidor (Supabase) debe estar encendido durante la revisión (Apple 2.1).

**Texto sugerido (App Review Notes, en inglés):**

```
Routero is a business tool for wholesale distributors. Sign in with the demo account below (email + password); it owns a sample company.
Demo account: <EMAIL> / <PASSWORD>   (to be entered only in App Store Connect)
The demo company starts empty on a new device: on Home tap "Load test data" to fill it with made-up products, customers, sales and payments (stored only on this device).
Where to look: Sell (point of sale) → add products → Collect; Customers; Catalog; Deliveries (plan by day and truck, driver mode); Sales → open a ticket → receipt preview.
Printing: no printer is needed to review. The receipt preview shows the result. Printing opens the free Star PassPRNT app for Star Micronics Bluetooth printers (we do not request Bluetooth permission ourselves).
Internet: the app needs a connection (Wi-Fi or mobile data); every change is saved on the server as it happens.
Account deletion (5.1.1(v)): Settings → My account → Delete my account (a company owner can also delete the company). Also available at https://app.routerodispatch.com/legal/eliminar-cuenta.html.
Payments: the app does not sell anything and has no purchases, prices or payment links. The "payments" screens only record payments that the business received from its own customers. Accounts are created for the business outside the app (business-to-business service).
Camera/photos: only used when the user picks a photo for a product or the company logo.
```

Para Google ("Acceso a la app"): las mismas instrucciones y credenciales; marque que hace falta inicio de sesión.

**Verificado en el código (23 nov):** existen las pantallas Configuración → Mi cuenta y Eliminar cuenta (`js/17-account.js`, `js/17-local-wipe.js`) y la página pública `legal/eliminar-cuenta.html`. **Pero el borrado funciona de verdad solo cuando se despliega la función Edge y su secreto/cron (`app/public/js/DELETE_ACCOUNT.md`): hasta entonces NO lo declare como disponible en la ficha de datos.**

---

## 4. Etiquetas de privacidad de Apple (App Privacy / "Nutrition Labels")

Basado en `legal/privacidad.md` y en lo que el código guarda. **¿Rastrea (tracking)? No.** Sin analítica, publicidad, SDK de terceros de medición ni ID de publicidad (`analiticaHabilitada` y `publicidadHabilitada` en falso). La app **no** pide ubicación, contactos, micrófono, salud, ni Bluetooth propio.

| Categoría de Apple                                                                      | ¿Se recopila?                      | Vinculado a la identidad | Para qué          | Notas                                                                                                    |
| --------------------------------------------------------------------------------------- | ---------------------------------- | ------------------------ | ----------------- | -------------------------------------------------------------------------------------------------------- |
| Contact Info → Email Address                                                            | Sí                                 | Sí                       | App Functionality | Cuenta e inicio de sesión (Supabase Auth)                                                                |
| Contact Info → Name                                                                     | Sí                                 | Sí                       | App Functionality | Nombre visible opcional de la cuenta; nombres de los clientes del negocio                                |
| Contact Info → Phone Number / Physical Address                                          | Sí                                 | Sí                       | App Functionality | Datos de los clientes que carga el negocio (entregas)                                                    |
| User Content → Photos or Videos                                                         | Sí (solo las que el usuario elige) | Sí                       | App Functionality | Fotos de productos y logo, en almacenamiento privado                                                     |
| User Content → Other User Content                                                       | Sí                                 | Sí                       | App Functionality | Pedidos, ventas, notas, rutas, firmas de entrega opcionales                                              |
| Financial Info → Other Financial Info                                                   | Sí (conservador)                   | Sí                       | App Functionality | Ventas, saldos y pagos **registrados** por el negocio. No hay datos de tarjeta ni procesamiento de pagos |
| Identifiers → User ID                                                                   | Sí                                 | Sí                       | App Functionality | Id de usuario, de empresa y de perfil                                                                    |
| Usage Data, Diagnostics, Location, Contacts, Health, Browsing/Search History, Purchases | No                                 |                          |                   | Sin analítica ni reportes de fallos                                                                      |

Puntos que Matías debe confirmar con su criterio / el abogado: (a) los registros de servidor (IP, solicitudes) que reciben Cloudflare y Supabase: Apple pide declarar lo que los proveedores recogen; si se decide declararlo, sería Identifiers/Diagnostics para seguridad, no vinculado; (b) si los datos de clientes del negocio (nombre, teléfono, dirección) se declaran como "recopilados" aunque los cargue el negocio: la opción prudente es sí; (c) la cifra de retención (30 días) debe coincidir con la política final.

## 5. Seguridad de los datos de Google Play (Data safety)

| Pregunta                                                                                                | Respuesta                                                                                                                                                                     |
| ------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ¿Recopila o comparte datos del usuario?                                                                 | Recopila: **Sí**. Comparte con terceros: **No** (Supabase y Cloudflare actúan como proveedores de servicio por cuenta de Routero; no se comparte para publicidad ni se vende) |
| Información personal                                                                                    | Nombre, correo electrónico, dirección, número de teléfono, ID de usuario: **recopilados**, obligatorios (el nombre visible es opcional)                                       |
| Información financiera                                                                                  | "Otra información financiera" (ventas, saldos y pagos registrados): recopilada. **No** datos de pago de usuario (no hay tarjetas ni compras)                                  |
| Fotos y videos                                                                                          | Fotos: recopiladas solo si el usuario sube una (opcional)                                                                                                                     |
| Actividad en la app / contenido generado por el usuario                                                 | Otro contenido generado (pedidos, notas, firmas): recopilado                                                                                                                  |
| Ubicación, contactos, mensajes, audio, salud, archivos, calendario, historial web, info del dispositivo | **No**                                                                                                                                                                        |
| Propósitos                                                                                              | Funcionalidad de la app y administración de la cuenta. **No** análisis, publicidad, marketing ni prevención de fraude propia                                                  |
| ¿Datos cifrados en tránsito?                                                                            | **Sí** (HTTPS)                                                                                                                                                                |
| ¿Los usuarios pueden pedir que se eliminen?                                                             | **Sí** (dentro de la app: Configuración → Mi cuenta; sin la app: URL de eliminación y correo). Solo después de desplegar el borrado en el servidor                            |
| URL de eliminación de cuenta                                                                            | `https://app.routerodispatch.com/legal/eliminar-cuenta.html`                                                                                                                  |
| Política de privacidad                                                                                  | URL de la sección 1                                                                                                                                                           |
| Anuncios                                                                                                | No contiene anuncios                                                                                                                                                          |
| Público objetivo                                                                                        | 18+; no es para niños                                                                                                                                                         |
| Clasificación de contenido                                                                              | Cuestionario: todo "No" (herramienta de negocio)                                                                                                                              |

## 6. Gráficos y capturas

| Tienda | Requisito                                                  | Archivo (en este repositorio)                       |
| ------ | ---------------------------------------------------------- | --------------------------------------------------- |
| Google | Ícono 512×512 PNG con transparencia                        | `native-app/assets/play/icon-512.png`               |
| Google | Gráfico destacado 1024×500, sin transparencia              | `native-app/assets/play/feature-1024x500.png`       |
| Google | 2–8 capturas de teléfono 9:16                              | `native-app/screenshots/android/*.png` (1080×1920)  |
| Apple  | iPhone 6.9″/6.7″: 1290×2796 (también aceptado 1320×2868)   | `native-app/screenshots/iphone-6.7/*.png`           |
| Apple  | iPhone 1284×2778 (obligatorio si no sube 6.9″) y 1206×2622 | `native-app/screenshots/iphone-6.5/`, `iphone-6.3/` |
| Apple  | iPad 13″: 2064×2752                                        | `native-app/screenshots/ipad-13/*.png`              |

Seis pantallas por tamaño (home, punto de venta, clientes, catálogo, entregas, recibo), en inglés, con la empresa inventada "Harbor Fresh Supply" y material de prueba con semilla fija. Se regeneran con `node native-app/scripts/store_screenshots.mts` (desde `app/`) (arma una copia con la semilla neutra y revisa que no aparezca La Popular, Coca, Pepsi, etc.). Son capturas de la web dentro de Chrome, no del teléfono real: Apple acepta capturas con la interfaz real de la app; **vuelva a tomarlas desde la app instalada si puede**. Actualizadas el 23 nov tras el PR de textos en inglés: ya no tienen textos en español; el script oculta solo el aviso y las etiquetas "Test" del modo de ejemplo, para que se vean como una empresa real (el resto de la pantalla es la interfaz real, sin retoques).
