# State of Routero's plan (memory between sessions)

**Every session starts here**, with [`OVERVIEW.md`](OVERVIEW.md). It is the one place for ideas, state and next steps: what is pending, what
waits for Matias, what was discarded. Finished work and its reasons are in [`STATUS_HISTORY.md`](STATUS_HISTORY.md): search it before proposing
or asking something again. Update this file in the same commit as the work. One session changing code at a time; everything to `test`, never
to `prod` without his order.

Last update: Jan 2 2027, tenth batch on `test`.

## What's next (in this order)

When Matias says "sigue", take the first one that isn't blocked. If all are, say so and name what unblocks the first.

| #   | What                                                            | Blocked by                    |
| --- | --------------------------------------------------------------- | ----------------------------- |
| 1   | First monthly look at Search Console, then P19 (long questions) | The date: end of January 2027 |
| 2   | Skill on getting the first customers, from one talk             | His yes or no (eighth batch)  |

## Waiting on Matias

Only what is open. Decisions already taken are in the history, under the same title; don't ask them again.

- **Publish the tenth batch** to `prod`, when he says so. No database steps.
- **Two skill cards** to save: `routero-rules` (Dec 31) and `story-reel-video` (Dec 29). Until then new chats use the previous logo.
- **Before the first paying customer:** Supabase Pro (his "not yet" of Dec 21), a lawyer's review, and P8 below. Stripe is on hold by his word.
- **Last, by his choice:** reconnect the Supabase connector so that it sees `routero-pruebas`.

## Waiting for a signal (not done before it)

| Prompt                    | Signal that triggers it                                                                                           |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| P19 Long-question SEO     | 4–6 weeks of Search Console data (end of January 2027). Without data it would be guessing                         |
| P20 Documents for billing | The first founding customer says yes. Only 3 pieces: welcome, manual invoice and reminders                        |
| P8 Re-audit of the 14     | Before switching payments on: repeat it against `routero-produccion` (the Dec 9 one was against the test project) |

## Tenth batch (Jan 2 2027, six ideas)

Source: "Routero décimo lote.md" (Matias). On `test`, not on `prod`. Nothing was installed and no account was connected.

| #   | Idea                         | Verdict                   | Reason in one line                                                                            |
| --- | ---------------------------- | ------------------------- | --------------------------------------------------------------------------------------------- |
| 1   | Systems instead of redoing   | Two new, the rest existed | Most were scripts already; missing were looking for faults on a phone and reading CI          |
| 2   | Open UI                      | Used as reference         | Three patterns adapted. Its repository has no license: nothing is copied from it              |
| 3   | Ten timing rules             | Done                      | One source: `DESIGN_SYSTEM.md` §6, with where each one applies                                |
| 4   | Nine named transitions       | Four done, five dropped   | The five have no place in Routero (below)                                                     |
| 5   | Playwright MCP               | Not added                 | It is already inside the Playwright we use; our own script says the same for far fewer tokens |
| 6   | Agent team and single screen | The difference only       | A reviewer with fresh eyes, used for real here; this file gained "Where the rest is"          |

**Systems.** How to use them is in `herramientas/README.md`. To remove one, delete its file, its line there and, for `hunt`, its entry in `app/tests/groups.js`.

| Job                                                      | Before                                                         | Now                                     |
| -------------------------------------------------------- | -------------------------------------------------------------- | --------------------------------------- |
| Look for covered buttons and cut text, 46 screens, phone | About 140,000 tokens with Playwright MCP (estimate, see below) | `hunt.mts`: 1 line if all is well, 25 s |
| Know how CI went                                         | 29 KB of JSON, about 7,400 tokens                              | `ci-status.js`: 1 line                  |

**What the hunt found, fixed:** Settings > Team was 27 px wider than a 360 px phone; sellers and drivers saw links that answered "You do not have permission"
(payments, shortages, customer import, sale, customer, catalog), now drawn without the link; and Settings > Language and > Routero website refused
everyone, the owner too, when the page was reloaded there (fixed with Matias's yes on a card, `06-permissions.js`). It now runs in CI.

**Playwright MCP against our script.** `playwright mcp` comes with the Playwright 1.63 already in `app/`, so it was tried without installing. It starts
its own Chrome, can read and write in the work folder, run code in the page, and its own README says it is not a security boundary. Measured on the local site at 390 px:
24 tools, 18,904 characters (about 4,700 tokens) loaded in every session, and 9,600 to 14,600 characters per page read. The 140,000 is 46 pages at about 3,000 tokens;
only three pages were measured. Use `npx playwright cli` (also included) for a one-off exploration; `hunt.mts` for the sweep; `look.mts` to see a screen.

**Contact form**, tried on the local site at phone size: sending it empty stops at the email field; filled in, it opens the email draft to support with the
subject and every answer. Nothing was sent.

**Transitions dropped:** text decode (delays reading), avatar fan-out (no stacked faces), toast stack (three notices at most; they now close their gap), swipe actions (rejected
Dec 21: no gesture in any list) and carousel depth (no carousel). Open UI entries looked at, descriptions only: 1502040981 Strong, 1384440144 GO Club, 1404336794 Threads, 1875271590 Swiggy.
The rolling total is not the counting number rejected on Dec 21: it lasts 0.18 s and the right amount is there from the first instant.

**Agents.** One reviewer with no context read this batch's diff: 2 minutes, about 137,000 tokens of its own and a one-page answer here. Seven faults, all real and fixed, none seen
by the tests. Worth it for a batch that touches several screens; not for a small change.

**Not checked:** a real phone or iPad, and Safari.

## Where the rest is

This file is the one place for ideas, state and next steps. What lives elsewhere, so nobody copies it here:

| What                                          | Where                                                                   |
| --------------------------------------------- | ----------------------------------------------------------------------- |
| Posts, captions and scripts, ready to publish | The publishing guide and the `instagram` folder, in the project's files |
| Small tasks of the team                       | Notion, "Routero — Tasks"                                               |
| What was finished and why                     | [`STATUS_HISTORY.md`](STATUS_HISTORY.md)                                |
| What can be run instead of done by hand       | [`herramientas/README.md`](../herramientas/README.md)                   |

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
- Batch 9: BLA again, Obscura, Spec Kit, the transitions.dev library and skills, and the Instagram skills. Reasons in "Ninth batch" of the history.
- Batch 10: Playwright MCP as a connected tool, and five of the nine named transitions. Reasons in "Tenth batch".
