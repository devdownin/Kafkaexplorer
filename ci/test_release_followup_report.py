"""A release whose follow-up pull request could not be opened must say so, once.

The script against a fake `gh` (what it files, that it does not file twice), then the two workflow
changes around it, read as text: release.yml reports on the follow-up step's *outcome*, and the
image-pins job runs daily on one standing branch that commits only the files it bumps.
"""
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parent.parent
SCRIPT = ROOT / "ci" / "report-followup-failure.py"
RELEASE = (ROOT / ".github" / "workflows" / "release.yml").read_text(encoding="utf-8")
PINS = (ROOT / ".github" / "workflows" / "image-pins.yml").read_text(encoding="utf-8")

# Answers the issues list from a state file, records every call, and applies a POST: a new issue
# gets the next number, a comment is appended to the issue it names.
FAKE_GH = '''#!/usr/bin/env python3
import json, os, re, sys
path = os.environ["FAKE_GH_STATE"]
state = json.load(open(path))
args = sys.argv[1:]
state["calls"].append(args)
fields = {v.split("=", 1)[0]: v.split("=", 1)[1] for f, v in zip(args, args[1:]) if f == "-f"}
url = args[1]
if "--method" in args:
    comment = re.fullmatch(r"repos/[^/]+/[^/]+/issues/(\\d+)/comments", url)
    if comment:
        state["comments"].append({"issue": int(comment.group(1)), "body": fields["body"]})
        out = {"id": 1}
    else:
        number = 100 + len(state["issues"])
        state["issues"].append({"number": number, "title": fields["title"], "body": fields["body"]})
        out = {"number": number}
else:
    out = state["issues"]
json.dump(state, open(path, "w"))
print(json.dumps(out))
'''


class Script(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)
        bin_dir = Path(self.dir.name, "bin")
        bin_dir.mkdir()
        gh = bin_dir / "gh"
        gh.write_text(FAKE_GH)
        gh.chmod(0o755)
        self.bin = str(bin_dir)
        self.state = Path(self.dir.name, "state.json")

    def run_script(self, issues=(), **env):
        self.state.write_text(json.dumps({"issues": list(issues), "comments": [], "calls": []}))
        variables = {"PATH": self.bin + os.pathsep + os.environ["PATH"], "FAKE_GH_STATE": str(self.state),
                     "GITHUB_REPOSITORY": "devdownin/Kafkaexplorer", "VERSION": "2.11.1",
                     "RUN_URL": "https://github.com/devdownin/Kafkaexplorer/actions/runs/7"}
        variables.update(env)
        done = subprocess.run([sys.executable, str(SCRIPT)], env=variables, capture_output=True, text=True)
        return done, json.loads(self.state.read_text())

    def test_opens_one_issue_naming_the_release_the_run_and_what_is_left(self):
        done, state = self.run_script()
        self.assertEqual(done.returncode, 0, done.stderr)
        issue = state["issues"][0]
        self.assertEqual(issue["title"], "Release 2.11.1: the follow-up pull request was not opened")
        for needle in ("actions/runs/7", "`EXPLORER_IMAGE_TAG`", "`2.11.1`", "compose/spectra-hub.yml",
                       "`[2.11.1]`", "check-image-pins.py --published", "check-release-coherence.py"):
            self.assertIn(needle, issue["body"])
        # The run itself carries an error line too, where it is read first.
        self.assertIn("::error::the follow-up pull request for 2.11.1 was not opened", done.stdout)

    def test_a_second_failure_comments_on_the_open_issue_instead_of_opening_another(self):
        existing = {"number": 41, "title": "Release 2.11.1: the follow-up pull request was not opened", "body": ""}
        done, state = self.run_script([existing], RUN_URL="https://example.invalid/runs/8")
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertEqual(len(state["issues"]), 1)
        self.assertEqual(state["comments"], [{"issue": 41, "body": "Failed again: [run](https://example.invalid/runs/8)."}])

    def test_a_pull_request_with_the_same_title_is_not_mistaken_for_the_issue(self):
        # The issues endpoint lists pull requests too.
        pr = {"number": 9, "title": "Release 2.11.1: the follow-up pull request was not opened", "pull_request": {}}
        done, state = self.run_script([pr])
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertEqual(state["comments"], [])
        self.assertEqual(state["issues"][-1]["number"], 101)

    def test_an_issue_about_another_release_does_not_count(self):
        other = {"number": 5, "title": "Release 2.11.0: the follow-up pull request was not opened"}
        done, state = self.run_script([other])
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertEqual(len(state["issues"]), 2)

    def test_a_missing_or_malformed_version_is_refused_before_anything_is_sent(self):
        for value in ("", "v2.11.1", "2.11.1-rc.1; rm -rf /"):
            with self.subTest(value=value):
                done, state = self.run_script(VERSION=value)
                self.assertEqual(done.returncode, 2)
                self.assertEqual(state["calls"], [])


def step(text: str, name: str) -> str:
    """One step of a workflow: from its `- name:` line to the next step or job."""
    match = re.search(rf"(?ms)^      - name: {re.escape(name)}\n(.*?)(?=^      - |^  [a-z][a-z-]*:\n|\Z)", text)
    assert match, f"no step named {name!r}"
    return match.group(1)


class ReleaseWorkflow(unittest.TestCase):
    def test_the_follow_up_step_has_an_id_and_stays_best_effort(self):
        followup = step(RELEASE, "Open a pull request catching the repository up to the release")
        self.assertRegex(followup, r"(?m)^        id: followup$")
        self.assertRegex(followup, r"(?m)^        continue-on-error: true$")

    def test_the_report_runs_on_the_outcome_not_the_conclusion(self):
        # Under continue-on-error a failed step's conclusion is `success`: reading it would never fire.
        report = step(RELEASE, "Say so when the follow-up could not be opened")
        self.assertIn("if: ${{ steps.followup.outcome == 'failure' }}", report)
        self.assertNotIn("conclusion", report)
        self.assertRegex(report, r"(?m)^        continue-on-error: true$")
        self.assertRegex(report, r"(?m)^        run: python3 ci/report-followup-failure\.py$")

    def test_the_docker_job_may_open_issues(self):
        docker = re.search(r"(?ms)^  docker:\n(.*?)(?=^  [a-z][a-z-]*:\n)", RELEASE).group(1)
        self.assertRegex(docker, r"(?m)^      issues: write$")


class PinsWorkflow(unittest.TestCase):
    def test_it_runs_daily(self):
        self.assertRegex(PINS, r"(?m)^    - cron: '41 6 \* \* \*'$")

    def test_the_bump_updates_one_standing_branch_and_pull_request(self):
        opening = step(PINS, "Open the pull request")
        self.assertIn('branch="chore/sibling-pins"', opening)
        self.assertNotIn("date", opening.split('branch="chore/sibling-pins"')[0][-200:])
        self.assertIn('git push --force -u origin "$branch"', opening)
        self.assertIn('gh pr list --head "$branch" --state open', opening)

    def test_the_bump_commits_only_the_files_it_writes(self):
        opening = step(PINS, "Open the pull request")
        self.assertNotIn("commit -am", opening)
        self.assertNotIn("commit -a ", opening)
        self.assertIn("git add -- docker-compose.yml compose/*.yml .env.example", opening)


if __name__ == "__main__":
    unittest.main()
