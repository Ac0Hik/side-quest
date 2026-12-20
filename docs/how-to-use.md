# How to use Side Quest

Side Quest is a quest log for the skills you're learning. Each skill is a ladder of **levels**, and each level holds **quests**: concrete things to do. You log proof as you go, clear quests, and rank up.

This guide walks through the app screen by screen, in the order you'll meet things.

## The four tabs

The bar at the bottom (or the side on a wide screen) has four tabs:

| Tab | What it's for |
| --- | --- |
| **QUESTS** | Home. The skills you're actively working on, with the next quest for each. |
| **WISHLIST** | Skills you want to learn later, plus paused, mastered and dropped ones. |
| **REVIEW** | A weekly look back: what you logged and which skills have gone quiet. |
| **CONFIG** | Theme, focus limits, templates, the file formats, and sync. A dot on it means a sync conflict is waiting. |

## 1. Add a skill

On **QUESTS**, tap **+ NEW SKILL**. (On **WISHLIST**, the same button parks the new skill there instead.)

1. **Name** it and say **why you want it**. The why shows on the skill's page, so you have a reason to come back to it on slow weeks.
2. Add **tags** if you like (comma-separated).
3. Choose how **practice** adds up: **time** (minutes) or a **count** of something you name, like games, pages or songs.
4. Choose **Start as**: *Active* puts it on Home; *Wishlist* parks it for later.
5. Build the **ladder** (next section), then press **Save**.

### Build the ladder

An empty ladder offers templates to start from:

- **Classic** (Beginner → Intermediate → Advanced), **Guild ranks** (Novice → … → Grandmaster) or **Letter ranks** (E → D → C → B → A → S).
- Tick *Also create count quests* to fill the levels with count quests that start small and grow toward a final goal.
- Your own templates (see *Templates* below) appear here too.

Pick one and tap **USE …**, or add levels yourself with **+ ADD LEVEL**. Then, for each level:

- Tap **+ ADD QUEST TO LEVEL n** and give the quest a title: something you'll know without doubt when it's done ("Play a song start to finish without stopping").
- Choose how the quest is proved:
  - **Output**: you made or did something. Proved with a photo, a link or a note.
  - **Self-rating**: you score yourself out of 10 against a *Cleared when* statement. It clears at the target (7 by default).
  - **Count**: clears when your logs add up to the target. A count quest can **continue** from the count quest above it, so 10 → 50 → 200 is one running total.
- Optionally add a **description** (flavor), a **Cleared when** line (the rule), and **requirements** (see *Locked quests* below).
- Use **↑ ↓** to reorder and **✕** to remove.

### Or import it from a file

Tap **IMPORT FROM FILE OR TEXT** at the top of *New skill*, then pick a `.json` file or paste its text. The file fills in the whole form as a preview. Change anything you like, then **Save**. Imported skills start on the wishlist.

A file with any mistake imports nothing. The app lists every mistake and where it is, so you can fix the file and try again. **COPY EXAMPLE** gives you a working file to start from. The full rules are in Config under *Skill file format*. You can hand them to an AI along with what you want to learn.

## 2. Work through the quests

Tap a skill on **QUESTS** to open it. You'll see:

- **Your rank**: the highest level where every quest is cleared, plus how many quests are cleared in total.
- **Each level**, marked *CLEARED*, *CURRENT*, *OPEN*, *SKIPPED* or *LOCKED*.
- **The next quest**, with a **LOG** button. It's the first open quest from the bottom of the ladder.

On a long ladder:

- **Cleared levels fold** to one line, like *LV 1 · NOVICE · CLEARED · 5/5 ▸*. Tap it to open the level and tap it again to fold it. They're folded again each time you open the skill.
- **Cleared quests stay in place, dimmed and struck through**, so a level always reads in order and what's left stands out.
- **The level bar** stays pinned at the top while you scroll, with each level's header pinned right under it, so only the quests move. It starts with **ALL**, then has one chip per level: ✓ for cleared, accent for the current level, dashed for locked. Tap a level's chip to scroll to it (a folded level opens), and **ALL** to go back to the top. As you scroll, the chip of the level you're in fills in, and ALL fills while you're above the first level.

Tap any quest to open it: its description, what clears it, everything logged on it, and (for ratings) a trend line. Tapping also **highlights** it in place of the next quest on its level, and the **LOG** button moves to it, so that's how you log any quest. Cleared and locked quests highlight too, without a LOG button. Other levels keep their default highlight.

### Log progress

The log screen depends on the quest:

- **Output**: tap **+ ADD PHOTO** to take a picture or pick one from your gallery (add as many as you like, and remove any with ✕). You can also add a **proof link** (a recording, a repo…) and a **note**. Any one of the three is enough.
- **Self-rating**: tap a number from 1 to 10. Numbers at or above the target are highlighted, and your last rating is shown underneath.
- **Count**: enter how many, with an optional note. You'll see how far along you are.

Every log can be **backdated** with *When* (never future-dated). On a time skill it can also record **how long** it took, which counts as practice. Press **Save** and a message tells you what changed: *Quest cleared*, *Rank up · …*, or *Skill mastered*.

Tap a photo on a quest to see it full screen.

### Jump ahead, or follow the order

Every level is open by default. If you're already past the basics, clear a higher level's quests directly: your rank jumps there, and the levels below are marked **SKIPPED**. They keep their quests and progress, and you can go back to them any time.

### Locked quests

Some quests really do need others first. In the editor, a quest's **requirements** can name a whole level above it, or one specific quest above or earlier on the same level. Until those are cleared, the quest shows **LOCKED · NEEDS …** and can't be logged.

- **MAKE EACH LEVEL REQUIRE THE ONE BEFORE** turns the whole ladder into strict order in one tap.
- If a requirement stops being cleared (for example, you reopen it), the quest locks again but keeps its progress.

### Practice sessions

Under the levels, **PRACTICE** logs time (or counts) that isn't a specific quest: "practised scales for 20 minutes". It shows how much you've put in. It's *context, not progress*: practice never clears quests.

### Fix a mistake

**FULL HISTORY · EDIT OR FIX LOGS** lists everything logged on the skill, with filters by kind and date. Tap an entry to edit it: change its rating, amount, photos, link, note, minutes or date, then **SAVE FIX**. **DELETE** (tap twice) removes it. If a fix leaves a quest below its bar, the quest reopens.

To undo a clear on purpose, open the quest and tap **REOPEN** (tap again to confirm).

## 3. Change a skill as you go

**EDIT SKILL & LADDER** on the skill's page opens the same editor. Rename things, add or move levels and quests, or change targets. Your logged progress stays. The app warns you before a save that would remove logged entries, clear quests, or drop requirements.

### Add a new quest series

Came up with a new set of quests partway through? Use **IMPORT QUESTS** in the editor:

1. Tap **COPY THIS LADDER**. It copies the skill's levels and quests, without progress, in the import format. Use it to see the exact level names, or paste it to an AI with a request like "add a quest series about X to this ladder".
2. Write (or get) a file with only the **new** quests, then **IMPORT QUESTS** and pick or paste it.
3. Quests for a level you already have go to the **end of that level**. A level name you don't have yet becomes a **new level at the bottom**, which you can move. New quests can require levels and quests you already have.
4. If a new quest has the same title as one already on that level, it's **flagged** in the editor. Rename it, then **Save**.

The full rules are in Config, under *Skill file format → Quests guide*.

## 4. Stay focused

- **Active skill slots** (Config → *Focus*): how many skills can be active at once, 3 by default. Activating one more asks you to pause one first. You can still choose **ACTIVATE ANYWAY**: it's a nudge, not a wall.
- **Flag as stalled after** (Config → *Focus*): after this many days without quest progress, a skill is flagged as stalled. Each skill can override it in its editor (its own number of days, or never).
- **Only active skills can log progress.** Paused and wishlist skills show their ladder but no LOG buttons.

### The weekly review

**REVIEW** covers the last 7 days:

- What you logged, and how many quests you cleared.
- **NEEDS A DECISION**: stalled skills, each with **KEEP** (hide it from this list for 7 days), **PAUSE** or **DROP**.
- **NOTHING LOGGED THIS WEEK**: active skills that went quiet.

### A skill's life

At the bottom of a skill's page you can move it between states:

| State | Means | How to get there |
| --- | --- | --- |
| **Active** | On Home; you can log. | *ACTIVATE*, *RESUME* or *REACTIVATE* |
| **Wishlist** | Waiting for later. | Start it there, or *TO WISHLIST* |
| **Paused** | On hold, progress kept. | *PAUSE* |
| **Mastered** | Done. | *MASTERED*, or **Mark mastered** once every quest is cleared. It's never automatic. |
| **Dropped** | Not for you after all. | *DROP* |

Everything except Active lives on the **WISHLIST** tab, with the archive (paused, mastered, dropped) below the wishlist itself.

## 5. Templates

A template is a reusable ladder: levels and quests, with no progress.

- On a skill's page, **SAVE LADDER AS TEMPLATE** copies its ladder into a new template.
- **Config → + NEW TEMPLATE** builds one from scratch, or imports one from a skill file.
- **Config → My templates** lists yours; tap one to edit or delete it.
- Your templates appear in the picker whenever a skill's ladder is empty. A skill made from a template is a copy: changing the template later doesn't change the skill.

## 6. Use it on two devices

Each device keeps its own copy of your data. **Config → Sync with another device** keeps them together:

- **Cloud sync (GitHub)**, recommended. Create a *private* GitHub repo and a fine-grained token for it, paste both on each device, and the app syncs on its own: when it opens, when you come back to it, and shortly after each change. Proof photos sync through it too.
- **Manual sync (file)**: export a sync file on one device, import it on the other, then the other way round. Files carry your logs but not photos.

Logging on both devices between syncs merges on its own. Only when both devices changed the same thing, or one deleted something the other logged on, does the app ask you to choose: the Config tab shows a dot, and the Sync screen lists the **conflicts** to resolve.

The exported sync file is also your **backup**.

## 7. Make it yours

- **Theme** (Config): three color themes, chosen per device.
- **Version** (Config): which version you're running, with its commit and build time.

## Quick answers

- **Why can't I log this quest?** The skill isn't active, or the quest is locked: it shows **LOCKED · NEEDS …**.
- **Why did my rank jump?** You cleared every quest of a higher level. Rank is the highest fully cleared level.
- **I logged the wrong thing.** *Full history* → tap the entry → fix it → **SAVE FIX**.
- **A photo says "NOT ON THIS DEVICE".** It was taken on another device and hasn't synced here yet. Turn on cloud sync on both devices.
- **My import was refused.** Read the list under *Nothing was imported*: each line says where the mistake is.
