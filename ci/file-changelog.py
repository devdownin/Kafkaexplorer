#!/usr/bin/env python3
"""File the entries of `## [Unreleased]` that already shipped under the release that carried them.

`release.yml`'s follow-up adds a heading for each release but leaves the entries in place, so that
open pull requests adding an entry do not conflict with it. They therefore pile up, and this script
is what empties the section: run it now and then, on a branch, when few pull requests are open.

    python3 ci/file-changelog.py            # rewrite CHANGELOG.md
    python3 ci/file-changelog.py --check    # say what would move, change nothing

The release of an entry is the first stable tag whose CHANGELOG.md contains it, compared without
regard to line breaks. An entry no tag contains stays in [Unreleased]: that includes one reworded
since its release, which is left for a person to file. Needs the full tag history.
"""
from __future__ import annotations

from pathlib import Path
import re
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
STABLE = re.compile(r"v(\d+)\.(\d+)\.(\d+)")
HEADING = re.compile(r"(?m)^## \[([^\]]+)\].*$")


def key(version: str) -> tuple[int, ...]:
    return tuple(int(part) for part in version.split("."))


def normal(text: str) -> str:
    return re.sub(r"\s+", " ", text).strip()


def split_unreleased(text: str) -> tuple[str, list[str], str]:
    """Everything up to the first entry, the entries, everything from the next heading on."""
    head = re.search(r"(?m)^## \[Unreleased\].*\n", text)
    if head is None:
        raise SystemExit("CHANGELOG.md has no '## [Unreleased]' heading.")
    following = HEADING.search(text, head.end())
    end = following.start() if following else len(text)
    body = text[head.end():end]
    intro, *entries = re.split(r"(?m)^(?=- )", body)
    if normal(intro) or any(re.search(r"(?m)^#", entry) for entry in entries):
        raise SystemExit("[Unreleased] holds more than a flat list of entries; file it by hand.")
    return text[:head.end()], [entry.strip("\n") for entry in entries], text[end:]


def attribute(entries: list[str], released: list[tuple[str, str]]) -> tuple[list[str], dict[str, list[str]]]:
    """`released` is (version, changelog at its tag), oldest first."""
    texts = [(version, normal(text)) for version, text in released]
    kept: list[str] = []
    filed: dict[str, list[str]] = {}
    for entry in entries:
        wanted = normal(entry)
        version = next((v for v, text in texts if wanted in text), None)
        if version is None:
            kept.append(entry)
        else:
            filed.setdefault(version, []).append(entry)
    return kept, filed


def add_section(text: str, version: str, date: str, repository: str) -> str:
    """A release whose follow-up never ran has neither heading nor comparison link."""
    at = next((m.start() for m in HEADING.finditer(text)
               if re.fullmatch(r"\d+\.\d+\.\d+", m.group(1)) and key(m.group(1)) < key(version)), None)
    link = next((m for m in re.finditer(r"(?m)^\[(\d+\.\d+\.\d+)\]: \S+$", text)
                 if key(m.group(1)) < key(version)), None)
    if at is None or link is None:
        raise SystemExit(f"[{version}] has no older release to be filed above.")
    previous = link.group(1)
    newer = re.compile(rf"(?m)^(\[[^\]]+\]: \S+/compare/)v{re.escape(previous)}(\.\.\.\S+)$")
    foot = newer.sub(rf"\g<1>v{version}\g<2>", text[at:link.start()])
    compare = f"[{version}]: {repository}/compare/v{previous}...v{version}\n"
    section = (f"## [{version}] — {date}\n\n"
               f"See [the release notes]({repository}/releases/tag/v{version}).\n\n")
    return text[:at] + section + foot + compare + text[link.start():]


def rewrite(text: str, released: list[tuple[str, str]], dates: dict[str, str],
            repository: str) -> tuple[str, dict[str, list[str]]]:
    before, entries, after = split_unreleased(text)
    kept, filed = attribute(entries, released)
    for version, moved in filed.items():
        if not re.search(rf"(?m)^## \[{re.escape(version)}\]", after):
            after = add_section(after, version, dates[version], repository)
        section = re.search(rf"(?m)^## \[{re.escape(version)}\].*\n", after)
        following = re.compile(r"(?m)^(?:## \[|\[[^\]]+\]: )").search(after, section.end())
        end = following.start() if following else len(after)
        body = after[section.end():end].strip("\n")
        after = (after[:section.end()] + "\n" + "\n\n".join(filter(None, [body, *moved]))
                 + "\n\n" + after[end:])
    return before + "\n" + "".join(entry + "\n\n" for entry in kept) + after, filed


def git(*arguments: str) -> str:
    return subprocess.run(["git", *arguments], cwd=ROOT, text=True, capture_output=True, check=False).stdout


def main() -> None:
    path = ROOT / "CHANGELOG.md"
    text = path.read_text(encoding="utf-8")
    tags = sorted((t for t in git("tag").split() if STABLE.fullmatch(t)), key=lambda t: key(t[1:]))
    if not tags:
        raise SystemExit("No release tag here: fetch them first (git fetch --tags).")
    released = [(tag[1:], git("show", f"{tag}:CHANGELOG.md")) for tag in tags]
    dates = {tag[1:]: git("log", "-1", "--format=%cs", tag).strip() for tag in tags}
    repository = re.search(r"(?m)^\[Unreleased\]: (\S+)/compare/", text)
    if repository is None:
        raise SystemExit("CHANGELOG.md has no '[Unreleased]' comparison link.")
    result, filed = rewrite(text, released, dates, repository.group(1))
    for version, moved in filed.items():
        print(f"[{version}] {len(moved)}")
    print(f"{sum(map(len, filed.values()))} entries filed")
    if "--check" not in sys.argv[1:] and filed:
        path.write_text(result, encoding="utf-8")


if __name__ == "__main__":
    main()
