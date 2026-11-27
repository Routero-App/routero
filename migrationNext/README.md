# Routero

Sales, point of sale, customer management, inventory, deliveries, collections, and reporting built with **Next.js App Router**, **TypeScript**, **Tailwind CSS v4**, and **Supabase**.

## Project Structure

- `src/app/`: Next.js App Router routes (`/`, `/login`, `/pos`, `/sales`, `/customers`, `/catalog`, `/inventory`, `/deliveries`, `/deliveries/driver`, `/payments`, `/reports`, `/executive-panel`, `/settings`, `/plan`, `/plan/billing`, `/admin`, `/legal/[doc]`).
- `src/components/`: Reusable shell, navigation, modals, charts, and settings subcomponents.
- `src/context/`: `AppProvider` managing authentication, company membership, offline IndexedDB outbox sync, i18n, and accessibility settings.
- `src/i18n/`: Bilingual English (`en`) and Spanish (`es`) runtime dictionaries.
- `src/lib/`: Pure TypeScript domain logic (`calculations.ts`, `format.ts`, `permissions.ts`, `brand.ts`, `customization.ts`, `customFields.ts`, `bases.ts`, `receipt.ts`, `csvImport.ts`, `accessibility.ts`) with unit tests in `src/lib/__tests__/`.
- `src/services/supabase/`: Supabase client, PostgreSQL RPC mappers, auth, entity sync, storage (`routero-fotos`), legal acceptance, billing, and account deletion services.
- `src/content/legal/`: Versioned legal documents and SHA-256 manifest.
- `supabase/`: Database migrations and Edge Functions preserved from the repository.
- `docs/`: Domain specification, security audits, and manuals.

## Environment Variables

Configure `.env` (see `.env.example`) with your Supabase credentials:

```
ROUTERO_SUPABASE_URL=
ROUTERO_SUPABASE_KEY=
```

No hardcoded or sample business data is stored in the codebase; uncaptured attributes display `"Información incompleta o N/A"`.

## Commands

```bash
npm run dev
npm run build
npm run lint
npm test
```
