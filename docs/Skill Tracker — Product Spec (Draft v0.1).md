# Skill Tracker — Product Spec (Draft v0.1)

Nov 11, 2026 · @achik

## Overview

A personal app for tracking the skills I want to learn and am learning. Progress is shown through levels and milestones, with proof given as either an output or a self-rating. It runs on my Windows PC and my iPhone, and the two sync.

**Problem.** I want to learn many things at once. I have no single place that shows what I'm learning, how far I've come, and what I've dropped. General tools (Notion, Trello, ClickUp) feel like corporate project management, not personal growth.

**Guiding principles**

- **Personal over general.** Built for one person. It will change over months as I learn what I actually want from it. v1 can be plain on purpose.
- **Fun, not corporate.** It should feel like a hobby or game log, not a task board. Visual direction: a futuristic quest log, where skills level up and milestones are quests, in three switchable color themes (Lime HUD, Neon grid, Ultraviolet).
- **Progress means evidence.** Being "done" means a milestone was met, not that time was spent.
- **Focus by design.** The tool helps me pick fewer things, not just track more.
- **My data stays mine.** Stored locally first. No account and no third-party service required for the core app.

## User and platforms

One user (me), on two devices: a Windows PC and an iPhone. Proposed approach: **one web app (PWA) used on both**, each device keeping its own local copy of the data.

| Device | How it runs | Where data lives |
| --- | --- | --- |
| Windows PC | Installed as an app from Edge or Chrome (PWA) | Browser local database (IndexedDB) on the PC |
| iPhone | Added to the Home Screen from Safari (PWA) | Local database on the phone |

**Why a PWA:** a native iPhone app without the App Store means a $99/year developer account or re-signing the app every 7 days. A PWA avoids both and keeps a single codebase for both devices.

**Constraints this brings**

- A PWA has to be served over HTTPS to install. The simplest fix is to host only the app's *code* on a free static host (like GitHub Pages). My data never leaves my devices, because hosting the code doesn't share the data.
- iOS can clear a web app's storage in rare cases. Sync with the PC also acts as the backup, plus a manual export (JSON file) from day one.
- No background sync on iOS. Syncing happens while the app is open.

## Core concepts and data model

A **Skill** has ordered **Levels**. Each Level has **Milestones**. You reach a Level by completing all of its Milestones. Every Milestone says up front what counts as proof.

&#91;embedded content: data model · skill → levels → milestones\]

Example: Level 1 of Spanish is reached once both of its milestones are done, each proven its own way.

| Entity | What it is | Key fields |
| --- | --- | --- |
| Skill | Something I want to learn (Spanish, guitar, Rust) | name, why I want it, category/tags, state, created date |
| Level | A rung on the skill's ladder (Beginner, Conversational...) | name, order, description |
| Milestone | A concrete achievement inside a level | title, evidence type, completion criterion, status |
| Evidence | Proof attached when a milestone is completed | type, link/file/note, or a rating 1–10, date |
| Session | A logged bit of practice (optional, for context) | skill, date, duration, note |

**Evidence types (chosen per milestone)**

- **Output:** a link, file or note that proves it ("recorded myself playing the song," "pushed the repo").
- **Self-rating:** I score myself against a written criterion ("Can order food without English: 7/10"). The milestone counts as done once I reach a target score I set.

**Skill states:** Wishlist → Active → Paused → Mastered or Dropped. A skill can move between Active and Paused any number of times.

**Progress shown:** current level, milestones done in that level (e.g., 3 of 5), plus a history of every completed milestone and rating over time. Session time is shown as context, never as progress.

## Focus mechanics

The tool should help me learn fewer things well, not log many things badly.

- **Wishlist:** an unlimited parking spot for "someday" skills. These don't show on the main screen.
- **Active cap:** I set a limit on Active skills (default 3). Activating one more asks me to pause one first. It's a soft limit, and I can override it.
- **Weekly review:** a screen that shows, for the past 7 days, what I logged, which active skills got nothing, and a prompt to keep, pause or drop each stalled skill.
- **Stall indicator:** an Active skill with no milestone progress for N days (default 14) is flagged.

## Sync design

Every change is stored as an **event**, an entry in a log that is only ever added to and never edited. Syncing means swapping the events the other device is missing. Because two lists of new entries can always be combined, logging on both devices almost never creates a conflict.

**How it works**

1. Each action creates an event with a unique ID, the device, a timestamp and the change. Examples: "rated Spanish/M3 at 6," "completed Guitar/M2 with link X," "renamed skill to Rust."
2. On sync, each device sends the events the other hasn't seen.
3. Each device replays all events in timestamp order to rebuild the current state.

**Worked example.** Between syncs, the phone logs "rated Spanish/M3: 6" and the PC logs "completed Guitar/M2." After sync, both devices hold both events. Nothing was overwritten, and there was nothing to choose between.

**When there IS a conflict.** Only when both devices changed the *same field* of the *same thing*.

| Situation | Result |
| --- | --- |
| Logged progress on both devices, any skills | Auto-merged, no prompt |
| Edited *different* fields of the same skill (name on phone, tags on PC) | Auto-merged, no prompt |
| Edited the *same* field on both (renamed a skill differently on each) | Conflict screen: both versions side by side, I pick one (like a git merge) |
| Completed a milestone on one device that was deleted on the other | Conflict screen: keep the milestone with its evidence, or confirm the delete |
| Rated the same milestone on both | Both ratings kept as history; the latest counts as current |

**Transport (to be decided).** How the two devices reach each other is still open. The event design works with any of these:

| Option | How | Trade-off |
| --- | --- | --- |
| Sync server on the PC + private network (e.g., Tailscale) | The PC runs a tiny sync service; the phone connects from home or anywhere | Instant sync when the PC is on; one extra app to install. Plain home Wi-Fi alone runs into iPhone HTTPS rules |
| Manual file swap | Export a sync file, move it by AirDrop or iCloud, import it on the other side | Zero setup; tedious if done often |
| Small cloud relay | Encrypted events go through a tiny hosted store | Works with the PC off; data passes through a third party (encrypted) |

## Core screens and flows

| Screen | Purpose |
| --- | --- |
| Home | Active skills only: current level, progress in that level, days since last progress |
| Skill detail | Ladder of levels and milestones, evidence history, rating trend |
| Log progress | The fastest path, reachable from Home in at most 2 taps: pick milestone → add a rating or attach output → save |
| Skill editor | Create or edit a skill, its levels and milestones, and each milestone's evidence type and target |
| Wishlist | Parked skills; promote to Active (respecting the cap) |
| Weekly review | Last 7 days summary + keep / pause / drop prompts |
| Sync | Sync now, last sync time, conflicts to resolve |
| Settings | Theme picker, active cap, stall threshold, export/import JSON |

**Key flow: logging on the phone.** Open app → tap an Active skill → tap the next milestone → enter rating or paste a link → save. The goal is under 20 seconds.

**Themes.** Every color comes from a theme's design tokens (background, card, edge, accent, quest label, progress, warning, text, muted). No screen hard-codes a color. Each theme must keep body text at 4.5:1 contrast or better. Glow effects stay limited to screen titles and the active nav tab.

Final design: [Skill Tracker — Final Design (Quest log)](https://claude.ai/artifact/NzUNgChwZowTPfmk1hAH5G). Full rules in **Visual design** below.

## Visual design

The app uses a futuristic quest-log style: skills level up, milestones are called quests, and the user picks one of three dark themes. The reference is the [final design canvas](https://claude.ai/artifact/NzUNgChwZowTPfmk1hAH5G). Its clickable iPhone screen covers every screen in this spec and the theme switch.

**Theme tokens.** Every color in the app comes from these tokens. No component hard-codes a color. Lime HUD is the default.

| Token | Used for | Lime HUD | Neon grid | Ultraviolet |
| --- | --- | --- | --- | --- |
| bg | App background | #0E1016 | #070B18 | #0C0A17 |
| card | Cards, inputs | #161922 | #0F1528 | #16122A |
| edge | Card borders, dividers | #2C3142 | #22305A | #30285A |
| accent | Titles, level badge, primary button, active tab | #C6F432 | #3DE0FF | #B79CFF |
| onAccent | Text on accent fills | #0E1016 | #070B18 | #0C0A17 |
| label | "QUEST" label, Log button, current-level marker | #C6F432 | #FF4FA3 | #5CF2B5 |
| xp | Filled progress segments, cleared items | #C6F432 | #3DE0FF | #5CF2B5 |
| xpOff | Empty progress segments | #262A38 | #1C2547 | #2A2350 |
| warn | Stalled skill border and text | #FF8A5B | #FFB547 | #FF7A8A |
| text | Body text | #ECEEF5 | #EAF2FF | #EFEAFF |
| muted | Secondary text, mono labels | #9AA0B4 | #8E9BC2 | #A39BC6 |
| dim | Locked levels, future quests | #7E8499 | #7884AA | #8C84B0 |
| nav | Bottom bar background | #0B0D12 | #050813 | #090713 |
| glow | Top-of-screen radial glow | accent at 14% | #FF4FA3 at 16% | accent at 18% |
| grid | 24 px background grid lines | accent at 4.5% | accent at 5% | accent at 5% |

**Typography** (Google Fonts)

| Role | Font | Size / weight | Style |
| --- | --- | --- | --- |
| Screen title | Chakra Petch | 34 px / 700 | Uppercase, 1 px letter-spacing, accent color, soft glow |
| Skill name | Chakra Petch | 22 px / 700 | Uppercase |
| Labels, footers, nav | JetBrains Mono | 11–12 px / 700 | Uppercase, 1–2 px letter-spacing |
| Body | Inter | 13–15 px / 400–500 | Sentence case |

**Components**

- **Skill card:** 1 px border in `edge` (or `warn` when stalled), corners cut at 18 px (top-right and bottom-left). Inside: hexagon level badge (54 × 60, `accent` fill), name, status line, segmented progress bar, next quest, mono footer ("3/5 CLEARED · 2 QUESTS TO LV 3").
- **Progress bar:** one segment per quest in the current level, 10 px tall, slanted −24°, 5 px gap; filled = `xp`, empty = `xpOff`.
- **Level block (skill page):** current level bordered in `accent`; status tag CLEARED / CURRENT / LOCKED. Each quest has a 18 px diamond marker: filled `xp` = cleared, `label` outline = next, `xpOff` outline = later.
- **Buttons:** primary = `accent` fill with cut corners; Log = `label` fill, slanted parallelogram; secondary = 1 px outline. All touch targets 44 px or larger.
- **Rating picker:** 2 rows of 5 buttons, 52 px tall; scores at or above the target get a `label` outline; the chosen score fills with `accent`.
- **Toast:** `accent` fill, uppercase Chakra Petch, shown about 2.5 s ("QUEST CLEARED", "LEVEL UP · FLUENT").
- **Bottom nav:** 4 tabs (Quests, Wishlist, Review, Config); active tab = `accent` text plus a 3 px glowing bar above.

**Wording.** Skill = skill (unchanged). Milestone = "quest" in the UI. Completing one = "cleared". Reaching a new level = "Level up". Data stays named Skill / Level / Milestone in code.

**Rules**

- Glow appears only on screen titles and the active nav tab.
- Body text keeps a 4.5:1 contrast ratio or better in every theme. Check each new theme before adding it.
- No fake iOS status bar; leave about 56 px of top padding for the real one.
- The PC version uses the same tokens and components, laid out wider (sidebar navigation, cards in a grid). It has not been mocked up in this style yet.

## Scope

Build in phases. Each phase must be used for real for a few weeks before the next one starts. That usage is how "personal" and "fun" get defined.

| Phase | Includes | Done when |
| --- | --- | --- |
| 1 — Core, PC only | Skills, levels, milestones, both evidence types, skill states, Home, Skill detail, Log progress, JSON export/import. Event log as the storage format from day one. Three color themes built on shared design tokens, switchable in Settings | I've tracked 3 real skills for 2+ weeks |
| 2 — Phone + sync | PWA on iPhone, chosen sync transport, conflict screen | I've logged on the phone and synced 10+ times with no data loss |
| 3 — Focus | Active cap, Wishlist screen, stall indicator, weekly review | I've used the weekly review 4 weeks in a row |
| 4 — Make it mine | Visual identity, "fun" features, custom views, based on what phases 1–3 taught me | Open-ended |

**Out of scope (for now):** multiple users, sharing, social features, AI suggestions, calendar or reminder integrations, native App Store apps.

**Why the event log ships in Phase 1, before sync exists:** retrofitting it later means migrating all my data. Building it in from the start costs little.

## Success criteria

The tool works if, 3 months after Phase 1:

- I still open it at least 3 times a week without forcing myself.
- Every Active skill has at least one completed milestone per month, or I have consciously paused it.
- No progress data has been lost to sync, device change or iOS storage clearing.
- Logging progress on the phone takes under 20 seconds.

## Open questions and assumptions

**Open questions**

- [ ] **What makes it "fun"?** Streaks, XP, visual skill trees, badges, a journal feel? Look is picked (futuristic quest log). Still open: which mechanics actually keep me coming back. Revisit after Phase 1.
- [ ] **Sync transport:** PC server + private network, manual file swap, or cloud relay?
- [ ] **Can a milestone mix evidence types** (output *and* a rating)? Currently one type per milestone.
- [ ] **Templates:** start each skill from a blank ladder, or offer a default (Beginner / Intermediate / Advanced)?
- [ ] **Who maintains it long-term?** Claude builds it; the tech stack should stay mainstream so any future session or developer can pick it up.

**Assumptions (not yet verified)**

- A PWA on iPhone is good enough day to day. Test this early with a throwaway prototype.
- I'll write clear completion criteria when creating milestones. If that feels like a chore, the self-rating model breaks down.
- Logging is quick enough that I actually do it. If not, nothing else matters.
