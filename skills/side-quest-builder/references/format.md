# Skill import format (`side-quest-skill/1`)

One skill ladder per file, as JSON. Import it from **+ New skill** (it becomes a skill on the wishlist) or **New template** in Config (it becomes a template). The file fills in the editor so you can check and change it before saving.

The format is strict. Anything not described here is a mistake, unknown fields included, and a file with any mistake imports nothing. The app lists every mistake with where it is.

A full example is at the end. The same guide and example can be copied or downloaded from Config, under *Skill file format*.

## Skill

| Field | Required | What it is |
| --- | --- | --- |
| `format` | yes | Always `"side-quest-skill/1"`. |
| `name` | yes | The skill's name, up to 60 characters. |
| `why` | no | Why you want it, up to 300 characters. Ignored when importing a template. |
| `tags` | no | A list of words, like `["games", "strategy"]`. Up to 200 characters together. Ignored when importing a template. |
| `practice` | no | `"time"` (default) or `"count"`: how practice adds up. |
| `unit` | with `"count"` | What practice counts, like `"games"`, up to 30 characters. Only allowed with `"practice": "count"`. |
| `levels` | yes | The levels, lowest first. At least 1, at most 50. |

## Level

| Field | Required | What it is |
| --- | --- | --- |
| `name` | yes | Up to 60 characters. No two levels in a skill can share a name (case doesn't matter). |
| `description` | no | What the level means, up to 200 characters. |
| `quests` | no | The quests on this level, at most 100. |

## Quest

| Field | Required | What it is |
| --- | --- | --- |
| `title` | yes | Up to 120 characters. No two quests in the same level can share a title; different levels can. |
| `type` | yes | `"output"`: cleared by proof (a link or a note). `"rating"`: cleared by rating yourself at or above the target. `"count"`: cleared when logs add up to the target. |
| `target` | for `"count"` | `"rating"`: 1–10 (default 7). `"count"`: 1–10000, required. Not allowed on `"output"`. |
| `criterion` | no | What clears it, or what counts as one, up to 400 characters. |
| `description` | no | Flavor text, up to 600 characters. |
| `carry` | no | `"count"` quests only: `true` to start from the total of the count quest above (even in an earlier level) instead of 0. |
| `requires` | no | What must be cleared before this quest can be logged. See below. |

## Requirements

Every level is open unless its quests have requirements. Each entry in `requires` names a level, and optionally one quest in it:

```json
"requires": [
  { "level": "Rank E" },
  { "level": "Rank D", "quest": "Win a game" }
]
```

- `{ "level": "Rank E" }` means every quest on level *Rank E*. The level must be **above** the quest's own level.
- `{ "level": "Rank D", "quest": "Win a game" }` means that one quest. It must be on a level above, or **earlier** on the same level.
- Names match ignoring case. Listing the same requirement twice is a mistake.

Your rank is the highest level you have fully cleared, so a ladder without requirements lets you jump straight to the top.

## Example

```json
{
  "format": "side-quest-skill/1",
  "name": "Chess",
  "why": "Hold my own at the club",
  "tags": ["games", "strategy"],
  "practice": "count",
  "unit": "games",
  "levels": [
    {
      "name": "Rank E",
      "description": "Knows the rules.",
      "quests": [
        { "title": "Learn how every piece moves", "type": "output", "criterion": "Play a full game without help" },
        { "title": "Play 10 games", "type": "count", "target": 10, "criterion": "A full game, win or lose" }
      ]
    },
    {
      "name": "Rank D",
      "description": "Plays with a plan.",
      "quests": [
        {
          "title": "Play 50 games",
          "type": "count",
          "target": 50,
          "carry": true,
          "requires": [{ "level": "Rank E" }]
        },
        {
          "title": "Explain three openings",
          "description": "Italian, London and Sicilian.",
          "type": "rating",
          "target": 7,
          "criterion": "I can explain the idea behind each one",
          "requires": [{ "level": "Rank E", "quest": "Learn how every piece moves" }]
        }
      ]
    },
    {
      "name": "Rank S",
      "description": "Club strength.",
      "quests": [{ "title": "Beat a 1600-rated player", "type": "output", "criterion": "Link the game" }]
    }
  ]
}
```
