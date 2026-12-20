# Retrato de Routero (para empezar una sesión sin explorar)

Foto corta del proyecto. Si algo de aquí cambia, se actualiza en el mismo commit. Detalle en los documentos base que nombra
[`AGENTS.md`](../AGENTS.md); el plan vivo está en [`ESTADO.md`](ESTADO.md). Última revisión: 20 dic 2026, `test` = `prod` = `8ae9529`.

## Qué es

App de ventas, cobros y reparto para distribuidoras mayoristas pequeñas de EE. UU. (inglés por defecto, español completo). Lo
número uno es **saber quién debe cuánto y cobrarlo** (pedido → recibo → cobro → saldo); rutas y reparto son el segundo escalón.
Perfiles: dueño, despacho, vendedor, chofer y el operador (Matías). Planes US$49 / 99 / 179 al mes; prueba de 7 días sin tarjeta.
0 clientes que pagan al 18 dic 2026. Producto y alcance: [`PRD.md`](PRD.md).

## De qué está hecho

| Pieza       | Qué es                                                                                                                        |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `app/`      | Next.js solo como generador estático + ~59 scripts clásicos en `app/public/js/` con un global `LP`; sin React en el navegador |
| `venta/`    | Web de venta `routerodispatch.com`: 40 páginas estáticas bilingües, **sin JavaScript**                                        |
| `supabase/` | Todo el back end: 27 migraciones, RLS, funciones SQL, 4 Edge Functions (Stripe ×3, eliminar-cuenta)                           |
| Hosting     | Cloudflare Pages: `routero` (app) y `routero-venta` (web). DNS en Cloudflare                                                  |
| Nativas     | Capacitor + Codemagic (`app/app-nativa/`), armadas pero no publicadas                                                         |
| CI          | GitHub Actions `pruebas.yml`: Node, PostgreSQL, ~39 recorridos en Chrome. Es la puerta (regla 2)                              |

Arquitectura y decisiones que no se reabren: [`ARQUITECTURA.md`](ARQUITECTURA.md) §13 (sin CDN ni analítica de terceros, CSP
estricta, solo en línea, dinero en centavos, dos ramas).

## Entornos

- `test` → `test.routero-wws.pages.dev`, Supabase **routero-pruebas**. Todo el trabajo va aquí, sin ramas nuevas.
- `prod` → `app.routerodispatch.com`, Supabase **routero-produccion** (desde el 19 dic, arrancó vacío). Solo Matías publica.
- Cobro con Stripe construido y **apagado** (`pagos_habilitados=false`). Turnstile encendido en prod.

## Cómo se trabaja

- Reglas: [`AGENTS.md`](../AGENTS.md) (10 reglas; sin HTML en el código, sin sondeos ni respaldos, sin compatibilidad hacia atrás).
- Verificar todo: `npm ci --prefix app --workspaces=false && npm ci --prefix venta`, después `node herramientas/verificar.js`
  (~2 min; `--humo` suma navegador). Suite completa de navegador >10 min: en segundo plano, `--trabajadores 4`.
- No armar `dist` con `ROUTERO_SUPABASE_*` puestas al correr recorridos (rompe login).
- Secretos solo por nombre: [`SECURITY.md`](SECURITY.md) §4. CI rechaza archivos de credenciales y valores con forma de secreto
  (`app/herramientas/verificar-sin-secretos.js`).

## Configuración de Claude (lo que carga cada sesión)

- En el repo: `CLAUDE.md` (1 línea) → `AGENTS.md` (~8,5 KB, ~2.100 tokens) y `.claude/settings.json` (solo `permissions.deny`: `.env`, `privado/`, push a `prod` o forzado; no se carga en sesiones de la nube, ver `ESTADO.md`). Sin hooks.
- Fuera del repo (cuenta de claude.ai, no se cambia desde aquí): conectores y plugins de la cuenta (Notion, Supabase, Gmail ×2,
  Google Drive/Docs/Sheets/Calendar, Canva, Figma, Spotify, Apify, Netlify, Stripe…) y el plugin `agent-skills` (~40 skills).
  Es el mayor costo de contexto por sesión y solo Matías lo apaga.
- Memoria entre sesiones: este archivo, [`ESTADO.md`](ESTADO.md) y la memoria del proyecto en claude.ai.

## Lo que solo hace Matías

Publicar a `prod`, borrar ramas, reglas de GitHub, ajustes de Supabase Auth y Cloudflare, revisión legal con abogado, el DM a
Agentdood, gastar plata. Lista con pasos: [`ESTADO.md`](ESTADO.md), "Esperando a Matías".
