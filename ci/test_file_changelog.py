import importlib.util
from pathlib import Path
import unittest

SPEC = importlib.util.spec_from_file_location("file_changelog", Path(__file__).with_name("file-changelog.py"))
MODULE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MODULE)

REPO = "https://github.com/o/r"
TEXT = f"""# Changelog

## [Unreleased]

- **New.** Not shipped.

- **Second.** Wrapped
  over two lines.

- **First.** Old.

## [1.2.0] — 2026-01-03

See [the release notes]({REPO}/releases/tag/v1.2.0).

## [1.0.0] — 2026-01-01

See [the release notes]({REPO}/releases/tag/v1.0.0).

[Unreleased]: {REPO}/compare/v1.2.0...HEAD
[1.2.0]: {REPO}/compare/v1.0.0...v1.2.0
[1.0.0]: {REPO}/releases/tag/v1.0.0
"""
RELEASED = [("1.0.0", "- **First.** Old."),
            ("1.1.0", "- **Second.** Wrapped over two lines.\n- **First.** Old."),
            ("1.2.0", "- **Second.** Wrapped over two lines.\n- **First.** Old.")]


class FileChangelogTest(unittest.TestCase):
    def setUp(self):
        self.result, self.filed = MODULE.rewrite(TEXT, RELEASED, {"1.1.0": "2026-01-02"}, REPO)

    def section(self, version):
        return self.result.split(f"## [{version}]", 1)[1].split("\n## [", 1)[0].split("\n[", 1)[0]

    def test_an_entry_goes_to_the_first_release_that_carried_it(self):
        self.assertIn("**First.**", self.section("1.0.0"))
        self.assertIn("over two lines.", self.section("1.1.0"))
        self.assertNotIn("- **", self.section("1.2.0"))

    def test_an_entry_no_release_carried_stays_unreleased(self):
        self.assertIn("**New.**", self.section("Unreleased"))
        self.assertEqual(self.section("Unreleased").count("- **"), 1)

    def test_a_release_without_a_section_gets_one_with_its_links(self):
        self.assertLess(self.result.index("## [1.2.0]"), self.result.index("## [1.1.0]"))
        self.assertLess(self.result.index("## [1.1.0]"), self.result.index("## [1.0.0]"))
        self.assertIn(f"[1.2.0]: {REPO}/compare/v1.1.0...v1.2.0\n[1.1.0]: {REPO}/compare/v1.0.0...v1.1.0\n",
                      self.result)
        self.assertIn(f"[Unreleased]: {REPO}/compare/v1.2.0...HEAD", self.result)

    def test_running_it_again_changes_nothing(self):
        again, filed = MODULE.rewrite(self.result, RELEASED, {}, REPO)
        self.assertEqual((again, filed), (self.result, {}))

    def test_a_section_with_headings_is_left_to_a_person(self):
        with self.assertRaises(SystemExit):
            MODULE.rewrite(TEXT.replace("- **New.**", "### Added\n\n- **New.**"), RELEASED, {}, REPO)


if __name__ == "__main__":
    unittest.main()
