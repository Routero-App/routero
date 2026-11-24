# Subscription administration

Migration `20261121000600_routero_suscripciones.sql` runs only in **routero-pruebas**, never the pilot. This change provides manual administration; it does not integrate Stripe, collect money, enable `pagosHabilitados`, or publish final prices.

## Operator access

An administrator must explicitly insert the operator's existing Auth UUID into `routero_private.operadores(usuario_id)`. No email, profile name, company ownership or browser flag grants this authority. Do not put a service key in the app. All operator RPCs check this private table on every call. Remove the row or set `activo=false` to revoke access.

Sign in, open My session → Routero admin (`#/operador`). The server rejects ordinary company owners. Company managers with `config:empresa` can use Configuration → My plan (`#/plan`) to read only their own plan. Operators administer companies without gaining access to their sales, customer lists or photos. The operator currently needs a normal Routero session with a selected company to open this app UI; the SQL authority is independent of company membership.

The panel searches 50 companies per page, edits subscription state/plan/trial expiry/next billing/notes with confirmation and reason, records manual payments, shows audit history and manages device slots. It edits or creates plans with prices in whole cents, currency, limits, module keys, grace days and contact text. No prices or purchase links appear inside native store apps. The company view offers contact text only.

## Commercial configuration

The initial `prueba`, `basico`, `pro` plans are editable data. Prices, user/device limits and trial expiry are deliberately unconfigured. All current modules are included and grace defaults to zero. Existing and newly created companies receive an open trial until the operator configures an end date or changes state. This preserves current test access rather than inventing commercial prices, limits or a trial duration. Set these values before a commercial launch. A blank limit means unlimited; it is visibly marked unconfigured. No payments happen at the next billing date: it is only the date used to determine expiry.

`prueba` expires at `fin_prueba`; `activa` expires at `proximo_cobro`. Expiry is computed on the server without waiting for a cron job. The configured plan grace period starts at that date. A manually `vencida` subscription without a billing date is immediately read-only. Suspended and cancelled subscriptions are immediately read-only. Changing a plan affects every company on it; lowering limits keeps existing members and slots but prevents additional ones. Re-enabling writes never silently changes dates or records a payment.

Subscription changes require the expected version and an operation UUID. Retries return the existing result without a second audit event. Manual payments require an ID and reject reusing it with different details. Recording a payment does not reactivate a subscription or extend its billing date; those are explicit audited changes. Operator notes and payment references must not contain payment card, bank or identity documents.

## Enforcement and offline operation

Server triggers guard company business tables and the private cost/integration/invitation tables, including security-definer writes. Membership activation is counted under a company advisory lock. Invitations can still be issued at capacity, but accepting/reactivating beyond the active-user limit is rejected. This avoids treating an invitation as an additional paid user.

Device slots count **Supabase Auth sign-ins**, using the trusted JWT `session_id`, not hardware fingerprints. The first successful write registers a slot; reads do not consume one. Missing `session_id` is rejected if a device limit is configured. Slot revocation prevents that sign-in from writing again; the user must sign in anew and capacity must be available. Repeated sign-ins on the same physical device can consume multiple slots. Operator usage and last activity describe registered successful writes, not a full analytics or physical-device inventory.

Plan modules hide unavailable UI modules. Explicit stock, delivery, payment and truck mutations are checked on the server; new photo uploads also require an allowed photo module and device slot. Stock entries that form part of a sale remain transactional even when the inventory UI is excluded. Existing records stay readable/exportable according to the existing profile. Configuring a newly enabled personalization module outside the plan is rejected. Commercial plan module coverage must be reviewed again when adding new server operations (especially new integrations/import paths).

The app refreshes access during normal sync and on focus, scopes the response to user/company and discards stale responses. The last access response is cached under the existing company-local namespace, so an offline reload retains known restrictions; account/company deletion clears it with the other company data. Local sales and core editing methods are blocked once read-only is known. Pending operations are preserved, including their original operation IDs, on `P0402`; downloads continue. A device that is offline before learning a restriction may still queue changes. The server refuses those writes until the restriction is resolved. The UI is advisory; bypassing it cannot bypass the server guards.

## Account deletion and retention

Subscription state does not disable the account page, export or deletion RPC. Membership deactivation and ownership handover needed for deletion remain possible. The worker bypasses the write guard for authenticated deletion jobs/administrative processing. All company subscription, device, payment and audit rows have `ON DELETE CASCADE` to the company, so the existing explicit company deletion order still works. Auth references cascade for operators/device slots and become null for payment/history actors. There is no non-payment deletion or new indefinite legal retention (the only indefinite record is the one-way trial fingerprint below, kept to prevent abuse). The separate retention policy and deployment requirements in `ELIMINAR_CUENTA.md` still apply.

## Validation

Node tests cover local read-only enforcement, offline preservation, account changes, stale responses, expiry and cent validation. SQL tests cover operator authorization, tenant isolation, private tables, version checks, idempotent payments/audit, expiry/grace, user and Auth-session limits, module activation and cancellation preserving data. Chrome tests simulate Supabase and cover owner/operator UI, suspension, export/deletion access and phone layout, in source and built output. No real account changes, charges, migrations or deletions are part of these tests.


## One free trial per account (migration `20261123000300_routero_prueba_unica.sql`)

A company created through `routero_crear_empresa` gets the 14-day trial only if (1) neither the creating account nor its normalized email has ever had one (`routero_private.pruebas_usadas`, keyed by a salted SHA-256 of `auth.uid()` and of the lower-cased email, with Gmail dots and `+tag` removed; kept even after the company or the account is deleted) and (2) fewer than 2 trials were granted to the same network in the last 180 days (salted SHA-256 of the client IP, cleared after 180 days). Otherwise the company is created `vencida` (read-only, `P0402`) with `prueba_negada = 'cuenta' | 'ip'`, and "My plan" explains why. The IP comes from PostgREST's `request.headers`: `cf-connecting-ip` alone when present (Cloudflare sets it), otherwise `x-real-ip`, then the first `x-forwarded-for` value (assumes a trusted proxy overwrites them); private/loopback addresses, malformed values and a missing `sal_ip` secret disable the IP check (never block). The operator can grant or extend a trial with `routero_operador_cambiar` as before (this clears `prueba_negada`). Salts live in `routero_private.secretos` (generated inside the database by the migration; nothing secret is in the repository). Do not rotate `sal_usuarios` (it would forgive used trials); deleting or rotating `sal_ip` turns the IP check off or resets it. Companies inserted by administrative SQL without a session keep the previous behaviour.
