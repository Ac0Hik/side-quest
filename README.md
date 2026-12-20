# Skill Tracker

A personal quest log for the skills I'm learning. One web app (PWA) for the Windows PC and the iPhone; each device keeps its own copy of the data and the two sync by swapping a file.

New here? [How to use the app](docs/how-to-use.md) walks through it screen by screen. The spec and the visual design live in [`docs/`](docs/). This README covers how to run it and how the code is laid out.

## Run it

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # unit + app tests
npm run build      # typecheck, then production build into dist/
npm run preview    # serve dist/ at http://localhost:4173
```

Needs Node 20.19+ or 22.12+.

## Install it

**Windows PC.** Run `npm run build` and `npm run preview`, open `http://localhost:4173` in Edge or Chrome, then use *Install app* in the address bar. Or install it from the hosted copy below.

**iPhone.** A PWA has to come from HTTPS, so the code (never the data) is hosted on GitHub Pages:

1. Push this repo to GitHub.
2. In the repo: Settings → Pages → Source: **GitHub Actions**. The workflow in `.github/workflows/deploy.yml` builds and publishes on every push.
3. Open the Pages URL in Safari → Share → **Add to Home Screen**.

Data is tied to the address the app was installed from. `localhost:4173` and the Pages URL are two separate copies; pick one per device and stay on it.

## Sync and backup

**Cloud sync (GitHub).** Config → *Sync with another device* → *Cloud sync*. Create a private repo for the data and a fine-grained token limited to that repo with *Contents: Read and write*, then paste both on each device. The app keeps one file, `skill-tracker-events.json`, in that repo: it pulls and merges when the app opens or comes back to the foreground, and pushes a couple of seconds after each change. Public repos are refused. The token is stored in that device's browser only (`src/store/github.ts`).

**Manual sync (file).** Config → *Sync with another device*.

1. Export a sync file on device A and send it to device B (AirDrop, iCloud, USB).
2. Import it on B. B now has everything from A.
3. Export on B and import on A to bring B's changes back.

Importing only ever adds what is missing, so importing the same file twice is harmless. The same file is the backup: *Export JSON* in Config.

Logging progress on both devices between syncs merges on its own. A conflict screen appears only when both devices changed the same field of the same thing, or one deleted something the other logged progress on.

## How it works

Every change is an **event** appended to a log that is never edited (`src/core/types.ts`). The current state is rebuilt by replaying all events in timestamp order (`src/core/reducer.ts`). Syncing is exchanging the events the other side is missing (`src/core/log.ts`).

Each event records what its device had already seen (`vv`). Two edits to the same field conflict only when neither device had seen the other's edit. Resolving a conflict is just one more event.

```
src/
  core/        pure logic, no browser APIs
    types.ts       events and derived state
    reducer.ts     replay events → state + conflicts
    log.ts         stamping events, merging, export file format
    selectors.ts   level progress, stall flag, weekly review
    actions.ts     skill editor → smallest set of events
    format.ts      dates, durations, safe links
  store/       IndexedDB (db.ts) and the React store (store.tsx)
  screens/     Home, SkillDetail, LogProgress, SkillEditor, Wishlist, Review, Settings, Sync
  ui/          shared components, hash router, toast, file transfer
  themes.ts    the three themes' design tokens
  styles.css   all styling, written against the tokens
tests/         one test per row of the spec's sync table, plus app flows
```

Naming: code says Skill / Level / Milestone; the UI says skill / level / quest.

## Themes

All colors come from the tokens in `src/themes.ts`. To add a theme, add an entry there and to `THEME_ORDER`, then run `npm test`: it checks 4.5:1 contrast for the new theme and fails if any color is hard-coded elsewhere.

## Decisions made where the spec was open

| Question | What the app does |
| --- | --- |
| Sync transport | Manual file swap. Zero setup; the event log works unchanged with a server or relay later. |
| Mixed evidence types | One type per milestone. |
| Templates | Blank ladder, with a one-tap Beginner / Intermediate / Advanced starter. |
| Output proof | A photo, a link or a note; any one is enough. Photos are shrunk to 1600px JPEGs and kept in their own IndexedDB store, never in the event log. With cloud sync on they upload to `photos/` in the data repo and download on other devices; sync files carry logs only. Deleting a log leaves its photos stored. |
| Self-rating | A quest stays cleared once a rating meets the target. *Reopen* on the quest undoes it. |
| Count proof | Each log adds 1 (or more); the quest clears when the total reaches its target. Lowering the target to what's logged clears it; raising it never reopens a cleared quest. |
| Templates | An empty ladder offers built-in rank sets (classic, guild, letter E–SS), optionally with generated count quests (gentle start), plus your own templates. Save any skill's ladder as a template; edit templates in Config. Skills made from a template are copies. |
| Continue count | A count quest can start from the nearest count quest above it (even in an earlier level) instead of 0, making a running total. |
| Fixing logs | Every log can be edited or deleted from Full history; fixes are new events, nothing stored is rewritten. A quest a fix leaves short of the bar it cleared at reopens. |
| Log dates | Logs default to now and can be backdated, never future-dated. |
| Stall per skill | Each skill uses the global stall setting, its own number of days, or never. |
| Practice unit | Each skill counts practice in time or in a unit it names ("games"). Quest logs add to practice (minutes if given, or their count); practice never adds to quests. Switching to count counts each past timed session as 1; nothing stored is rewritten. |
| Logging | Only Active skills can log progress. |
| Theme | Chosen per device, not synced. Active cap and stall threshold are synced. |
| Stall clock | Counts from the last rating or output, or from when the skill was last activated. Sessions don't reset it. |
| "Keep" in the review | Hides the skill from *Needs a decision* for 7 days. The Home card still shows it as stalled. |
| Mastered | Clearing every quest offers *Mark mastered*; it is never automatic. |
| Level order | Every level is open; you can log any quest. A quest can require earlier levels or quests, set in the editor, and stays locked until they are cleared. Requirements only point up the ladder, so they can't loop. *Make each level require the one before* restores strict order. Skills from before 1.2.0 keep their order: each quest needs the nearest level above it. |
| Import | *+ New skill* and *New template* can import one skill ladder from a JSON file or pasted text ([format](docs/skill-import-format.md), [example](docs/skill-import-example.json); both can be copied or downloaded from Config). The format is strict: any mistake imports nothing and every mistake is listed. A valid file fills the editor as a preview; imported skills start on the wishlist. |
| Import quests | *Edit skill & ladder* can import more quests into a skill you have ([format](docs/quests-import-format.md), [example](docs/quests-import-example.json)). Levels match by name: quests go to the end of a level the skill has, other levels are added at the bottom. Requirements can name what the skill already has. A title the level already has is flagged in the editor to rename before saving; any other mistake imports nothing. *Copy this ladder* copies the skill's levels and quests in the same format, without progress. Skills only, not templates. |
| Rank | Your rank is the highest level with every quest cleared, even if levels below it are still open; those show as *Skipped* and keep their progress. The next quest is the first open one from the bottom. |

## Versioning

The release version lives in `package.json` (`major.minor.patch`, starting at 1.0.0) and shows at the bottom of Config with the commit and build time, e.g. `v1.0.0 · d64d400 · DEC 6 2026 · 20:15`. Bump it in the commit that ships the change:

- **Major**: something an older device can no longer read or sync safely.
- **Minor**: a new feature (new events are fine; older devices keep and ignore them).
- **Patch**: fixes and small tweaks.

## Icons

`npm run icons` redraws the PNGs in `public/icons/` (script in `scripts/gen-icons.mjs`, no dependencies).

## Copyright

Made by ac0hik, for ac0hik. © 2026 ac0hik. All rights reserved; see [`LICENSE`](LICENSE). The code is public only so GitHub Pages can host it.
