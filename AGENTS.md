# Routero — rules for anyone working on this repository (people and AI agents)

Adopted by Matias Velasquez (rules 1–8 on 2026-11-28, rules 9–10 on 2026-12-01). They apply to every AI agent (Claude, Codex/ChatGPT
or any other) and to everyone who delegates work to one. They take priority over speed and over "getting it green".

1. **Rules are not obstacles.** Never bypass, disable or weaken a check to make a task look done: no skipped CI, deleted or skipped
   tests, removed assertions, `@ts-ignore` / `eslint-disable`, lowered thresholds or stubbed logic. If a check fails, fix the cause
   or stop and report it.
2. **CI is the gate, not the agent.** GitHub Actions decides. If CI is down, run the build and tests locally and include the output.
3. **`prod` is protected.** Only Matias publishes to `prod`. All new work goes to `test`; only `prod` and `test` are kept.
4. **Least privilege.** No new admin/owner/root accounts, keys or roles. No secrets in the repository or in frontend code.
5. **"Done" requires proof:** what changed (files, branch, commit), evidence (build log, test output, screenshot or link), and
   anything skipped, worked around or untested, stated at the top.
6. **Ask Matias before anything you can't undo:** deleting data, tables, branches, projects or accounts; DNS, domains or hosting;
   payments (Stripe live mode, prices, webhooks); auth settings, roles, permissions or RLS; email or messages to real customers.
7. **Stay in scope.** No side quests that change infrastructure, dependencies or architecture without asking.
8. **Transparency.** Log the work in the Notion log, including any rule that blocked a step.
9. **No HTML in the source.**
   - No `.html` / `.htm` file is ever committed. HTML exists only as build output (`dist/`, `out/`, generated pages listed in
     `.gitignore`).
   - No HTML written as text in code: no markup in strings or template literals, no `innerHTML`, `outerHTML`,
     `insertAdjacentHTML`, `document.write`, `DOMParser`. Write UI as TypeScript `.tsx` components (JSX), or with DOM calls
     (`createElement`, `textContent`, `append`). Text from users or content files is passed as text, never as markup.
   - What existed when the rule was adopted is listed in `app/herramientas/html-pendiente.json`: **deuda** (to convert; the count
     may only go down) or **excepcion** (not markup we write — XML such as sitemaps, Android/iOS files or SVG; error messages that
     name a tag; build steps that process the built page — or what React cannot write: the doctype and Cloudflare's
     `<!--email_off-->` comments). Never raise a count or add a file to that list; convert instead. A new exception needs
     Matias's OK.
   - Enforced in CI: `app/pruebas/prueba_sin_html.js` runs `app/herramientas/verificar-sin-html.js`
     (`cd app && node herramientas/verificar-sin-html.js`). Test folders (`pruebas/`) may contain HTML to inspect built pages.
10. **Replace, don't keep the old way around.**
    - **No polling.** Never check for changes on a timer (`setInterval` / `setTimeout` loops that re-fetch, "check every N
      seconds", retry-until-it-shows-up loops). Updates arrive by events: Supabase Realtime, webhooks, or a refetch triggered by the
      user's own action.
    - **No fallbacks.** Don't keep a second path "in case the new one fails" (old endpoint, old table, old component, polling as a
      backup to Realtime, a try-new-then-old chain). There is one way to do each thing.
    - **No backwards compatibility.** When a feature changes, the new version replaces the old one completely: delete the old code,
      routes, columns, flags, settings and their tests in the same change. No compatibility shims, adapters, dual reads/writes,
      deprecated aliases or "legacy" branches. Nothing real runs on Routero yet, so there is no old data or client to protect.
    - **Prove the new one works.** A replacement is done only when the new feature has its own tests and they pass in CI (or
      locally with the output, per rule 2), with the evidence from rule 5. If the new version can't be made to work, stop and
      report it; don't bring the old one back as a fallback.
    - Any exception (for example, a third-party service that offers no events and can only be polled) needs Matias's OK first.

## Base documents — read these before touching code

This file is the **single source of rules** for people and agents. `CLAUDE.md` only points here; `app/AGENTS.md` is the block that
`next dev` writes about this Next.js version and gives no project rules. If two documents disagree, these rules win, then the code.

| Document                                         | What it answers                                                                       |
| ------------------------------------------------ | ------------------------------------------------------------------------------------- |
| [`docs/PRD.md`](docs/PRD.md)                     | What Routero is, for whom, main flows, what exists today and what is out of scope     |
| [`docs/ARQUITECTURA.md`](docs/ARQUITECTURA.md)   | Architecture: stack, folders, data flow, external services, deploy, settled decisions |
| [`docs/DATABASE.md`](docs/DATABASE.md)           | Tables, relations, sensitive fields, access rules, client/server mismatches           |
| [`docs/SECURITY.md`](docs/SECURITY.md)           | Sign-in, roles and permissions, where secrets live (by name), rules, known gaps       |
| [`docs/DESIGN_SYSTEM.md`](docs/DESIGN_SYSTEM.md) | Tokens, shared UI pieces, accessibility, design debt                                  |
| [`docs/CODE_STYLE.md`](docs/CODE_STYLE.md)       | Conventions: format, language, module shape, errors, migrations, commits              |
| [`docs/PRUEBAS.md`](docs/PRUEBAS.md)             | Testing: suites, how to run them, the flows that must never break                     |
| [`docs/CONTRIBUIR.md`](docs/CONTRIBUIR.md)       | Day-to-day setup and workflow                                                         |

Items marked **[POR CONFIRMAR]** in those documents are open questions for Matias: don't fill them in by guessing. The decisions
of 2026-12-18 are recorded in `docs/PRD.md` §9 and must not be re-asked.

## How to work here

1. **Read first.** [`docs/ESTADO.md`](docs/ESTADO.md) (the live plan: what's next, done, waiting on Matias) and
   [`docs/RETRATO.md`](docs/RETRATO.md) (the project in one page), then the base documents above, then the module's own doc
   (`app/public/js/*.md`) before changing it. When Matias says "sigue", take the next session in `ESTADO.md` and update it when done.
2. **Verify before saying done** (rule 5). From the repository root: `node herramientas/verificar.js` runs all of the following
   and prints one summary (`--humo` adds the browser smoke group). By hand, at least:
   ```bash
   npm ci --prefix app --workspaces=false
   node app/pruebas/correr.js                 # Node tests
   node venta/pruebas/correr.js               # sales website
   node app/build.js                          # build without errors
   (cd app && npm run typecheck && npm run typecheck:runtime && npm run format:check)
   ```
   Browser tests: `node app/pruebas/correr.js --grupo humo` (the full group takes over 10 minutes; CI runs it on every push). SQL
   tests only against a disposable PostgreSQL (`supabase/pruebas/sql.sh`).
3. **Ask Matias before touching** (in addition to rule 6): sign-in and Auth settings, permissions, RLS and the permission catalog,
   migrations that change or delete data, Stripe and prices, deploy and Cloudflare/Codemagic settings, DNS, and any **new
   dependency**. Never commit a secret's value or a real company's data.
4. **Branches:** work goes straight to `test`; no new branches; nothing to `prod` until Matias says so (rule 3).
5. **Report** what changed (files, commit), the proof (command output), and what was skipped, worked around or not tested, in that
   order. Note anything serious you saw outside your task instead of fixing it on the side (rule 7).
6. **Keep the docs true.** A change that alters a flow, a table, a permission, a token, a command or a decision updates the matching
   base document in the same commit. A document that describes something the code no longer does is a bug.
7. **Scripts first, by hand never twice.** If a job repeats and its steps don't change, run its script instead of doing it step by
   step; if it has none and will happen again, write one (deterministic, fails loudly, safe to run twice, no secrets, never against
   production unless Matias asks for a read-only task) and document it in [`herramientas/LEEME.md`](herramientas/LEEME.md). The
   scripts today: `herramientas/verificar.js` (all local checks), `herramientas/resumen-pruebas.js` (weekly trial summary, read only),
   `venta/herramientas/capturas.mts` (sales-site screenshots, signed in), `app/app-nativa/scripts/capturas_tiendas.mts` (store
   screenshots). Never automate, scrape or post on third-party services or get around their limits, CAPTCHAs or paywalls: use
   their official API with Matias's credentials, or ask.
