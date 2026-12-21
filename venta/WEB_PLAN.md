# Routero: a website for first-time visitors

## Goal and scope

Turn routerodispatch.com into a mobile-first commercial website for distributors in the United States. Main action: **Free trial**, which opens account creation at app.routerodispatch.com. Secondary action: see screens and request a demo. The app and its business data are not part of this change.

Matías authorized adapting the example and building it. He also chose to receive forms as email drafts addressed to routero.support@gmail.com: the visitor reviews them and sends them from their own email app. Nothing is sent automatically.

## Pages and navigation

| Page        | English path                                                     | Purpose                                                                       |
| ----------- | ---------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Home        | /                                                                | Product, audience, 7-day trial and button before the secondary content        |
| Product     | /product/                                                        | Features grouped into sales, delivery and management                          |
| Get started | /get-started/                                                    | Devices, first connection, sample data, setup, printing and team              |
| Solutions   | /solutions/                                                      | Food and beverage, supplies and small equipment; each record has its own page |
| Pricing     | /pricing/                                                        | Existing plans and limits, as a proposal; does not turn on charging           |
| Resources   | /resources/                                                      | Published guides and announcements                                            |
| FAQ         | /faq/                                                            | Answers editable per record                                                   |
| Demo        | /demo/                                                           | Real screenshots with made-up data and a demo request                         |
| Contact     | /contact/                                                        | General contact and private support request                                   |
| Legal       | /legal/terms/, /legal/privacy/, /legal/refunds/, /legal/cookies/ | Existing documents and their draft status                                     |

Every page has an /es/ equivalent. The header shows Product, Get started, Pricing and Resources. Solutions, Demo, Contact, FAQ and the legal documents are reached from the footer; the demo is also on the home page. The free-trial action is in the header, on the home page and in the closing sections.

## Collections and fields

One JSON file per record in venta/content/<collection>/<slug>.json. That file is edited or added without changing HTML, CSS or the templates.

| Collection    | Specific fields                                                     | Reuse                                        |
| ------------- | ------------------------------------------------------------------- | -------------------------------------------- |
| features      | group: sales/delivery/management                                    | Home and Product                             |
| questions     | title = question; summary = answer                                  | FAQ                                          |
| demos         | image per language, alt per language, width, height                 | Demo gallery                                 |
| guides        | steps with title/body per language                                  | Resources and individual page                |
| solutions     | steps with title/body per language                                  | Solutions and individual page                |
| announcements | publishAt, expiresAt                                                | Resources, only when there is verified news  |
| planes        | Existing catalog generated from the schema (`supabase/migrations/`) | Pricing and comparison; never edited by hand |

Every record has slug, status (draft/published/archived), order, title and summary in en/es, and seo.en/es with title and description. publishAt and expiresAt are optional, in UTC ISO (for example 2026-12-01T14:00:00Z). Drafts, future, expired and archived records do not appear on the pages or in the sitemap. The build fails on incomplete translations, invalid slugs, invalid dates or images without alt text.

No testimonials, customers, statistics or news are made up. The included announcement is a draft example, not public.

## Editing, roles and permissions

| Working role       | Activity                                                    | Access                                                   |
| ------------------ | ----------------------------------------------------------- | -------------------------------------------------------- |
| Visitor            | Read and prepare a request by email                         | Public website only; no editorial access or company data |
| Content editor     | Add or change a JSON file and commit it to `test` (no PR)   | Repository access granted by the owner                   |
| Reviewer/publisher | Review texts, translations and tests; move `test` to `prod` | Owner or an authorized person on GitHub                  |
| Technical admin    | Templates, configuration, integrations and permissions      | Repository and Cloudflare administration                 |

The editing that is implemented lives in GitHub/JSON files, not in a CMS panel with new users. These are responsibilities of the editorial flow: they are not a per-folder permission split. A person with write access to the repository can change code; the owner must review the PRs. No access is granted and no security rule is changed automatically. A CMS panel with restricted permissions would require choosing and connecting an identity/CMS provider.

The **app's** owner, dispatch, seller and driver roles stay independent from the website's editorial roles.

## Forms, privacy and evidence

- Contact: email and message required; name/company optional.
- Demo: email and what they want to see required; name/company optional.
- Private support: email and message required; name/company optional.
- No phone, address, card, password, attachments or customer lists.
- Each form has two separate, unticked checkboxes: having read the terms, and permission to use the email/message to reply, with their links.
- The draft includes the purpose, language, version/status of the documents and the page it came from.
- The site does not store requests, does not build a leads database and does not publish them. The visitor chooses to send them; after that they exist in their email and in the recipient mailbox.
- There is no fake success message and no promise of delivery. An email app/client must be set up; the address is offered as an alternative.
- There is no marketing consent. The documents are still marked as drafts; these confirmations do not activate a contract or a payment.
- The received email keeps the date, sender and declared values. This is not an immutable record or server-side proof of consent: the visitor can edit the draft. The app keeps its own evidence mechanism for accounts; this change does not replace it.
- Retention policy and mailbox access: the operator must manage them, outside the public generator. A request must never be copied into the content collections.

## External integrations

| Integration                    | Status                                                                                            |
| ------------------------------ | ------------------------------------------------------------------------------------------------- |
| Routero app / signup           | Link to APP_URL; no duplicated users or data                                                      |
| Email                          | mailto to SOPORTE; chosen by Matías; requires an email app                                        |
| GitHub                         | Source, review and publishing through the `test` and `prod` branches (no PR)                      |
| Cloudflare Pages               | Existing hosting; two projects, app and commercial website kept separate                          |
| Hosted payment                 | Off; Stripe Checkout keeps the existing integration, turned off, described in `venta/PAYMENTS.md` |
| External CMS / CRM / analytics | Not added and not needed for this version                                                         |

Card data is never requested or stored here. Enabling payments in the future requires a configured hosted provider and the approved flow in PAYMENTS.md; no checkout is simulated.

## SEO per page and record

Each page includes title, description, canonical, hreflang en/es/x-default and Open Graph/Twitter metadata. Guides and solutions use the record's SEO fields. Collections without an individual page contribute to the content of their index; their SEO fields are ready for a future individual page. Images have alt text in both languages; screenshots have a visible description. No videos are added without captions or a transcript.

The sitemap has only publishable pages. Draft legal documents keep noindex. Editorial JSON, drafts and private forms are not copied to the public folder.

## Mobile test plan

- 360, 390 and 768 px: navigation, reading, first CTA, scrollable tables and zero horizontal overflow.
- Home at 390 × 844: the free trial fits completely in the first screen.
- en/es walkthrough of every page: links, equivalent language, titles, canonical and hreflang.
- Keyboard: skip to content, visible focus, going through forms and the independent checkboxes.
- Native validation: invalid email, empty message, skipped checkbox and a valid case. The test sends no real email.
- Axe WCAG A/AA, contrast, zoom and reduced motion. Fields of at least 16 px to avoid forced zoom on iPhone.
- Screenshots and alt texts; no videos embedded without a text alternative.
- No scripts, third-party requests, cookies or form persistence.
- Cache regression: CSS names by content hash.
- Review in an external browser as well as the built-in one; check both cold and reloading an existing tab.
- Final manual test of opening the email client on iOS, Android and desktop: the user must confirm the draft contains the data and send it themselves.

## Build order

1. Content model, validation and publishing rules.
2. Navigation, home page and the getting-started walkthrough.
3. Product, solutions and guides generated from records.
4. Demo, contact and support through email drafts.
5. SEO, privacy, accessibility, cache and tests.
6. Push to `test`, preview, fixes and publishing on the existing domain.

## Separation review

- Public content: reviewed and published editorial collections.
- Private data: the app's companies/accounts and request emails, outside the static site.
- Payments: external hosted provider, currently disabled.
- Reusable records: features, guides, solutions, questions, screenshots and announcements.
- No church, donation, prayer or pastoral-team design is part of Routero.
