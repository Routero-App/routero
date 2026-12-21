# Deleting the account and the company

Implemented in `js/17-account.js`, `js/17-local-wipe.js`, the `eliminar-cuenta` Edge function and the "Account and company deletion" section of `supabase/migrations/20261125000500_routero_esquema.sql` (originally migration `20261121000400_routero_eliminar_cuenta`). No functions were deployed and no remote deletions were run as part of this delivery.

## Use

Settings → My account; any profile also gets in from its session button → My account, even without Settings. Without a company, the access is in the session form. Public page: https://app.routerodispatch.com/legal/eliminar-cuenta.html (for the deletion field in Google Play; it is published with the site). It does not require accepting terms to exercise the right.

Exact, independent confirmations: ELIMINAR MI CUENTA / ELIMINAR EMPRESA (the Spanish UI phrases; the English UI has its own). The first one affects all of the user's companies; the single-member ones are deleted too. In shared companies there must remain active managers of team and profiles. If the creator leaves, ownership goes to another active member who already has both permissions; if there is none, it is blocked and the person is told to assign them first in Team. The second one requires being the current creator/owner and having equipo:gestionar; being called "owner" is not enough.

The account deletes Auth, memberships, open invitations to its email (matched by the session's confirmed email, without a code; it requires "Confirm email" on in Supabase Auth) and the structured identifiers of its activity. The shared business keeps its sales/routes with null author references. Its shared photos still belong to the business: the worker creates a copy owned by the service, deletes the original and puts it back at the same path through the Storage API. The manifest and the temporary copy allow a retry if a step fails. The Storage table is not modified through SQL. Free text/documents that another business contributed may need a separate rights review; we don't promise to delete every mention of a person in third parties' data.

Stripe (privacy policy §8; since migration `20261130000100_routero_borrado_stripe`): before deleting photos or data, the worker immediately cancels the Stripe subscription of each company being deleted and asks Stripe to delete its customer, unless another company that still exists uses that same customer. If Stripe no longer has it (404) it counts as done; any other error, or a missing STRIPE_SECRET_KEY when there is Stripe data, stops the job and the daily sweep retries. It makes no refunds: the Refund policy applies on request. Leaving a shared company doesn't touch its billing.

Deleting the company deletes its business tables and photos, profiles, memberships, invitations, queue and Routero integrations; it keeps the other members' Auth accounts. Routero no longer has a Google Sheets/Drive integration (removed on Nov 25 2026), so there are no external files of that kind to delete.

## States and security

A request authenticated by getUser on the server, the actor's JWT captured, and a typed confirmation. The identity doesn't arrive as a trusted parameter. The RPC checks permissions and ownership again. Locks on company/memberships/profiles protect the last manager. The affected accesses are frozen after the job is persisted; an account being deleted can't create/reopen memberships.

pendiente → procesando → datos_borrados → completo. A 202 only means **request accepted**. A ten-minute lease, progress per photo, idempotency, and a start by event (trigger) plus a daily sweep to recover from failures/interruptions. A Storage error prevents deleting the data; an Auth error prevents marking it complete. A future migration with another FK dependency will make the whole SQL step fail and roll back instead of silently skipping the table.

The take/progress/data/complete RPCs are exclusive to service_role; the jobs and evidence tables are not reachable by the client. The logs only show the opaque job id; no bodies, JWTs, credentials or photo names. Watch unfinished requests, errors and the daily sweep in operation.

## Deployment (routero-pruebas only; never the pilot)

1. Let the integration apply the schema (the single file in `supabase/migrations/`) to **routero-pruebas** when it reaches `prod`.
2. If card payments are on, the function needs the STRIPE_SECRET_KEY secret (the same one crear-checkout uses); without it, a company with Stripe is not deleted. SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are the server variables. Never copy them into JavaScript, versioned files or this log. The worker's token is NOT a secret of the function (since migration `20261217000100_routero_borrado_token_vault`, Dec 17 2026): it lives only in Vault and the function asks the database with `routero_borrado_worker_valido` (service_role only). Before, there were two copies that had to match by hand and on routero-pruebas they didn't (every deletion stayed `pendiente` with a 403).
3. Deploy with `supabase functions deploy eliminar-cuenta --project-ref <project-ref> --no-verify-jwt`. The gateway doesn't verify the JWT because the worker uses a different secret; the handler verifies getUser for every user request and requires the secret to process.
4. Store two secrets in Vault and enable pg_net (and pg_cron, only for the daily sweep) on **pruebas**:
   - `routero_borrado_worker`: a strong random value, independent of JWTs and service keys (the only copy of the worker's token).
   - `routero_borrado_url`: `https://<project-ref>.supabase.co/functions/v1/eliminar-cuenta`.

   There is no per-minute cron (rule 10 of AGENTS.md: no polling). Migration `20261205000400_routero_borrado_por_evento` removes `routero-borrados` and creates a trigger on `routero_private.borrados`: inserting a `pendiente` row calls the worker with `net.http_post` (asynchronous, it goes out when the transaction commits). It is the only way to start: the `eliminar-cuenta` function answers 202 and doesn't process inline. No UPDATE fires it (the run that holds the lease finishes the job itself), so the worker never calls itself. If either secret is missing, the trigger fails with the neutral message "servicio no disponible" (service unavailable; the details stay in the server log) and the request is not created (no work is accepted that nobody would process).

   **Exception to rule 10, approved by Matías on Dec 4 2026 (Notion #39):** a single daily sweep, `cron.schedule('routero-borrados-diario','17 4 * * *', 'select routero_private.borrado_barrido()')`, which the migration schedules on its own if pg_cron exists. Without it, a deletion whose run died (function failure, missing STRIPE_SECRET_KEY, a Storage or Auth error) would keep its ten-minute lease with no other event coming and would get stuck. The sweep sends one request per job without a current lease (at most 50 per sweep; each request takes the oldest) (and at least one a day, because `routero_borrado_tomar` also purges expired evidence and payments). Consequence: a failure is retried at most once a day, not every minute; watch it in operation.

5. **Before enabling requests**, agree on the policy with the legal owner/adviser. Set the routero_private.politica_borrado row from administrative SQL: unico=true, evidencia_dias = the approved period (0 if it must not be kept), fundamento = the approved public explanation. There is no default value and no made-up legal period. Without this row, requests are refused without freezing or deleting data. Don't use the tests' two-day period. Period chosen by Matías (Nov 30 2026): **2 years (730 days)**, the one the privacy policy §7 promises since version 2026-11-30. It is not loaded in any database; run it only with his approval and after steps 1 to 4, because this row switches deletion on:

   ```sql
   insert into routero_private.politica_borrado(unico, evidencia_dias, fundamento)
   values (true, 730, 'Guardamos qué versión de los términos y de la política de privacidad aceptó y cuándo, durante 2 años después de terminada la cuenta, como prueba ante disputas sobre lo aceptado; luego se borra (política de privacidad, sección 7).')
   on conflict (unico) do update set evidencia_dias = excluded.evidencia_dias, fundamento = excluded.fundamento;
   ```

6. Check every step on a disposable project: Auth deleted, photos deleted/kept by destination, Storage/Auth failures and recovery by the daily sweep. Don't create test accounts on the pilot's Supabase or use real accounts for this check.
7. Complete the legal documents, the privacy channel and the backup cycle before publishing as a final product. See `docs/audit/PENDING_LEGAL.md` and `app/native-app/STORES.md`.

Pushing the change to `prod` is not enough to switch the process on: it needs the function deployed, the Vault secrets and the approved policy.

## What is kept and for how long

- Commercial history of shared companies: it stays for that business, without the deleted account's identity in structured author references/attributes. Its periods and legal bases must be agreed in the processing contracts; deleting the company does remove that data from the active service.
- Acceptance evidence: only if the approved policy requires a period greater than zero. It is moved to routero_private.evidencia_retenida: a pseudonymous identifier, company/context, decisions, document versions/hashes, method and the dates that already existed, without adding email/IP/identity documents. It expires after the approved days from the request. The periodic run deletes it; it is not used to provide the service or shown to users. Public contract documents without personal information stay versioned.
- Subscription payment records (privacy policy §7, since migration `20261130000200_routero_borrado_pagos_retenidos`; Matías, Nov 30 2026): when a company is deleted, each payment in `routero_private.suscripcion_pagos` is copied to `routero_private.pagos_retenidos` (amount, currency, date, invoice reference and the company's opaque id; no names, emails or who paid) expiring 6 years after the request. The worker's periodic run deletes the expired ones. No client can read the table.
- Free-trial abuse prevention (`routero_private.pruebas_usadas`, "Free trial control" section of the schema file; originally migration 20261123000300): it is NOT deleted when a company or account is deleted, on purpose (if it were, "delete and create again" would renew the trial). It only stores SHA-256 fingerprints with a secret salt (no readable email, name, user id or IP, and no foreign key to Auth): the account's fingerprint and the normalized email's (the schema's "Security hardening" section, originally migration 20261123000800; Gmail without dots or +tag) are kept with no limit, so deleting the account and signing up again with the same email doesn't renew the trial; the IP one is voided after 180 days. It is declared in `app/legal/privacidad.md` sections 3, 7 and 8. If Matías decides otherwise, a new migration that empties the table is enough; the "one trial per account" rule could no longer be applied.
- Deletion job: minimal identifiers, scope and dates during the process; on completion the object manifest is emptied and the record is deleted after 30 days for operational recovery/idempotency. That period is technical and declared, not a legal obligation.
- Password, tokens and Auth profile: a hard delete through Auth Admin, not a deactivation or soft delete. Supabase may keep a JWT until it expires; the frozen memberships and the block on new memberships prevent access to the business during that time.
- The provider's backups: period/rotation still pending a decision; we don't claim they disappear immediately. If a backup is restored, the deletions must be applied again before opening access. The commercial configuration stays blocked by the pending legal items.
- Current device: deletion of its company databases and private photo cache. When the account is deleted, every Routero copy on the shared device is cleared (with a warning), without touching the pilot's database. Other devices must clear their copies when the session is revoked; there is no guaranteed remote deletion of disconnected devices or of backups the customer downloaded.

## Tests

Node: simulated Edge core, the order Storage → data → Auth, recovery, authentication, the actor's token and clearing the tab (nothing stays on the device). SQL: owner/last manager, isolation, evidence with expiry, lease, data with dependencies and the company/account split. Chrome: index/dist, public page, confirmations/cancellation, the last manager's block, a salesperson with access to their account and IndexedDB clearing; Auth and Edge always simulated.

Technical sources: https://supabase.com/docs/guides/auth/managing-user-data · https://supabase.com/docs/reference/javascript/auth-admin-deleteuser · https://supabase.com/docs/reference/javascript/storage-from-copy · https://supabase.com/docs/reference/javascript/storage-from-move · https://supabase.com/docs/reference/javascript/storage-from-remove .
