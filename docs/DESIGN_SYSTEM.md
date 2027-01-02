# Routero's design system

What the interface really uses, taken from the styles. There are **two separate systems**: the app (`app/public/css/`) and the
sales website (`venta/public/css/sitio.css`). They share only the fonts and the icons in `app/public/iconos/`. The Dec 17
micro-interactions are in section 6.
Logo, color roles, type and voice for every place, videos included: [`BRAND.md`](BRAND.md).

CSS tokens, classes and ids are still Spanish (`--acento`, `.btn-primario`, `.pestanas`…): the runtime builds class names
dynamically and the tests select by them, so they were kept when the code was translated to English (see
[`GLOSSARY_ES_EN.md`](GLOSSARY_ES_EN.md)).

## 1. App tokens (`app/public/css/app.css`, `:root` block)

### Color

| Token                                        | Value                                   | Use                                                                                          |
| -------------------------------------------- | --------------------------------------- | -------------------------------------------------------------------------------------------- |
| `--barra` / `--barra-texto`                  | `#12263F` / `#C9D3E0`                   | Navy sidebar; it is the brand's factory main color                                           |
| `--acento` / `--acento-osc`                  | `#C0520A` / `#9E4308`                   | Primary button and emphasis (orange darkened for AA contrast)                                |
| `--acento-brillo` / `--acento-suave`         | `#F0761E` / `#FDEBDD`                   | The brand orange as is, and its soft background                                              |
| `--fondo`, `--sup`, `--sup-2`, `--sup-sutil` | `#F4F6F8`, `#FFF`, `#F8FAFC`, `#EFF2F6` | Page background, cards and secondary surfaces                                                |
| `--texto`, `--texto-2`, `--texto-3`          | `#111827`, `#475467`, `#5D6C82`         | Primary, secondary and tertiary text (WCAG AA ≥ 4.5:1 on `#FFFFFF`, `#F4F6F8` and `#EFF2F6`) |
| `--borde`, `--borde-suave`                   | `#D8E0EA`, `#E9EEF5`                    | Borders                                                                                      |
| `--ok`, `--aviso`, `--peligro`, `--info`     | green, amber, red, blue                 | States; each with `-suave` (background) and `-texto` (text readable on that background)      |
| `--foco`                                     | `#0B57D0`                               | Focus ring                                                                                   |
| `--acento-en-barra`, `--sombra-barra`        | `#503C36`, `#070F1959`                  | Accent mixed with the sidebar (avatar, profile gradient) and a shadow tinted by the sidebar  |

Each company's brand **overrides** `--barra` and `--acento` at run time: `app/public/js/05-brand.js` computes derived colors with
AA contrast and touches no variable if the company uses the factory ones (`DEF = { principal: "#12263F", acento: "#F0761E" }`).
High contrast and the other accessibility settings override the brand (`app/public/css/accessibility.css`).

### Typography

- Text: the system stack (`--fuente`: `-apple-system, "Segoe UI", Roboto…`).
- Headings: **Bricolage Grotesque** (`--fuente-titulo`); numbers and codes: **Routero Mono** (`--fuente-mono`), a subset of IBM
  Plex Mono 2.5.0 (official package `@ibm/plex-mono`) with the **slashed zero** fixed (U+0030 draws `zero.alt01`), so that 0 and O
  are not confused. It has another name because the OFL license reserves "Plex" for the unchanged font. Both are served from
  `app/public/fonts/` (OFL license); there are no fonts from the internet.
- Sizes: in `rem`, with no named scale. The most used: `0.75`, `0.8125`, `0.875`, `0.9375`, `1.0625`, `1.25rem`.

### Radii, shadows, motion, sizes

| Token                                                             | Value                                                                    |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `--r1` `--r2` `--r3` `--r4`                                       | 6 px, 10 px, 13 px, 999 px (pill)                                        |
| `--sombra`, `--sombra-card`, `--sombra-campo`, `--sombra-elevada` | From the flattest to the one for modals and menus                        |
| `--dur-1` `--dur-2` `--dur-3`, `--curva`                          | 120, 180, 260 ms; `cubic-bezier(.2,.8,.2,1)`                             |
| `--curva-move`                                                    | `cubic-bezier(.65,0,.35,1)`: what is already on screen and changes place |
| `--toque`                                                         | 46 px: minimum height of a touch control                                 |
| `--enc-ctrl-h`                                                    | 44 px: header controls                                                   |
| `--ancho-barra`                                                   | `min(15.25rem, 32vw)`                                                    |

**Spacing:** there are no tokens. It is written in `px`/`rem` directly in each rule.

### Breakpoints

The most repeated: `744px` (phone ↔ tablet) and `1024px` (tablet ↔ desktop). The app is designed for a landscape iPad (1194×834)
and a phone (390×844) (`docs/CONTRIBUTING.md`, section 6); the sales website is tested at 360 px.

## 2. The app's shared components

There are no React components in the browser: the "components" are **CSS classes** plus runtime functions.

| Piece                                | Where                                                                          | When it is used                                                                                                                                                                                                                                                                   |
| ------------------------------------ | ------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `.btn` + variant                     | `app.css` from line ~1134                                                      | Every button. Variants: `btn-primario` (main action, one per view), `btn-secundario`, `btn-peligro` / `btn-peligro-borde` (destructive), `btn-ok`, `btn-azul`. Sizes: `btn-chico`, `btn-grande`, `btn-enorme` (POS), `btn-bloque`. `btn-icono` only with an icon and `aria-label` |
| Busy state                           | `.btn[aria-busy="true"]`                                                       | An action that waits for the server: indeterminate bar, no made-up percentage; disabled while it runs                                                                                                                                                                             |
| `.segmentado`                        | `app.css`, `10-app.js`                                                         | Choosing one option among 2–5 (period, view). The pill glides                                                                                                                                                                                                                     |
| `.pestanas`                          | `app.css`, `10-app.js`                                                         | Switching sections inside a screen; on mobile it shows a scroll fade (`.hay-izq`/`.hay-der`), `tabular-nums` and visible focus                                                                                                                                                    |
| `.tarjeta`, `.tarjeta-cab`           | `app.css`                                                                      | Grouping a block of content                                                                                                                                                                                                                                                       |
| `.indicador`                         | `app.css`, `20-home.js`                                                        | Figures on Home and in reports                                                                                                                                                                                                                                                    |
| `.chip`, `.chip-estado`, `.insignia` | `app.css`, `LP.ui.insignia`, `paymentBadge`, `insigniaEntrega`                 | Sale, payment and delivery states (always with text, never only color)                                                                                                                                                                                                            |
| `.campo`                             | `app.css`, `LP.ui.readForm`                                                    | Form fields                                                                                                                                                                                                                                                                       |
| Modal                                | `LP.ui.modal`, `LP.ui.confirmar`, `LP.ui.avisar` (`10-app.js`)                 | Every dialog. Never the browser's `alert/confirm/prompt`                                                                                                                                                                                                                          |
| Toast                                | `LP.ui.toast`, `LP.ui.avisoServidor`                                           | Short confirmations and server errors, with "undo" when it applies                                                                                                                                                                                                                |
| Empty state                          | `LP.ui.vacio`, `.vacio`                                                        | Lists without data                                                                                                                                                                                                                                                                |
| Screen header                        | `LP.ui.encabezado`                                                             | Each screen's title and actions                                                                                                                                                                                                                                                   |
| Icons                                | `LP.ui.IC` (`10-app.js`)                                                       | Inline SVG; there is no icon library                                                                                                                                                                                                                                              |
| Search boxes and pickers             | `LP.comun.chooseCustomer`, `chooseVariant`, `variantSelector` (`11-common.js`) | Choosing a customer or a presentation on any screen                                                                                                                                                                                                                               |
| Presentation list                    | `LP.lista` (`13-list.js`)                                                      | POS and Catalog: accent-insensitive search, filters, pages                                                                                                                                                                                                                        |
| Signature                            | `LP.comun.firma` (`11-common.js`)                                              | The driver's delivery                                                                                                                                                                                                                                                             |
| New password (4-bar meter)           | `LP.clave` (`15-password.js`)                                                  | Create account and new password; a single component                                                                                                                                                                                                                               |
| Contextual help "?"                  | `LP.ui.ayuda` (`10-guide.js`)                                                  | A popover that grows from its button                                                                                                                                                                                                                                              |

## 3. Sales website (`venta/public/css/sitio.css`)

The brand's palette ([`BRAND.md`](BRAND.md)): `--tinta #12263f` (leads), `--tinta-honda #0b1a2e` (footer), `--enlace #17707b` (links and the
teal section), `--acento #f0761e` (navy text on it, never white), `--turquesa #2ba5a9`, `--menta #e6f3f4`. Main font Bricolage Grotesque; mono Routero Mono (the same as the app). Maximum width
`71rem`. No JavaScript: every visual state is CSS.

App screenshots go through `DemoImage` (`venta/src/site/pieces.tsx`): AVIF in two widths with the WebP behind, reserved size, the
page's first one with high priority and the rest lazy. The files come from `venta/herramientas/screenshots.mts`, never by hand.

### Routero's own traits: protect these

Written after the identity audit of Dec 27 2026. A trait is here because it comes from something real about the product or about
Matias. Improve how it is made; never smooth it into what any other product could have.

| Trait                                                                              | Where                                     | Why it is ours                                                                    |
| ---------------------------------------------------------------------------------- | ----------------------------------------- | --------------------------------------------------------------------------------- |
| "Know who owes you. Collect it on the route."                                      | Home headline, launch video               | The question he put first when he built the app                                   |
| The receipt that prints itself, with a signature and a balance still owed          | Home, `Receipt`                           | It is the real output of the product, and it shows a debt on purpose              |
| One ticket followed to the last dollar: #1042, $382.74, $200 in cash, $182.74 owed | Home, `day.*`                             | Three sections tell the same case; its numbers must always add up                 |
| The handwritten note beside the list that replaces it                              | Home, `PaperNote`; launch and reel videos | The competitor is paper. The note and the screenshot carry the same names         |
| Questions the way a customer or a driver asks them                                 | Home, `ask.*`; Instagram captions         | "They paid half. Now what?" is said at a counter, not in a brochure               |
| The road between the steps                                                         | `.pasos`                                  | It is a route                                                                     |
| "Why I built Routero", in the first person and signed                              | Home, `why.*`; the reel                   | His confirmed story. Don't add to it: anything new is asked first                 |
| Matias answers, by name and in the first person                                    | Get started, Demo, Contact                | He replies himself (his choice, Dec 27 2026). Change it the day someone else does |
| Saying what it doesn't do yet (offline)                                            | FAQ, home, Instagram                      | An honest limit is part of the voice                                              |
| Navy, teal and orange in flat blocks; dashed ticket lines; hard offset shadows     | `sitio.css`                               | No gradients, glass or glow                                                       |
| The truck door that rolls up, and the box that looks away from the password        | App: start-up, sign-in, first read        | He chose it on Dec 31 2026: the app opens like the back of a truck                |
| The logo made of four pieces of the job                                            | Logo, end of the videos                   | Each piece is a part of the work                                                  |

**Handwriting** (`.a-mano`, Shantell Sans 600, OFL, 20 KB subset) is only for what a person wrote: the note and the signature. In the
handwritten videos it is the whole voice, always with the same two characters: Memory in blue `#8fb8ff`, sure of itself and sloppy, and
Routero in orange `#ff8a2b`, calm and exact. It is never used for headings, buttons or labels.

**Before adding a section, change the name and the logo in your head.** If it would still work for a competitor, it isn't finished.
Signs seen here and removed: a strip of four icons, a fake browser window with three dots, a two by two grid of feature cards, "One
workflow", "Connected", "Always in sync", "Plans for teams of every size".

**Example data** uses Matias, Routero or the first names of the team (Leo, Luis, Jacobo), with invented addresses and amounts.

## 4. Accessibility (part of the system, not an extra)

- Per-person settings: text at 115/130/150 %, high contrast, reduced motion, large buttons (`18-accessibility.js`,
  `accessibility.css`, `data-a11y-*` attributes on `:root`).
- `prefers-reduced-motion` respected in CSS; WAAPI animations must check `LP.a11y.movimientoReducido` in JS because the global CSS
  doesn't stop them.
- Touch areas ≥ 44 px (`--toque`), visible focus (`--foco`), state never shown by color alone.
- axe-core with no serious violations in CI (`app/tests/e2e_accessibility.mts`, `venta/tests/e2e_sales_site.mts`).

## 5. Rules for new work

- Use the tokens; if a color or radius doesn't exist as a token, ask before inventing a new one.
- Use `.btn` + variant and `LP.ui.modal` / `LP.ui.toast`; no per-screen button styles.
- No visible text outside the dictionaries `app/public/js/i18n/en.js` and `es.js` (`test_i18n.js` watches it).
- No fonts, icons or CSS from other servers (the CSP blocks them).

- Full-screen heights in `svh`, never `vh` or `dvh`: the phone browser's bar doesn't move the content.
- A shadow on a colored background is tinted with that color (`--sombra-barra` on the sidebar), not black. Soft black shadows only
  on light backgrounds or a dialog's veil.
- Focus halo of the fields: `0 0 0 3px var(--acento-suave)`, besides the global `--foco` ring from `accessibility.css`.
- Unique class names: `.pos` is the point of sale's layout, so a modifier can't be called `.pos` (the dashboard indicator uses
  `.dash-delta-sube` / `.dash-delta-baja`). `e2e_accessibility` checks that nothing overflows its card.
- Codes and numbers in `--fuente-mono` (Routero Mono, slashed zero). The same characters as the previous subset (229).

Permanent CSS rules (Dec 21 2026). What the code already follows is noted; new work always follows them:

- **Inner radius = outer − padding.** Written as a calculation, not a number: `.segmentado button` uses
  `calc(var(--r2) - 3px)`. A loose number drifts as soon as a token changes.
- **Borders with alpha, not solid hex.** `--borde` and `--borde-suave` are `rgb(… / a)` (equal to the old ones on white), so they
  look the same on tinted surfaces. A new border uses those tokens; never a hand-written grey hex.
- **New colors in OKLCH; gradients between different hues with `in oklch`** (no grey band in the middle). Current tokens stay in
  hex because `05-brand.js` derives each company's tokens from hex; converting them is separate work. A same-hue gradient (the
  sign-in background) doesn't need it.
- **Icon stroke matches the weight of the text next to it:** next to 600–700 text the stroke is 2; next to 400, 1.5. A new icon
  doesn't bring its own stroke. Today `LP.ui.IC` uses 2 (menu and buttons in 600); the photo placeholder (1.6) and the brand one
  (1.9) are debt (§7).
- **A row that scrolls sideways fades its edge with a mask** on the side that still has content (`.pestanas`, with a
  scroll-linked animation; with nothing to scroll there is no mask). Tests that wait for animations skip scroll-linked ones,
  which never finish (`e2e_accessibility`).
- **When one icon replaces another, the outgoing one blurs** (`filter: blur()` + opacity, `--dur-1`). No icon swaps today
  (Show/Hide password is text): the rule is for the first one that appears.
- **Depth in dark theme comes from lighter surfaces**, not shadows: `--fondo` < `--sup` < `--sup-2` (already so).
- **Screen heights in `svh`** (rule above), not `dvh` or `vh`: `dvh` resizes when the browser bar shows and hides, and content
  jumps. Chosen Dec 20 and kept.
- **Product photos on white use `mix-blend-mode: multiply`** (`.foto-mini img`, light theme only): the photo's white background
  melts into the tile.
- **One drawing, one meaning.** A chevron (`IC.desplegar`) opens and closes; full arrows (`IC.arriba` / `IC.abajo`) only move or
  reorder. A key that deletes the last digit is a backspace (`IC.borrarUltimo`, with `aria-label`); the word "Clear" is only for
  emptying everything. Enter confirms in dialogs that add or edit a line; not in "Record payment", because it is money.
- **A new icon is a list of shapes in `ICON_SHAPES`** (`10-app.js`). `IC.name` builds a new node on every read, so it can be used twice.
- **Focus is as visible as hover**: global `--foco` ring (`accessibility.css`), never removed by a rule.

## 6. Motion

A pill that glides in `.segmentado`, busy buttons, a help popover that originates at its button, a 4-bar password meter (level +
short tip). What was discarded on purpose ("squash" switch, hold to confirm, magnetic button, etc.) and why is in the project's
memory; it is not proposed again without new data. **No animation library** (GSAP, Motion and Anime.js compared on Dec 23 2026,
`STATUS_HISTORY.md` "Fourth batch"): CSS and the browser's own animations cover what exists. Tests: `app/tests/e2e_motion.mts`, `e2e_password.mts`.

**Ten timing rules** (Matias, Jan 2 2027) and where each one is:

| Rule                                            | In Routero                                                                                                        |
| ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| List rows staggered 50 ms                       | Not used: lists are redrawn on every change, and 20 rows would take a second to be there                          |
| Dropdowns 150 to 250 ms                         | Help bubble and guide card, 180 ms                                                                                |
| Exits 30 % quicker than entrances               | Dialogs, notices and the phone menu: 120 ms out, 180 in. The help bubble leaves at once                           |
| Pop-ups grow from 0.95, never from 0            | Dialogs and help bubble, from 0.96                                                                                |
| Switches stretch                                | There are no switches; the pill of `.segmentado` stretches                                                        |
| Big movements with a small anticipation         | A stop that is moved rises before it travels                                                                      |
| The container first, then its content           | Dialogs: the card, then body and buttons; both end at 180 ms                                                      |
| What travels goes in an arc                     | A moved stop swings 6 px to the side                                                                              |
| Ease-in-out for what moves on screen, no linear | `--curva-move`: side menu, pill, moved stop, folding line, rolling total, notices. Linear only for the Undo clock |
| No bounce in everyday interface                 | No curve goes past its end                                                                                        |

**What moves on screen** (`10-app.js`): `LP.ui.settle` slides what stayed to its new place, `LP.ui.foldAway` folds a removed line, `LP.ui.rollTo` rolls the digits
of an amount that changed, and `toast(text, { done: true })` draws the check of a finished sale, payment or delivery. The final state is always there from the first instant.

Every movement of a control uses the tokens `--dur-1`, `--dur-2`, `--dur-3`, `--curva` and `--curva-move`; a new one does not bring its own numbers. What leaves
is quicker than what arrives (a dialog: `--dur-2` in, `--dur-1` out), and a hover fades with `--dur-1`, except table rows, which would leave a trail. Dec 27 2026
(`STATUS_HISTORY.md`, "Fifth batch"): a field's error slides in under it, every button answers the press at once, lists show their skeleton.

Dec 21 2026 review (23 micro-interactions, one by one) in `STATUS_HISTORY.md`, "Second batch". A rule that doesn't change: no animation
delays an action or shows progress that doesn't exist, and with reduced motion nothing moves that doesn't need to.

A button is disabled only while its action is running. When something is missing it stays active: pressing it says what is missing,
marks the field and moves the focus there (`campo-error` with `role="alert"`, or `aria-invalid` + `aria-describedby`).

**The truck door** (`app/public/js/00-splash.js`, `LP.door`): it is down from the first paint, stays shut until 0.6 s after the first frame
on screen and until there is something to use, then rolls up in 0.9 s. Matias asked for it on Jan 1 2027: at 0.4 s with no shut
time it couldn't be seen in the phone app, where everything is ready in under 0.2 s. Taps and typing go through it, so nobody waits for it. It
comes down again only over a company's first read, all the way, and says what is being read. An error removes it at once. With reduced motion it is taken away without rolling and doesn't come down
again. The box on the sign-in card (`.lg-caja`) is CSS only and hidden from screen readers. Tests: `test_splash.js`, `e2e_splash.mts`.

**Sales page (`venta/public/css/sitio.css`), CSS only, no script.** The hero receipt prints once; the road between the three steps
fills in with the scroll; screenshots grow slightly as they enter; the hero screenshot drifts on wide screens. Scroll effects sit under
`@supports (animation-timeline: view())` and `prefers-reduced-motion: no-preference`, and only change position or size: without them
the page is the finished picture, so no text ever waits for an effect. The app gets none of this.

## 7. Design debt (today, not fixed)

- **Almost identical greys outside the tokens.** Besides `--fondo`, `--sup-2` and `--sup-sutil`, `app.css` still writes by hand
  `#F1F4F7`, `#F3F5F7`, `#F3F7FC`, `#FAFBFC`, `#FBFCFD`, `#E9ECEF` (`#EEF1F5` already migrated to `var(--sup-sutil)`). About 237
  hexadecimal colors written by hand across the 5 stylesheets (78 in `app.css`, 112 in `accessibility.css`, 38 in
  `settings.css`).
- **Radii off the scale:** `8px` (6 times), `7px`, `16px`, `3px`, `2px` and `999px` written by hand instead of `var(--r4)`.
- **44 different font sizes** and no spacing token.
- **Buttons without a component:** each screen writes `class: "btn btn-…"` by hand (more than 200 occurrences); nothing
  catches a class typo.
- **Two palettes on purpose** (decided on Dec 18 2026): the sales website is louder (blue + lime) and the app more sober (navy +
  orange, and each company's brand overrides it). The fonts are shared; they are not made to converge. What is debt:
- On the website the `--verde` variable holds a blue.
