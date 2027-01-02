# Repository scripts (`herramientas/`)

Scripts for the jobs that repeat, so nobody (person or agent) does them by hand step by step. Rule (AGENTS.md, "Scripts first"):
if a job will happen more than twice and its steps don't change, it gets a script here or next to the code it serves, with these
notes; after that, run the script instead of redoing it.

| Script                                                            | What it replaces                                                                         | Needs                                       |
| ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | ------------------------------------------- |
| `node herramientas/verify.js`                                     | Typing the 9 local checks of AGENTS.md one by one and reading each log                   | `npm ci` in `app/` and `venta/`             |
| `bash herramientas/verify-fast.sh`                                | Waiting for the steps of `verify.js` one after another                                   | same                                        |
| `bash herramientas/prepare-clone.sh FOLDER`                       | Switching to `test`, setting the commit author and two `npm ci` by hand                  | `git`, Node 22                              |
| `node app/herramientas/look.mts --go '#/pos'`                     | Opening a screen by hand per role, language and size to look at it                       | `npm ci` in `app/`, Chrome                  |
| `node app/herramientas/hunt.mts`                                  | Going through the app and the site on a phone looking for covered buttons and cut text   | same; the site also needs `venta/dist`      |
| `node herramientas/ci-status.js`                                  | Reading GitHub's list of checks and the logs of the failed ones                          | `gh` signed in                              |
| `node herramientas/trial-summary.js`                              | Hand-written SQL every week to count signups, trials and first sales                     | `psql` + a read-only URL, or a JSON file    |
| `node venta/herramientas/screenshots.mts`                         | Retaking the 8 app screenshots of the sales site by hand (EN/ES)                         | `npm ci` in `app/` and `venta/`, Chrome     |
| `node app/native-app/scripts/store_screenshots.mts` (from `app/`) | The 30 App Store / Play screenshots (see `app/native-app/STORES.md`)                     | same                                        |
| `node venta/herramientas/measure-pages.mts`                       | Timing the sales site and weighing its images by hand, before/after                      | `node venta/build.js`, Chrome               |
| `node app/herramientas/measure-screens.mts`                       | Timing each screen of the app with a company of real size                                | The database of `supabase/tests/load/`      |
| `node herramientas/before-publishing.js`                          | Checking by hand what a test → prod publish carries and needs                            | `git`; `gh` signed in for the CI check      |
| `bash herramientas/build-apk.sh`                                  | Installing the Android SDK and running the eight steps of the signed Android app by hand | Java 21, Node 22, the signing key, Internet |
| `node herramientas/watch-service.js`                              | Opening the app and the website to see if they answer                                    | Internet; `vigilancia.yml` runs it          |
| `node herramientas/backup.js FOLDER`                              | Copying the live database and its photos by hand (Supabase's free plan keeps no backup)  | PostgreSQL 17 or newer; 4 variables         |
| `node herramientas/restore-backup.js FILE --try`                  | Trusting a backup nobody has opened                                                      | PostgreSQL 17 or newer; not root            |
| `node herramientas/check-packages.js`                             | Looking for npm packages with known vulnerabilities by hand                              | Internet; CI runs it (`SECURITY.md` §9)     |
| `bash supabase/tests/load/signup.sh`                              | Trying 100 sign-ups at once on a throwaway copy of the server                            | PostgreSQL 16; see its folder's README      |
| `node app/herramientas/verify-no-secrets.js --historial`          | Searching the whole git history for leaked keys by hand                                  | `git`, a full clone                         |
| `node herramientas/build-pages.js app\|venta`                     | Cloudflare Pages build shim (not a helper: Cloudflare runs it)                           | —                                           |

## `verify.js` — every local check before pushing to `test`

```bash
node herramientas/verify.js                 # Node tests (app + site), local build, 4 type checks, format, no-HTML   ~2 min
node herramientas/verify.js --humo          # + browser smoke group                                                  +5 min
PGURL=postgres://postgres:pass@localhost:5432 node herramientas/verify.js --sql   # + SQL suite (THROWAWAY PostgreSQL only)
node herramientas/verify.js --solo tipos,formato                                  # only those steps
```

Runs every step even after one fails, prints one summary and the last 25 lines of each failed step, keeps full logs in a temp
folder, exits 1 on any failure. It also fails if the run changed a file tracked by git. It does not replace CI (rule 2): CI still
runs the full browser group, SQL and the native app on every push.

Common errors: `app/node_modules is missing` → `npm ci --prefix app --workspaces=false` (same for `venta`). `formato` failed →
`cd app && npm run format`, then look at the diff. `build` failed only here → check that `ROUTERO_SUPABASE_*` is not exported
in your shell (the script removes it for the build, but other tools may need it unset too).

`verify-fast.sh` runs the same steps in three lanes, about 80 s on 4 cores, with the same summaries; it ends in `CHECK OK` or
`CHECK FAILED` and exits 1 on any failure. Don't run the `node-app` and `node-venta` steps at once in one folder yourself: both
build `venta/`.

## `look.mts` — pictures of the app's screens

```bash
node app/herramientas/look.mts --go '#/pos,#/ventas' --size ipad,phone --role vendedor --lang es --out /tmp/shots
```

Eight screens take about 5 s. Signs in to the simulated Supabase of the tests with the demo data (few products, no trucks). It
prints where each screen ended up (a role without permission is sent elsewhere) and warns if the page overflows sideways. All the
options are at the top of the file.

## `hunt.mts` — faults a person would trip over

```bash
node app/herramientas/hunt.mts                                              # app and site, 390 px, owner
node app/herramientas/hunt.mts app --size small,ipad --role vendedor,chofer --lang es
node venta/build.js && node app/herramientas/hunt.mts site --size phone,small
```

In: nothing but the options. Out: one line per fault and a last line with the count; `0 faults` and exit 0 is good. It finds the screens by following the
app's links and asks Chrome what is on top of each control. It opens no dialogs and submits no forms. About 25 s. CI runs it for the four roles at 360 px.

## `ci-status.js` — how CI went

```bash
node herramientas/ci-status.js            # the tip of origin/test
node herramientas/ci-status.js 2581f9f    # one commit
```

One line when all is green (exit 0); the failed checks with the reason from their log (exit 1); what is still running (exit 2). It asks once and only reads.

## `trial-summary.js` — weekly trial summary (read only)

Accounts, new accounts this week, accounts without a company, companies, trials (and the ones ending in the next 7 days), denied
trials, companies with at least one sale, paying and expired, then one block per company (created, by whom, plan, state, trial
end, people, customers, products, sales, last sale). Operator accounts and their companies are flagged and left out of the totals.

The query is `herramientas/trial-summary.sql`: one `SELECT`, one row, one `jsonb` column `resumen`. Two ways to run it:

1. **From a Claude session (the usual way: the sandbox cannot reach Supabase's Postgres port).** Run the file's contents with the
   Supabase MCP `execute_sql` on the project, save the answer (`[{"resumen": {…}}]`) to a file outside the repo and format it:
   `node herramientas/trial-summary.js --entrada /tmp/resumen.json`. Projects: `routero-pruebas` = `fixeyuiplrixbinauwlg`,
   `routero-produccion` = `nmecjumlqrandgsraisx` (production: read only, and only when Matias asks for the numbers).
2. **With psql** (a computer that can reach the database):
   `ROUTERO_RESUMEN_PGURL='postgres://…' node herramientas/trial-summary.js` (add `--produccion` for the production project;
   without it the script refuses). It runs inside `begin transaction read only` with `default_transaction_read_only=on`. The URL
   is a secret: keep it in your shell or a local env file, never in the repo.

`--json` prints the raw object instead of the report. Errors: `ROUTERO_RESUMEN_PGURL is not set` (give a URL or `--entrada`),
`points at routero-produccion` (add `--produccion` only if that is what was asked), `psql failed` (psql's own message follows),
`missing field` / `should be a whole number` / `unexpected [...]` (the query and the script disagree: someone changed one of them;
fix both together, and `app/tests/test_trial_summary_pg.js` in the SQL suite will tell you if they match).

Company names and owner emails are customer data: show them to Matias, never paste them into an outside tool or commit them.

## `venta/herramientas/screenshots.mts` — sales-site screenshots

```bash
node venta/herramientas/screenshots.mts                 # rewrites venta/public/img/app-*.webp and the width/height in venta/content/demos/*.json
node venta/herramientas/screenshots.mts --salida /tmp/x # only writes the images to /tmp/x (to look before replacing)
```

About 20 s. Builds the app in a temp copy, signs in to the simulated Supabase of the tests as an invented owner, creates "Sample
Distributing", loads the sample data with a fixed seed and takes POS / deliveries / payments (desktop) and driver mode (phone) in
English and Spanish. Same day, same bytes; the dates on screen are "tomorrow", so a run on another day differs only there.

It stops with a message when: the POS total is not the one written in `venta/content/demos/pos.json` (update the text or the
ticket, don't silence the check); an English screen shows Spanish words (an untranslated string in the app: report it); a screen
names a real company; the page throws; or something tries to reach the network. Run `node venta/tests/e2e_sales_site.mts`
afterwards to check the site with the new images.

## What stays manual on purpose

Choosing what the screenshots show and writing site copy, reading the trial summary and deciding who to call, investigating a
failing or flaky test (rule 1: re-running is not a fix), anything touching Supabase Auth, RLS, Stripe or Cloudflare settings, and
pushing to `prod`.

## `before-publishing.js` — before a test → prod publish (read only)

Fetches `origin/prod` and `origin/test` (`--sin-fetch` to skip) and prints the commits that would go out, whether it is a
fast-forward, the GitHub checks on the tip of `test` (with `gh api`), and the hand steps this publish needs (new migrations for
`routero-produccion`, Edge Functions, legal texts, `config.json` switches, build/headers, native app). Exit 1 if it is not a
fast-forward or CI is not green or cannot be read. It never pushes. Steps around it: `docs/DEPLOYMENT.md` §7.

## `build-apk.sh` — the signed Android app, to install by hand

Takes a commit already on `prod`, the new version and build number, the previous APK, the folder with the signing key and where to leave the
result (an example is at the top of the file). It works in a temporary clone and refuses to deliver an APK that a phone would not accept as
an update of the previous one. The key and its password are never in this repository, and the password is not printed. If it stops with
"429 Too Many Requests", Maven's download server is limiting this computer: wait a minute or two and run it again; what was downloaded is kept.

## `backup.js`, `restore-backup.js` and the daily run — the live database, copied and put back

`backup.js` only reads, prints counts and never rows, and writes one encrypted file. `restore-backup.js FILE --try` proves it on a
PostgreSQL that it starts and deletes itself; `--into-project` puts it into a new, empty Supabase project and refuses any other. The
variables are at the top of each file. How to set it up and restore: `docs/OPERATOR_MANUAL.md`, "Backups".

`backup-daily.js FOLDER COPIES` does both and deletes files older than 30 days. On Matias's PC `backup-windows.ps1` runs it every day; the
setup is `Set up Routero backup.cmd`, `backup-windows.ps1`, `backup-daily.js`, `backup.js`, `backup-lib.js` and `restore-backup.js`
in one folder, and it installs its own copy: after changing any of them, the setup must be opened again there.

Never save a backup in this repository or in its GitHub Actions: both are public. Test: `app/tests/test_backup_pg.js` (CI runs it on
Linux and on Windows).

Common errors: `schemas nobody has decided about` → a new schema appeared; decide in `backup-lib.js` if it is ours. `pg_dump failed`
with a version mismatch → the server is newer than the installed PostgreSQL. `Storage answered 401` or `403` → the secret key was
deleted in Supabase.
