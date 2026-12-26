#!/usr/bin/env python3
"""Check the container images the compose stacks pull: pinned, consistent, and not stale.

`check-config-table.py` resolves what the documentation *claims*; `compose-lint` in ci.yml
resolves what compose can *parse*. Neither reads the one thing a deployment file is mostly
made of — the image references — and three ways of getting those wrong all end the same way:
somebody runs a stack and gets something other than what this checkout was tested with.

Three checks, all offline, all on facts already in the repository.

1. **Nothing floats.** An image with no tag, or tagged `latest`, serves whatever was published
   the day of the pull. The tree pins everything else — base images by digest in the
   Dockerfiles, `apache/kafka:4.4.0`, `chromadb/chroma` — and the comment on
   one of those pins once claimed it was "the only floating tag left in the tree" while
   `curlimages/curl:latest` sat two services below it. A claim about pinning is exactly the
   kind that decays unread.

2. **The llama.cpp CPU and CUDA images are the same build.** `compose/spectra-hub.gpu.yml`
   swaps `server-…-bNNNN` for `server-cuda-…-bNNNN` (since llama.cpp 1.0 the tags read
   `server-v1.0.0-b12359-b1b770d`: release, build number, commit); if the two build numbers drift apart, turning
   on the GPU overlay quietly changes the inference engine's revision underneath a stack that
   pins everything else — which is the whole reason that tag is pinned at all.

3. **The Explorer pin names an image that can exist, and says the same thing everywhere.** `EXPLORER_IMAGE_TAG`'s default is
   written by hand, and Dependabot cannot read a `${VAR:-1.8.8}` form, so nothing moves it on
   its own. Offline, all that can be decided is that the pin is not *ahead* of the newest `v*`
   git tag — an image nobody has published yet.

5. **The sibling projects' pins say one thing each.** SpectraLLM (`spectrallm` and
   `spectrallm-frontend`, which are built from one commit and only ever tested together) and the
   Argos Supervisor agent (`kex-agent-ai`) are pinned by hand like the Explorer is, and nothing
   bumps them: no release of theirs opens a pull request here. Offline, every reference to one
   of them must carry the same tag; with `--published`, that tag must not be behind Docker Hub.
   SpectraLLM 0.11.0 was published while the hub stack went on pulling 0.10.0, and nothing said
   so.

6. **The Qwen3.5 package names a version a release published.** `kex-llm-qwen35` is pushed by
   `llm-qwen35-image.yml` under the version of each `v*` tag that carries that workflow, so its pin
   must be one of those. It shipped pinned to 0.1.0 — a tag that exists, from an Explorer release
   older than the workflow, so nothing was ever pushed under it — and every pull of the Qwen demo
   answered "manifest unknown" while checks 1 to 3 had nothing to say about it.

4. **`--published` only: the pin is not behind what is actually on Docker Hub.** That is the
   staleness reminder, and it deliberately asks the registry rather than the git tags, because
   a tag is not an image. Two ways that gap bites: for the ten to twenty minutes a release
   workflow takes, the tag exists and the image does not — this check demanded a bump to
   `1.8.9` while `1.8.9` was still building, and taking it would have pointed the stack at a
   manifest that did not exist; and a release whose publication *failed* (which has happened
   here — a refused Docker Hub login took `v1.4.0` down) would leave a tag with no image
   behind it for ever, blocking every pull request on a bump that could never be made.

That is why 4 is a flag and not the default: the three offline checks gate every pull request,
where being wrong costs somebody else's afternoon, and the registry question is asked where the
network is already a dependency — the `spectra-hub-stack` job, which pulls those very images.
A registry that cannot be reached is reported and does not fail that job: "we asked and it is
stale" and "we could not ask" are different answers, and only the first is a defect here.

Checks 1–3 require tags to be present (`git fetch --tags`); they fail rather than skipping if
they are not, because a check that quietly does nothing is worse than no check.

Exit code 1 and what is wrong, or 0 and a count.
"""

from __future__ import annotations

import json
import pathlib
import re
import subprocess
import sys
import urllib.error
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent

IMAGE_LINE = re.compile(r"^\s*image:\s*(\S+)\s*$", re.M)
# `x-kafka-image: &kafka-image ${KAFKA_IMAGE:-apache/kafka:4.4.0}` — an image written once and
# reached from several services as `image: *kafka-image`. An alias that does not resolve is left
# as written, so the "carries no tag" rule fails on it loudly rather than the reference vanishing.
ANCHOR = re.compile(r"&([A-Za-z0-9_-]+)\s+(\S+)")
# ${VAR:-default} / ${VAR-default} / ${VAR}
INTERPOLATION = re.compile(r"\$\{([A-Za-z_][A-Za-z0-9_]*)(?::?-([^}]*))?\}")

# An image built by a stack rather than pulled: it exists only in the local daemon, and its
# tag names the build, not a version. Named here so it is a decision rather than a hole.
LOCAL_ONLY = {"kafka-sql-explorer:ci"}


def expand(ref: str) -> str:
    """Resolve a compose image reference to what an `up` with no environment would pull."""
    return INTERPOLATION.sub(lambda m: m.group(2) or "", ref)


def image_refs() -> list[tuple[pathlib.Path, str, str]]:
    """Every image reference in the compose tree: the canonical base at the root, plus every stack and overlay under `compose/`.

    This was a single `ROOT.glob("docker-compose*.yml")`, which was right while sixteen
    compose files sat at the repository root. The tree is now one base file there and the
    rest in `compose/`, and that glob would have gone on passing while checking exactly one
    file — a check that quietly stops covering things is the failure mode this script
    exists to prevent, so the move had to be made here in the same change.
    """
    files = [ROOT / "docker-compose.yml", *sorted((ROOT / "compose").glob("*.yml"))]
    found = []
    for path in files:
        text = path.read_text(encoding="utf-8")
        anchors = dict(ANCHOR.findall(text))
        for raw in IMAGE_LINE.findall(text):
            if raw.startswith("*"):
                raw = anchors.get(raw[1:], raw)
            found.append((path, raw, expand(raw)))
    return found


def tag_of(image: str) -> str | None:
    """The tag of an image reference, or None when it carries none.

    Split on the last colon, but only past the last slash: a registry host may carry a port
    (`localhost:5000/foo`), which is not a tag.
    """
    host, _, rest = image.rpartition("/")
    name, sep, tag = rest.rpartition(":")
    return tag if sep and name else None


def version_of(tag: str | None) -> tuple[int, ...] | None:
    """(major, minor, patch) for an `X.Y.Z` tag, or None for anything else."""
    parts = (tag or "").split(".")
    if len(parts) == 3 and all(p.isdigit() for p in parts):
        return tuple(int(p) for p in parts)
    return None


def release_versions(workflow: str) -> set[str]:
    """Every `X.Y.Z` whose `vX.Y.Z` git tag carries `workflow`, so whose push ran it.

    A tag that predates the workflow published nothing: v0.1.0 is an Explorer release from before
    the Qwen package existed, which is how a 0.1.0 pin looked released and was not.
    """
    try:
        out = subprocess.run(["git", "tag", "--list", "v*"], cwd=ROOT, capture_output=True,
                             text=True, check=True).stdout.split()
    except (OSError, subprocess.CalledProcessError):
        return set()
    return {tag[1:] for tag in out if version_of(tag[1:]) and subprocess.run(
        ["git", "cat-file", "-e", f"{tag}:{workflow}"], cwd=ROOT, capture_output=True).returncode == 0}


def newest_release() -> str | None:
    try:
        out = subprocess.run(
            ["git", "tag", "--list", "v*"],
            cwd=ROOT, capture_output=True, text=True, check=True,
        ).stdout.split()
    except (OSError, subprocess.CalledProcessError):
        return None
    versions = []
    for tag in out:
        parts = tag[1:].split(".")
        if len(parts) == 3 and all(p.isdigit() for p in parts):
            versions.append((tuple(int(p) for p in parts), tag[1:]))
    if not versions:
        return None
    return max(versions)[1]


DOCKER_HUB_TAGS = ("https://hub.docker.com/v2/repositories/"
                   "compagnonsdudev/{repository}/tags?page_size=100")

# Sibling project -> the image names that make it up. One tag per sibling: SpectraLLM's backend
# and frontend are built from one commit and tested only together.
SIBLINGS = {
    "SpectraLLM": ("spectrallm", "spectrallm-frontend"),
    "Argos Supervisor": ("kex-agent-ai",),
}
# The variable each sibling's pin is written as, in the compose defaults and in .env.example.
SIBLING_VARS = {"SpectraLLM": "SPECTRA_IMAGE_TAG", "Argos Supervisor": "KEX_AGENT_IMAGE_TAG"}


def bump_siblings() -> list[str]:
    """Move every sibling pin that Docker Hub has overtaken to what it serves; say what moved.

    Nothing else bumps them — no release of theirs opens a pull request here — so the daily
    `image-pins` run calls this and updates one standing pull request, rather than only going red.
    A registry that cannot be reached moves nothing: "we could not ask" is not "it is current".
    """
    moved = []
    files = [ROOT / "docker-compose.yml", *sorted((ROOT / "compose").glob("*.yml")), ROOT / ".env.example"]
    for project, var in SIBLING_VARS.items():
        newest, why_not = newest_published(SIBLINGS[project][0])
        if newest is None:
            print(f"::warning::could not ask Docker Hub about {project} ({why_not}) — not bumped")
            continue
        for path in files:
            text = path.read_text(encoding="utf-8")
            new = re.sub(rf"(\$\{{{var}:-)(\d+\.\d+\.\d+)(\}})",
                         lambda m: m.group(1) + (newest if version_of(newest) > version_of(m.group(2)) else m.group(2)) + m.group(3),
                         text)
            new = re.sub(rf"(?m)^({var}=)(\d+\.\d+\.\d+)$",
                         lambda m: m.group(1) + (newest if version_of(newest) > version_of(m.group(2)) else m.group(2)),
                         new)
            if new != text:
                path.write_text(new, encoding="utf-8")
                moved.append(f"{project} {newest} in {path.relative_to(ROOT)}")
    return moved


def image_name(image: str) -> str:
    """The repository name of an image reference, without registry, namespace or tag."""
    last = image.rpartition("/")[2]
    return last.rpartition(":")[0] if ":" in last else last


def newest_published(repository: str = "kafkaexplorer") -> tuple[str | None, str | None]:
    """The newest `X.Y.Z` tag on Docker Hub, or (None, why-not).

    The registry is the authority on what an `up` can pull; the git tags are not. A tag exists
    the moment it is pushed, the image only once the release workflow has finished — and only
    if it finished at all.
    """
    try:
        with urllib.request.urlopen(DOCKER_HUB_TAGS.format(repository=repository), timeout=20) as response:
            payload = json.load(response)
    except (urllib.error.URLError, TimeoutError, ValueError, OSError) as error:
        return None, f"{type(error).__name__}: {error}"
    # The most recently PUSHED X.Y.Z, not the highest number: a tag is a string anyone with push
    # rights can mistype, and one did — `kex-agent-ai:9.9.23`, pushed for 0.9.23, outranks every
    # real release by number and would have demanded a bump to it for ever.
    versions = []
    for entry in payload.get("results", []):
        parts = str(entry.get("name", "")).split(".")
        if len(parts) == 3 and all(p.isdigit() for p in parts):
            versions.append((str(entry.get("last_updated", "")), entry["name"]))
    if not versions:
        return None, "the registry listed no X.Y.Z tag"
    return max(versions)[1], None


def main() -> int:
    if "--bump-siblings" in sys.argv[1:]:
        moved = bump_siblings()
        print("\n".join(moved) if moved else "every sibling pin already names what Docker Hub serves")
        return 0
    published_check = "--published" in sys.argv[1:]
    problems: list[str] = []
    refs = image_refs()

    for path, raw, resolved in refs:
        if resolved in LOCAL_ONLY:
            continue
        tag = tag_of(resolved)
        rel = path.relative_to(ROOT)
        if tag is None:
            problems.append(f"{rel}: `{raw}` carries no tag — it would pull `latest`")
        elif tag == "latest":
            problems.append(f"{rel}: `{raw}` is pinned to `latest`")

    # 2. The two llama.cpp variants must name the same build.
    builds = {}
    for path, raw, resolved in refs:
        if "llama.cpp" not in resolved:
            continue
        tag = tag_of(resolved) or ""
        # `server-b9828` before llama.cpp 1.0, `server-v1.0.0-b12359-b1b770d` since: the build
        # number is the `-bNNNN` that ends the tag or is followed only by the commit.
        match = re.search(r"\b(b\d+)(?:-[0-9a-f]{7,40})?$", tag)
        if not match:
            problems.append(
                f"{path.relative_to(ROOT)}: llama.cpp is tagged `{tag}`, which names no build "
                f"number — a floating tag there is rebuilt from master several times a day"
            )
            continue
        builds.setdefault(match.group(1), set()).add(tag)
    if len(builds) > 1:
        listed = ", ".join(f"{b} ({'/'.join(sorted(t))})" for b, t in sorted(builds.items()))
        problems.append(
            "the llama.cpp CPU and CUDA images name different builds: " + listed
            + " — the GPU overlay must not change the engine's revision"
        )

    # 3. The Explorer pin must not name an image nobody has published (offline), and every
    #    file that carries it must carry the SAME one. Two files do now — `compose/image.yml`
    #    (run the stack from the published image instead of building it) and
    #    `compose/spectra-hub.yml` — where there used to be one, and a hand-written version
    #    duplicated across two files with nothing comparing them is precisely the drift the
    #    release workflow's bump pull request exists to prevent. It bumps every occurrence;
    #    this asserts that it did, so a half-applied bump fails here rather than pairing an
    #    old Explorer with a current everything-else on whichever stack was missed.
    explorer_pins: dict[str, set[str]] = {}
    for path, _, resolved in refs:
        if "kafkaexplorer" in resolved and resolved not in LOCAL_ONLY:
            explorer_pins.setdefault(tag_of(resolved) or "", set()).add(
                str(path.relative_to(ROOT)))
    pinned = min(explorer_pins) if explorer_pins else None
    if len(explorer_pins) > 1:
        listed = ", ".join(f"{tag} ({', '.join(sorted(files))})"
                           for tag, files in sorted(explorer_pins.items()))
        problems.append(
            "the Explorer image is pinned to different versions in different files: "
            + listed + " — EXPLORER_IMAGE_TAG's default must be one value across the tree"
        )
    release = newest_release()
    if pinned is None:
        problems.append("no compose file pulls a kafkaexplorer image — has it been renamed?")
    elif release is None:
        problems.append(
            "no `vX.Y.Z` git tag is available, so the Explorer pin cannot be checked. "
            "Run `git fetch --tags` (CI does it in the checkout step)."
        )
    elif version_of(pinned) and version_of(pinned) > version_of(release):
        problems.append(
            f"the stacks pull kafkaexplorer:{pinned}, which is ahead of the newest release "
            f"v{release} — no such image has been published"
        )

    # 6. The Qwen3.5 package: published under each release's version, so its pin names a `v*` tag.
    #    (A manual workflow_dispatch can publish another version; pinning one would mean naming it
    #    here, as a decision, rather than letting an unpublished pin through.)
    released = release_versions(".github/workflows/llm-qwen35-image.yml")
    for path, raw, resolved in refs:
        if image_name(resolved) != "kex-llm-qwen35":
            continue
        tag = tag_of(resolved)
        if released and tag not in released:
            problems.append(
                f"{path.relative_to(ROOT)}: `{raw}` names {tag}, which no `v*` release published — "
                "llm-qwen35-image.yml pushes each release's version, so pin one of those")

    # 4. And, when asked to look, not be behind what the registry actually serves.
    if published_check and pinned and not problems:
        newest, why_not = newest_published()
        if newest is None:
            print(f"::warning::could not ask Docker Hub what it serves ({why_not}) — "
                  f"the Explorer pin (kafkaexplorer:{pinned}) was not checked for staleness")
        elif version_of(pinned) and version_of(newest) > version_of(pinned):
            problems.append(
                f"the stacks pull kafkaexplorer:{pinned} while Docker Hub serves "
                f"{newest} — bump EXPLORER_IMAGE_TAG's default in "
                "compose/spectra-hub.yml, compose/image.yml and .env.example"
            )
        else:
            print(f"Docker Hub serves kafkaexplorer:{newest}; the pin is current.")

    # 5. The siblings: one tag each across the tree, and — when asked — not behind Docker Hub.
    sibling_pins: dict[str, str] = {}
    for project, names in SIBLINGS.items():
        tags: dict[str, set[str]] = {}
        for path, _, resolved in refs:
            if image_name(resolved) in names:
                tags.setdefault(tag_of(resolved) or "", set()).add(str(path.relative_to(ROOT)))
        if not tags:
            problems.append(f"no compose file pulls {project} ({', '.join(names)}) — renamed?")
        elif len(tags) > 1:
            listed = ", ".join(f"{tag} ({', '.join(sorted(files))})" for tag, files in sorted(tags.items()))
            problems.append(f"{project} is pinned to different versions in different files: {listed}")
        else:
            sibling_pins[project] = next(iter(tags))
    if published_check and not problems:
        for project, pinned_tag in sorted(sibling_pins.items()):
            newest, why_not = newest_published(SIBLINGS[project][0])
            if newest is None:
                print(f"::warning::could not ask Docker Hub about {project} ({why_not}) — "
                      f"its pin ({pinned_tag}) was not checked for staleness")
            elif version_of(pinned_tag) and version_of(newest) > version_of(pinned_tag):
                problems.append(
                    f"the stacks pull {project} {pinned_tag} while Docker Hub serves {newest} — "
                    "bump its default in the compose files and .env.example")
            else:
                print(f"Docker Hub serves {project} {newest}; the pin is current.")

    if problems:
        for problem in problems:
            print(f"  ✗ {problem}")
        print(f"\n{len(problems)} image pin problem(s).")
        return 1

    print(f"{len(refs)} image references checked across "
          f"{len(set(p for p, _, _ in refs))} compose files")
    print(f"All pinned; llama.cpp CPU/CUDA agree; kafkaexplorer:{pinned} is not ahead of v{release}; "
          + ", ".join(f"{p} {tag}" for p, tag in sorted(sibling_pins.items())) + " pinned once each.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
