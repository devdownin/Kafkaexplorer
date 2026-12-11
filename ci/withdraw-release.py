#!/usr/bin/env python3
# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (C) 2026 Kafka Explorer Contributors
"""Take a published Release back to draft when the workflow that should have built it failed.

A Release published from the GitHub UI exists before `release.yml` has built anything: the
workflow starts on the `release: published` event and only then compiles, tests and attaches the
JAR. When that build fails, the Release stays public with nothing attached and GitHub lists it as
the latest one — v2.11.0 was exactly that, a release page with no JAR, no checksum and no image
behind it, for the version people would look for first.

Withdrawing it is a draft, not a deletion: nothing is lost, the page is no longer public, and
publishing it again simply starts the workflow again. The body gets a note saying why, so whoever
opens the draft is told that the tag points at a commit that did not build and that the way
forward is a new tag.

Uses the GitHub CLI already installed on GitHub-hosted runners, no third-party dependency, and is
meant to run from the default branch — never from the tagged commit, which may predate this file.
Idempotent: a Release that is already a draft is left alone, and the note is added once.
"""
from __future__ import annotations

import json
import os
import re
import subprocess
import sys
import urllib.parse

# First line of the note. Its presence is what makes a second run a no-op.
MARKER = "<!-- release-withdrawn -->"
# Whatever the tag is called, it is written between backticks in the note: no character that could
# close them or break out of the line.
SAFE = re.compile(r"[^A-Za-z0-9._+\-]")


class NotFoundError(RuntimeError):
    """GitHub returned HTTP 404 for the requested resource."""


def gh(*args: str):
    proc = subprocess.run(["gh", "api", *args], text=True, capture_output=True, check=False)
    if proc.returncode:
        stderr = proc.stderr.strip()
        if "HTTP 404" in stderr or "Not Found" in stderr:
            raise NotFoundError(f"gh api {' '.join(args)} failed: {stderr}")
        raise RuntimeError(f"gh api {' '.join(args)} failed: {stderr}")
    return json.loads(proc.stdout) if proc.stdout.strip() else None


def note(tag: str, run_url: str) -> str:
    tag = SAFE.sub("", tag) or "this tag"
    return (f"{MARKER}\n"
            f"> **Not published.** The release workflow failed on `{tag}` ({run_url}): no JAR, checksum "
            f"or image was published from it, so this Release was taken back to draft.\n"
            f"> The tag points at the commit that failed. Fix the cause and cut a **new** tag rather than "
            f"publishing this one again, which would only run the same build on the same commit.")


def summary(message: str) -> None:
    print(message)
    if os.getenv("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as output:
            output.write(message + "\n")


def withdraw(repo: str, release_id: str, tag: str, run_url: str) -> str:
    """Returns what was done: `withdrawn`, `already a draft`, `no release`, or `has assets (kept)`."""
    if release_id:
        release = gh(f"repos/{repo}/releases/{release_id}")
    else:
        encoded_tag = urllib.parse.quote(tag, safe="")
        try:
            release = gh(f"repos/{repo}/releases/tags/{encoded_tag}")
        except NotFoundError:
            return "no release"
        release_id = str(release.get("id") or "")
        if not release_id:
            raise RuntimeError(f"release lookup for tag {tag} returned no id")
    if release.get("draft"):
        return "already a draft"
    if release.get("assets"):
        return "has assets (kept)"
    body = release.get("body") or ""
    if not body.startswith(MARKER):
        body = note(tag, run_url) + "\n\n" + body
    updated = gh(f"repos/{repo}/releases/{release_id}", "--method", "PATCH",
                 "-F", "draft=true", "-f", f"body={body}")
    # The API answers with the Release as it now is: trust that, not the exit code alone. A Release
    # still public after this would be reported as withdrawn by every log line above it.
    if not updated or updated.get("draft") is not True:
        raise RuntimeError(f"release {release_id} is still public after the update")
    return "withdrawn"


def main() -> int:
    needed = {"GITHUB_REPOSITORY": "repository", "RELEASE_TAG": "tag", "RUN_URL": "run URL"}
    missing = [label for name, label in needed.items() if not os.getenv(name)]
    if missing:
        print(f"::error::cannot withdraw the release, missing: {', '.join(missing)}", file=sys.stderr)
        return 2
    repo = os.environ["GITHUB_REPOSITORY"]
    release_id = os.getenv("RELEASE_ID", "")
    tag, run_url = os.environ["RELEASE_TAG"], os.environ["RUN_URL"]
    try:
        outcome = withdraw(repo, release_id, tag, run_url)
    except RuntimeError as error:
        print(f"::error::{error}", file=sys.stderr)
        return 1
    summary(f"### Release {SAFE.sub('', tag) or release_id}: {outcome}")
    if outcome == "withdrawn":
        summary("The workflow failed before anything was published; the Release is a draft again. "
                "Cut a new tag once the cause is fixed.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
