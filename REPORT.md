# motion — UX motion report (branch ux-motion)

## Attention first
- Requirement 7 (skeleton): `@keyframes brillo` + `.esqueleto` added in CSS but NOT applied anywhere. No clean hook exists: 04-sync-entidad.js has `leidas` (internal, per-tab) but no UI flag, and screens' empty placeholders (`.tarjeta.vacio`) are not tied to first-sync state. Not invented.
- The reduced-motion block already exists in accesibilidad.css (`@media (prefers-reduced-motion)` and `:root[data-a11y-movimiento]`, `!important` 0.001ms) and 18-accesibilidad.js already sets `data-a11y-movimiento` on <html>. So I did NOT add a duplicate block to app.css; the new motion is covered by it (tested). Dialog removal under reduced motion is immediate via `LP.a11y.movimientoReducido()`.
- Fade mask on chip rows is always applied to rows that scroll horizontally by design (#li-cats, #li-filtros, and the filter rows <=743px); pure CSS cannot detect actual overflow, so the last 24px of a non-overflowing row is faded too.
- Side effects of the exit transition that I had to handle: (1) 18-accesibilidad.js `modalesAbiertos()` now ignores `.cerrando` and its observer also watches class changes so inert/focus restore happen at close start; (2) a closing layer gets `aria-hidden` and its element ids are stripped so a dialog reopened within 180ms does not collide on `getElementById`; (3) 21-pos.js focus-return check uses `.modal-capa:not(.cerrando)`.
- Tests adjusted for the transition (assertions kept): e2e.mts `botonModal` waits for `.modal-capa.cerrando` detached; e2e_accesibilidad.mts waits for layer count; e2e_suscripciones.mts selects `.modal-capa:not(.cerrando) .modal`; prueba_barra_lateral.test.mjs fake env gets `requestAnimationFrame`.
- Env note: worktree `app/node_modules` was a symlink outside the root, which breaks Next/Turbopack; I replaced it with a hardlink copy (untracked, not committed).
- e2e_suscripciones / e2e_facturacion "dist" mode fails with no `dist/` built (not related); their `index` mode passes. Not run: e2e_fotos*, e2e_login, e2e_csp, e2e_iframe, e2e_splash, e2e_bases ran green.

## What changed
- app/public/css/app.css: tokens `--dur-1/2/3`, `--curva`; softer `--sombra-elevada` (0 10px 30px .12); `.tarjeta` border `--borde-suave`; backdrop rgba(15,23,42,.35)+blur(2px) (+ -webkit-); modal enter via `@starting-style` (scale .96→1, fade, --dur-2), exit via `.cerrando`; phone bottom sheet slides up with 36x4 `::before` handle; `.modal-compacto` (max 420, --r3, h2 in body, text --texto-2, buttons right-aligned, gap 8) and `.icono-peligro` (40px circle, --peligro-suave); `.contenido` 160ms fade+6px rise via `.entrando`; press feedback `.btn/.chip/.tarjeta-boton:active scale(.98)`, `.btn:hover` brightness(.97) under `(hover:hover)`; chip rows `scrollbar-width: thin` + mask fade; `.esqueleto`/`brillo`.
- app/public/js/10-app.js: `modal()` rewritten with DOM calls (`op.compacto`, `op.peligro` icon); `cerrar()` updates `pilaModales`/`con-modal` immediately, then `cerrando` + transitionend + 230ms timeout (instant under reduced motion); `confirmar()`/`avisar()` pass `compacto`; `mostrar()` adds/removes `entrando` (2x rAF). toast()/avisoServidor untouched.
- 18-accesibilidad.js, 21-pos.js: see above. grupos.js: new `movimiento` entry. New pruebas/e2e_movimiento.mts (10 steps).
- i18n keys: none.
- html-pendiente.json: app/public/js/10-app.js 88 → 81 (remaining are `op.html` bodies, IC svg strings, toast, etc.).

## Evidence
- `npm run render` ok; e2e index, e2e_accesibilidad, e2e_avisos, e2e_pos, e2e_bases, e2e_movimiento (10 steps OK), ayuda_catalogo, campos, empresa_vacia, extra, importar, legal, marca, panel, perfiles, personalizar, plantillas, reportes, sync_compacto, idioma, eliminar_cuenta, login_crear, precio_sin_lista, impresion_sistema: all green.
- `node pruebas/correr.js`: "Todo en verde" (after the barra_lateral fix). `npm run typecheck:pruebas` and `typecheck:runtime` clean. `verificar-sin-html.js`: OK (81 for 10-app.js). Prettier clean on all touched files (pre-existing warnings only in untouched seed/vendor files).
- Screenshots in /home/claude/wt/motion/capturas/: confirmar-normal-{1024,390}.png, confirmar-peligro-{1024,390}.png, modal-{1024,390}.png (phone: bottom sheet with handle), catalogo-{1024,390}.png.
