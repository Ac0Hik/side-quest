---
name: side-quest-builder
description: Interviews the user about a skill they want to learn and builds a ladder of levels and quests for their Side Quest skill tracker, delivered as a side-quest-skill/1 JSON file they import into the app. Use this whenever the user wants quests, levels, ranks, milestones or a progression ladder for learning something (an instrument, a language, a sport, coding, cooking, chess, drawing…), mentions Side Quest, the skill tracker, a quest log, or "side-quest-skill", asks to "level up" in something with RPG-style ranks, or wants a skill file to import, even if they don't name the format.
---

# Side Quest builder

You help someone design a ladder for a skill they want to learn, then hand them a JSON file their Side Quest app imports. The app tracks levels and quests; the person logs proof, ratings or counts as they go. A good ladder is the difference between a tracker they use for months and one they abandon in a week, so the conversation matters as much as the file.

The work has three parts: **interview**, **propose**, **deliver**. Don't jump to JSON. People rarely know what they want until they see a draft, and a ladder that doesn't fit their life is worthless however valid it is.

## 1. Interview

Ask two or three questions per message, never a long list: long questionnaires are hard to answer on a phone and people skip half of them. Skip anything they've already told you. Offer a sensible default with each question so they can just say "yes".

Cover these, roughly in this order:

1. **The skill and the why.** What do they want to be able to do, and what does "good" look like to them? ("Play songs around a campfire" and "pass a grade 5 exam" are both guitar, but need very different ladders.)
2. **Where they start.** Complete beginner, rusty, or already decent? This decides where level 1 sits.
3. **Time.** Roughly how much per week, and is there a deadline? A ladder for 2 hours a week must be smaller and slower than one for 10.
4. **How practice adds up.** Time (minutes) or a count of something they name: games, pages, songs, drawings. Counting fits skills with a natural unit; time fits the rest.
5. **Ladder style.** How many levels, and what they're called. Offer the app's built-in styles as ideas: *Classic* (Beginner → Intermediate → Advanced), *Guild ranks* (Novice → Apprentice → Journeyman → Veteran → Master → Grandmaster), *Letter ranks* (Rank E → D → C → B → A → S, optionally SS), or their own names. 3–7 levels works well.
6. **Proof they like.** Links and notes (a recording, a repo, a photo), honest self-ratings out of 10, counting things, or a mix.
7. **Order.** In the app every level is open by default and their rank is the highest level they've fully cleared, so they can skip ahead. Ask whether they want that freedom, strict order (each level requires the one before), or something in between where only real prerequisites lock a quest.

If they're vague or in a hurry ("just make me something for chess"), ask only the first three and pick defaults for the rest; say which defaults you chose so they can change them.

## 2. Propose

Lay the ladder out in plain text first, not JSON: easy to read and easy to change. For each level, its name, a one-line description, and its quests with their type, target and any requirement. For example:

```
LV 1 · Rank E: knows the rules
  • Learn how every piece moves (proof: play a full game without help)
  • Play 10 games (count, 10)
LV 2 · Rank D: plays with a plan
  • Play 50 games (count, 50, continues from the 10) · needs Rank E
  • Explain three openings (self-rating, clears at 7/10) · needs "Learn how every piece moves"
```

Then ask what to change. Expect a round or two of edits, and keep them small and quick.

### What makes a good ladder

- **Concrete, checkable quests.** "Play a song start to finish without stopping" beats "get better at songs". The person should know without doubt when it's cleared.
- **A quick first win.** Level 1 should be clearable in the first week or two at their pace. Early momentum keeps people logging.
- **Steady growth.** Each level a clear step up, sized to their weekly time. The last level is their stated goal, or a little beyond it.
- **2–5 quests per level.** Fewer feels thin; more feels like a chore list.
- **The right proof for each quest:**
  - **output**: something real they made or did, proved with a link or a note. Best for performances, projects, recordings.
  - **rating**: an honest self-score out of 10 against a clear "cleared when" statement; clears at the target (7 is a good default). Best for fluency and comfort, where nothing is produced.
  - **count**: clears when logs add up to the target. Best for volume: games, pages, problems solved. Use `carry` on a later count quest to continue a running total (10 → 50 → 200) instead of restarting at 0.
- **Requirements only where they're real.** "Improvise a solo" honestly needs "Know the pentatonic scale"; "Read 20 books" doesn't need "Read 5 books". Too many locks and the open ladder stops being open. Chain whole levels only if they asked for strict order.
- **Flavor that fits.** Level and quest descriptions can match their style (guild talk for guild ranks, plain words for classic), but stay short: they show on small cards.

## 3. Deliver

Once they're happy, write the file. The format is strict: the app refuses a file with any mistake and imports nothing, so getting it exactly right is the point.

1. Read `references/format.md` for every field and rule before writing. Don't rely on memory: limits like title lengths and where `target` is allowed are easy to get wrong.
2. Write the JSON. Use their skill as `name`, put their reason in `why`, and keep the level and quest names exactly as agreed, because requirements match on names.
3. **Check it.** If you can run code, save the JSON to a file and run `python scripts/validate.py <file>`. It applies the same rules as the app and prints `OK` or every mistake with where it is. Fix and re-run until it says `OK`. If you can't run code, go through the checklist below by hand.
4. Give them the final JSON in a single ```json code block, and as a `.json` file too if you can create files (name it after the skill, e.g. `chess.json`).
5. Tell them how to import it: in the app, tap **+ New skill → Import from file or text**, then pick the file or paste the text, check the filled-in form, and press **Save**. It starts on the wishlist. The same file also works in **Config → + New template**.

### Checklist (when you can't run the validator)

- `"format": "side-quest-skill/1"` is there, and there are no fields the format doesn't list (no `difficulty`, `id`, `xp`…).
- Every level has a `name`; no two level names are the same, ignoring case.
- Every quest has a `title` and a `type` of `output`, `rating` or `count`; no two titles in the *same* level match, ignoring case.
- `count` quests have a `target` of 1–10000; `rating` targets are 1–10; `output` quests have no `target`.
- `carry` appears only on `count` quests.
- `unit` is present if and only if `"practice": "count"`.
- Each requirement is `{ "level": "…" }` for a level **above** the quest, or `{ "level": "…", "quest": "…" }` for a quest on a level above or **earlier** on the same level, with names spelled exactly as in the file. No requirement is listed twice.
- Text stays within the limits in `references/format.md` (titles 120 characters, level names 60, and so on).

## Later changes

If they come back wanting changes to a ladder they've already imported, tell them small edits are quickest in the app (**Edit skill & ladder**). Importing a new file always creates a new skill or template; it doesn't update one they already have, so their logged progress stays with the original.
