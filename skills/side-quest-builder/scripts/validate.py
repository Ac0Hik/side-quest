"""Checks a side-quest-skill/1 file with the same rules as the Side Quest app's importer.

Usage: python validate.py <file.json>   (or pipe the text in on stdin)
Prints OK, or every mistake with where it is, and exits 1 if there are any.
Mirrors src/core/importer.ts; the app's tests keep the two in step.
"""

import json
import re
import sys

FORMAT = "side-quest-skill/1"
MAX = {"name": 60, "why": 300, "tags": 200, "unit": 30, "levelName": 60, "levelDescription": 200,
       "title": 120, "description": 600, "criterion": 400}
LEVELS_MAX = 50
QUESTS_MAX = 100
REQUIRES_MAX = 50
COUNT_MAX = 10000


def unfence(text):
    m = re.match(r"^\s*```[a-zA-Z]*\s*\n([\s\S]*?)\n\s*```\s*$", text)
    return m.group(1) if m else text


def same(a, b):
    return a.strip().lower() == b.strip().lower()


def is_int(v):
    # JSON has one number type: 7.0 is as whole as 7, as it is in the app.
    if isinstance(v, bool):
        return False
    return isinstance(v, int) or (isinstance(v, float) and v.is_integer())


def length(s):
    """Length as the app counts it (UTF-16 units: an emoji counts as 2)."""
    return len(s.encode("utf-16-le")) // 2


def validate(text):
    try:
        data = json.loads(unfence(text))
    except ValueError:
        return ["This is not valid JSON. Check for missing commas, quotes or brackets."]

    errors = []

    def fail(where, what):
        errors.append(f"{where}: {what}" if where else what)

    def unknown(o, allowed, where):
        for k in o:
            if k not in allowed:
                fail(where, f'unknown field "{k}"')

    def field(o, key, limit, where, required):
        if key not in o:
            if required:
                fail(where, f'"{key}" is missing')
            return ""
        v = o[key]
        if not isinstance(v, str):
            fail(where, f'"{key}" must be text')
            return ""
        if required and not v.strip():
            fail(where, f'"{key}" is empty')
        if length(v.strip()) > limit:
            fail(where, f'"{key}" is longer than {limit} characters')
        return v.strip()

    if not isinstance(data, dict):
        return ["The file must be one JSON object, starting with {."]
    unknown(data, ["format", "name", "why", "tags", "practice", "unit", "levels"], "")
    if data.get("format") != FORMAT:
        fail("", f'"format" must be "{FORMAT}"')

    field(data, "name", MAX["name"], "", True)
    field(data, "why", MAX["why"], "", False)

    if "tags" in data:
        tags = data["tags"]
        if not isinstance(tags, list) or not all(isinstance(t, str) and t.strip() for t in tags):
            fail("", '"tags" must be a list of words, like ["games"]')
        elif length(", ".join(t.strip() for t in tags)) > MAX["tags"]:
            fail("", f'"tags" are longer than {MAX["tags"]} characters together')

    practice = "time"
    if "practice" in data:
        if data["practice"] in ("time", "count"):
            practice = data["practice"]
        else:
            fail("", '"practice" must be "time" or "count"')
    field(data, "unit", MAX["unit"], "", practice == "count")
    if practice == "time" and "unit" in data:
        fail("", '"unit" is only for "practice": "count"')

    levels = data.get("levels")
    if not isinstance(levels, list) or len(levels) == 0:
        fail("", '"levels" must be a list with at least one level')
        return errors
    if len(levels) > LEVELS_MAX:
        fail("", f"at most {LEVELS_MAX} levels")

    level_names = [l["name"] if isinstance(l, dict) and isinstance(l.get("name"), str) else "" for l in levels]
    quest_titles = [
        [q["title"] if isinstance(q, dict) and isinstance(q.get("title"), str) else "" for q in l["quests"]]
        if isinstance(l, dict) and isinstance(l.get("quests"), list) else []
        for l in levels
    ]

    def first(names, name):
        return next((i for i, n in enumerate(names) if same(n, name)), -1)

    for li, rl in enumerate(levels):
        lw = f"Level {li + 1}"
        if not isinstance(rl, dict):
            fail(lw, 'must be an object with a "name"')
            continue
        unknown(rl, ["name", "description", "quests"], lw)
        lname = field(rl, "name", MAX["levelName"], lw, True)
        if lname and first(level_names, lname) < li:
            fail(lw, f'another level is already called "{lname}"')
        field(rl, "description", MAX["levelDescription"], lw, False)

        if "quests" in rl and not isinstance(rl["quests"], list):
            fail(lw, '"quests" must be a list')
        quests = rl["quests"] if isinstance(rl.get("quests"), list) else []
        if len(quests) > QUESTS_MAX:
            fail(lw, f"at most {QUESTS_MAX} quests per level")

        for mi, q in enumerate(quests):
            qw = f"{lw}, quest {mi + 1}"
            if not isinstance(q, dict):
                fail(qw, 'must be an object with a "title" and a "type"')
                continue
            unknown(q, ["title", "description", "type", "criterion", "target", "carry", "requires"], qw)
            title = field(q, "title", MAX["title"], qw, True)
            if title and first(quest_titles[li], title) < mi:
                fail(qw, f'another quest in this level is already called "{title}"')
            field(q, "description", MAX["description"], qw, False)
            field(q, "criterion", MAX["criterion"], qw, False)

            qtype = "output"
            if q.get("type") in ("output", "rating", "count"):
                qtype = q["type"]
            else:
                fail(qw, '"type" must be "output", "rating" or "count"')

            if qtype == "count" and "target" not in q:
                fail(qw, '"target" is missing (how many clears it)')
            elif qtype == "output" and "target" in q:
                fail(qw, '"target" is only for "rating" and "count" quests')
            elif "target" in q:
                lo, hi = (1, COUNT_MAX) if qtype == "count" else (1, 10)
                t = q["target"]
                if not is_int(t) or t < lo or t > hi:
                    fail(qw, f'"target" must be a whole number from {lo} to {hi}')

            if "carry" in q:
                if not isinstance(q["carry"], bool):
                    fail(qw, '"carry" must be true or false')
                elif q["carry"] and qtype != "count":
                    fail(qw, '"carry" is only for "count" quests')

            if "requires" in q and not isinstance(q["requires"], list):
                fail(qw, '"requires" must be a list')
            reqs = q["requires"] if isinstance(q.get("requires"), list) else []
            if len(reqs) > REQUIRES_MAX:
                fail(qw, f"at most {REQUIRES_MAX} requirements")
            seen = []
            for ri, r in enumerate(reqs):
                rw = f"{qw}, requirement {ri + 1}"
                if not isinstance(r, dict) or not isinstance(r.get("level"), str) or ("quest" in r and not isinstance(r["quest"], str)):
                    fail(rw, 'must look like { "level": "Rank E" } or { "level": "Rank E", "quest": "Quest title" }')
                    continue
                unknown(r, ["level", "quest"], rw)
                j = first(level_names, r["level"])
                if j == -1:
                    fail(rw, f'there is no level called "{r["level"].strip()}"')
                    continue
                if "quest" not in r:
                    if j >= li:
                        fail(rw, f'level "{r["level"].strip()}" is not above this quest')
                        continue
                    found = ("level", j)
                else:
                    k = first(quest_titles[j], r["quest"])
                    if k == -1:
                        fail(rw, f'level "{r["level"].strip()}" has no quest called "{r["quest"].strip()}"')
                        continue
                    if j > li or (j == li and k >= mi):
                        fail(rw, f'quest "{r["quest"].strip()}" is not above this quest')
                        continue
                    found = ("quest", j, k)
                if found in seen:
                    fail(rw, "is listed twice")
                else:
                    seen.append(found)

    return errors


def main():
    if len(sys.argv) > 1:
        with open(sys.argv[1], encoding="utf-8-sig") as f:
            text = f.read()
    else:
        text = sys.stdin.buffer.read().decode("utf-8")
    errors = validate(text)
    if errors:
        print("\n".join(errors))
        sys.exit(1)
    print("OK")


if __name__ == "__main__":
    main()
