# Routero at a glance (to start a session without exploring)

A short snapshot of the project. If something here changes, it's updated in the same commit. Detail is in the base documents
listed in [`AGENTS.md`](../AGENTS.md); the live plan is in [`STATUS.md`](STATUS.md). Last review: Dec 27 2026.

## What it is

A sales, collections and delivery app for small US wholesale distributors (English by default, full Spanish). The number one
thing is **knowing who owes how much and collecting it** (order → receipt → collection → balance); routes and delivery are the
second step. Profiles: owner, dispatch, seller, driver and the operator (Matías). Plans US$49 / 99 / 179 a month; 7-day trial
without a card; anyone can make a receipt without an account (`/?probar=1`). 0 paying customers as of Dec 18 2026. Product and scope: [`PRD.md`](PRD.md).

## What it's made of

| Piece       | What it is                                                                                                                  |
| ----------- | --------------------------------------------------------------------------------------------------------------------------- |
| `app/`      | Next.js only as a static generator + ~59 classic scripts in `app/public/js/` sharing a global `LP`; no React in the browser |
| `venta/`    | Sales website `routerodispatch.com`: 40 static bilingual pages, **no JavaScript**                                           |
| `supabase/` | The whole back end: 34 migrations, RLS, SQL functions, 4 Edge Functions (Stripe ×3, eliminar-cuenta)                        |
| Hosting     | Cloudflare Pages: `routero` (app) and `routero-venta` (website). DNS on Cloudflare                                          |
| Native      | Capacitor + Codemagic (`app/native-app/`), built but not published                                                          |
| CI          | GitHub Actions `pruebas.yml`: Node, PostgreSQL, ~39 walkthroughs in Chrome. It's the gate (rule 2)                          |

What makes the site and the videos look like Routero and nobody else, and must not be polished away:
[`DESIGN_SYSTEM.md`](DESIGN_SYSTEM.md) §3, "Routero's own traits".

Architecture and decisions that aren't reopened: [`ARCHITECTURE.md`](ARCHITECTURE.md) §13 (no third-party CDN or analytics,
strict CSP, online only, money in cents, two branches).

## Environments

- `test` → `test.routero-wws.pages.dev`, Supabase **routero-pruebas**. All work goes here, with no new branches.
- `prod` → `app.routerodispatch.com`, Supabase **routero-produccion** (since Dec 19, started empty). Only Matías publishes.
- Stripe billing built and **turned off** (`pagos_habilitados=false`). Turnstile on in prod.

## How work is done

- Rules: [`AGENTS.md`](../AGENTS.md) (no HTML in the code, no polling or fallbacks, no backwards compatibility).
- Verify everything: `npm ci --prefix app --workspaces=false && npm ci --prefix venta`, then `node herramientas/verify.js`
  (~2 min; `--humo` adds the browser). Full browser suite >10 min: in the background, `--trabajadores 4`.
- Don't build `dist` with `ROUTERO_SUPABASE_*` set when running walkthroughs (it breaks login).
- Secrets only by name: [`SECURITY.md`](SECURITY.md) §4. CI rejects credential files and values shaped like secrets
  (`app/herramientas/verify-no-secrets.js`).

## Claude configuration (what each session loads)

- In the repo: `CLAUDE.md` (1 line) → `AGENTS.md` (~8.5 KB, ~2,100 tokens) and `.claude/settings.json` (only `permissions.deny`: `.env`, `privado/`, push to `prod` or forced; not loaded in cloud sessions, see `STATUS.md`). No hooks.
- Outside the repo (claude.ai account, not changed from here): the account's connectors and plugins (Notion, Supabase, Gmail ×2,
  Google Drive/Docs/Sheets/Calendar, Canva, Figma, Spotify, Apify, Netlify, Stripe…) and the `agent-skills` plugin (~40 skills).
  It's the largest context cost per session and only Matías can turn it off.
- Memory between sessions: this file, [`STATUS.md`](STATUS.md) and the project memory on claude.ai.

## What only Matías does

Publishing to `prod`, deleting branches, GitHub rules, Supabase Auth and Cloudflare settings, legal review with a lawyer, the DM
to Agentdood, spending money. List with steps: [`STATUS.md`](STATUS.md), "Waiting on Matías".
