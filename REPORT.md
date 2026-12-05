# REPORT - toasts (branch ux-toasts)

## Attention first
- `e2e_facturacion.mts index` fails at its 5th scenario (`body.listo` timeout) **on the untouched baseline too** (checked with git stash + re-render): pre-existing, unrelated. Scenarios 1-4 pass with my change. All other requested suites pass.
- `IC.info` was NOT added to the `IC` string helpers: those build SVG as HTML strings (rule 9). The toast icons are built with `createElementNS` inside `10-app.js` (ok / info / aviso / peligro / close). `IC.alerta` and `IC.check` are untouched (other code uses them).
- The `sobre-modal` class is decided when a toast is shown (as requested). A modal opened afterwards does not move toasts already on screen.
- `avisoServidor` now uses the default peligro duration (6000) instead of its old 7000.
- On the POS at >= 744px the stack is centered over the products pane (clear of the ticket/pay column) instead of the viewport center; on phones it sits 72px (136px on POS) above the bottom, clear of the bottom bar / floating ticket bar.
- `app/node_modules` in this worktree was a symlink outside the repo (Turbopack refused it), so I replaced it with a hardlink copy (untracked, not committed).
- Progress bar uses a CSS keyframe animation (play-state paused on hover) rather than a transition, so pausing is exact.

## What changed
- `app/public/js/10-app.js`: `toast()` rewritten with DOM calls; new `iconoSvg`, `sinMovimiento`, `boton` helpers; `avisoServidor` unchanged in behaviour (peligro, grupo "servidor"). Sales rep toast is `info`.
  - Types ok/info/aviso/peligro; durations 2500/3500/4500/6000, undo 6000, `op.ms` overrides, `LP.a11y.tiempoAviso` doubling kept.
  - `op.grupo`, `op.deshacer` kept; new `op.titulo`, `op.accion {texto, fn}`.
  - roles: status (ok/info), alert (aviso/peligro). Close "x" (aria-label `toast.cerrar`) on aviso/peligro and base ms >= 5000. Click on card dismisses (not on Undo/action). pointerenter/focusin pause, pointerleave/focusout resume. Undo toasts get a draining bar (`.toast-barra`), skipped under reduced motion. Max 3 (oldest leaves). `#toasts.sobre-modal` toggled when `body.con-modal` at show time. Exit: `.saliendo` + 150ms timeout; reduced motion (LP.a11y or prefers-reduced-motion): removed instantly, no bar.
- CSS: `.toast*` / `.toasts` rewritten in `css/app.css`; old toast rules deleted from `css/ajustes.css` (section 1 and dark override), `css/accesibilidad.css` (black high-contrast override, z-index, yellow focus var) and the POS toast placement in app.css. High-contrast keeps the generic 2px border rule; `.toast-accion/.toast-cerrar` added to the 48px target list.
- i18n: `toast.cerrar` in en.js and es.js (one line each, end of file).
- Call sites (options only, no text changes): 13 -> `info` (printing x4, link copied, list copied, suggested price, photo x2, logo ready, customization "tap Save", assistant x2), `leg.q` aviso -> info, `ent.evidencia_error` aviso -> peligro. Everything else kept; full table below.
- `herramientas/html-pendiente.json`: `app/public/js/10-app.js` cuenta 88 -> 83 (the real printed count; total 2858 as before minus 5).
- Tests: `pruebas/e2e_avisos.mts` (6 -> 15 steps: type classes/roles/icon/4px edge, close buttons, bottom-center and 420px max, click dismiss, hover pause, max 3 with order, undo bar + Undo, titulo/accion, sobre-modal top placement above the modal layer and not over modal buttons, reduced motion, phone above the bottom bar). `pruebas/prueba_avisos_servidor.js`: minimal DOM mock extended (createElementNS, classList, clearTimeout, addEventListener) and text read from textContent. Other tests needed no change.

## Evidence
- `npm run render`: `out/ listo (Next.js)`
- `node pruebas/e2e_avisos.mts index`: `OK e2e_avisos: 15 steps`
- `node pruebas/e2e.mts index`: `OK: 19 pasos / TODO EN VERDE`
- `node pruebas/e2e_accesibilidad.mts index`: `OK / TODO EN VERDE` (incl. toast reduced-motion and role checks)
- Also green: e2e_pos (40 pasos), e2e_importar, e2e_campos, e2e_idioma.
- `node pruebas/correr.js`: `Todo en verde`
- `node herramientas/verificar-sin-html.js`: `No-HTML rule: 0 .html files in git; ... 2858 (may only go down)` (10-app.js 83)
- `npm run typecheck:pruebas` and `typecheck:runtime`: no errors
- prettier --write on all touched files; `prettier --check public/js public/css` only flags 4 untouched pre-existing files (00-datos-semilla, 00-plantillas-datos, 09-legal-documentos, vendor/supabase).
- Screenshots (after): `capturas/` - `1_ok`, `2_info`, `3_aviso`, `4_peligro`, `5_pila3`, `6_deshacer_barra`, `7_sobre_modal`, each at `_1024x768` and `_390x844`.

## Call-site audit (type: before -> after; "(kept)" = unchanged)
Routine confirmations after the person's own save stay `ok` at the new shorter default (2500ms). Pure information became `info`; validation and permission problems stay `aviso`; a failed save became `peligro`. Lines are in the new files.

| file | line | message key | type |
|---|---|---|---|
| 04-sync-entidad.js | 1560 | `(dynamic)`  | aviso (kept) |
| 04-sync-entidad.js | 2741 | `sy.hist.listo` "Older history loaded" | ok (kept) |
| 04-sync-entidad.js | 2752 | `sy.hist.error` "Could not load the older history. Try again when y" | aviso (kept) |
| 09-legal.js | 224 | `leg.q` "Acceptance waiting to sync." | aviso -> info |
| 09-legal.js | 256 | `leg.s` "An acceptance was rejected and needs review." | aviso (kept) |
| 09-legal.js | 391 | `leg.y` "The record could not be downloaded. Check your con" | aviso (kept) |
| 10-app.js | 355 | `(dynamic)`  | ok -> info |
| 10-app.js | 777 | `srv.soloLectura` "Your subscription is read-only, so this change was" | peligro (kept) |
| 10-app.js | 821 | `app.l` "You do not have permission to open that screen." | aviso (kept) |
| 11-comunes.js | 620 | `com.1c` "Enter how many" | aviso (kept) |
| 11-comunes.js | 627 | `com.10` "Enter the price per" | aviso (kept) |
| 11-comunes.js | 688 | `com.1j` "The signature is missing." | aviso (kept) |
| 11-comunes.js | 870 | `com.1t` "Test data loaded" | ok (kept) |
| 11-comunes.js | 880 | `com.1x` "Test data deleted" | ok (kept) |
| 12-impresion.js | 243 | `(dynamic)`  | aviso (kept) |
| 12-impresion.js | 250 | `imp.c` "The print window opened" | ok -> info |
| 12-impresion.js | 251 | `imp.d` "Sending to Star PassPRNT…" | ok -> info |
| 12-impresion.js | 264 | `imp.c` "The print window opened" | ok -> info |
| 12-impresion.js | 420 | `imp.o` "Printed ✓" | ok (kept) |
| 12-impresion.js | 494 | `imp.s` "The print window opened (letter size)." | ok -> info |
| 14-asistente.js | 283 | `asis.q` "Enter your company name." | aviso (kept) |
| 14-asistente.js | 288 | `asis.r` "Enter the colors as #RRGGBB." | aviso (kept) |
| 14-asistente.js | 459 | `asis.1a` "Settings saved. You can change them later in Custo" | ok (kept) |
| 14-asistente.js | 462 | `(dynamic)`  | aviso (kept) |
| 14-asistente.js | 492 | `(dynamic)`  | aviso (kept) |
| 14-asistente.js | 504 | `asis.saltoEj` "We filled Routero with random sample data marked T" | ok -> info |
| 14-asistente.js | 507 | `asis.1b` "You can open the wizard any time in Settings → Com" | ok -> info |
| 15-login.js | 1627 | `login.2w` "Link copied" | ok -> info |
| 15-login.js | 1638 | `login.invitada` "Invitation created for {correo}." | ok (kept) |
| 15-login.js | 1665 | `login.2x` "Done" | ok (kept) |
| 16-perfiles.js | 256 | `perf.i` "Role saved" | ok (kept) |
| 16-perfiles.js | 324 | `perf.m` "Role deleted" | ok (kept) |
| 18-suscripciones.js | 178 | `bill.paid` "Thanks! Your payment was received. Your plan updat" | ok (kept) |
| 21-pos.js | 211 | `pos.9` "That sale was not found." | aviso (kept) |
| 21-pos.js | 956 | `pos.sinProductos` "Add at least one product to the ticket." | aviso (kept) |
| 21-pos.js | 1070 | `pos.23` "Added:" | ok (kept) |
| 21-pos.js | 1303 | `com.1c` "Enter how many" | aviso (kept) |
| 21-pos.js | 1312 | `com.10` "Enter the price per" | aviso (kept) |
| 21-pos.js | 1337 | `pos.24` "Removed" | ok (kept) |
| 21-pos.js | 1468 | `pos.2m` "Inventory:" | aviso (kept) |
| 21-pos.js | 1472 | `pos.2n` "Credit applied:" | ok (kept) |
| 21-pos.js | 1474 | `pos.2o` "Quote saved:" | ok (kept) |
| 22-ventas.js | 777 | `ven.1v` "Signature saved" | ok (kept) |
| 22-ventas.js | 831 | `ven.26` "Enter the reason (at least 5 letters): it stays in" | aviso (kept) |
| 22-ventas.js | 847 | `ven.2a` "Voided." | ok (kept) |
| 23-clientes.js | 247 | `form.revisar` "Check the highlighted fields." | aviso (kept) |
| 23-clientes.js | 302 | `fx.guardado` "{x} saved: {nombre}" | ok (kept) |
| 23-clientes.js | 545 | `fx.guardado` "{x} saved: {nombre}" | ok (kept) |
| 23-clientes.js | 893 | `cli.2m` "Applied" | ok (kept) |
| 23-clientes.js | 906 | `cli.2q` "Saved" | ok (kept) |
| 23-clientes.js | 917 | `cli.2u` "Customer deleted" | ok (kept) |
| 23-clientes.js | 936 | `cli.2w` "Special price removed" | ok (kept) |
| 23-clientes.js | 976 | `cli.30` "Enter a price greater than zero." | aviso (kept) |
| 23-clientes.js | 982 | `cli.31` "Special price saved" | ok (kept) |
| 24-catalogo.js | 85 | `cat.6` "List copied for WhatsApp" | ok -> info |
| 24-catalogo.js | 653 | `cat.1h` "Enter at least one size or flavor." | aviso (kept) |
| 24-catalogo.js | 684 | `cat.1k` "Enter the supplier cost first." | aviso (kept) |
| 24-catalogo.js | 690 | `cat.1l` "Suggested price:" | ok -> info |
| 24-catalogo.js | 730 | `cat.borrado` "“{nombre}” was deleted." | ok (kept) |
| 24-catalogo.js | 748 | `cat.1p` "Photo removed. Tap Save product." | ok -> info |
| 24-catalogo.js | 755 | `cat.1q` "Photo ready. Tap Save product." | ok -> info |
| 24-catalogo.js | 772 | `cli.2q` "Saved" | ok (kept) |
| 24-catalogo.js | 785 | `form.revisar` "Check the highlighted fields." | aviso (kept) |
| 24-catalogo.js | 869 | `cat.2c` "Product saved:" | ok (kept) |
| 25-inventario.js | 268 | `inv.w` "Add at least one product with cases." | aviso (kept) |
| 25-inventario.js | 272 | `inv.x` "Receipt saved:" | ok (kept) |
| 25-inventario.js | 412 | `inv.18` "Enter the number of cases counted." | aviso (kept) |
| 25-inventario.js | 416 | `inv.19` "Stock set to" | ok (kept) |
| 25-inventario.js | 456 | `inv.1h` "Enter how many cases." | aviso (kept) |
| 25-inventario.js | 460 | `inv.1i` "Return saved: +" | ok (kept) |
| 25-inventario.js | 671 | `inv.1s` "The shortage list was downloaded." | ok (kept) |
| 26-entregas.js | 496 | `ent.t` "Moved to" | ok (kept) |
| 26-entregas.js | 527 | `(dynamic)`  | ok (kept) |
| 26-entregas.js | 574 | `ent.evidencia_error` "Could not save delivery. Check the recipient and s" | aviso -> peligro |
| 26-entregas.js | 577 | `ent.entregadoToast` "Ticket #{ticket} delivered" | ok (kept) |
| 26-entregas.js | 669 | `ent.18` "Marked: Not delivered" | ok (kept) |
| 26-entregas.js | 679 | `ent.1a` "Choose the date." | aviso (kept) |
| 26-entregas.js | 691 | `ent.1c` "Rescheduled for" | ok (kept) |
| 26-entregas.js | 719 | `ent.1h` "Delivery moved to" | ok (kept) |
| 27-bases.js | 374 | `(dynamic)`  | aviso (kept) |
| 27-bases.js | 378 | `bases.errMax` "A company can have up to {n} bases." | aviso (kept) |
| 27-bases.js | 388 | `(dynamic)`  | aviso (kept) |
| 27-bases.js | 399 | `bases.guardadas` "Bases saved" | ok (kept) |
| 27-pagos.js | 46 | `alm.z` "Your role cannot record payments." | aviso (kept) |
| 27-pagos.js | 260 | `cli.2m` "Applied" | ok (kept) |
| 27-pagos.js | 278 | `pag.n` "Enter the amount." | aviso (kept) |
| 27-pagos.js | 301 | `(dynamic)`  | aviso (kept) |
| 27-pagos.js | 304 | `pag.o` "Payment saved:" | ok (kept) |
| 27-pagos.js | 580 | `cli.2m` "Applied" | ok (kept) |
| 27-pagos.js | 704 | `pag.1l` "Payment voided" | ok (kept) |
| 28-campos.js | 497 | `campos.sinPermiso` "Only the person who configures the company can cha" | aviso (kept) |
| 28-campos.js | 509 | `campos.err.vacio` "Every field needs a name." | aviso (kept) |
| 28-campos.js | 515 | `campos.err.repetido` "Two fields in the same list have the same name: {x" | aviso (kept) |
| 28-campos.js | 542 | `campos.guardado` "Custom fields saved." | ok (kept) |
| 28-config.js | 393 | `cfg.9` "Settings saved" | ok (kept) |
| 28-config.js | 587 | `cfg.q` "Logo ready. Tap Save." | ok -> info |
| 28-config.js | 611 | `asis.r` "Enter the colors as #RRGGBB." | aviso (kept) |
| 28-config.js | 767 | `cfg.1a` "Columns out of range (20–100)." | aviso (kept) |
| 28-config.js | 771 | `cfg.1b` "Dots out of range (120–832)." | aviso (kept) |
| 28-config.js | 829 | `cfg.1l` "Enter a valid ticket number." | aviso (kept) |
| 28-config.js | 840 | `cfg.1q` "Enter a valid receipt number (1–99999)." | aviso (kept) |
| 28-config.js | 850 | `cfg.1t` "Numbering saved" | ok (kept) |
| 28-config.js | 893 | `cfg.22` "Invalid sales tax percentage." | aviso (kept) |
| 28-config.js | 897 | `cfg.23` "Invalid cents per ounce." | aviso (kept) |
| 28-config.js | 972 | `cfg.2d` "It already exists." | aviso (kept) |
| 28-config.js | 990 | `cfg.2g` "At least one sales rep must remain." | aviso (kept) |
| 28-config.js | 1159 | `cfg.zz.repetida` "That zone already exists." | aviso (kept) |
| 28-config.js | 1345 | `cfg.3c` "Each truck needs a name and capacity." | aviso (kept) |
| 28-config.js | 1371 | `cfg.3f` "Truck activated in Routero" | ok (kept) |
| 28-config.js | 1441 | `cfg.3r` "Invalid margin." | aviso (kept) |
| 28-config.js | 1445 | `cfg.3s` "Invalid minimum order." | aviso (kept) |
| 28-config.js | 1510 | `cfg.42` "Backup downloaded:" | ok (kept) |
| 28-config.js | 1569 | `cfg.4f` "Restored:" | ok (kept) |
| 28-config.js | 1639 | `cfg.4p` "Type DELETE to confirm." | aviso (kept) |
| 28-config.js | 1651 | `cfg.4r` "All data was deleted." | ok (kept) |
| 28-config.js | 1977 | `cfg.5a` "Downloaded" | ok (kept) |
| 28-personalizar.js | 558 | `pz.1b` "Done. Tap Save to apply it." | ok -> info |
| 28-personalizar.js | 563 | `pz.1c` "You do not have permission to change this." | aviso (kept) |
| 28-personalizar.js | 570 | `pz.1d` "Enter the singular name for:" | aviso (kept) |
| 28-personalizar.js | 605 | `pz.1e` "Customization saved" | ok (kept) |
| 29-importar.js | 341 | `(dynamic)`  | ok (kept) |
| 29-importar.js | 636 | `(dynamic)`  | ok (kept) |
| 29-importar.js | 648 | `(dynamic)`  | ok (kept) |
| 30-reportes.js | 1051 | `rep.exportado` "Exported {archivo}" | ok (kept) |
