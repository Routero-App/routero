# Routero's brand

The identity every place inherits: website, app, icon, profile picture, posts and videos. Written in the seventh batch (Dec 29 2026).
Interface tokens and components are in [`DESIGN_SYSTEM.md`](DESIGN_SYSTEM.md); this file wins on logo, color roles, type and voice.

**State:** approved by Matias on Dec 29 2026 (one palette, cleaned-up logo) and applied. The visual version is a page outside the repository,
linked in the project memory; the logo's other variants and the script that draws them are in the project files, `seventh-batch/logo/`.

## Logo

An R made of four pieces of the job: the customer, the box, the wheel, the money. The pieces are never replaced or reordered.

Flat colors, no gradients, and the whole drawing inside its white tile. Two files in `app/public/iconos/`: `routero.svg` is the master for
every icon (`app/herramientas/generate-icons.py`, `app/native-app/scripts/`), and `routero-small.svg` is the cut without drawings for under
48 px (website header and footer, sign-in, browser tab). On navy without the tile, the wheel piece goes one step lighter, `#208A95`.

**The word on wheels** (chosen Dec 29 2026): in videos the two o's of "Routero" are wheels. It belongs to moving pieces and their endings; the
website, the app and the icons keep the plain word.

- Clear space: a quarter of the mark's height on every side. Horizontal logo under 280 px wide: use the small cut, down to 96 px. Mark: 16 px.
- Receipts: one-color small logo, 5 mm tall, under the footer text of sale and payment receipts (`ROUTERO_MARK` in `app/public/js/receipt.js`).
- The name is "Routero" in Bricolage Grotesque 800, tracking -0.04em. Never in capitals, never in another typeface.
- No stretch, tilt, shadow, glow or changed piece color.

## Color

| Name              | Value                 | Role                                                                              |
| ----------------- | --------------------- | --------------------------------------------------------------------------------- |
| Before Dawn       | `#12263F`             | Leads: backgrounds, headlines, the app's sidebar                                  |
| Steering Teal     | `#2BA5A9`             | Supports: panels, trucks, drawings                                                |
| Deep Teal         | `#17707B`             | Supports: a full section with white text                                          |
| Balance Due       | `#F0761E`             | Accent: the one word, button or amount that matters. Navy text on it, never white |
| Balance Due, dark | `#C0520A`             | The accent under white text or on a white page                                    |
| Dock Floor        | `#F4F6F8`             | Rests                                                                             |
| First Light       | `#E6F3F4`             | Rests: a pale section between two white ones                                      |
| Carton            | `#F39A45`             | Only the box piece of the logo and drawn boxes                                    |
| Paid / Overdue    | `#15803D` / `#B91C1C` | States only, always with a word beside them                                       |

The website, the app, the posts and the videos share this table. Orange fills a whole section once per page at most, with navy text ("Why I
built Routero"). Buttons that repeat on every page, like the one in the website's header, are outlined in navy so the orange stays for the
one that matters.

## Type

- Bricolage Grotesque for headlines everywhere, and for text on the website and in videos. The app's text stays in the device's own typeface.
- Routero Mono for receipts, ticket numbers and codes. Shantell Sans only for what a person wrote by hand and for the handwritten videos.
- New videos and posts stop using Inter and Kalam. Video at 1080 px wide: headline 110 to 170 px, support line at least 44 px.

## Voice

Like someone who has stood at the counter, talking to the owner of a small distributor.

- Say the case, not the category: "They paid half", not "partial payment management". Real units: a ticket, a truck, 34 days, $182.74.
- Ask the question the customer or the driver asks. Say what it doesn't do yet.
- No "seamless", "powerful", "all-in-one" or "workflow". No invented customers or results. The joke is on the paper, never on who owes.
- Slogan: **"Know who owes you."** Every plan does it. With room: "Know who owes you. Collect it on the route."

## Contradictions still in the code (Dec 29 2026)

| Where                                    | What                                                           |
| ---------------------------------------- | -------------------------------------------------------------- |
| `app/src/shell/Splash.tsx`, `99-boot.js` | "ROUTERO" in capitals while it loads                           |
| Posts and videos made before Dec 29 2026 | They carry the previous drawing of the logo                    |
| `site.tagline` in `venta/i18n/`          | Leaves out collections, the number one problem (`PRD.md` §3)   |
| `app/public/manifest.webmanifest`        | "Routero · Ventas" and `lang: es`, with English as the default |
