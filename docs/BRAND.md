# Routero's brand

The identity every place inherits: website, app, icon, profile picture, posts and videos. Written in the seventh batch (Dec 29 2026).
Interface tokens and components are in [`DESIGN_SYSTEM.md`](DESIGN_SYSTEM.md); this file wins on logo, color roles, type and voice.

**State:** sections marked _proposed_ wait for Matias (`STATUS.md`, "Seventh batch"). Until he answers, the code keeps what it has. The visual
version is a page outside the repository, linked in the project memory; the logo files and the script that draws them are in the project
files, `seventh-batch/logo/`.

## Logo

An R made of four pieces of the job: the customer, the box, the wheel, the money. The pieces are never replaced or reordered.

_Proposed, same pieces:_ flat colors instead of gradients; the drawing inside its tile (today it sticks out past the rounded corners, visible
on dark); a small cut without the drawings for under 48 px; one color for receipts and stamps; the wheel piece one step lighter on dark.

- Clear space: a quarter of the mark's height on every side. Horizontal logo under 280 px wide: use the small cut, down to 96 px. Mark: 16 px.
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

The app, the posts and most videos already use navy and orange. _Proposed:_ the website changes its blue, lime and turquoise for these. If he
says no, the website keeps its palette and this table covers everything else.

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

| Where                                             | What                                                                 |
| ------------------------------------------------- | -------------------------------------------------------------------- |
| `venta/public/css/sitio.css`                      | A different palette from the app, the logo, the posts and the videos |
| `app/public/iconos/routero.svg` and its PNGs      | The drawing sticks out of the tile; unreadable at 16 px              |
| `app/src/shell/Splash.tsx`                        | "Routero" with other tracking; "ROUTERO" in capitals while it loads  |
| `app/native-app/assets/play/feature-1024x500.png` | The name in another typeface; the line leaves out collections        |
| `site.tagline` in `venta/i18n/`                   | Leaves out collections, the number one problem (`PRD.md` §3)         |
| `app/public/manifest.webmanifest`                 | "Routero · Ventas" and `lang: es`, with English as the default       |
