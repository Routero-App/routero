# State of Routero's plan (memory between sessions)

**Every session starts here**, with [`OVERVIEW.md`](OVERVIEW.md). It is the one place for ideas, state and next steps: what is pending, what
waits for Matias, what was discarded. Finished work and its reasons are in [`STATUS_HISTORY.md`](STATUS_HISTORY.md): search it before proposing
or asking something again. Update this file in the same commit as the work. One session changing code at a time; everything to `test`, never
to `prod` without his order.

Last update: Jan 1 2027, ninth batch.

## What's next (in this order)

When Matias says "sigue", take the first one that isn't blocked. If all are, say so and name what unblocks the first.

| #   | What                                                                       | Blocked by                                       |
| --- | -------------------------------------------------------------------------- | ------------------------------------------------ |
| 1   | Publish `test` → `prod`: brand, truck door, FAQ, receipt logo, ninth batch | His word. `before-publishing.js` lists the steps |
| 2   | New Android APK with the new icon                                          | The publish                                      |
| 3   | First monthly look at Search Console, then P19 (long questions)            | The date: end of January 2027                    |
| 4   | Skill on getting the first customers, from one talk                        | His yes or no (eighth batch)                     |

## Waiting on Matias

Only what is open. Decisions already taken are in the history, under the same title; don't ask them again.

- **Backup of the live database:** open `Set up Routero backup.cmd` once on his PC; copies go to disk D (Jan 1). Until then there is no copy (`OPERATOR_MANUAL.md`, "Backups").
- **Two skill cards** to save: `routero-rules` (Dec 31) and `story-reel-video` (Dec 29). Until then new chats use the previous logo.
- **Before the first paying customer:** Supabase Pro (his "not yet" of Dec 21), a lawyer's review, and P8 below. Stripe is on hold by his word.
- **Last, by his choice:** reconnect the Supabase connector so that it sees `routero-pruebas`.

## Waiting for a signal (not done before it)

| Prompt                    | Signal that triggers it                                                                                           |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| P19 Long-question SEO     | 4–6 weeks of Search Console data (end of January 2027). Without data it would be guessing                         |
| P20 Documents for billing | The first founding customer says yes. Only 3 pieces: welcome, manual invoice and reminders                        |
| P8 Re-audit of the 14     | Before switching payments on: repeat it against `routero-produccion` (the Dec 9 one was against the test project) |

## Ninth batch (Jan 1 2027, six ideas)

Source: "Routero noveno lote.md" (Matias). On `test`, not on `prod`. Nothing was installed and no account was connected.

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

## Discarded and why

- P4: of the 30, none. Unverified names from an audio; what does exist overlaps `agent-skills`, the marketing skills verified on
  Dec 19, or our own scripts. Review only if a concrete gap shows up.
- P5 ECC: the whole plugin contradicts the cleanup; its hooks are code that runs on its own. The only thing useful to us was the
  secret check and it was done in the repo, with no dependencies.
- P16 OTP: there is no verification code in any flow. It is looked at again only if Matías decides on a second factor.
- P17 social buttons: there are no social networks. If Matías creates profiles, it comes in as an S4 detail, never its own session.
- Batch 2: BLA (public repo, nothing to obfuscate), a standalone showreel (the finish goes into the launch video), a brand moment
  on the site (no JS on purpose, and mobile is the limit), 20 of the 23 micro-interactions (reason for each in "Second batch").
- Batch 4: animation libraries (nothing they would do that CSS doesn't already), indexes and cache (the measurement shows no need).
- P20 in its full form: agreement, brief, monthly report and package menu are freelance pieces, not a subscription's.
- Batch 8: the ten web effects, Fast Anything, gstack, pstack, mattpocock/skills, the LLM Wiki pattern, Frontend Design, HyperFrames, Agent
  Browser, Find Skills, Sellbird, LinkedIn Skills, GEO SEO and youtube-to-agent (it downloads videos, rule 7 of "How to work here").
  Reasons in "Eighth batch" of the history.
- Batch 9: BLA again, Obscura, Spec Kit, the transitions.dev library and skills, and the Instagram skills. Reasons in "Ninth batch".
