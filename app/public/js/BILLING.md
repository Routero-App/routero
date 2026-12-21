# Membership comparison and checkout preview

Open My plan → Compare plans on the web (#/plan/billing). The server requires company-management permission, checked by routero_catalogo_planes. Sellers cannot read this catalog/current subscription through the RPC. Monthly prices, team capacity and supported modules come from the server. Optional assisted setup is separate from recurring fees.

The schema (section "Subscriptions, plans, billing, Stripe and offers" of `supabase/migrations/20261125000500_routero_esquema.sql`; originally migration 20261121000800) adds planes.visible_en_web (false by default) and asistencia_centavos. The Essential, Distribution and Business plans from the earlier plans migration (00700) become visible with optional USD 99 setup; trial, retired and custom negotiated plans stay hidden. Operators can edit visibility and optional setup through Manage plans. Older operator clients preserve new fields when omitting them. Version checks, private operator authorization and before/after audit remain enforced.

This is a preview, not a payment implementation. Billing/card fields and three separate consent controls are disabled, with invented placeholders. Plan/setup choices only change local preview state. Review opens an estimate; it never changes a subscription, calls a write RPC, registers consent, adds a sync operation, stores billing details or contacts a payment processor. No SDK, card token, bank integration or payment credential is introduced. Tax and the final payable total are not calculated. pagosHabilitados remains false; the catalog returns pagos_habilitados:false. No switch in this preview can activate charging.

Native builds retain existing My plan without a comparison link. Direct billing-route navigation renders My plan, without a catalog request or checkout UI. Pending Apple/Google payment review is preserved.

New UI strings are in en.js/es.js. Styles use existing Routero theme/accessibility tokens and bundled fonts. Keyboard radio selection retains focus, totals are announced, and the layout stacks on phones. Leaving the route/signing out releases its Auth listener and clears the view; late responses cannot fill another account/company. Focus refreshes prices. Errors clear the apparent quote and offer retry.

Validation: Node checks integer-cent estimates, recurring/one-time separation, dynamic prices, invalid catalogs and bilingual errors. PostgreSQL checks owner/seller/operator permissions, tenant isolation, private-plan visibility, legacy edits, audit, unchanged subscriptions and zero payments. Chrome uses simulated Supabase in source/dist and en/es, including mobile/keyboard, disabled inputs, zero queue writes, changed server prices, network errors/empty catalogs, native exclusion and seller denial. Screenshots contain invented data.

Before real payments, a separate delivery must implement provider-hosted/tokenized checkout, server-side price/tax verification, recurring authorization/legal evidence, verified idempotent webhooks, cancellation/refunds and store-policy handling. No live billing is enabled by this PR.

## Live checkout (Nov 25, 2026)

The same screen now becomes a real checkout when the operator turns online payments on (`routero_operador_pagos(true)`): Monthly/Yearly, three enabled consents, "Continue to secure payment" (Stripe Checkout) and "Manage billing" (Stripe portal). While payments are off it stays the preview described above. Setup and details: `venta/PAYMENTS.md`.
