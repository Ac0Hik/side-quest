# Quests import format (`side-quest-quests/1`)

Adds quests, and new levels if you want, to a skill you already have. Open the skill, tap **Edit skill & ladder**, then **IMPORT QUESTS** and pick the file or paste its text. Nothing you already have changes: the new quests are added to the editor so you can check them before pressing **Save**.

**COPY THIS LADDER**, next to IMPORT QUESTS, copies the skill's levels and quests in this format, without progress. Use it to see the exact names to match, or give it to an AI along with what you want added. Import only the **new** quests: the ones you copied already exist and would all clash.

## How a file is merged

- A level whose `name` matches one the skill has (case doesn't matter) adds its quests to the **end** of that level. That level keeps its own description; a `description` in the file is ignored.
- Any other level is **new**: it's added at the bottom of the ladder, after every level the skill has, in the order the file lists them. Move it in the editor if it belongs elsewhere.
- A new quest with the same title as a quest the level already has is **not** refused. It's flagged in the editor, and you rename it there before you can save.

Every other mistake refuses the whole file, and the app lists every mistake with where it is.

## File

| Field | Required | What it is |
| --- | --- | --- |
| `format` | yes | Always `"side-quest-quests/1"`. |
| `levels` | yes | The levels to add to or create. At least 1. With the skill's own, at most 50. |

Skill fields (`name`, `why`, `tags`, `practice`, `unit`) are not part of this format: they stay as they are.

## Level and quest

The same fields and rules as the skill format (`docs/skill-import-format.md`, also in Config under *Skill file format*):

- Level: `name` (required, up to 60 characters), `description` (new levels only), `quests`. Two entries in one file can't share a name.
- Quest: `title` and `type` (required), `target`, `criterion`, `description`, `carry`, `requires`. Two quests in one level of the file can't share a title. A level holds at most 100 quests, counting the ones it has.

## Requirements

Written as in the skill format: `{ "level": "Rank E" }` for a whole level, `{ "level": "Rank E", "quest": "Quest title" }` for one quest. They can name levels and quests the skill **already has**, as well as ones in the file. What's above is worked out on the merged ladder:

- A level must be above the quest's level. Every level the skill has is above a new level.
- A quest must be on a level above, or earlier on the same level. Quests the level already has come before the ones the file adds.

## Example

Adds to the Chess example of the skill format: one quest at the end of *Rank D*, and a new level *Rank SS* at the bottom.

```json
{
  "format": "side-quest-quests/1",
  "levels": [
    {
      "name": "Rank D",
      "quests": [
        {
          "title": "Solve 30 tactics puzzles",
          "type": "count",
          "target": 30,
          "criterion": "Any rated puzzle, solved first try",
          "requires": [{ "level": "Rank E", "quest": "Learn how every piece moves" }]
        }
      ]
    },
    {
      "name": "Rank SS",
      "description": "Tournament player.",
      "quests": [
        {
          "title": "Play a rated tournament",
          "type": "output",
          "criterion": "Link the results page",
          "requires": [{ "level": "Rank S" }]
        },
        {
          "title": "Feel calm on the clock",
          "type": "rating",
          "target": 8,
          "requires": [{ "level": "Rank SS", "quest": "Play a rated tournament" }]
        }
      ]
    }
  ]
}
```
