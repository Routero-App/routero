# Routero — program rules as observed

Read-only review. Nothing was run and no file other than this one was changed. This file lists 98 rules (the requested 60–100 range). About 50 further observations were left out to stay within the limit; many of them appear in `CARACTERISTICAS_Y_ATRIBUTOS.md`.

## Evidence keys

| Key                    | Source                                                                                                  |
| ---------------------- | ------------------------------------------------------------------------------------------------------- |
| `LOCAL n`              | `RECORRIDO_LOCAL.md`, step n (local mode, no sign-in)                                                   |
| `R1 n`, `R2 n`, `R3 n` | `RECORRIDO_ROUTERO_1.md`, `_2.md`, `_3.md`, step n (online, test Supabase project)                      |
| `key` (e.g. `cat.25`)  | Text key in `app/public/js/i18n/en.js` (what the person sees)                                           |
| `file.js`              | Code under `app/public/js/`                                                                             |
| `SQL fn`               | Function in `supabase/migrations/20261125000500_routero_esquema.sql`, unless another migration is named |
| `code only`            | No walkthrough step reached this rule; the code shows it                                                |

Text in quotes is what the person is told. "toast" = transient message, "inline" = under the field, "modal" = dialog.

---

## Sign-in & accounts

1. A wrong email or password is refused and the person is told "Incorrect email or password." (R1 2; `login.2`)
2. Sign-up needs both Terms and Privacy ticked as two separate boxes; otherwise the person is told "Check Terms and Conditions and Privacy Policy separately." (R1 4; `leg.d`)
3. A password must have at least 8 characters; a 5-character password is refused with "The password must be at least 8 characters." (R1 4; `login.5`)
4. Sign-in is blocked until the email is confirmed; the person is told "You still need to confirm your email. Open the message we sent you and tap the link." (`login.3`, `15-login.js` line 75; code only, R1 6 did not reach the message)
5. Once the account has accepted the legal documents, the checkboxes are not shown again on sign-in (R2 3: 0 checkboxes)
6. A signed-in account whose company is empty is taken to the "Initial setup" wizard (R2 2)
7. The wizard's company name is required; empty input shows inline "Enter your company name." and the step does not advance (LOCAL 4; `asis.q`)
8. Sign-out clears all browser storage: afterwards sessionStorage and localStorage hold no keys (R2 14)
9. Data entered in one tab is not shared with another tab: a second tab opened after sign-up showed "Your company is empty" (R2 4)
10. A new person joins an invitation by entering the code, a display name, an email and a password of at least 8 characters; a person who already has an account just signs in (R3 2; `login.1i`, `15-login.js` line 739)

## Company & team

11. Invitations are one-use and expire after 7 days; the code is shown only once: "It works once and expires in 7 days. It is only shown now." (R2 12; `login.2t`)
12. The pending-invitation list shows the role and the expiry date and time (R2 13: "Despacho · expires 12/10/2026 8:12 PM")
13. An invitation email must be valid; otherwise the person is told "Enter a valid email." (R2 11; `login.2o`)
14. An invalid, used or expired invitation code is refused with "That code is not valid, was already used or has expired. Ask the owner for a new one." (`login.7`; code only)
15. The company creator always keeps team and profile management: "The company creator always keeps that permission. It cannot be removed." (`login.c`; `SQL fn` proteger_gestion_membresia)
16. At least one active person with team management must remain: "At least one active person who can manage the team must remain." (`login.d`)
17. At least one active person who can edit roles must remain: "At least one active person who can edit roles must remain." (`login.e`)
18. A person can create, edit or assign only roles whose permissions are a subset of their own; the owner role cannot be granted by anyone else (`perm.nota`; `SQL fn` exigir_no_escalar; code only)
19. The team offers four roles: Owner, Dispatch, Sales, Driver; each is a profile template with its own permission list (R2 10; `06-permisos.js` PLANTILLAS)

## Catalog & packs

20. A product needs a name: "Enter the product name." shown inline (LOCAL 9; `cat.21`)
21. A product needs a category: "Choose or enter the category." (`cat.22`)
22. A product needs at least one pack: title "Missing packs", text "Add at least one pack (size and/or flavor)." (LOCAL 10; `cat.23`, `cat.24`)
23. Two packs with the same size, flavor and units per case are refused: "Duplicate pack — There are two identical packs: 1 L · A. Change one or delete it." (LOCAL 13; `cat.25`–`cat.27`)
24. A pack may be saved without a price; the pack is then counted as "no price" in the catalog summary (LOCAL 14–15; `com.3`, `cat.17`)
25. Sizes and flavors can be combined into packs; combinations that already exist are skipped with "Those combinations already existed." (LOCAL 12; `cat.1i`, `cat.1j`)
26. A saved product confirms with a toast "Product saved: <name>" (LOCAL 11, 16; `cat.2c`)
27. A pack that already has sales or stock movements cannot be deleted; it can only be deactivated: "This pack already has sales or movements: it cannot be deleted. Deactivate it?" (`cat.1m`; code only)
28. A deactivated product stops showing in Point of Sale and its history is kept: "The product will stop showing in Point of Sale (its history is kept)." (`cat.1z`; code only)
29. Routero stores a product as one product row and one variant row per pack; the two steps are sent separately (R2 7–8; `SQL fn` routero_aplicar, routero_variante_guardar)
30. A user without catalog-edit permission sees a product change kept only on this device: "You do not have permission to edit the catalog in Routero: this change stayed on this device only." (`sy.9`; code only)

## Customers

31. A customer needs a business name: "Enter the business name." inline (LOCAL 18; `cli.12`)
32. A customer needs an address or a phone: "Enter the address or phone (at least one)." inline (LOCAL 20; `cli.13`)
33. A phone needs 10 digits: "The phone must have 10 digits (e.g. 215-555-0142)." (`cli.14`; code only)
34. Every company has the "General public" customer (CL-0000), created with the company; sales with no customer use it (LOCAL 24; `alm.c`, `01-almacen.js` sembrarEmpresa)
35. Only the customer's name, address, phone, active flag, preferred driver, special prices and custom fields reach Routero; other customer fields are not sent (`04-sync-entidad.js` camposCliente; code only)
36. In Routero a customer's status "Nuevo" or "En Pausa" is not kept: only "Inactivo" is stored, so after a reload the status reads "Activo" (`04-sync-entidad.js` camposCliente and FILAS.clientes; code only)
37. A customer marked CASH ONLY triggers a confirm when a sale leaves a balance or uses another method: "…is a CASH ONLY customer and this sale leaves a balance or uses another method. Save anyway?" (`pos.2i`–`pos.2k`; code only)

## Point of sale

38. Tapping a product opens a pack chooser with a case keypad (1–9, 0, +10, Clear) before anything is added (LOCAL 25)
39. The ticket number is shown as "Next ticket: #1001 (assigned on save)" and is given only when the sale is saved (LOCAL 22; `pos.g`)
40. A saved sale confirms with "Sale saved: ticket #1001" (LOCAL 29; `pos.2p`)
41. A line with no price blocks saving: "Missing price for: <product>. Enter it on the line." (`pos.2b`–`pos.2d`; code only)
42. When the company blocks sales without stock, a line that exceeds stock is refused: "No cases enough of <product>. The company does not allow selling without stock." (`pos.3`, `com.h`, `pos.sufi`; module `bloquearSinExistencias`; code only)
43. Changing a line's price away from the list price needs the price-change permission; the server refuses otherwise: "sin permiso para cambiar precio" (`SQL fn` venta_confirmar in 20261126000200_routero_precio_sin_lista.sql; code only)
44. A variant with no list price may be sold at any typed price above zero when the customer has no special price for it; the line is marked "sin_lista" (`SQL fn` venta_confirmar in 20261126000200_routero_precio_sin_lista.sql; code only)
45. A sale that has payments or was delivered cannot be edited: "This sale already has payments or was delivered: it cannot be edited." (`pos.a`, `pos.b`; `01-almacen.js` sePuedeEditar)
46. A sale already saved in Routero cannot be edited: "A sale already sent to Routero cannot be edited. Void it and make a new one." for a person who can void, or "…Ask someone who can void sales to void it, then make a new one." otherwise (`alm.r`, `alm.s`)
47. The delivery date defaults to the next day the zone goes out (LOCAL 29: sale on 12/03 with "Delivery: 12/04/2026"; `01-almacen.js` proximoRepartoZona)
48. A delivery date that the zone does not serve shows a warning with the next valid date: "The zone … does not go out on …. Next delivery: …" with "Use that date" (`pos.13`–`pos.16`; code only)

## Sales & voiding

49. In Routero a void needs a reason of at least 5 letters: "Enter the reason (at least 5 letters): it stays in the audit log." (`ven.26`, `sy.b`); the server accepts 5 to 500 characters (`SQL fn` venta_anular, "motivo invalido")
50. In local mode the void reason is optional; the dialog shows "Reason (opcional)" (LOCAL 37)
51. Voiding needs the void permission; without it the person is told "Your role cannot void sales." (`alm.u`; code only)
52. A void returns the cases to inventory and says so in the confirm dialog: "…will be returned 3 cases to inventory." (LOCAL 37; `ven.1w`)
53. Payments already made on a voided sale stay as customer credit: "Payments already made ($12.00) stay as customer credit." (LOCAL 37; `ven.22`, `ven.23`)
54. The ticket number is not reused after a void: "The number is not reused." (LOCAL 37; `ven.24`)
55. A voided sale stays visible, marked VOIDED with its date and reason (LOCAL 37; `ven.1b`)

## Payments & receivables

56. A payment needs a customer: "Choose a customer." (LOCAL 35 opens "Who is paying?"; `alm.x`)
57. A payment applies to the customer's tickets oldest first, with a "Split automatically" option (LOCAL 36; `pag.c`)
58. The amount applied to one ticket cannot exceed that ticket's balance: "The amount applied to ticket #<n> is greater than its balance." (`alm.11`, `alm.12`)
59. An amount above what is owed needs confirmation; the excess is kept as customer credit: "The amount is greater than what is owed. Confirm that the extra stays as customer credit." (`alm.14`)
60. Each payment gets the next receipt number and a confirmation "Payment saved: REC-01002 · $12.00" (LOCAL 36; `pag.o`)
61. Receivables are grouped by age: green under 7 days, amber 7 to 30, red over 30 (LOCAL 34 legend; `pag.r`)
62. A payment sent to Routero cannot be voided directly: "A payment sent to Routero can only be corrected by voiding the sale." (`alm.17`; `01-almacen.js` anularPago; code only)
63. A voided payment asks for confirmation; its tickets owe the amount again and the receipt number is not reused: "…The tickets will owe that amount again… The receipt number is not reused." (`pag.1j`, `pag.1k`; code only)

## Inventory

64. Stock is counted in cases; the screen lists packs that are negative, out or below minimum under "BELOW MINIMUM OR NEGATIVE" (LOCAL 38; `01-almacen.js` estadoStock)
65. A pack that never had goods loaded shows "No inventory loaded", not out of stock (LOCAL 50; `com.6`, `cfg.27`)
66. Goods are received one product line at a time, with a note or supplier; the screen tells the person to "Tap 'Add product' for each product that arrived." (LOCAL 39; `inv.t`, `inv.u`)
67. A count needs a number of cases: "Enter the number of cases counted." (`inv.18`; code only)
68. Inventory on means each sale deducts cases and the app warns about shortages; off means invoicing only (LOCAL 50)
69. A stock movement with no lines, a repeated line or zero units is refused by the server ("lineas invalidas", "linea repetida", "campo invalido: unidades"; `SQL fn` inventario_registrar; code only)

## Deliveries

70. Orders for a day that have no truck are listed to be assigned: "Orders for this day with no truck: assign them." (LOCAL 40; `ent.c`)
71. A stop has one of three states: pending, delivered or incident; only people who can edit routes can set a stop back to pending ("estado no permitido"; `SQL fn` aplicar, paradas; code only)
72. Proof of delivery (receiver name, time, signature) can be recorded only for a delivered stop ("evidencia requiere entrega"; code only)
73. A signature must be a PNG within 1–400 by 1–1200 pixels and at most 200,022 characters of base64 text ("firma invalida"; `SQL fn` aplicar, paradas; code only)
74. A sale can be in only one pending route ("la venta ya esta en otra ruta pendiente"; `SQL fn` ruta_guardar and aplicar; code only)
75. A driver sees and collects only on their own routes ("Driver: see and collect only on their own routes"; `perm.o`)
76. A truck needs a name and a capacity: "Each truck needs a name and capacity." (`cfg.3c`; the server accepts a name of 1 to 80 characters, "campo invalido: nombre"; code only)

## Settings & preferences

77. A brand color must be #RRGGBB: "Enter the colors as #RRGGBB." (`asis.r`, `marca.1`; the server refuses other values with "marca invalida", `SQL fn` guardar_marca)
78. The next ticket number must be higher than the last one used: "The next ticket cannot be <n>: the last used is #<m>. Use <m+1> or higher." (`cfg.1m`–`cfg.1p`; LOCAL 48 shows "Last used: #1002")
79. A ticket number must be between 1 and 9,999,999: "Enter a valid ticket number." (`cfg.1l`; code only)
80. A receipt number must be between 1 and 99,999 and higher than the last one used: "Enter a valid receipt number (1–99999)." (`cfg.1q`, `cfg.1r`, `cfg.1s`; code only)
81. Printer columns must be between 20 and 100, and dots between 120 and 832 (`cfg.1a`, `cfg.1b`; code only)
82. Sales tax percentage and tax per ounce must be valid numbers: "Invalid sales tax percentage." and "Invalid cents per ounce." (`cfg.22`, `cfg.23`); both taxes start off (LOCAL 49)
83. Margin and minimum order must be valid numbers: "Invalid margin." and "Invalid minimum order." (`cfg.3r`, `cfg.3s`); the suggested price is a warning only (LOCAL 55)
84. At least one sales rep must remain: "At least one sales rep must remain." (`cfg.2g`; LOCAL 51)
85. A zone name cannot repeat: "That zone already exists." (`cfg.zz.repetida`; code only)
86. A base's latitude must be between -90 and 90, and its longitude between -180 and 180 (`bases.errRango`; code only)
87. A module turned off hides its permissions and does not delete data or saved profiles (`06-permisos.js` MODULO_DE comment; code only)
88. Delete-everything needs the word DELETE typed in: "Type DELETE to confirm." (`cfg.4p`; code only); on a linked Routero device it is refused: "This device is linked. The shared database stays in use." (`cfg.4q`; `01-almacen.js` borrarTodo returns false in Routero mode)
89. A backup file must be valid JSON: "The file is not a valid backup (JSON)." (`cfg.44`); a file without the Routero format is refused: "The file is not a Routero backup." (`alm.18`); missing parts: "The backup is missing parts." (`alm.19`)
90. A person's own preferences (language, printer choice, list layout, sidebar) are stored per user on the server; a key is 1 to 60 letters, digits, _ or -, and a value is at most 16 KB (`SQL fn` routero_guardar_preferencia; code only)
91. The Essential plan has no deliveries, zones or trucks modules; using them is refused with "Module is not included in this plan" or "Truck bases are not included in this plan" (`SQL fn` exigir_permiso, exigir_alguno, plan seed; code only)
92. A read-only company cannot save: "Subscription is read-only. View, export and account deletion remain available." (`SQL fn` comprobar_suscripcion; R1 5 shows this text inside a save failure)

## Sync & data

93. Routero companies keep no data on the device: data lives in memory and is reloaded from the server at each open (`01-almacen.js` header; R2 9)
94. Each change is sent to the server as it is made, while the device is online (`04-sync-entidad.js` header; R2 7–8)
95. A write is accepted only if the row's version still equals the version the device last saw; otherwise it is kept for review: "A change collided with someone else's and needs review." (`sy.h`; `SQL fn` aplicar; code only)
96. Opening a company loads recent sales (last 90 days), every open balance and one stock total per pack first; older history loads on request (`04-sync-entidad.js` DIAS_RECIENTES and header; code only)
97. A database signal (Realtime on `routero_senal`, filtered by company) tells the device that something changed; the device then reads the changes itself (`04-sync-entidad.js` line 2683–2686; code only)
98. Updates arrive by events only: Realtime, reconnect, tab coming back to the front, and the sync indicator; there is no polling timer in the sync layer (`04-sync-entidad.js` header; `setInterval` appears only in `00-splash.js`; code only)

---

## Observed gaps and contradictions

These are facts seen in the logs or code that conflict with the rules above or with each other. They are not counted as rules.

- LOCAL 31: saving an empty ticket produced no feedback; the ticket area only shows the empty state "The ticket is empty" (`pos.18`).
- LOCAL 57 says "The data lives on this device", while LOCAL 62 (About) says "Memory only (not saved!)". The code (`01-almacen.js` header) matches LOCAL 62.
- `login.25` (the prefix of the brand-save failure toast in R1 5) is not defined in `en.js` or `es.js`; `i18n` returns the raw key. The R1 5 text therefore came from an earlier build.
- R1 5: a brand-new company's brand save returned HTTP 500 and the toast said the subscription was read-only. The cause was not determined from the logs.
- R1 6 failed on a page-fill timeout, so the "confirm email" rule was not confirmed in a browser run.
- Settings values for taxes, sales reps, zones, delivery days, margin, minimum order, printer and numbering are not in the sync payload (`04-sync-entidad.js` opConfig sends only time zone, currency and driver assignment; `15-login.js` sends only the brand and personalization). In Routero mode they live only in memory (code only, not tested online).
- Reports: the server panel accepts only today, this week and this month (`SQL fn` panel), while the local report offers also last month and custom range (LOCAL 42).
- `06-permisos.js` keeps built-in profile templates as a fallback "if the server has not sent the profile yet" (code only).
- Accessibility says "saved on this device only" (LOCAL 46), but in local mode the code keeps preferences in sessionStorage, which lasts only for the tab (`02-preferencias.js`).
- The schema also defines an older `lp_private` schema and `lp_sync_signal` table (pilot), which the Routero code does not use for the entities above (`SQL fn` header, `20261125000500_routero_esquema.sql`).
