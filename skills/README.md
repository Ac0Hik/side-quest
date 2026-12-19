# Claude skills

## side-quest-builder

Interviews you about a skill you want to learn, proposes a ladder of levels and quests that fits your goal, starting point and weekly time, then writes a `side-quest-skill/1` JSON file to import with **+ New skill → Import from file or text**.

- `SKILL.md`: the interview, how to design good quests, and how to deliver the file.
- `references/format.md`: the format guide, an exact copy of [`docs/skill-import-format.md`](../docs/skill-import-format.md).
- `scripts/validate.py`: checks a file with the same rules as the app's importer, so it imports first time.

The tests (`tests/builder-skill.test.ts`) fail if the guide copy drifts from the app's, or if the checker and the app ever disagree about a file. After changing the format, update `docs/skill-import-format.md`, copy it to `references/format.md`, and update `validate.py` to match `src/core/importer.ts`.

### Install in the Claude app

1. Zip the `side-quest-builder` folder, so the zip holds `side-quest-builder/SKILL.md` and its other files.
2. In Claude, open **Settings → Capabilities**, make sure **Code execution and file creation** is on (the skill uses it to run the checker), then under **Skills** choose **Upload skill** and pick the zip.
3. Start a chat with something like "build me a guitar ladder for Side Quest". Updating the skill later means uploading the new zip.
