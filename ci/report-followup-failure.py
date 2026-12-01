#!/usr/bin/env python3
# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (C) 2026 Kafka Explorer Contributors
"""Open an issue when a release's follow-up pull request could not be opened.

`release.yml`'s follow-up step bumps the stack pin and files the release in CHANGELOG.md, then opens
a pull request. It is `continue-on-error`, and rightly: the image is already published when it runs,
and a release must not be reported as failed over a follow-up. But that also made its failure
invisible. For v2.11.1 the push of its branch was refused, the workflow stayed green, and nothing said
the pin had not moved — until `check-image-pins.py --published` turned every pull request red on a
pin nobody had been told about.

So when the step fails, this says so where people look: an issue naming the release, the run, and
what is left to do. One issue per release — a re-run comments on the open one instead of opening a
second. Uses the GitHub CLI already on hosted runners; no third-party dependency.
"""
from __future__ import annotations

import json
import os
import re
import subprocess
import sys

VERSION = re.compile(r"^\d+\.\d+\.\d+$")


def gh(*args: str):
    proc = subprocess.run(["gh", "api", *args], text=True, capture_output=True, check=False)
    if proc.returncode:
        raise RuntimeError(f"gh api {' '.join(args[:3])} failed: {proc.stderr.strip()}")
    return json.loads(proc.stdout) if proc.stdout.strip() else None


def title(version: str) -> str:
    return f"Release {version}: the follow-up pull request was not opened"


def body(version: str, run_url: str) -> str:
    return "\n".join([
        f"The release workflow for `v{version}` published the image, but its follow-up step failed "
        f"([run]({run_url})). The step is `continue-on-error`, so the release itself is green.",
        "",
        "**What did not happen:**",
        f"- `EXPLORER_IMAGE_TAG` was not moved to `{version}` in `compose/image.yml`, "
        "`compose/spectra-hub.yml` and `.env.example`;",
        f"- `CHANGELOG.md` has no `[{version}]` section, and `[Unreleased]` still compares from the previous tag.",
        "",
        "Until it is done, `python3 docs/check-image-pins.py --published` fails, which turns "
        "`Smoke-test the SpectraLLM stack` red on every pull request.",
        "",
        "**To finish it:** read the step's log in the run above for the cause, then make those changes in a "
        "pull request — the step's two Python snippets in `release.yml` produce them exactly, with "
        f"`VERSION={version}`. `check-release-coherence.py` and `check-image-pins.py --published` pass when it is done.",
    ])


def summary(message: str) -> None:
    print(message)
    if os.getenv("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as output:
            output.write(message + "\n")


def report(repo: str, version: str, run_url: str) -> str:
    """Returns `opened #n` or `commented on #n`."""
    wanted = title(version)
    page = 1
    while True:
        issues = gh(f"repos/{repo}/issues?state=open&per_page=100&page={page}")
        for issue in issues:
            # The issues endpoint lists pull requests too; only a real issue with this exact title counts.
            if "pull_request" not in issue and issue.get("title") == wanted:
                gh(f"repos/{repo}/issues/{issue['number']}/comments", "--method", "POST",
                   "-f", f"body=Failed again: [run]({run_url}).")
                return f"commented on #{issue['number']}"
        if len(issues) < 100:
            break
        page += 1
    created = gh(f"repos/{repo}/issues", "--method", "POST",
                 "-f", f"title={wanted}", "-f", f"body={body(version, run_url)}")
    return f"opened #{created['number']}"


def main() -> int:
    repo, version, run_url = (os.getenv(name, "") for name in ("GITHUB_REPOSITORY", "VERSION", "RUN_URL"))
    missing = [name for name, value in (("GITHUB_REPOSITORY", repo), ("VERSION", version), ("RUN_URL", run_url))
               if not value]
    if missing:
        print(f"::error::cannot report the follow-up failure, missing: {', '.join(missing)}", file=sys.stderr)
        return 2
    if not VERSION.fullmatch(version):
        print(f"::error::not a release version: {version!r}", file=sys.stderr)
        return 2
    # The step's own failure is already in the log; this line puts it where the run is read first.
    print(f"::error::the follow-up pull request for {version} was not opened: the pin and the changelog "
          "were not caught up (see the step above)")
    try:
        outcome = report(repo, version, run_url)
    except RuntimeError as error:
        print(f"::error::{error}", file=sys.stderr)
        return 1
    summary(f"### Release {version}: follow-up not opened — {outcome}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
