# History of Routero's plan (what each batch did, and why)

Finished work, moved out of [`STATUS.md`](STATUS.md) on Jan 1 2027 without changing a word, so a session doesn't pay for it every time.
Don't read it whole: search it before proposing or asking something again, and read only the section you need. Each publish adds a row to
"Done". The source of the first twenty ideas is [`routero-prompts.md`](routero-prompts.md).

## First plan: sessions S1 to S4 (Dec 20 2026, all done)

| #   | Session                               | Prompts             | Why in this place                                                                                                              | Effort  |
| --- | ------------------------------------- | ------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ------- |
| S1  | Configuration and hard rules          | P2, P4, P5, P6      | It holds up everything else and makes each later session cheaper. Permissions: plan first, Matías approves (see below)         | 1 short |
| S2  | Break Routero (money, data, accounts) | P11 + rest of P9    | What can cost money or data goes before the cosmetic. Includes retiring "Delete everything" and the 2 flaky walkthroughs       | 2       |
| S3  | Launch: the boring part that's left   | P12 (+ base of P19) | The site already has 404, sitemap, robots, social card and 9 question pages; email, measurement and Search Console are missing | 1       |
| S4  | Interface polish                      | P13 (+ review P14)  | Cosmetic: after S2. Keyboard, a 360 px phone and reduced motion in everything it touches                                       | 1       |

Details of each session:

- **S1b done (plan).** It is waiting for Matías to approve and apply the access changes ("Waiting on Matías", item 0). While Luis
  and Leo stay Admin, S2 can start anyway: it doesn't depend on this.

- **S1.** (a) Inventory of what each session loads, with real sizes; list of the account's connectors and plugins so that Matías
  turns off the ones that don't serve Routero. (b) Shorten `AGENTS.md` without losing rules (the security ones stay). (c) A proposal
  for `.claude/settings.json` in the repo with `permissions.deny` for reading `.env*` and for `git push` to `prod`/force push,
  tested with a safe attempt. It is written and tested only after Matías's OK (it is a permissions change). (d) P4/P5: verdict
  already taken below; it is only reviewed whether `agent-skills` stays or goes. Nothing third-party comes in without checking the
  source, hooks and cost.
- **S2 done** (see "Done"). Cause of the intermittent `e2e_brand` step 7, fixed on 2026-12-23: a dialog leaves the page about 200 ms
  after it closes and then gave the focus back to where it was opened from, even if the person was already filling another field.
- **S3 done** (see "Done"); what only Matías does is in "Waiting on Matías" 9 and 10.
- **S4 done.** The 17 points of P13, reviewed with screenshots of the app at 360 and 1280 px and of the website:

  | #   | Point                         | Result                                                                                                        |
  | --- | ----------------------------- | ------------------------------------------------------------------------------------------------------------- |
  | 1   | Few alignment lines           | Fine in the screenshots. Found and fixed: the panel's "No prior period" label overflowed its card             |
  | 2   | Meta tags and social card     | Already there: title, description and `og:*` per page, a 1200 px image, no made-up numbers                    |
  | 3   | Smooth animations             | Already there: transform/opacity, reduced motion respected (`e2e_motion`)                                     |
  | 4   | Greys of the same hue         | Fine: cool greys from the brand blue. Known debt: `--texto-2` and `--texto-3` almost equal (DESIGN_SYSTEM §7) |
  | 5   | Buttons on one line           | Fine at 360 px: no button breaks                                                                              |
  | 6   | Soft gradients                | Fine: few and short                                                                                           |
  | 7   | Slashed zero in codes         | **Question for Matías** ("Waiting on Matías" 11): the bundled Plex Mono has no slashed zero                   |
  | 8   | Fade as a group               | Already there: the dialog fades as a whole                                                                    |
  | 9   | Highlight without moving text | Already there: a pill that glides (Dec 17)                                                                    |
  | 10  | Our design system             | Fixed: focus halo of the fields and the sidebar avatar with brand tokens (`--acento-en-barra`)                |
  | 11  | Focus ring                    | Already there: a global ring with `!important`, no rule hides it                                              |
  | 12  | Nothing scrolls sideways      | Fine: no horizontal scroll; a new "nothing overflows its card" check in `e2e_accessibility`                   |
  | 13  | No small, thin text           | Fine: the smallest is 11 px at weight ≥ 400                                                                   |
  | 14  | Urgency in words              | Already there: "Overdue", "Expired" and the errors say what to do; symbols per state (`e2e_accessibility`)    |
  | 15  | Full screens in svh           | Fixed: every `vh`/`dvh` became `svh`                                                                          |
  | 16  | Tinted shadows on color       | Fixed: sidebar shadows tinted (`--sombra-barra`); black ones only on a light background                       |
  | 17  | Hanging quotes                | Doesn't apply: there are no quotes or testimonials, and none are made up                                      |

  P14 (what was already done before) stays green: `e2e_brand`, `e2e_accessibility` and `e2e_pos`. Suggestion not done: in Inventory
  at 360 px the "Shortages to buy" tab is cut off at the edge of the tab bar (it scrolls, but you can't see there is more).

## Second batch (Dec 21 2026, nine ideas in 6 groups)

Written in English from Dec 21 on (Matías: "todo en english"). Order chosen: costs first (the only thing that could cost money),
then domain and email (a decision, no code), interface, video and BLA. One session: almost everything was already done or does
not apply; only the sign-in screen and the CSS rules changed code.

| #   | Idea                     | Verdict                           | Reason in one line                                                                                                      |
| --- | ------------------------ | --------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| B1  | Nobody inflates the bill | 9 of 10 traps don't apply; 1 does | Routero uses no AI, paid maps, voice, autocomplete or web search, and resizes no photos on the server. Details below    |
| B2  | Domain and email split   | App already split; email later    | The app lives on `app.` since Dec 17. There is no marketing email yet: `news.` is created with the first campaign       |
| B3  | Motion and interface     | Done what was missing             | Of 23 micro-interactions, 3 already existed and the rest have nowhere to live; 5 CSS rules applied; sign-in has no tabs |
| B4  | Showreel                 | Only in the video                 | Ideas passed to the launch-video thread. The site ships no JS on purpose and a brand animation would slow mobile        |
| B5  | BLA                      | Dropped                           | The repo is public: the source is already readable on GitHub, so obfuscating the build hides nothing. Details below     |
| B6  | Comment rules            | Done                              | Rule 11 in `AGENTS.md`                                                                                                  |

**B1, costs.** The services Routero really uses and what can happen:

| Service           | Plan today                                 | Surprise bill?                           | What protects it                                                                                                  |
| ----------------- | ------------------------------------------ | ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Supabase (both)   | Free (checked by API, Dec 21)              | No: Free never bills overage             | Past a limit it restricts instead; the app shows "Retry / Sign out" and the queue backs off (`04-entity-sync.js`) |
| Gmail SMTP (Auth) | `routero.support@gmail.com` (Dec 19 notes) | No: Gmail stops sending at its daily cap | Turnstile on the 4 paths that send email (sign in, sign up, forgot, resend); Supabase Auth cap of 100 emails/hour |
| Cloudflare Pages  | Free                                       | No: static sites, no Workers             | —                                                                                                                 |
| Stripe            | Off                                        | Only fees on real charges                | Checkout sessions only from Edge Functions with a session                                                         |
| Codemagic         | Free                                       | No                                       | Builds only by hand (`codemagic.yaml`, `events: []`)                                                              |
| GitHub Actions    | Public repo                                | No                                       | —                                                                                                                 |

The 10 traps: AI model, long answers, web searches and voice: there is no AI. Maps: only links to `google.com/maps` (free, no
key). Address autocomplete: none. Images from other sites: private bucket, no public URLs, `fotoUrl` removed Dec 20, and the CSP
only allows our own photos. Photos resized in a loop: they are shrunk on the phone (300 px, 60 KB max, also enforced by the
bucket); there is no server process. Our key used from outside: the Supabase key is publishable by design; what protects the data
is RLS + a session on every RPC (Dec 9 audit). **The one that does apply: "the home screen reads everything on every refresh".**
The app is online-only (decision of Dec 3), so each reload repeats the compact first sync: ~2.2 MB uncompressed for a company with
3,000 sales (`COMPACT_SYNC.md`), less on the wire with gzip. Free (5 GB egress a month) covers the first companies; Pro (250 GB
included, US$0.09/GB after) about a hundred. Not changed now: keeping data on the phone would reverse your decision; look again
when monthly egress passes half the plan. Photos are uploaded with a one-year cache header, but it is not verified that the
browser keeps them on the authenticated download.

**Real risk that is not a bill:** a Free project is **paused after 7 days of low activity**, and production still has very little
use. Moving `routero-produccion` to Pro (US$25/month) avoids it; your call ("Waiting on Matías" 12).

**B2, domain and email.** The app split is done: `routerodispatch.com` is the site, `app.routerodispatch.com` the app (Dec 17),
and the bare root without a session redirects. Nothing to move, no cookies to break (the session lives in `sessionStorage` on
`app.`). Email: production's Auth mail goes out through Gmail SMTP as `routero.support@gmail.com` (project notes, Dec 19), so no
mail is sent from `routerodispatch.com` today and there is no domain reputation to split yet. It reaches the inbox (Dec 20).
**Recommendation:** don't build `mail.` + `news.` now. Two things, in this order: (1) DMARC on the root now (cheap, stops anyone
spoofing `routerodispatch.com`); (2) before sign-ups grow, move Auth mail off a personal Gmail account (consumer Gmail caps daily
sending and can flag an app sending through it) to a sending provider on **`mail.routerodispatch.com` directly**, so there is
never a second move; marketing, when it starts, goes on `news.routerodispatch.com` with its own DKIM. Step (2) means choosing a
provider and maybe paying, so it is yours ("Waiting on Matías" 13).

**B3, micro-interactions (one by one).** Adopted or already there: indicator that slides position and width (pill, Dec 17),
button that shrinks on press (`.btn:active`, already there; no spring bounce, which adds no information), numbers with
`tabular-nums` (already on amounts and tables). Not done, because they have nowhere to live or get in the way: counting numbers
(delays reading the Panel figure), cards that grow from their place (only the help popover, already done), magnetic buttons and
cursor spotlight (decoration in a work tool; the site has no JS), icons that rotate when they morph and blurring the outgoing icon
(no icon swaps), buttons that reveal their label (hiding the label hurts whoever doesn't know the icon), direction by forward/back
(no screen-to-screen transition), rows that move when sorting (lists of thousands of rows: cost without benefit), drag with the
others moving aside, undo that puts the item back, floating bar and stacking for multi-select (no drag, undo or multi-select),
interruptible animations (CSS transitions already retarget on their own), animated theme change (a setting touched once),
connected progress (no steps with real progress outside the wizard), skeleton to content and hold to confirm (rejected Dec 17, no
new fact), live response while typing (already: the password meter and search fields filter as you type), elastic overscroll (the
OS does it), swipe to act (no gesture in any list; if one comes, with a visible button as the alternative), animated empty state
(empty states already say what to do), particle burst (no moment deserves it today; candidate: a new company's first sale, if you
want it).

CSS rules: now permanent in `DESIGN_SYSTEM.md` §5. Applied today: inner radius written as a calculation, alpha borders
(`--borde` and `--borde-suave`, same colors as before on white and in dark), masked edges on scrolling `.pestanas` (fixes the
"Shortages to buy" tab cut off at 360 px that S4 noted), `multiply` on product photos, and depth in dark mode by surfaces (it
already was). `svh` stays instead of `dvh` (Dec 20 decision: `dvh` makes content jump). OKLCH and "in oklch" are for new work:
each company's brand tokens are derived from hex in `05-brand.js`.

Sign-in screen: no tabs (Sign in offers "New to Routero? Create an account" at the foot; Create offers "I already have an
account"), the real Routero logo next to the name, and on a phone the card sits at the bottom, where the thumb reaches. Privacy
and terms were already at the foot. Not changed: there was no cheesy welcome text; a one-button "Continue" email form does not
apply because there is one method only (email and password) and Supabase can't say whether an email exists without telling
anyone; for the same reason a "last used" badge has nothing to remember. The background stays the brand gradient: there is no
own artwork yet, and invented art would not be "real art". Social sign-in: your call ("Waiting on Matías" 14).

**B5, BLA** (`bla-agents` 3.10.17, MIT, one maintainer, created Oct 25 2026, 65 versions in two months). Dropped without
installing it: it protects published artifacts against reverse engineering, but Routero's code is a public repo, so there is
nothing to hide in the build. Its fake keys would also trip our own no-secrets CI rule and GitHub push protection, and its
`setup` registers an MCP server and skills in every agent it finds.

## Third batch (Dec 23 2026, thirteen ideas)

Source: Matías's document of Dec 23 ("Tercer lote", Spanish, in the project, not in the repo). **On Dec 23 he said to do them all, one
after another: all five sessions are done; what is left waits for him.** The code rename to English was checked first: finished, on `test` and `prod`.

| Session | Ideas        | What                                                                                                | Why in this place                                | Effort | State                         |
| ------- | ------------ | --------------------------------------------------------------------------------------------------- | ------------------------------------------------ | ------ | ----------------------------- |
| T1      | 6, 11        | Security: the gaps of the 27 checks, own break-in attempt, threat map, each rule tied to its proof  | What can leak data goes first                    | ~1 h   | Done, Dec 23                  |
| T2      | 2            | Load test of today's app (100 sign-ups at once, before and after) and alerts                        | What can take the service down                   | ~2 h   | Done, Dec 23                  |
| T3      | 12, 13, 5, 4 | Forms that say what is missing; sales page with presence, in CSS only                               | They touch forms and the same page               | ~2 h   | Done, Dec 23                  |
| T4      | 1, 7, 9      | Content: pillars, hooks, scripts, draft calendar, Instagram profile proposals, Matías's voice skill | Publishes nothing; the voice needs his own texts | ~1.5 h | Done, Dec 23 (drafts)         |
| T5      | 3, 10        | Apple's current rules against `STORES.md`; audit of old rules                                       | Each one waits for a decision                    | ~1 h   | Done, Dec 23; audit on his PC |

| #   | Idea                        | Decision                             | Reason in one line                                                                                                                                                                          |
| --- | --------------------------- | ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Claude on Instagram         | Done (T4), without the account       | The value is the content system; a third party's connector with access to the account isn't needed for drafts                                                                               |
| 2   | Load test                   | Done (T2)                            | Sign-up measured for the first time, daily use measured again without the 20 s poll, and an outage alert                                                                                    |
| 3   | 20 Apple rejections         | Done (T5), for when the app goes out | Account deletion, visible contact, no AI and no filler text: checked on Dec 23. The table is in `STORES.md` §11: two false claims of the listing fixed, three points open                   |
| 4   | Landing, WhatsApp, CRM      | Dropped, except the page             | Routero sells by direct sign-up; WhatsApp is already a link and the first contacts fit in the outreach sheet                                                                                |
| 5   | Middle plan                 | Done, nothing added                  | The middle plan already stands out, the comparison is complete and the server sets the price. A fake anchor or a decoy plan: no                                                             |
| 6   | 27 security checks          | Done (T1)                            | Most came from the Dec 9 audit; what was missing is below                                                                                                                                   |
| 7   | Instagram profile           | Proposed (T4)                        | Proposals for Matías to choose; no results or testimonials, because there are none yet                                                                                                      |
| 8   | BlogSEO                     | Dropped                              | US$97 a month with 0 paying customers, and Search Console has no data until the end of January (P19)                                                                                        |
| 9   | Three skills                | Voice proposed (T4)                  | Marketing ones: already used on Dec 19. Remotion: the video exists already; its license is free up to 3 employees                                                                           |
| 10  | Clean old rules             | Steps given (T5)                     | The audit runs in Matías's Claude Code; nothing changes without his approval                                                                                                                |
| 11  | Five security documents     | Done (T1), without new ones          | Threat map and proof table inside `SECURITY.md` §7 and §8                                                                                                                                   |
| 12  | Disabled buttons            | Done (T3)                            | Four fixed: plan checkout (`19-billing.js`), save payment (`27-payments.js`), charge with an empty ticket (`21-pos.js`), add product (`11-common.js`). The others are paging or in progress |
| 13  | Premium component libraries | Install none; effects done           | The site ships no JavaScript (`script-src 'none'`) and those libraries need it. What is worth it is recreated in CSS                                                                        |

**T3, measured.** Home page on a simulated slow phone (390 px, 1.6 Mbps, 150 ms, processor 4 times slower, median of 7 loads),
before and after: main text painted at 0.67 s and 0.72 s; first load 169 and 199 KB; layout shift 0 and 0; frames while scrolling 17.6
and 17.5 ms (95th percentile). The extra 30 KB are the receipt's two font files, which phones didn't load because the receipt was
hidden there. Left out: text that fades in, counters, tilting cards, moving backgrounds and a marquee (they hide text, or decorate
without telling anything). Checked by hand in Chromium only; browsers without scroll-driven animations show the finished drawing.

**T4 and T5, proposed and not applied:** the Instagram profile, the January drafts and the voice skill are outside the repository and wait
for Matías to choose; nothing was published. In T5 only documents changed (`STORES.md`, `STORE_LISTING.md`).

**T1, the 27 checks.** Pass with proof (`SECURITY.md` §7 and §8): sign-in, keys out of the browser, isolation, HTTPS and HSTS, hashed
passwords (Supabase Auth), server validation, injected scripts, closed admin, own domain only, CSP, uploads, price from the server,
signed webhooks, `.env` not served, history scanned (0 real keys, so nothing to rotate), dependencies (0 known vulnerabilities).
Don't apply: cookies and forged requests (the session travels in a header, not in a cookie). Not verified:
that recovery links expire and how many sign-in attempts Supabase Auth allows (they are dashboard settings; Supabase's defaults limit
both, but nobody has recorded ours). Failed and fixed: three statements in the
documents that the code contradicted (the documents were wrong), and `routero-pruebas` without the Dec 21 hardening migration.
**Open, with its risk:**

- Unusual sign-ins are recorded by Supabase but nobody is told. Looked at again on Dec 27: nothing free can tell us (`SECURITY.md` §6).
- Supabase's leaked-password check is off (needs Pro, decided "not yet"): a customer can reuse a stolen password.
- `routero-pruebas`: the three payment Edge Functions run the code of `7f5f757` since Dec 27 (each one answers; no test payment was
  made). `eliminar-cuenta` is still the one from before the Dec 21 hardening, on purpose: the new one only accepts the address in the
  `ROUTERO_APP_URL` secret, which there is `http://localhost:3000`, so deleting an account from the hosted test app would stop working.
  Before redeploying it, set that secret to the test app's address (it also decides where Stripe sends people back).
- ~~A vulnerable package would be noticed only by looking~~: CI checks them since Dec 27 (`SECURITY.md` §9).

**T2, load and alerts.** Numbers and method: `supabase/tests/load/RESULTS.md` "Phase 3". 100 sign-ups in the same second: 100 of 100
inside with a normal email, 50 of 100 when each email takes 1.5 s, and 20 of 120 refused by the limit of 100 emails an hour. Everything
that belongs to Routero (company, plan, first sync) answered in under 0.1 s with 0 errors. Daily use: comfortable at the equivalent of
1,000 people, where in November it saturated at 500 (this machine; the hosted Free instance is slower).
**Still weak:** sign-up depends on Gmail (speed and daily cap); nobody is told about failed sign-ins, and about errors inside a screen only if the person writes from the notice (Dec 27); the hosted
instance wasn't measured again. **Proposed, not applied:** item 16.

## Fourth batch (Dec 23 2026, four ideas)

Source: Matías's document of Dec 23 ("Cuarto lote", Spanish, in the project, not in the repo). Done in one go: speed (ideas 1 and 3),
then interface (2 and 4). The code rename to English was checked first: finished, on `test` and `prod`.

| #   | Idea                 | Decision                | Reason in one line                                                                                                        |
| --- | -------------------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| 1   | Lighter images       | Done, sales site        | The site sent the same large WebP to every screen; the app's photos are already small and kept in memory                  |
| 2   | External consistency | Done, three small fixes | The point of sale had three clashes; dates, phones, number pad order, Escape and button order were already the usual ones |
| 3   | Five speed fixes     | The five were there     | Measured below; a page that jumped was fixed, and one experiment was reverted because it didn't improve                   |
| 4   | Animation library    | Install none            | What exists is CSS and the browser's own animations; the site ships no JavaScript                                         |

**Idea 3, measured.** The real app in Chrome against a local PostgreSQL with invented companies (`supabase/tests/load`), processor 4
times slower and 120 ms added per request; old and new code run one after the other on the same machine (median of 3 runs on the small
company, 2 on the medium one). Repeat it with `app/herramientas/measure-screens.mts`.

| Wait                           | Small (200 customers, 2,000 sales) | Medium (1,000 customers, 20,000 sales) | What was done                                                                                 |
| ------------------------------ | ---------------------------------- | -------------------------------------- | --------------------------------------------------------------------------------------------- |
| Sign in until the first screen | 2.98 → 2.33 s                      | 23.7 → 12.9 s                          | First read in pages of 2,000 rows (the server's own maximum) and no re-indexing on every page |
| Payments                       | 0.20 → 0.16 s                      | 2.49 → 0.62 s                          | Balances of every customer in one pass (`receivables()`), not one search per customer         |
| Home                           | 0.11 → 0.11 s                      | 0.57 → 0.28 s                          | Same                                                                                          |
| Other screens; saving a sale   | under 0.2 s; 0.01 s                | under 0.25 s; 0.02 s                   | Nothing: no problem to fix                                                                    |

- **Repeated queries (N+1):** none against the server; the one found was inside the app (above) and is fixed.
- **Indexes:** none missing. Daily requests take 1 to 12 ms on the medium company, the dashboard 84 ms and the driver's sync 59 ms.
- **Cache:** none added. The app already keeps the company in memory and changes arrive by event.
- **Lazy images:** on the sales site (idea 1). The app asks for 10 to 15 small photos when the point of sale opens, once.
- **Instant response:** it already existed: a sale is drawn at once and sent through the queue. Not extended to anything.

**Idea 1, measured** (`venta/herramientas/measure-pages.mts`; simulated slow phone, 390 px at 3x, 1.6 Mbps, 150 ms, median of 5):

| Page          | Images on first load | Images, whole page | Main content painted | Layout shift |
| ------------- | -------------------- | ------------------ | -------------------- | ------------ |
| Home, phone   | 119 → 29 KB          | 248 → 142 KB       | 0.77 → 0.74 s        | 0.008, equal |
| Demo, phone   | 248 → 115 KB         | 248 → 115 KB       | 2.00 → 0.94 s        | 0, equal     |
| Home, desktop | 119 → 47 KB          | 248 → 115 KB       | 0.12 → 0.08 s        | equal        |

AVIF with the WebP behind for old browsers; no new dependency (`sharp` comes with Next.js). Old and new screenshots were compared side by side.

**Idea 2, fixed:** (a) the number pad key that said "Clear" deleted only the last digit: it is now the usual backspace; (b) the payment
summary opened with a full arrow, which elsewhere means "move": it is now a chevron that turns; (c) Enter confirms when adding a product, as
it already did when editing one. Left as it is on purpose: Enter does nothing in "Record payment", because it is money.

**Idea 4, compared** (minified and compressed): GSAP 3.15.1, 27.7 KB, free also for commercial use but under its own license, not open source;
Motion 15.0.3, 31.0 KB or 3.3 KB in its mini version, MIT; Anime.js 5.1.0, 14.5 KB, MIT. If a real need appears one day: Motion mini.

**Not applied, for when it hurts** ((a) and most of (b) done on Dec 27, section "Large companies open faster"): (a) the driver's sync reads a whole year of routes each time (59 ms today); (b) a company with 20,000
sales still waits about 13 s on a slow phone the first time it opens: going lower means loading old sales later, a change of
architecture; (c) Payments drew every debtor without pages (done on Dec 26: pages of 40). Not tested: a real phone, Safari, and the hosted server.

## Leo's reports of Dec 22 and 23 (Dec 26 2026)

- **The driver couldn't tell which cases go to each stop.** The list existed but was off by default in Customize. Now every stop shows it
  always, and so does the printed route sheet; the option is gone.
- **Customer credit removed everywhere** (it was decided on Dec 21 that Routero doesn't keep it): the card and the list in Payments, the
  customer's page, the point of sale and the receipts.
- **Payment receipts said the wrong balance.** With two payments, the first one showed "Current balance: $0.00": it was worked out from
  today's balance. Now it is the balance of that moment, plus "Left to pay" per ticket (`paymentBalances()` in `01-store.js`).
- **A voided ticket lists the payments that were voided with it**, on the receipt and on the sale's page.

## Night of Dec 26 2026

Matías asked to work on what was left while he slept. Published to `prod` the same day.

- **Opening the app costs the server a third** (migration `20261226000200`, `RESULTS.md` phase 6): with 60 people opening it in the same 30
  seconds all of them get in (before, 44 to 46); with 100, twice as many as before, but the Free plan's processor is still full.
- **The app says when live updates are refused:** "No live updates" in the sync button and what to do in its panel. A channel the server
  closes is opened again by itself.
- **Browser test that cuts the network in the middle of a sale** (`e2e_network_cut.mts`): one sale, never two, never zero.
- **Without the deliveries module (Essential) the zone and the delivery card no longer show** in customers, sales, the point of sale and
  Home. What was saved is kept.
- **The app's screens no longer write HTML as text** (rule 9): 26 files, from 2,415 marks to 22. What is left is the receipt document the
  printers need. A one-off script converted them and about 3,000 screens and dialogs (local mode in two languages; owner, dispatch,
  seller and driver signed in) were compared with the old ones: they are the same, except for one old mistake that got fixed by itself
  (Settings → Customize → Vocabulary read "in singular></div><div class=" to a screen reader).
- **Payments shows the customers who owe in pages of 40** (`e2e_empty_states.mts`), so a company with hundreds of debtors opens it at once.
- `20261226000200` is on `routero-pruebas` too since Dec 27. Old and new app work with either version of the function.

## Mobile app (Dec 26 2026)

Matías asked to start on it and approved, on two cards, the sign-in fix with the three Capacitor add-ons and keeping people signed in.
The guide, the checklist and the calendar are in `app/native-app/STORES.md`; the walkthrough is `e2e_native.mts`.

- **Sign-in inside the app:** the anti-robot check doesn't accept the app's own address on iPhone, so the app shows our page
  `/native/captcha` in a frame. **That page must be on `prod` before the first build against production.**
- **Share a receipt as a picture, and short vibrations** (Apple rejects apps that are only a website).
- **The phone apps keep people signed in** until they sign out. The website still forgets the session with the tab.
- **Published to `prod` as `1843a79`** on Matías's card ("Yes, publish once checks pass"); no migrations. He had tried the first APK two
  minutes before: the check didn't load because its page wasn't live. The app and the website now say so and offer a retry
  (`prod` = `09a4fdf`, APK 1.0.1, his card "Yes, once checks pass").
- **Tried on his Android phone** (Dec 26, "it looks like it's working now"); he didn't say which features. **Not tried:** compiling the
  iPhone app, which needs a Mac.
- **The stores are on hold** (Matías, Dec 26: the app without opening Google Play or Apple accounts). Android is a signed APK installed by
  hand; on iPhone, the web app added to the Home Screen. The signing key is outside this repository, and every update needs the same one.
  Google limits apps from unverified developers from January 2027, country by country.
- **If the stores come back, only Matías:** Google Play (US$25), Apple Developer (US$99/year), Codemagic, 12 testers with Android phones.

## Load test with 1,000 people (Dec 24 and 25 2026)

Matías asked what breaks with 1,000 customers at once and approved fixing the two causes in our own code, and then the read. Numbers and
method: `supabase/tests/load/RESULTS.md`, phases 4 and 5.

- **One live-update message per sale**, not 7 to 19 (migration `20261225000100`, `test_one_signal.sql`).
- **A sale refused by a busy server is resent by itself** when the wait between retries ends (`04-entity-sync.js`, `test_retries.js`).
- **The read of changes costs a third less** (migration `20261226000100`, `test_cheap_read.sql`), so the reads of a whole team no longer delay
  the sales on a small server. Still slower than before only at 4 times the normal pace on a full processor (1.7 s against 0.6 s for the
  slowest 5 %).
- **Still open, from the same report:** 100 people opening the app in the same half minute, the cost of checking many passwords at once, and
  the Free plan's 200 live devices. The three are the size of the plan.

## Fifth batch (Dec 27 2026, nine ideas)

**Published to `prod` as `15419a5`** (Dec 27) on Matías's card ("Publish if checks pass"), with migrations `20261227000100` and
`20261227000200` on `routero-produccion`. Edge Functions not deployed (billing is off). `routero-pruebas` has both
migrations since Dec 27: its tables, functions, rules and triggers were compared with the repository's and match, except comments inside
a few functions and `rls_auto_enable()`, which exists only there.

One night, one session; only what earlier batches had not done. A reviewer who had not written the code read the whole change before
publishing: 9 findings, the two that could lose a person's work fixed with a test each.

| #   | Idea                          | Verdict            | Reason in one line                                                                                                    |
| --- | ----------------------------- | ------------------ | --------------------------------------------------------------------------------------------------------------------- |
| 1   | Motion-design skill           | Adapted            | Matías already has a video skill: it gets the safe area and the script-first order instead of a second one next to it |
| 2   | Five taste rules              | Applied            | In the same skill, and the first video reviewed against them                                                          |
| 3   | Open Higgsfield               | Discarded          | It generates film with AI models on a GPU; our videos show real screens. Details below                                |
| 4   | Ten speed rules               | Applied            | Four were missing somewhere; table below                                                                              |
| 5   | Micro-animations              | Two adopted        | Only the ones that show a real state                                                                                  |
| 6   | Scan of the production build  | Done, clean        | No secrets, no source maps, nothing internal                                                                          |
| 7   | BLA                           | Measured, not used | The first screen would take 6.3 s instead of 2.7 s and the source is public anyway                                    |
| 8   | First button gives the result | Applied            | "Make my first receipt" opens the app with made-up products, no account                                               |
| 9   | Cancelling without tricks     | Applied            | One button that opens Stripe's cancel page; the rule is in `venta/PAYMENTS.md`                                        |

**Speed rules (4).**

| Rule                               | Where it was missing                                            | Where it is solved now                                      |
| ---------------------------------- | --------------------------------------------------------------- | ----------------------------------------------------------- |
| Accept what people type and format | Amounts with a decimal comma                                    | `U.toCents`, `U.toNumber` (`02-util.js`)                    |
| Recognition over memory            | Already there: search, last customer, favourites                | —                                                           |
| Real work while waiting            | The first read after signing in                                 | `followFirstRead` (`15-login.js`): counts what arrived      |
| Validation in the field            | Customers, catalog, inventory, point of sale, settings, sign-in | `LP.comun.marcarError` and its focus rules (`11-common.js`) |
| Progressive disclosure             | Already there                                                   | —                                                           |
| Skeletons                          | My plan, billing                                                | `LP.ui.esqueletoFilas` (`10-app.js`)                        |
| Optimistic where safe              | Already there: the store answers first and the queue sends      | —                                                           |
| Instant answer to a press          | Buttons on a touch screen                                       | `:active` in `app.css`                                      |
| A good default                     | Reviewed: none sells anything                                   | —                                                           |
| An honest estimate                 | The server gives no total for the first read                    | The count is shown, never an invented percentage            |

**Micro-animations (5).** Adopted: a field's error slides in (state: this field needs a change) and a button sinks when pressed (state:
received). Discarded: confetti on a sale (the receipt already is the result), numbers that count up in the app (they delay reading an
amount), page transitions (they delay the next tap), a drawn check mark (the notice already says it).

**Scan (6).** The published build of the app (31 files) and the website (80 files), made with `ROUTERO_PUBLICO`, looked at with `grep` and
`app/herramientas/verify-published-site.js`; nothing was uploaded anywhere. Secret keys, tokens, source maps, TODOs, references to the test
project: 0. The only key is Supabase's publishable one, which is public by design. `localhost` appears in the content policy (the phone
apps' own address) and in Supabase's library, which also has its own `console.log` for its debug mode, off. `npm audit`: 0 in both.
The test switches (`LP_SIN_*`, `LP_SEMILLA_EJEMPLO`) can still be read in the published code: only the person's own console can set them
and the server trusts none of them, so they stay.

**BLA (7).** `bla-agents` 3.14.0, MIT, on a copy, without network and without install scripts:

| App code                              | Now    | With BLA ("balanced") |
| ------------------------------------- | ------ | --------------------- |
| Weight                                | 1.3 MB | 7.2 MB                |
| Compressed (brotli)                   | 301 KB | 869 KB                |
| Sign-in screen, slow phone on slow 4G | 2.7 s  | 6.3 s                 |

The two stronger levels did not finish in 80 seconds. A third of the original code comes out word for word and every text stays readable.
The analysis cost it announces is its own estimate, not a measurement. And the source is on GitHub: there is nothing to hide in the build.
It would only make sense with a private repository, and even then the slower start costs more than what it protects.

**Open Higgsfield (3).** `mojomast/open-higgsfield-skills` (MIT; 38 skills that drive ComfyUI). It makes film scenes from a sentence; a
product video needs exact screens, texts and figures, which those models do not draw reliably. Its own page says that most workflows were
never run on a GPU by the project, that the model licences are mostly unverified (LTX-2 is not open source, FLUX.2 Klein 9B is believed
non-commercial) and asks for 16 to 40 GB of video memory. The one piece that would serve us (cutting with ffmpeg) we already have. If a video
ever needs a filmed scene, check first the licence of the exact model.

**Without an account (8).** `app/public/js/15-guest.js`. Sign-up now asks for the email first and the password after the mailbox is proved.
Before, someone could write another person's email with a password of their own and wait for the owner to confirm it: migration
`20261227000100` closes that, proved on the real Supabase Auth server with and without it.

- **Known limits:** the work lives in the tab. A phone that closes the tab in the background loses it, and the message says so. Keeping
  it on the device would change what the privacy texts promise.
- **APK 1.0.1 keeps the old sign-up form:** the password typed there stops working once the email is confirmed. Don't sign up from it; the
  next APK (approved Dec 27) brings the new form. If the web publish is ever undone, drop the trigger too.

**Cancelling (9).** Migration `20261227000200` and `portal-facturacion`. Billing is still off. When it is turned on, deploy that function
before the web code. Stripe's settings to check are listed in `venta/PAYMENTS.md`.

**Matías's answers (Dec 27, don't re-ask):** the real sign-up on `prod` works; the first video and the video skill are approved; no offer when
a customer cancels; California's cancellation rules for everyone; he works alone for now, so Remotion's free licence covers him (check it
again if the company grows past 3 people); yes to a new Android version with the new sign-up. The lawyer's review before the first charge
is still pending.

## Nightly visual check (Dec 27 2026)

The visual group passes again: 133 screens and dialogs at four sizes, and the receipts.

- **Fixed in the app, targets under 44 px:** the "?" help buttons (38 to 42 px of real tap area), the customer names in Home's lists (20),
  the phone's header buttons and menu button (42), the button that hides the menu (38), the Settings menu (42) and the "Active" box of a
  pack (26: a rule that lines up the labels had shrunk it since Dec 10). The screens keep their layout.
- **Fixed in the check, steps older than the app:** the printer step opens its own section; the receipt preview loads the dictionaries;
  the inventory step sells the pack it received; and "still there after a reload" became "nothing left on
  the device", which is what the app does since Dec 3. The 44 px rule and the rest of the assertions are the same.
- **"Record payment" no longer mixes sample and real tickets.** It offered both, split the full balance between them and then refused to
  save. Now it offers one kind (`payableTogether` in `01-store.js`): from a ticket, its kind; otherwise the real ones, and the sample ones
  only when no real one is owed. Payments already recorded are not touched. It happened only without an account and with a catalog like the
  tests' one: in a signed-in company the sample tickets belong to sample customers.

## Large companies open faster (Dec 27 2026)

On `prod` since Dec 27 (`c545395`). Notion task 34. Two migrations, `20261227160000` and `20261227160100`, on `routero-pruebas` and
`routero-produccion` since Dec 27. On
`routero-pruebas` both functions are identical to the repository's, and the stock the new read gives for the test company with the most
movements equals the sum of its movements.

Same method as the fourth batch (real app in Chrome, local PostgreSQL, processor 4 times slower, 120 ms per request), old and new code on
the same machine. The company has 20,000 sales, except the small one (2,000):

| Sign in until the first screen | Before | Now   | Download, compressed |
| ------------------------------ | ------ | ----- | -------------------- |
| Owner                          | 15.1 s | 7.6 s | 6.9 → 3.8 MB         |
| Seller                         | 5.2 s  | 1.6 s | 3.3 → 0.16 MB        |
| Driver                         | 2.5 s  | 2.5 s | 0.7 MB, the same     |
| Owner, small company           | 2.2 s  | 1.8 s | 0.66 → 0.37 MB       |

- **Stock movements wait until someone lists them** (Inventory → Movements, or the backup). The stock itself always arrives complete, as
  one total per presentation. The list shows its newest rows in 0.3 s and fills up while you look (`COMPACT_SYNC.md`).
- **Payments are found by an index, not one by one**: it alone was about 2.5 s of the owner's wait.
- **A driver's update starts from what changed**, not from a year of routes: 40 → 5 ms (20,000 sales) and 61 → 3 ms (100,000 sales) each time
  a colleague saves something. 648 reads compared old against new, 73,181 rows, all identical.
- **Bug fixed on the way:** when a person's account was deleted, their old stock movements came back as new and an open app counted them twice.
- **What is left of the owner's 7.6 s** is the last 90 days of sales with their lines (18 of 20 pages), which Home and Reports use. Going
  lower means those screens would wait or show less, so it is a product decision, not a fix.
- **Not tested:** a real phone, Safari, the hosted server.

## Sixth batch (Dec 27 2026, two ideas)

| #   | Idea                                      | Verdict           | Reason in one line                                                                      |
| --- | ----------------------------------------- | ----------------- | --------------------------------------------------------------------------------------- |
| 1   | Identity audit of the site and the videos | Applied on `test` | Protected traits in `DESIGN_SYSTEM.md` §3; the generic parts of the home page replaced  |
| 2   | Handwritten video of two voices           | First version     | "I'll remember", 27.6 s: outside the repository, like the other videos (`sixth-batch/`) |

What changed on the home page, in the order a visitor meets it: the fake browser window around the app screen is gone; the $69 offer moved
from the second block to after the product is explained; the strip of four icons is gone; "Your first working day" (which described setup)
became the story of ticket #1042; a handwritten note sits beside the real list of who owes; the four feature cards became four questions
people ask; "Why I built Routero" is new, with the story Matias confirmed on Dec 26. Headings of Product, Pricing and Solutions rewritten.

A second reader found ten points on the first version and all are fixed on the home page: receipt lines that the app does not print, a water
price that contradicted the sale screen, a store with two tickets, "Everything" promised next to offline mode, small screenshots on phones.
Later the same day: the sample products in the screenshots got their own drawings (`venta/herramientas/product-pictures.mts`), each
solution opens with an example ticket (`slip` in its record), and the whole Spanish site says "tú". Matias chose to
answer customers by name, so Get started, Demo and Contact speak in his first person. Nothing of this batch is on `prod`.

Matias also said yes (Dec 27) to printing the customer's delivery signature: on a delivered ticket whose sale was not signed, it fills the
receipt's blank signature space on screen, printed and shared (`receipt.js`, block 14). Signatures are now saved trimmed to the strokes,
because the empty canvas around them made the printed lines thinner than one thermal dot; one saved before Dec 27 still prints small.

Kept on purpose: the two palettes, no JavaScript, no component library, the road, the receipt. Not automated: nothing new was turned on.

## Seventh batch (Dec 29 2026, six ideas in a chain)

Order: identity, video rules, concepts, and animation only after Matias chooses. Identity rules: [`BRAND.md`](BRAND.md). On Dec 29 he
chose, by card: one palette, the cleaned-up logo, the word on wheels and the half-paid wheel. Palette and logo are on `test`, not on `prod`.

| #   | Idea                           | Verdict           | Reason in one line                                                                                           |
| --- | ------------------------------ | ----------------- | ------------------------------------------------------------------------------------------------------------ |
| 1   | Identity as a system           | Done on `test`    | Website, icons, sign-in, start-up screen and store graphics share one palette and one logo                   |
| 2   | Angles and music               | Proposed in skill | The handwritten style and its videos already existed (sixth batch); framing, music and license rules did not |
| 3   | Engine chosen by kind of piece | Measured          | Same 3 s scene in five engines; table below                                                                  |
| 4   | Limits of vertical video       | Proposed in skill | The skill still had the wrong safe area: the fifth batch's correction was never saved                        |
| 5   | Animated logo                  | Done              | The two o's of the name are wheels. The files are outside the repository                                     |
| 6   | Visual metaphor                | Done              | The half-paid wheel. The files are outside the repository                                                    |

Engines, one scene of 3 s (90 frames, 1080x1920, 4 cores), rendered again after changing one name and one time in a shared file:
Remotion 9 s, canvas in a browser 3 s, Three.js 8 s, Python 11 s, Blender about 32 s per frame (some 48 minutes, estimated from two frames).

**Good to know:** the installed app and its icon change only with the next APK, and phones that saved Routero to the home screen may keep the
old icon until it is added again. Checked: 41 pages at 1280 and 390 px, no text under the contrast minimum and nothing wider than the screen.

**On `prod`** since Jan 1 2027 (`71e1b6e`).

## Eighth batch (Dec 31 2026, eleven ideas)

Source: "Routero octavo lote.md" (Matias). On `test`, not on `prod`. He chose the signature moment on a card: the truck door.

| #   | Idea                          | Verdict                  | Reason in one line                                                                                          |
| --- | ----------------------------- | ------------------------ | ----------------------------------------------------------------------------------------------------------- |
| 1   | First screen and first moment | Done on `test`           | The start-up is a truck's roll-up door; it opens the moment there is something to use                       |
| 2   | Ten web effects               | Discarded, all ten       | The site has no JavaScript and most need a mouse; the receipt and the road already do that job              |
| 3   | Five speed fixes              | The five were there      | Measured below; a page that jumped was fixed, and one experiment was reverted because it didn't improve     |
| 4   | Fast Anything (Rust)          | Discarded with a profile | No hot function in our code: the wait is network, database and drawing                                      |
| 5   | Four team repositories        | Nothing installed        | They overlap `AGENTS.md`, this file and our own skills. One habit kept: questions with a recommended answer |
| 6   | Five skills                   | Nothing installed        | Frontend Design, HyperFrames and Agent Browser repeat what we have; Find Skills installs without asking     |
| 7   | Five marketing plugins        | Nothing installed        | Claude Ads when there are ads; Sellbird needs a mailbox and sends email; the others don't fit               |
| 8   | Skill from YouTube            | Proposed, waits for him  | One subject is missing: how a founder gets the first customers. One talk is enough, not a channel           |
| 9   | Google's AI answers           | Done on `test`           | Eight questions in three groups on `/faq/`, open, answered in the first sentence                            |
| 10  | Mobile app stack and costs    | Table below              | Almost everything exists; nothing to pay until the stores                                                   |
| 11  | Bigfoot in ten styles         | Not a task               | General knowledge                                                                                           |

**The truck door** (`js/00-splash.js`, `src/shell/Splash.tsx`; rules in `DESIGN_SYSTEM.md` §6). Sign-in uncovered, one phone
size, local copy of the publishing build, simulated Supabase:

| Phone                                 | Before | After              |
| ------------------------------------- | ------ | ------------------ |
| Fast: form ready at about 0.2 s       | 2.0 s  | 0.6 s              |
| Slow (4x slower CPU, 1.6 Mbps): 2.9 s | 3.3 s  | 3.3 s, form at 2.9 |

**Jan 1 2027:** on his phone the door went by unseen (Matias). In the installed app the form is ready in under 0.2 s, so the 0.4 s ran while Android
was still opening the app. Now it stays shut until 0.6 s after the first frame and rolls up in 0.9 s; taps go through it. The table above
is from before this change: sign-in is fully uncovered about 1.5 s after the first frame.

**Speed.** (a) Home page on a slow phone: the page moved while scrolling (layout shift 0.098) because the driver screenshot had no width
until it loaded; now 0.000. (b) Compression (Brotli on the site), files kept a year, static pages, changes shown before the server answers
and imports in batches of 500 were already there. (c) A company with 20,000 sales, slow computer: 9.6 s to the first screen, 20
pages of reading, no function of ours above 120 ms. (d) Asking for the next page early was tried and **reverted**: 9.0 and 9.2 s with it, 8.6 s without it, in runs one after the other.

**Mobile stack**, prices seen on Dec 31 2026:

| Gap                     | Option        | Cost                                                                   | Recommendation                                                                |
| ----------------------- | ------------- | ---------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| App in the stores       | Apple, Google | Apple US$99 a year (search result, page not opened), Google US$25 once | On hold, his decision of Dec 26                                               |
| Crash reports           | Sentry        | Free for 1 user and 5,000 errors a month; Team US$29 a month           | Not yet: the screen-error notice exists. It needs a change in the legal texts |
| Usage numbers           | PostHog       | Free to 1 million events a month                                       | Not yet: the site promises no analytics                                       |
| Payments inside the app | RevenueCat    | Free to US$2,500 a month, then 1 %                                     | Not needed: plans are bought on the website                                   |

**Google's AI answers:** Google's guide (updated Dec 2 2026) asks for no special file or markup, so none was added. Review once a month in
Search Console, first at the end of January 2027 (item 10 of "Waiting on Matías").

**Not checked:** a real phone, Safari, and compression of `app.routerodispatch.com` (this environment can't reach it).

**On `prod`** since Jan 1 2027 (`71e1b6e`). **Waiting on Matias:** yes or no to the first-customers skill.

## Ninth batch (Jan 1 2027, six ideas)

Source: "Routero noveno lote.md" (Matias). On `prod` since Jan 1 2027 (`71e1b6e`). Nothing was installed and no account was connected.

| #   | Idea                       | Verdict                    | Reason in one line                                                                                    |
| --- | -------------------------- | -------------------------- | ----------------------------------------------------------------------------------------------------- |
| 1   | BLA                        | Discarded, third time      | The repository is public: the same code can be read on GitHub without touching the build              |
| 2   | Obscura                    | Discarded after a trial    | Less memory, but it draws the app wrong: text from behind shows through a dialog                      |
| 3   | transitions.dev            | Scanner used, nothing kept | It found real inconsistencies, fixed below; its score is partly wrong about us                        |
| 4   | Big jobs for the promotion | Closed                     | Rules reviewed, no agent team is loaded, and this file is the one screen                              |
| 5   | Spec Kit                   | Discarded, one habit stays | It repeats the triage and `AGENTS.md`; the habit (questions before code) was kept in the eighth batch |
| 6   | Instagram skills           | Discarded                  | The 14 posts and the guide exist, and the pack named in the video doesn't publish                     |

**BLA.** Version 3.16.0 was downloaded and not run; the numbers of 3.14.0 stand (first screen 2.7 s → 6.3 s, fifth batch). Today's build was
searched instead: no secret keys, tokens, source maps, Stripe price ids or test project addresses. The plan prices in it are the public ones.

**Obscura.** 0.3.0, official release, run once in a temporary machine with Matias's yes (Jan 1 2027) and deleted. Same script, same local pages:

| What                                   | Chrome         | Obscura                                                            |
| -------------------------------------- | -------------- | ------------------------------------------------------------------ |
| Ready to work                          | 0.15 to 0.5 s  | 0.02 to 0.08 s                                                     |
| Home page: load, text and full picture | 0.44 to 0.70 s | 1.03 to 1.32 s                                                     |
| Pricing, the same                      | 0.21 to 0.24 s | 0.72 to 0.76 s                                                     |
| FAQ and Product, the same              | 0.16 to 0.21 s | 0.09 to 0.12 s                                                     |
| Memory                                 | about 390 MB   | about 65 MB                                                        |
| Text an agent would read (tokens)      | the same       | the same on 3 of 5 pages; FAQ 68 % longer, with the closed answers |
| Sales site                             | right          | a squashed screenshot and a missing strike-through                 |
| App, first screen                      | right          | Home's text drawn on top of the setup dialog, and another typeface |

It is good for reading text with little memory. Our work is looking at screens, and there it would report faults that don't exist.

**transitions.dev.** 66 transitions, 51 free; free for commercial use, except reselling the library. The scanner is MIT, works without network
or account and was run from a copy. It measures real things (durations, missing hover fades, exits), by reading the CSS as text.

| What it said (43 of 100 before, 52 after)            | True?  | What was done                                                                                   |
| ---------------------------------------------------- | ------ | ----------------------------------------------------------------------------------------------- |
| 26 durations written by hand                         | Yes    | Now `--dur-1` and `--dur-2`; 6 remain, for reasons below                                        |
| Hovers that jump: icon buttons, customers, products… | Partly | One shared rule in `app.css`. Wrong for `.btn` and the site's buttons, which already had a fade |
| A dialog leaves as slowly as it arrives              | Yes    | 180 ms in, 120 ms out                                                                           |
| The notice (toast) has no exit                       | No     | It has one; the scanner doesn't read the class the code adds                                    |
| The help bubble grows from its centre                | No     | The code places the origin on its "?"                                                           |
| The help bubble has no exit                          | Yes    | Left: it opens on hover, so it must be gone at once                                             |

Table rows don't fade on purpose (they would leave a trail). The 6 that remain are keyframes of their own length (sign-in, busy button) and the site's buttons, which have
no tokens. Don't chase 100: the rest of the points ask for its own recipes.

**Rules.** Read together: `AGENTS.md`, the project's instructions, its memory and our skills. Fixed: this file said to start with sessions that
were finished, and was 104 KB (about 26,000 tokens); memory named an old commit author and an old file name. Rule 10 stays: Matias confirmed on Jan 1 2027 that only his own
accounts use Routero. Ask again before the first real company comes in.
Nobody has looked at the rules stored on his own PC.

**Spec Kit** 1.5.1, tried on a throwaway copy: `specify init` adds 30 files (253 KB) in `.specify/` and `.claude/skills/`, and its five main steps are
about 18,000 tokens of instructions before the feature's own documents. Its full cycle was **not** run on a feature.

**Instagram.** `Jakeschincariol/instagram-agent-skill` (MIT, 13 skills, one author, last change Sep 13 2026) has the 26 hooks; it writes and "you
post". `sergebulaev/instagram-skills` does publish, but through Publora, a third party that would hold the account. Dariana publishes by hand.

**Not checked:** a real phone or a trackpad on an iPad. Hover effects don't show on a phone.

## Routero logo on the receipt (Dec 29 2026)

Matias asked for something subtle that says Routero on the receipt and chose, from four samples, the small one-color logo (5 mm) under the
footer text. On `test`: sales, quotes and payment receipts, in the preview, printed by any method and shared as a picture. Not on the
route sheet, the load list or the printer's test page. A company can't turn it off. **Not tried on a real printer.**

## Receipt printer review (Dec 27 2026)

Matias reported that his receipt printer (Star WSP-i350) worked in early November and no longer does. **Not confirmed fixed: nobody has
printed on it since.** The log says it printed on Nov 14, with app 1.2.0. The oldest code we keep (1.2.1, Nov 16) and today's send Star PassPRNT the same request: same address and
options; in the receipt only the wording changed. Two things around printing were broken and are fixed, live since Dec 27 (`e2e_system_printing.mts`):

- **After printing, the browser asked to sign in** and never said how it went. PassPRNT comes back in a new tab, and since Dec 3 the
  session lives only in the tab that printed. Now that page says "Printed ✓" or the printer's error, and that Routero is still open.
- **The 4″ roll was forgotten on reload** (since Dec 3 it was saved nowhere). It is now one of the person's printer preferences (`rollo`).

So no change of ours is known to stop the paper. Also ruled out: the width (the printer and Routero both use 576 dots) and an empty
picture (the receipt, drawn in Chrome from the exact PassPRNT address, has its text). An iPadOS update looks unlikely: Matias believes the
iPad is on 27.0.2, older than 27.2 (Oct 26), so it did not change after Nov 14. **To try:** Settings → Printer → Advanced options now has
a printer language (`lenguaje`: automatic, StarPRNT, ESC/POS), sent to PassPRNT as `settings`, live since Dec 29. It is a trial, not a known fix. The
WSP-i350 is not in the list of printers Star publishes for PassPRNT, and Woosim, its maker, has not answered the emails of Nov 23 and 27.

## Direct Bluetooth printing (Dec 27 2026)

Matias wants receipts to print from Routero itself. Done for the **Android app**, on `prod` since Dec 29: Settings → Printer → "Straight from Routero"
(`js/12-direct-printing.js`, `native-app/assets/android/ReceiptPrinterPlugin.java`; details in `app/native-app/STORES.md` §2). It uses the
commands Woosim and Star publish, so it doesn't wait for Woosim's answer. **Nobody has printed with it yet**; to try: ESC/POS (automatic)
first, then StarPRNT. Matias doesn't have the printer now, so the test has no date. Since 1.0.5 it also understands ordinary ESC/POS
printers (Epson's answers). On iPad it waits for the Apple Developer account, on hold; the iPad keeps Star PassPRNT.

## Backups (Dec 28 2026)

`routero-produccion` is on Supabase's Free plan, which keeps **no backups**; the operator manual said it did. Matias said yes to a
backup script and to fixing the manual. Done on `test`: `herramientas/backup.js` (one encrypted file with the database, the accounts and
the photos), `herramientas/restore-backup.js` (`--try` proves a file on a throwaway PostgreSQL, `--into-project` puts it into a new,
empty Supabase project), the daily run on Matias's Windows PC (`backup-daily.js`, `backup-windows.ps1`; he chose his PC over a private
GitHub repository on Dec 28) and the manual's "Backups" section.

- Found by trying the restore, not by reading: a dump doesn't say that a new Supabase project gives everyone rights on every new table
  (a plain restore would have left them open), nor that `routero_senal` is on Realtime (the app would have stopped updating live).
  The script handles both and compares permissions after each restore.
- **Not done:** no backup of the live database exists yet. He has to open the setup once ("Waiting on Matías", 19).
- Jan 1 2027: copies moved to disk D, and the first run on his PC against the live database worked: 50 tables, 6 files, 1,108 checks equal
  after restoring. PostgreSQL 18 there was missing `initdb` and `pg_ctl`, so 17 was installed beside it; incomplete versions are skipped.
- Not tested: a restore into a real new Supabase project, and the daily run by itself (first one: Jan 2, 1 PM).
  What could be checked there read-only was: the `postgres` role can read every table the dump takes, and Supabase lets it do the four
  special things a restore needs.

## Triage of the 20 (Dec 20 2026)

| #   | Prompt                   | Verdict        | Reason in one line                                                                                                    | Effort  |
| --- | ------------------------ | -------------- | --------------------------------------------------------------------------------------------------------------------- | ------- |
| P1  | 8 base documents         | Already done   | `19cc757` and `d362bb8` (Dec 19); decisions of Dec 18 in `PRD.md` §9                                                  | —       |
| P2  | That it cleans itself    | Applies now    | S1. The real cost is in the account's connectors, not in the repo                                                     | S1      |
| P3  | Agentdood                | Later          | It needs the DM's details; the URL is not guessed                                                                     | 30 min  |
| P4  | 3–4 of 30 tools          | Doesn't apply  | There are already `agent-skills` and the marketing ones; none fills a real gap. Only `agent-skills` is reviewed in S1 | —       |
| P5  | ECC                      | Doesn't apply  | 300 skills and hooks that run code; the useful part (secret check) we already did without third parties               | —       |
| P6  | Hard rules               | Applies now    | Secrets done today (CI). The rest in S1: Claude's permissions, and GitHub, which Matías does                          | S1      |
| P7  | Deterministic scripts    | Already done   | `86b5e35`: `verify.js`, trial summary, screenshots                                                                    | —       |
| P8  | Audit of the 14          | Already done   | Dec 9: 13/13 applicable ones pass; repeated against production before switching payments on                           | —       |
| P9  | Fix the findings         | Almost done    | Turnstile and La Popular solved; the file extension in Storage is left → S2                                           | S2      |
| P10 | Developer access         | Done (plan)    | S1b, Dec 20: Luis and Leo already have access. Private plan; Matías approves and makes the changes                    | —       |
| P11 | Break Routero            | Applies now    | S2. It touches money and data: what matters most with customers about to pay                                          | S2      |
| P12 | Ready to launch          | Applies now    | S3. Most of it is there; email, measurement and Search Console are missing                                            | S3      |
| P13 | 17 polish details        | Applies later  | S4. Cosmetic, after S2                                                                                                | S4      |
| P14 | Transitions              | Already done   | Dec 17: 3 adopted, 7 discarded with a reason (memory `ui-motion`)                                                     | —       |
| P15 | "Slingshot" password     | Already done   | It was done and Matías asked to change it: today it is the 4-bar meter (`c08ab70`)                                    | —       |
| P16 | OTP code screen          | Doesn't apply  | Routero uses no codes: confirmation and recovery are by link                                                          | —       |
| P17 | Social buttons           | Doesn't apply  | The site has no social profiles or links to networks: there is nothing to polish                                      | —       |
| P18 | Marketing team           | Already done   | Dec 19: diagnosis, 8-week plan, contact kit and site fixes (`9f1bebf`)                                                | —       |
| P19 | Long-question SEO        | Later          | Without Search Console data it would be inventing; the technical base is already there                                | 1       |
| P20 | 10 documents for billing | Hardly applies | Routero sells itself, not per project; 3 pieces are useful when the first customer comes in                           | 1 short |

Merges: P2+P4+P5+P6 are one session (S1). P11+P9 (S2). P12+P19 look at the same website: P19 inherits what S3 leaves.
P13+P14+P15+P16+P17 were the same interface: three are already done or don't apply, only P13 is left (S4).

## Done

| Date       | Session | What                                                                                                                                                                                                                                                                                                                                                                                     | Evidence                                                                                                                                                                                                                                                                    |
| ---------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2026-12-20 | S0      | Portrait (`OVERVIEW.md`), triage and this file; `routero-prompts.md` into the repo                                                                                                                                                                                                                                                                                                       | this commit                                                                                                                                                                                                                                                                 |
| 2026-12-20 | S0      | Hard secrets rule in CI: `app/herramientas/verify-no-secrets.js` + `app/tests/test_no_secrets.js` (6 tests). It refuses credential files and secret-shaped values in everything that is in git                                                                                                                                                                                           | Tested with a `.env.local` and a fake Stripe key added to git on purpose: 2 findings, exit 1, no values shown; clean afterwards                                                                                                                                             |
| 2026-12-20 | S1      | `AGENTS.md` shorter without losing rules (8.9 → 8.5 KB): the details of rule 9 live in `verify-no-html.js` and the script list in `herramientas/README.md`                                                                                                                                                                                                                               | `node herramientas/verify.js`                                                                                                                                                                                                                                               |
| 2026-12-20 | S1      | Inventory of what each session loads (below, "Claude's configuration")                                                                                                                                                                                                                                                                                                                   | —                                                                                                                                                                                                                                                                           |
| 2026-12-20 | —       | Test of the `deny` rules in `.claude/settings.json`: they don't load in cloud sessions (they start outside the repo). No pattern change                                                                                                                                                                                                                                                  | 4 safe attempts, all 4 got through; fake `.env` deleted                                                                                                                                                                                                                     |
| 2026-12-20 | S1b     | Developer access (P10): minimum-access table, development without real data, secrets by name, missing protections, logs, offboarding in 10 min and a 15-min check. Read-only: no permission was changed                                                                                                                                                                                  | Private file `acceso-desarrolladores/plan-acceso-luis-leo-2026-12-20.md` in the project files (not in the repo, which is public). API: `prod` without protection, 0 rulesets, 0 teams                                                                                       |
| 2026-12-20 | S2      | Retired "Delete everything" (button, the `config:borrar` permission on client and server, texts and tests); migration `20261220000100` applied on `routero-pruebas`                                                                                                                                                                                                                      | `b9b5844`, CI green; catalog of 35 permissions and 0 profiles with `config:borrar` on the test project; new SQL test                                                                                                                                                        |
| 2026-12-20 | S2      | Storage: photo names with a double or bad extension (`.png.php`, `.svg`, `.html`, `.PNG`) refused; the rule already existed, now it has a test                                                                                                                                                                                                                                           | `950e804`; SQL suite on local PostgreSQL, twice                                                                                                                                                                                                                             |
| 2026-12-20 | S2      | Cause of the flaky `e2e_pos` walkthrough: the dialog focused its first field with a 50 ms delay and, with a loaded machine, the phone number landed in Name. Now it focuses on open                                                                                                                                                                                                      | `950e804`; 1 failure in 8 before, 22 of 22 with 4 in parallel after; new test red with the old code                                                                                                                                                                         |
| 2026-12-20 | S2      | Double submit: a dialog button that waits for the server (e.g. saving a new customer) could be tapped twice. Now it stays disabled until it answers                                                                                                                                                                                                                                      | `01c8cba`; `e2e_motion` red before; double click on collect and on save sale = 1 each; Back after selling saves nothing                                                                                                                                                     |
| 2026-12-20 | S2      | No network in the middle of a save, and two sessions: already covered against real PostgreSQL (lost answer = one sale with the same `op_id`; payment without network not duplicated; two devices on the same record = conflict, not overwrite). The warning when closing with something unsent was missing: new test                                                                     | `test_entity_sync_pg.js` 14/14 twice; `test_entity_sync.js` 57/57, the new one red without the warning                                                                                                                                                                      |
| 2026-12-20 | S2      | Deleting the account and coming back with the same email: already covered (`test_security_2.sql`: another account, no second free trial; memberships at 0); end to end on `routero-pruebas` on Dec 17                                                                                                                                                                                    | local SQL suite green today                                                                                                                                                                                                                                                 |
| 2026-12-20 | S2      | "Today" near midnight in Tokyo and UTC−8: 23:59 belongs to that day and 00:01 to the next, for the phone and for the company                                                                                                                                                                                                                                                             | `test_midnight.js` 2/2; red if the day is counted in UTC                                                                                                                                                                                                                    |
| 2026-12-20 | S3      | Publishing `test` → `prod` with a read-only script: commits, fast-forward, CI of the tip and manual steps (migrations, functions, legal texts, switches, native app). The Dec 18 checklist stays as history                                                                                                                                                                              | `herramientas/before-publishing.js`, run twice: today it flags migration `20261220000100` and CI 7/7 green; `DEPLOYMENT.md` §7                                                                                                                                              |
| 2026-12-20 | S3      | Measurement without scripts (the zone's traffic in Cloudflare + a weekly funnel from the database) and Search Console steps                                                                                                                                                                                                                                                              | `DEPLOYMENT.md` §7                                                                                                                                                                                                                                                          |
| 2026-12-20 | S3      | Confirmation email in production: it arrives and gets used (sign-up → confirmation in 19 s, on Dec 20 05:43 UTC) through our own SMTP                                                                                                                                                                                                                                                    | Auth logs of `routero-produccion` (read-only)                                                                                                                                                                                                                               |
| 2026-12-20 | S4      | Visible error fixed: on iPad and desktop the panel's change label ("No prior period") overflowed its card, because its `.pos` class clashed with the point of sale's layout. Renamed; `e2e_accessibility` now checks that nothing overflows its card at 390, 1024 and 1280 px                                                                                                            | the new test red with the old code and green with the fix, in `index` and `dist`                                                                                                                                                                                            |
| 2026-12-20 | S4      | `svh` in every screen height; sidebar shadows and avatar tinted with the brand (`--acento-en-barra`, `--sombra-barra`, also for custom brands); focus halo with the soft accent                                                                                                                                                                                                          | `test_brand.js` 7/7 (the `:root` values = the factory brand's); `e2e_brand`, `e2e_pos` green                                                                                                                                                                                |
| 2026-12-21 | B3      | Sign-in without tabs (link at the foot to switch), Routero logo, card at the bottom on phones; alpha borders, inner radius as a calculation, masked edges on scrolling tabs, `multiply` on product photos; rule 11 in `AGENTS.md`; 5 CSS rules in `DESIGN_SYSTEM.md` §5                                                                                                                  | `verify.js` 9/9; full browser group 39/39 green locally (607 s); `e2e_accessibility` hung with the new scroll-linked mask until its wait skipped scroll-linked animations (they never finish)                                                                               |
| 2026-12-21 | —       | Code translated to English with no behavior change: local identifiers, file and folder names, module API names, comments in every language, base docs. Data, tables, routes, storage keys, CSS classes and CLI flags kept on purpose                                                                                                                                                     | `f26e101`, `b94582f`, `641e2a1`, `b2c839c`, `9c72611`, `4019690` and later; `verify.js` 9/9 and full browser group 99/99 after each batch; SQL suite 87/87 checks like the baseline; [`GLOSSARY_ES_EN.md`](GLOSSARY_ES_EN.md)                                               |
| 2026-12-22 | —       | Published `test` → `prod` on Matías's "sube todo a prod", with migration `20261221000100` and the `eliminar-cuenta` function on `routero-produccion`. Fixed first: the function's new origin check refused the native apps                                                                                                                                                               | `prod` = `61852cd`; CI and both Cloudflare Pages deploys green; 15 constraints; live JavaScript carries the new texts; the function answers 401 to the website and both apps without a session, 403 to a foreign origin. Not tested: a real sign-in or deletion             |
| 2026-12-23 | T1      | Security of the third batch: `test_closed_doors.sql` (catalog-wide), `verify-no-secrets.js --historial`, threat map and proof table in `SECURITY.md`, stale statements corrected; migration `20261221000100` applied on `routero-pruebas`                                                                                                                                                | 7 doors opened on purpose, 7 caught; 5,377 file versions, 0 real keys; 11 live requests on `routero-pruebas` and the public sites, all answered as expected                                                                                                                 |
| 2026-12-23 | T2      | Load and alerts of the third batch: `signup.sh` (100 sign-ups against real Auth and PostgREST, local), daily use measured again, honest message when sign-up is full, `watch-service.js` + `vigilancia.yml`                                                                                                                                                                              | `RESULTS.md` "Phase 3", `test_watch_service.js`, `test_login_resend.js`                                                                                                                                                                                                     |
| 2026-12-23 | L4      | Fourth batch: lighter screenshots on the sales site, balances in one pass, first read in larger pages, three convention fixes in the point of sale; `measure-screens.mts` and `measure-pages.mts`                                                                                                                                                                                        | Before and after in "Fourth batch"; `e2e_pos`, `e2e_sales_site`, `test_logic.js`, SQL suite 88/88                                                                                                                                                                           |
| 2026-12-23 | —       | Published `test` → `prod` on Matías's choice "Publish everything": batches 3 and 4, legal version 2026-12-23 loaded on `routero-produccion`, outage alert on                                                                                                                                                                                                                             | `prod` = `42f671a`; CI green on that commit; both Cloudflare Pages deploys "success"; live app serves the new code and legal texts, hashes equal to the server's. Not tested: a real sign-in                                                                                |
| 2026-12-25 | —       | Published `test` → `prod` (76876a5) on Matías's choice "Publish now": the three load-test fixes, with migrations `20261225000100` and `20261226000100` applied on `routero-produccion` just before the push                                                                                                                                                                              | `prod` = `76876a5`; both Cloudflare Pages deploys "success"; production functions identical to the repo's (hashes); the live app serves the new code. Not tested: a real sign-in                                                                                            |
| 2026-12-26 | —       | Published `7aaaadb` to `prod` on Matías's "publish": Leo's four reports only, no migrations or functions. The later commits on `test` (night of Dec 26) stayed out                                                                                                                                                                                                                       | `prod` = `7aaaadb`; both Cloudflare Pages deploys "success"; CI green on that commit on `test`. Not tested: the live app opened by hand, a real phone, a real printer                                                                                                       |
| 2026-12-26 | —       | Published `0686a1d` to `prod` on Matías's OK (card "Publish it"): the night of Dec 26. Migration `20261226000200` applied on `routero-produccion` at the same moment (file checked by its sha256). Applied on `routero-pruebas` on Dec 27                                                                                                                                                | `prod` = `0686a1d`; both Cloudflare Pages deploys and GitHub's checks green; the new read answers "ok" on production. Not tested: a real sign-in on the live app                                                                                                            |
| 2026-12-26 | —       | Published `e89cf43` to `prod` on Matías's choice "Now, all accounts are ours": legal version 2026-12-26, loaded on `routero-produccion` when the deploy finished (file checked by SHA-256, the four fingerprints match, the live pages show it)                                                                                                                                          |
| 2026-12-27 | —       | Open points of T1 and T2: vulnerable packages checked in CI (`check-packages.js`; `cross-spawn`, `minimatch` and `tar` updated in the mobile app's build tools), a notice with an email to support when the app's code fails (`e2e_screen_error.mts`), the outage alert chains its own runs (waits for one setting). Failed sign-ins: not possible for free, reasons in `SECURITY.md` §6 |
| 2026-12-27 | —       | Published `c545395` to `prod` on Matías's choice "Publish it all" (6 PM, New Jersey): the work of Dec 27, migrations `20261227160000` and `20261227160100` applied on `routero-produccion` just before the push, legal version 2026-12-27 loaded when the deploy finished. Android 1.0.3 (build 4) built from the same commit: 1.0.2 can't sign in with the new legal version            | CI green on `c545395`; both Cloudflare Pages deploys "success"; the two functions identical to the repo's (hashes), the four legal fingerprints match; the live app serves that code. Not tested: a real sign-in, a real printer, an iPhone or iPad, the new APK on a phone |
| 2026-12-29 | —       | Published `1f5e418` to `prod` on Matías's "subelo a prod" (9:18 PM, New Jersey): the printer work only (printer language for PassPRNT, direct Bluetooth printing for the Android app). No migrations, functions or legal texts. The later commits on `test` stayed out. Not tested: a real printer, a real sign-in after the publish                                                     |
| 2027-01-01 | —       | Published `71e1b6e` to `prod` on Matias's "yes" (1:34 PM, New Jersey): new colors and logo, truck door, FAQ questions, small logo on receipts, ninth batch, backup scripts. No migrations, functions, legal texts or prices. Not tested: a real sign-in after the publish, a receipt on a real printer                                                                                   | `prod` = `71e1b6e`; CI green on that commit on `test`; both Cloudflare Pages deploys "success"; the live site and sign-in screen show the new design                                                                                                                        |
| 2027-01-01 | —       | Android 1.0.6 (build 7) with the new icon, start-up screen and everything published in `71e1b6e`, on Matias's "yes". The file is outside the repository. Not tested: installed on a phone                                                                                                                                                                                                | Same signing certificate as 1.0.5; production backend; the app code is the same file the live app serves                                                                                                                                                                    |
| 2027-01-01 | —       | Published `2581f9f` to `prod` and built Android 1.0.7 (build 8), both on Matias's choice on a card (6:22 PM, New Jersey): the truck door can be seen, and test data loads in a company whose trial is over. No migrations, functions, legal texts or prices. Not tested: a real phone, a real sign-in after the publish                                                                  | `prod` = `2581f9f`; CI green on it; both Cloudflare Pages deploys "success"; the APK has the same signing certificate as 1.0.6 and the production backend                                                                                                                   |
| 2027-01-02 | —       | Published `73ab842` to `prod` on Matias's "subelo a prod" (1:48 PM, New Jersey): the tenth batch. Then Android 1.0.8 (build 9) from the same commit, on his "sure", now with one script (`herramientas/build-apk.sh`). No migrations, functions, legal texts or prices. Not tested: a real phone, a real sign-in after the publish                                                       | `prod` = `73ab842`; CI green on it; both Cloudflare Pages deploys "success"; `APK OK`: same signing certificate as 1.0.7, same permissions, production backend                                                                                                              |

## Claude's configuration (S1 inventory, Dec 20 2026)

Estimated sizes: 1 token ≈ 4 characters; it is an estimate, not a measurement by the model.

| What each session loads                                                  | Where it lives    | Approx. cost                             | Decision                                                                                                              |
| ------------------------------------------------------------------------ | ----------------- | ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `CLAUDE.md` → `AGENTS.md`                                                | repo              | ~2,100 tokens                            | Stays (shortened). They are the rules that change the work in every session                                           |
| `agent-skills` plugin (~40 skill descriptions)                           | claude.ai account | ~3,500 tokens                            | Turn off: it repeats what `AGENTS.md` and the base documents already say                                              |
| `stripe` plugin (~14 skills)                                             | claude.ai account | ~1,500 tokens                            | Turn off until payments are switched on                                                                               |
| Supabase, Notion, Claude Docs/Artifacts connectors                       | claude.ai account | names + instructions                     | Stay: database, tasks and log (rule 8), documents                                                                     |
| Gmail (2 accounts)                                                       | claude.ai account | ~50 tools                                | Keep only one (the support one, if used)                                                                              |
| Canva, Figma, Spotify, Apify, Netlify, Google Calendar/Sheets/Docs/Drive | claude.ai account | ~250 tools + instructions, ~5,000 tokens | Turn off: Routero uses no Figma/Canva design, isn't on Netlify, retired Google Sheets, and Apify is scraping (rule 7) |

Estimated saving if you turn off what is proposed: about 10,000 tokens per session, before writing a line. It doesn't make the
model smarter: it only leaves more room and fewer tools to confuse. It is turned off in claude.ai → Settings → Connectors (and
Plugins), and turned back on the same way.

Claude's permissions in the repo (**approved by Matías on Dec 20**): `.claude/settings.json` with `permissions.deny` for reading
`.env` (and `.env.local`, `.development`, `.production`, `.test`; `.env.example` can be read), `privado/`, `cat *.env`, and
`git push` to `prod`, with `--force`/`-f` or with `+`. It is a second-level barrier: it can be worked around with another command,
so the real hard rule is GitHub's (item 2 of "Waiting on Matías"). **Tested on Dec 20 (new session): it blocks nothing in cloud
sessions.** With a fake `.env`, Read and `cat .env` read it, and `git push --dry-run origin test:prod` and
`git push --dry-run -f origin test` ran (dry-run: they change nothing). The cause is not the pattern: those sessions start in
`/home/user` and clone the repo afterwards, so the repo's `.claude/settings.json` is never loaded. It serves whoever opens `claude`
at the root of their clone (Luis, Leo, Matías on the PC); there it still needs to be tested once. That is why the real barrier for
`prod` is the GitHub ruleset. To revert: delete `.claude/settings.json` and commit.

Rule for what comes in later: a skill, plugin or connector stays only if it serves Routero at least once a week, comes from an
official, reviewed source (hooks and scripts read) and its context cost is noted in this table. Repeat this review once a month or
whenever something is installed.

## Waiting on Matías, as it stood on Dec 31 2026 (decisions and answers)

0. **Luis and Leo's access (S1b)**, plan approved on Dec 20: the repo is public for now; everyone to `test`; to `prod` only Matías,
   or Claude with his authorization; never new branches (rule 3 of `AGENTS.md`). Steps in the private plan, "Decisions" section:
   - Mandatory 2FA in the `Routero-App` organization: Matías does it.
   - Done on Dec 20 (Claude, in Matías's Chrome, with his "ponlos"): Leo (`sornerito`) from Maintain to **Triage**; rulesets
     `prod` (only Organization admin, which today is only Matías, and the Claude app can update it; no delete or force),
     `test` (no delete or force, no bypass) and `sin-ramas-nuevas` (all branches: only Organization admin can create). Verified by
     API.
   - GitHub accounts (Matías, Dec 20) and their role, checked on reload: `VBonsai7` and `viewingbonsai07` = Matías (Admin; only
     `VBonsai7` owns the organization and bypasses the `prod` rule); `frywl` = Luis (**Write**); `Jayco29` = Jacobo, the same work
     as Luis, plus consulting (**Write**, formerly Maintain); `sornerito` = Leo (**Triage**).
   - **Dec 26:** `routero-pruebas` moved to its own Free Supabase organization, "Routero Pruebas" (Claude, in Matías's Chrome,
     with his OK on a card); production stays in "ViewingBonsai7's Org". **No Supabase or Cloudflare invites** (Matías, Dec 26:
     "olvídalos a ellos, estamos solos por ahora"): Luis, Jacobo and Leo get nothing new. To do: reconnect the Supabase connector
     in claude.ai so it sees "Routero Pruebas" too (until then the connector only sees production).
1. ~~Secret scanning and push protection~~: Matías turned them on on Dec 20; verified by API (`enabled` both).
2. ~~The `prod` rule~~: done on Dec 20 (rulesets `prod`, `test`, `sin-ramas-nuevas`; see item 0). A repo Admin doesn't bypass it,
   but can edit or delete it: that is why nobody but Matías should stay Admin.
3. ~~Delete the 6 old branches~~: on Dec 20 the API already shows only `prod` and `test`.
4. **The claude.ai account's connectors and plugins**: turn off what the "Claude's configuration" table proposes.
5. ~~OK for Claude's permissions in the repo~~: approved on Dec 20.
6. **Legal version 2026-12-27**: live on `routero-produccion` and `routero-pruebas` since Dec 27. It replaces 2026-12-26 with one
   change, in Privacy and Cookies: the shared receipt picture kept on the phone can also show the customer's signature. Everyone
   accepts again. No 30 days' notice, as with 2026-12-26 (Matías: "Now, all accounts are ours"). The review for New Jersey and
   Pennsylvania behind 2026-12-26 doesn't replace a lawyer.

7. ~~Migration `20261220000100` in production~~: Matías said "publica" on Dec 20; `prod` = `75bb039` and the migration applied on
   `routero-produccion` (35 permissions, 0 profiles with `config:borrar`).

8. ~~What "today" is~~: Matías, Dec 20: "hoy es el día calendario" (from 00:00 to 23:59, not a work day or a route day). It stays
   as it is: permissions with the company's date, reports and routes with the phone's; they only differ if the phone is in another
   time zone.

9. ~~Account confirmation email in spam~~: solved on Dec 20. Matías: "todo llega a bandeja ya". Before: (Matías tested in
   production on Dec 20; the password change one reaches the inbox). Same sender and SMTP, so the template was changed: on Dec 20,
   with his "arregla la plantilla", "Confirm sign up" went from "Confirm your email address" without the product name to "Confirm
   your Routero account", with the same format as the password one and the line "if it wasn't you, ignore this email". Then, at
   his request, with identity: logo (the app icon at `app.routerodispatch.com/iconos/icono-192.png`), brand colors and contact
   (name, support email, phone, website; the same as in `venta/config.json`). The same design in the 6 Auth templates (confirm,
   invite, sign-in link, email change, password and reconfirmation code), with "Routero" in each subject. Full text in the project
   files, `correo/` (not in the repo: rule 9).

10. ~~Search Console~~: Matías verified the domain on Dec 20 (TXT record in Cloudflare; don't delete it). Sitemap submitted and
    accepted the same day (Google discovered 40 pages). P19 waits for 4 to 6 weeks of data (until the end of January 2027).
11. ~~Slashed zero~~: done on Dec 20 (Routero Mono, see S4 point 7).
12. **Supabase Pro: not yet** (Matías, Dec 21: "aún no"). Production stays on Free: no bill is possible, but it pauses after 7
    days of low activity (resume: Supabase → project → Resume project, data intact). Revisit before the first paying customer.
    Only Matías: once a week, Supabase → organization → Usage (egress and database).
13. **Email: Gmail stays** (Matías, Dec 21: "Gmail me parece que está bien"). Auth mail keeps going through
    `routero.support@gmail.com`; no `mail.`/`news.` subdomains. The DMARC record is in place since Dec 23 (Cloudflare → DNS, TXT `_dmarc` =
    `v=DMARC1; p=reject; sp=reject; adkim=s; aspf=s`): nobody can send as `@routerodispatch.com`. If the domain ever sends mail
    itself, set up SPF and DKIM first or that mail is rejected. If Gmail's daily
    sending cap starts stopping sign-up emails, this decision comes back.
14. **Google / Apple sign-in: with the mobile app** (Matías, Dec 21: "eso lo haremos cuando tengamos la app movil"). Not before.
    Cost notes for that day: Apple Developer account (US$99/year, needed for iOS anyway); if the iPhone app offers Google, the
    store also requires Apple; account linking, recovery, legal texts and native return links. About one session plus tests.
15. **Third batch, answered on Dec 23:** he gave the texts for the voice skill (kept out of the repository);
    Routero's Instagram is `routero.dispatch`; Opus 5.6 is the default for the audit of old rules; 2FA is **not** mandatory in the GitHub
    organization. Still his: turn it on once Luis, Jacobo and Leo have it (whoever doesn't loses access).
16. **Load and alerts (T2):** (a) the outage alert is on since the publish of Dec 23, with his OK; it looks once an hour (Matías, Dec 27; before, every 15 minutes) and is the one timer in
    the project (rule 10), because an outage sends no event. GitHub really ran it every 2.5 to 7 hours; the fix is on `test` (Dec 27),
    its wait timer is set on GitHub (60 minutes, Dec 27) and it needs a publish (`DEPLOYMENT.md` §8); (b) before a launch that could bring dozens of sign-ups at
    once: in Supabase, raise the Auth connections from 10 to 20 and the emails per hour above 100. Not needed for today's volume.
17. **Legal version 2026-12-23**: done (replaced by 2026-12-26, item 6). Live on `routero-produccion` since the publish of Dec 23 (late evening, New Jersey time);
    everyone accepts the documents once more when they sign in.
18. **Third batch, his choices (T4, T5):** (a) Instagram: name, bio and highlights, and which drafts to record; (b) save or change the
    voice skill; (c) run the audit of old rules on his PC. Before sending the app to Apple: two or three native features, the demo
    account and an IPv6 test on a real iPhone (`app/native-app/STORES.md` §11).

19. **Daily backup:** open `Set up Routero backup.cmd` on his PC (in Downloads) and paste the connection string, the database password and
    a new secret key (`OPERATOR_MANUAL.md`, "Backups"). Until then there is no copy of the live data.
