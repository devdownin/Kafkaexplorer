"""A failed release build must take its published Release back to draft, and nothing else.

Two halves: the script against a fake `gh` (what it sends, what it refuses to repeat), and the
job that calls it in release.yml (when it runs, with which permission). The second half reads the
workflow as text: the repository's scripts carry no YAML dependency, and the conditions that
matter are one line each.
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
SCRIPT = ROOT / "ci" / "withdraw-release.py"
WORKFLOW = (ROOT / ".github" / "workflows" / "release.yml").read_text(encoding="utf-8")

# A `gh` that answers from a state file and records every call, so the test sees exactly what the
# script asked GitHub to do. PATCH applies the fields it receives, like the API does.
FAKE_GH = '''#!/usr/bin/env python3
import json, os, sys
state_path = os.environ["FAKE_GH_STATE"]
state = json.load(open(state_path))
args = sys.argv[1:]
state["calls"].append(args)
assert args[0] == "api", args
if "--method" in args and args[args.index("--method") + 1] == "PATCH":
    for flag, value in zip(args, args[1:]):
        if flag in ("-F", "-f"):
            key, _, raw = value.partition("=")
            state["release"][key] = (raw == "true") if (flag == "-F" and raw in ("true", "false")) else raw
    if state.get("ignore_patch"):
        state["release"]["draft"] = False
    json.dump(state, open(state_path, "w"))
    print(json.dumps(state["release"]))
else:
    if state.get("release") is None:
        json.dump(state, open(state_path, "w"))
        print("gh: Not Found (HTTP 404)", file=sys.stderr)
        sys.exit(1)
    if "/releases/tags/" in args[1]:
        state["release"].setdefault("id", 314159)
    json.dump(state, open(state_path, "w"))
    print(json.dumps(state["release"]))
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
        self.state = Path(self.dir.name, "state.json")
        self.summary = Path(self.dir.name, "summary.md")
        self.bin = str(bin_dir)

    def run_script(self, release, *, ignore_patch=False, **env):
        self.state.write_text(json.dumps({"release": release, "calls": [], "ignore_patch": ignore_patch}))
        variables = {
            "PATH": self.bin + os.pathsep + os.environ["PATH"],
            "FAKE_GH_STATE": str(self.state),
            "GITHUB_STEP_SUMMARY": str(self.summary),
            "GITHUB_REPOSITORY": "devdownin/Kafkaexplorer",
            "RELEASE_ID": "314159",
            "RELEASE_TAG": "v2.11.0",
            "RUN_URL": "https://github.com/devdownin/Kafkaexplorer/actions/runs/1",
        }
        variables.update(env)
        done = subprocess.run([sys.executable, str(SCRIPT)], env=variables, capture_output=True, text=True)
        return done, json.loads(self.state.read_text())

    def test_a_public_release_becomes_a_draft_with_its_notes_kept(self):
        done, state = self.run_script({"draft": False, "body": "## What's Changed\n* a fix"})
        self.assertEqual(done.returncode, 0, done.stderr)
        release = state["release"]
        self.assertIs(release["draft"], True)
        # The note comes first, the original notes survive under it, untouched.
        self.assertTrue(release["body"].startswith("<!-- release-withdrawn -->"))
        self.assertIn("Not published", release["body"])
        self.assertIn("actions/runs/1", release["body"])
        self.assertTrue(release["body"].endswith("## What's Changed\n* a fix"))
        # One read, one write, on the Release it was told about and no other.
        paths = [call[1] for call in state["calls"]]
        self.assertEqual(paths, ["repos/devdownin/Kafkaexplorer/releases/314159"] * 2)
        self.assertIn("withdrawn", self.summary.read_text())

    def test_a_release_that_is_already_a_draft_is_left_alone(self):
        done, state = self.run_script({"draft": True, "body": "my notes"})
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertEqual(len(state["calls"]), 1, "only the read: no write to a draft")
        self.assertEqual(state["release"]["body"], "my notes")

    def test_the_note_is_added_once(self):
        first, state = self.run_script({"draft": False, "body": "notes"})
        self.assertEqual(first.returncode, 0, first.stderr)
        body = state["release"]["body"]
        # Published again by hand, failing again: the same run of the script on the same body.
        again, state = self.run_script({"draft": False, "body": body})
        self.assertEqual(again.returncode, 0, again.stderr)
        self.assertEqual(state["release"]["body"].count("release-withdrawn"), 1)

    def test_a_release_still_public_after_the_update_is_a_failure(self):
        # The API accepted the call and the Release is still public: that is not "withdrawn".
        done, _ = self.run_script({"draft": False, "body": ""}, ignore_patch=True)
        self.assertEqual(done.returncode, 1)
        self.assertIn("still public", done.stderr)

    def test_a_tag_cannot_break_out_of_the_note(self):
        done, state = self.run_script({"draft": False, "body": ""}, RELEASE_TAG="v1`\n# injected\n`x")
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertNotIn("# injected", state["release"]["body"])
        self.assertEqual(state["release"]["body"].count("`"), 2, "only the backticks around the tag")

    def test_missing_inputs_are_named_and_nothing_is_sent(self):
        done, state = self.run_script({"draft": False, "body": ""}, RELEASE_TAG="")
        self.assertEqual(done.returncode, 2)
        self.assertIn("tag", done.stderr)
        self.assertEqual(state["calls"], [], "no call to GitHub without a tag to name")

    def test_push_event_without_release_id_withdraws_empty_release_by_tag(self):
        done, state = self.run_script(
            {"id": 314159, "draft": False, "body": "notes", "assets": []},
            RELEASE_ID="",
            RELEASE_TAG="v2.17.0",
        )
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertIs(state["release"]["draft"], True)
        paths = [call[1] for call in state["calls"]]
        self.assertEqual(
            paths,
            [
                "repos/devdownin/Kafkaexplorer/releases/tags/v2.17.0",
                "repos/devdownin/Kafkaexplorer/releases/314159",
            ],
        )

    def test_push_event_with_no_release_for_tag_is_a_noop(self):
        done, state = self.run_script(None, RELEASE_ID="", RELEASE_TAG="v2.17.0")
        self.assertEqual(done.returncode, 0, done.stderr)
        paths = [call[1] for call in state["calls"]]
        self.assertEqual(paths, ["repos/devdownin/Kafkaexplorer/releases/tags/v2.17.0"])

    def test_push_event_keeps_release_that_already_has_assets(self):
        done, state = self.run_script(
            {"id": 314159, "draft": False, "body": "notes", "assets": [{"name": "app.jar"}]},
            RELEASE_ID="",
            RELEASE_TAG="v2.17.0",
        )
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertIs(state["release"]["draft"], False)
        self.assertEqual(len(state["calls"]), 1, "only the read: no write when assets already exist")


def job(name: str) -> str:
    """The text of one top-level job: from its key to the next job (or the end of the file)."""
    match = re.search(rf"(?ms)^  {re.escape(name)}:\n(.*?)(?=^  [a-z][a-z-]*:\n|\Z)", WORKFLOW)
    assert match, f"no job named {name} in release.yml"
    return match.group(1)


class Workflow(unittest.TestCase):
    def condition(self):
        match = re.search(r"(?m)^    if: (.+)$", job("withdraw"))
        self.assertTrue(match, "the withdraw job must carry an `if:`")
        return match.group(1)

    def test_it_runs_after_both_jobs_that_can_leave_a_release_empty(self):
        self.assertRegex(job("withdraw"), r"(?m)^    needs: \[guard, build\]$")

    def test_it_runs_for_a_failed_guard_or_build_on_push_or_release(self):
        condition = self.condition()
        # `always()`: without it a failed dependency skips this job, which is the case it is for.
        self.assertIn("always()", condition)
        self.assertNotIn("github.event_name == 'release'", condition)
        self.assertIn("needs.guard.result == 'failure'", condition)
        self.assertIn("needs.build.result == 'failure'", condition)

    def test_a_failed_image_build_does_not_withdraw_a_release_that_has_its_jar(self):
        self.assertNotIn("docker", self.condition())
        self.assertNotRegex(job("withdraw"), r"needs: .*docker")

    def test_a_cancelled_run_is_not_a_failure(self):
        self.assertNotIn("cancelled", self.condition())

    def test_it_asks_for_the_one_permission_it_uses(self):
        block = re.search(r"(?ms)^    permissions:\n(.*?)(?=^    [a-z-]+:)", job("withdraw")).group(1)
        grants = re.findall(r"^      ([a-z-]+): (\w+)$", block, re.M)
        self.assertEqual(grants, [("contents", "write")])

    def test_the_script_comes_from_the_default_branch_not_the_tag(self):
        text = job("withdraw")
        self.assertIn("ref: ${{ github.event.repository.default_branch }}", text)
        self.assertIn("persist-credentials: false", text)

    def test_nothing_chosen_by_whoever_pushes_the_tag_is_spliced_into_a_command(self):
        # The tag name reaches the script through `env:`; `run:` is a fixed line.
        run = re.search(r"(?m)^        run: (.+)$", job("withdraw")).group(1)
        self.assertEqual(run, "python3 ci/withdraw-release.py")
        self.assertIn("RELEASE_TAG: ${{ env.RELEASE_TAG }}", job("withdraw"))

    def test_the_other_jobs_are_untouched(self):
        # `docker` still needs only guard and build: withdrawing must not become a gate on it.
        self.assertRegex(job("docker"), r"(?m)^    needs: \[guard, build\]$")
        # The needs line only: the comment that introduces the next job is sliced with this one.
        self.assertNotRegex(job("docker"), r"(?m)^    needs: .*withdraw")


if __name__ == "__main__":
    unittest.main()
