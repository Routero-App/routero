# Web Launch Checklist — 2026-12-18

> Historical record of the Dec 18 launch. For every publish now use `docs/DESPLIEGUE.md` §7 and `node herramientas/antes-de-publicar.js`.

Release candidate: branch `test` (`32e9f12`, 2026-12-17) → `prod` (`909bd4c`, 2026-12-05).
Scope: web app (`https://app.routerodispatch.com`, Cloudflare Pages project `routero`) and sales website (`https://routerodispatch.com`, Cloudflare Pages project `routero-venta`). Native store apps (iOS/Android) remain on hold.

## 1. What is being published (`origin/prod..origin/test`, 11 commits)

| Commit    | Date       | Summary                                                                                        |
| --------- | ---------- | ---------------------------------------------------------------------------------------------- |
| `32e9f12` | 2026-12-17 | `e2e_marca`: wait for the short company name instead of a fixed 300 ms pause                   |
| `0826d21` | 2026-12-17 | New-password field: live strength feedback, a line that tenses and closes into a ring          |
| `e9a914e` | 2026-12-17 | Login texts: Prettier wraps the shorter unconfirmed-email line                                 |
| `40d6ea3` | 2026-12-17 | Login texts: stop promising a code that no flow sends                                          |
| `52fcf1e` | 2026-12-17 | Motion polish: pill glide on segmented controls, busy buttons, help popover grows from its "?" |
| `ca908d0` | 2026-12-17 | Account deletion: the worker token lives only in Vault                                         |
| `5145f16` | 2026-12-16 | Home: a sales rep who only sees today's own sales gets no week/month switcher (#82)            |
| `0007d2f` | 2026-12-16 | Take La Popular's data out of the repository; tests use an invented company (#80)              |
| `faece41` | 2026-12-17 | Bare app address without a session opens the Routero website                                   |
| `006bb1c` | 2026-12-17 | My session: show "Routero admin" only to the platform operator                                 |
| `13552b2` | 2026-12-11 | Fix the tester's Discord error list (12 of 14 items) (#81)                                     |

Key release notes:

- **Coordinated Cloudflare Pages deploy required (`faece41`):** Opening bare `https://app.routerodispatch.com/` without a session now redirects to `https://routerodispatch.com/`. The updated sales site adds `?entrar=1` to all "Sign in" links. Both `routero` and `routero-venta` must finish deploying together so visitors clicking "Sign in" on `routerodispatch.com` are not bounced back.
- **Database migration (`ca908d0`):** Adds `supabase/migrations/20261217000100_routero_borrado_token_vault.sql` (function `public.routero_borrado_worker_valido`, Vault secret `routero_borrado_worker` as single source of truth).
- **Confidential data cleanup (`0007d2f`):** Removes all 319 files under `privado/la-popular/` from the tip of `test`. They are still present in `origin/prod` until `test` → `prod` is published, and remain in git history until purged or the repository is made private.
- **Legal documents unchanged:** `git diff origin/prod..origin/test -- app/legal/` is empty (version remains `2026-12-03`, `publicado: true`, `pagosHabilitados: false`).

## 2. Verification results (2026-12-18)

### GitHub Actions CI (Linux, authoritative gate per `AGENTS.md` rule 2)

- Commit `32e9f12`, run [`50139260691`](https://github.com/Routero-App/routero/actions/runs/50139260691): **success**
  - `Qué corre`: success
  - `Lógica, recibos, catálogo y armado`: success
  - `Base de datos (PostgreSQL)`: success
  - `Recorridos en Chrome`: success (all 39 browser tests)
  - `Revisiones visuales (informativas)`: skipped (push trigger)

### Local verification (Windows workstation, Node `v24.22.1`)

Note: Git's system config had `core.autocrlf=true`, which initially caused CRLF mismatches in Prettier, `prueba_legal.js`, and `generar-planes.js --verificar`. Setting `core.autocrlf=false` and re-checking out with LF resolved all three.

- **App typechecks & format:**
  - `npm run typecheck`: pass
  - `npm run typecheck:runtime`: pass
  - `npm run typecheck:pruebas`: pass
  - `npm run format:check`: pass (`All matched files use Prettier code style!`)
- **App Node tests (`node app/pruebas/correr.js`):** 52/54 passed; `prueba_legal.js` passed after LF checkout; `prueba_csp.js` failed only because Windows sandbox returned `EPERM` creating the `node_modules` directory junction (passed in Linux CI).
- **App publishing build (`node herramientas/build-pages.js app`, fake CI Supabase variables):** pass
  - Refuses missing Supabase vars (`failNoVars=1`) and secret keys (`sb_secret_…`, `failSecret=1`)
  - Output: 27 files in `dist/sitio/`, build `85140915c746`
  - `verificar-sitio-publicado.js`: exit `0` (strict CSP, `_headers` matches `herramientas/cabeceras.js`, no pilot keys/URL, no internal files, no inline scripts/handlers)
  - Non-generic client IDs (`CL-[0-9]+` excluding `CL-0000`): `0`
  - Forbidden pilot/La Popular strings & keys: `0`
  - Source maps (`.map`): `0`
- **Sales site (`venta/`):**
  - `npm run typecheck:pruebas`: pass
  - `node venta/herramientas/generar-planes.js --verificar`: pass (after LF checkout)
  - `node herramientas/build-pages.js venta`: pass (41 pages built and matched `react-dom/server` byte-for-byte)
  - `venta/pruebas/prueba_contenido_web.js` and `prueba_sitio_cache.js`: blocked locally by Windows sandbox `EPERM` creating the `node_modules` directory junction (passed in Linux CI).
- **Local browser suite (`--grupo completo --solo navegador`):** could not run on Windows because all 39 Playwright scripts hardcode `/usr/bin/google-chrome`. Covered by green Linux CI run `50139260691`.

### Live HTTP headers (`curl.exe -sI`)

- `https://app.routerodispatch.com/` (200): `Cache-Control: no-cache`, strict CSP (`default-src 'self'; script-src 'self'; ...`, exact Supabase host `fixeyuiplrixbinauwlg.supabase.co`), `Strict-Transport-Security: max-age=31536000; includeSubDomains`, `x-content-type-options: nosniff`, `x-frame-options: DENY`, `referrer-policy: strict-origin-when-cross-origin`, `permissions-policy`.
- `https://app.routerodispatch.com/js/app.522d8618fe.js` and `/css/app.d6de13ef1e.css` (200): `Cache-Control: public, max-age=31536000, immutable`, `cf-cache-status: HIT`.
- `https://test.routero-wws.pages.dev/` and `/js/app.a1c86a02a4.js` (200): same security headers plus `x-robots-tag: noindex` and `public, max-age=31536000, immutable` on hashed JS.
- `https://routerodispatch.com/` (200): `Cache-Control: public, max-age=0, must-revalidate`, strict CSP (`default-src 'none'; script-src 'none'; ...`), `Strict-Transport-Security: max-age=31536000`, `cross-origin-opener-policy: same-origin`, `referrer-policy: no-referrer`, `x-content-type-options: nosniff`, `x-frame-options: DENY`.
- Observation: `https://routerodispatch.com/css/sitio.10a5bbc4a7838a37.css` returns `Cache-Control: public, max-age=14400` (`venta/build.js` sets `/css/*` to `max-age=3600`, which Cloudflare overrides with its 4-hour Browser Cache TTL). It does not carry `immutable`.

### Live browser inspection (`routerodispatch.com` & `test.routero-wws.pages.dev`)

- **Console & network:** 0 console errors and 0 failed network requests on both sites.
- **`routerodispatch.com` (currently on `prod`):**
  - `Start free trial` / `Prueba gratis` → `https://app.routerodispatch.com/?crear=1`
  - `Sign in` / `Iniciar sesión` → `https://app.routerodispatch.com/` (updates to `?entrar=1` when `test` → `prod` publishes `routero-venta`)
  - `Delete account` → `https://app.routerodispatch.com/legal/eliminar-cuenta.html`
  - Language switcher (`/` ↔ `/es/`) works; 0 horizontal overflow at `1280×800` and `360×740`.
- **`test.routero-wws.pages.dev` (unauthenticated):**
  - Bare URL stays on login screen (expected on preview hosts; only `app.routerodispatch.com` redirects).
  - `?crear=1` opens Create account and cleans the URL; `#/entrar` opens Sign in; `#/crear` stayed on Sign in on initial load.
  - New live password strength meter (`.honda`) updates accurately across empty, `"abc"`, `"Password123"`, `"Str0ng!Pass#2026"`, and a 4-word passphrase.
  - 0 horizontal overflow at `1280×800`, `768×1024` (iPad), and `360×740` (mobile).
  - Minor mobile (`360×740`) observations on Create account: the floating top-right accessibility button overlaps the top-right rounded corner of the card, and two vertical scrollbars appear on the right edge (`.login` has `overflow-y: auto` over the document scroll).
- **Not tested live:** creating a real account on `routero-pruebas`, authenticated flows (POS, catalog, customers, deliveries with signature, reports, settings, invites), Stripe sandbox checkout (`4242`), and real account deletion (require Matías's approval and an email confirmation inbox).

## 3. Go-live steps for Matías (in order)

1. **Publish `test` → `prod` and verify both Cloudflare Pages deployments**
   - Where: local terminal (`git push origin test:prod`) and Cloudflare Dashboard → Workers & Pages → `routero` and `routero-venta`.
   - Confirm both projects finish building and deploying together.
   - Smoke check after deploy:
     - `curl.exe -sI https://app.routerodispatch.com/` and the new `js/app.<hash>.js` (strict CSP, `immutable` 1-year cache).
     - Confirm `Sign in` on `https://routerodispatch.com/` points to `https://app.routerodispatch.com/?entrar=1`.
     - Confirm bare `https://app.routerodispatch.com/` without a session redirects to `https://routerodispatch.com/`, and `?entrar=1` opens Sign in cleanly.

2. **Confirm `ca908d0` migration on `routero-pruebas`**
   - Where: Supabase Dashboard → project `routero-pruebas` → SQL Editor / Edge Functions → Secrets.
   - Ensure `20261217000100_routero_borrado_token_vault.sql` is applied and the `eliminar-cuenta` Edge Function is deployed from `test`. Once verified, the unused secret `ROUTERO_BORRADO_WORKER_TOKEN` can be removed.

3. **Protect confidential pilot data & delete stale branches**
   - Where: GitHub → `Routero-App/routero` → Settings (visibility) and Branches.
   - After publishing `test` → `prod`, `privado/la-popular/` (319 files) leaves the tip of `prod` but **remains in git history**. Either make the repository private or purge the history and force-push (do not use the outdated Dec 9 clean bundle).
   - Delete the 6 obsolete branches (their useful work is already in `test`):
     - `arreglos-errores-discord`
     - `arreglos-samuel-dic16`
     - `inicio-vendedor-solo-hoy`
     - `quitar-datos-la-popular`
     - `migrationNext`
     - `reorganizar-app`

4. **Stripe live mode (or launch with payments off)**
   - Where: Stripe Dashboard + Supabase Edge Function secrets + Routero admin. Full runbook: `venta/COBROS.md`.
   - Today both `app/legal/config.json` and `venta/config.json` have `pagosHabilitados: false`, so launching with payments switched off is safe if live setup is not finished today.
   - To enable live billing: activate Stripe account, configure tax registrations (NJ/NY/PA), create live prices (including the US$138 Distribution 2-month offer), set restricted live key (`rk_live_…`), create live webhook (API version `2026-11-18.endive`) and `STRIPE_WEBHOOK_SECRET`, enable Customer Portal and renewal/trial-ending emails, enable `routero_operador_pagos(true)`, and set `pagosHabilitados: true` in `venta/config.json` and `app/legal/config.json`.

5. **Rotate old Stripe test key `sk_test_…PSKy`**
   - Where: Stripe Dashboard → Developers → API keys (Test mode). Roll/revoke the key and update any secret that still references it.

6. **Supabase Auth review**
   - Where: Supabase Dashboard → `routero-pruebas` → Authentication.
   - Confirm **Confirm email** is ON.
   - Decide whether to enable Turnstile CAPTCHA (`ROUTERO_TURNSTILE_SITEKEY` in Cloudflare Pages + Supabase Bot Protection).
   - Review password policy: consider raising minimum length from 8 to 10 and/or enabling leaked-password protection (requires Supabase Pro plan).

7. **Legal review & activation**
   - Where: counsel review (NJ, NY, PA) + Supabase SQL Editor (`app/legal/activar-legales.sql`).
   - Legal files did **not** change between `prod` and `test` (version `2026-12-03`). Only run `app/legal/activar-legales.sql` if you publish a new legal version.

8. **Real-device smoke tests**
   - Devices: iPad, Android phone, Star thermal printer (PassPRNT).
   - Flows: sign up with email confirmation, create company, POS & ticket print, catalog, deliveries with signature, reports, invite user, Stripe test card `4242 4242 4242 4242` (in sandbox), and end-to-end account deletion.

## 4. Follow-ups (not required for today's launch)

- Native iOS/Android store apps (Capacitor + Codemagic).
- Gradual reduction of `innerHTML` debt (`app/herramientas/html-pendiente.json`).
- Compact initial sync optimization for large companies and load testing.
- Migrating La Popular onto Routero.
- Polish: lock body scroll / remove double vertical scrollbar on 360 px mobile login; check floating accessibility button clearance on small cards; confirm whether `#/crear` (in addition to `?crear=1` / `#crear`) should open the Create account tab; consider `immutable` 1-year caching for hashed `css/sitio.<hash>.css` in `venta/build.js`.
