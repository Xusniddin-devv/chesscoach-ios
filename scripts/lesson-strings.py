#!/usr/bin/env python3
"""Print every user-visible English string in ChessCore's lessons.json as one JSON array.

lessons.json stays English. ChessCore looks each lesson title, summary and step note up in
Packages/ChessCore/Sources/ChessCore/Resources/Localizable.xcstrings with the English text as
the key (LessonLibrary.localized). Feed this list to the catalog so those keys get translated.

Usage: scripts/lesson-strings.py > lesson-strings.json
"""
import json
import pathlib
import sys

LESSONS = (pathlib.Path(__file__).resolve().parent.parent
           / "Packages/ChessCore/Sources/ChessCore/Resources/lessons.json")


def main() -> None:
    rows = json.loads(LESSONS.read_text(encoding="utf-8"))
    seen: dict[str, None] = {}
    for row in rows:
        for text in [row["title"], row["summary"], *(step.get("note", "") for step in row["steps"])]:
            if text and text not in seen:
                seen[text] = None
    json.dump(list(seen), sys.stdout, ensure_ascii=False, indent=1)
    sys.stdout.write("\n")


if __name__ == "__main__":
    main()
