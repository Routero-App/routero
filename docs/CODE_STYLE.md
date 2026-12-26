# Routero code style

The conventions the repo already follows. Goal: new code should look like it was written by the same person. Where the repo is
inconsistent, the choice is marked **(chosen)**: it's the majority convention, not a rule someone wrote down before.

## 1. Formatting (a tool does it, not you)

- **Prettier 3.10** for the whole repository (`.prettierrc`): 2 spaces, double quotes, semicolons, width 120, trailing commas
  `es5`. `cd app && npm run format:check` runs in CI; `npm run format` rewrites. Includes the `.md` files.
- `.editorconfig`: UTF-8, LF, final newline. The `app/legal/*.md` files aren't touched by a single byte (their SHA-256 is what people accept).
- Excluded: `supabase/**`, `app/tests/test-data/**`, generated files and `vendor/` (`.prettierignore`).
- **There's no ESLint.** The checks are TypeScript (`npm run typecheck`, `typecheck:runtime`, `typecheck:pruebas`) and our own
  verifiers (`verify-no-html.js`, `test_i18n.js`, `test_shell.js`). No `eslint-disable` or `@ts-ignore` is added (rule 1).

## 2. Language

| What                                       | Language                                                                                                                                                      |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Code identifiers, files, folders, comments | **English** (`cents`, `screens`, `21-pos.js`, `04-entity-sync.js`). Translated on Dec 21 2026; see [`GLOSSARY_ES_EN.md`](GLOSSARY_ES_EN.md) for the word list |
| Stored data and external contracts         | **Spanish, on purpose**: tables, columns, RPC names, data object keys (`centavos`, `ventas`, `exigir_permiso`), sessionStorage keys, public URLs              |
| Texts the person sees                      | English and Spanish, **always through the dictionary** (`LP.t("key")`, `app/public/js/i18n/en.js` and `es.js`). English is the default language               |
| Commit messages                            | English                                                                                                                                                       |
| Documents in `docs/`                       | English                                                                                                                                                       |
| Server errors                              | English in `raise exception`, with `errcode`; the client translates them                                                                                      |

## 3. The app runtime (`app/public/js/`)

- **JavaScript ES2019, classic scripts**, not ES modules. A single global `LP`. Checked against ES2019 in
  `tsconfig.runtime.json`.
- **File name = load order:** `NN-topic.js` (`01-store.js` … `99-boot.js`). The exact list is in
  `app/src/shell/scripts.ts`; a new file is added there, in its place.
- **Shape of a module** (almost every file):

  ```js
  /* ====== NN-topic.js — What it does (LP.topic)
     … contract in a few lines … ====== */
  var LP = (window.LP = window.LP || {});

  LP.topic = (function () {
    "use strict";
    var U = LP.util;
    function something() {}
    return { something: something };
  })();
  ```

- `var` and `function` (**(chosen)**: it's what the runtime uses; `const/let` only appear in tool and test files).
- A one-line `/** … */` comment above each public function; `// @ts-check` + JSDoc in the modules already in
  `tsconfig.runtime.json`.
- **Money in whole cents, always.** Formatting only with `LP.util.dinero`.
- **UI without HTML as text** (rule 9): `dom("p", { class: "sub" }, "Total: ", dom("b", null, total))` builds an element and
  `dom.fill(el, content)` replaces what one contains (`js/02-util.js`). Content is a node, a text or a list of them; `null` adds
  nothing. A node can only be in one place: to show the same piece twice, build it twice (a function, not a variable).
- Dialogs and notices: `LP.ui.modal`, `LP.ui.confirmar`, `LP.ui.toast`, `LP.ui.avisoServidor`. Never `alert/confirm/prompt`.
- DOM ids, classes and `data-*` attributes are a contract: the tests use them (they stay Spanish for now; see the glossary).

## 4. TypeScript (`app/src/`, `venta/src/`)

- `strict`. React `.tsx` components that **only run at build time** (`unstable_runtimeJS: false`); no React reaches the browser.
- Type names in English (the legal model types became `LegalDocument`, `LegalConfig` and `LegalType` on 2026-12-21).

## 5. Error handling

- **The server decides and reports:** SQL functions validate and do `raise exception … using errcode = …`; the client shows the
  error with `LP.ui.avisoServidor` and never takes for granted something the server didn't confirm.
- No retry loops or polling (rule 10). Overload (429/5xx/timeouts) uses `LP.util.createRetries` with a growing wait, and the
  next attempt is triggered by an event.
- The button of an action in progress stays `aria-busy="true"` and disabled (a second tap doesn't save twice); an error
  doesn't erase what the person typed and gives focus back to the button. A dialog focuses its `[data-autofocus]` when it opens, never
  with a timer (a late focus sends what's being typed into another field).
- No `console.log` of company data, tokens or passwords.

## 6. Database (`supabase/migrations/`)

- New file `YYYYMMDDNNNNNN_routero_topic.sql`, with a comment at the top that explains **why** and who approved it if it applies.
- `begin; … commit;`, re-runnable where possible (`if exists`).
- Functions `security definer set search_path to ''`, qualified names (`public.`, `routero_private.`), explicit `revoke` and
  minimal `grant`.
- Public: `public.routero_<verb>`; internal: `routero_private.<name>`.
- Each migration with its `supabase/tests/test_<topic>.sql`.

## 7. Tests

- Node: `app/tests/test_<topic>.js` (or `.test.mjs`), a standalone program that prints `✓`/`✗` and exits with code ≠ 0.
- Browser: `app/tests/e2e_<topic>.mts` (TypeScript that Node 22 runs directly), registered in `app/tests/groups.js`.
- Wait for a state, not for a fixed time (the ~260 old fixed waits are debt).

## 8. Commits

**(chosen)** English, one line that says what changed for the person: `Area: what changed` (for example `Account deletion: the
worker token lives only in Vault`). Prefixes like `fix(login):` coexist; either works, without mixing them in one
commit. Everything goes to `test`; never to `prod` without Matías.
