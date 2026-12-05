#!/usr/bin/env python3
"""Build verification and staging of native releases."""

import argparse
import contextlib
import fcntl
import hashlib
import io
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tarfile
import urllib.error
import urllib.parse
import urllib.request


RUNTIME_LINKS = {
    ".env": ".env",
    "logs": "logs",
    "motd.txt": "motd.txt",
    "letsencrypt": "letsencrypt",
    ".lifecycle.lock": ".lifecycle.lock",
}
# The manifest format and platform that the server's release verification accepts.
RELEASE_FORMAT = 2
RELEASE_PLATFORM = "linux-amd64"
# The text in front of the server's commit in its binary: `COMMIT_STAMP_PREFIX` in
# server/src/restart.rs.
COMMIT_STAMP_PREFIX = b"HANABI_BUILD_COMMIT="
REPOSITORY = "Hanabi-Live/hanabi-live"
API = f"https://api.github.com/repos/{REPOSITORY}"


class ReleaseStateUncertainError(RuntimeError):
    """A rename succeeded, but its directory durability could not be confirmed."""


def require(condition, message):
    if not condition:
        raise ValueError(message)


class SafeRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, request, fp, code, message, headers, new_url):
        require(urllib.parse.urlsplit(new_url).scheme == "https", "Insecure artifact redirect")
        redirected = super().redirect_request(request, fp, code, message, headers, new_url)
        if urllib.parse.urlsplit(new_url).netloc != urllib.parse.urlsplit(request.full_url).netloc:
            redirected.remove_header("Authorization")
        return redirected


class GitHub:
    def __init__(self):
        token = next((os.environ[key] for key in (
            "GH_TOKEN", "GITHUB_TOKEN_PERSONAL_CLASSIC", "GITHUB_TOKEN"
        ) if os.environ.get(key)), None)
        require(token, "Set GH_TOKEN, GITHUB_TOKEN_PERSONAL_CLASSIC, or GITHUB_TOKEN to read the CI status of the release.")
        self.headers = {
            "Authorization": f"Bearer {token}",
            "Accept": "application/vnd.github+json",
            "X-GitHub-Api-Version": "2022-11-28",
        }
        self.opener = urllib.request.build_opener(SafeRedirect())

    def open(self, path):
        request = urllib.request.Request(API + path, headers=self.headers)
        return self.opener.open(request, timeout=120)

    def json(self, path):
        with self.open(path) as response:
            return json.load(response)


def digest(filename):
    with open(filename, "rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def git(*args):
    return subprocess.check_output(["git", *args], text=True).strip()


def safe_name(name):
    return (
        isinstance(name, str)
        and name not in ("", ".", "..")
        and not name.startswith("/")
        and all(part not in ("", ".", "..") for part in name.split("/"))
        and "\\" not in name
    )


def sensitive_path(name):
    return any(
        part == ".git" or part == ".env" or part.startswith(".env.")
        or part in ("logs", "GitHub_private_key.pem")
        for part in name.split("/")
    )


def files_in(directory):
    result = {}
    for path in sorted(directory.rglob("*")):
        name = path.relative_to(directory).as_posix()
        if name in RUNTIME_LINKS or name == "release.json":
            continue
        require(not sensitive_path(name), f"Runtime/private file in immutable assets: {name}")
        require(not path.is_symlink(), f"Symlink in immutable assets: {name}")
        if path.is_file():
            result[name] = digest(path)
    return result


def stamp(binary, revision):
    """Writes the revision into the place that the server binary keeps for it."""
    data = binary.read_bytes()
    placeholder = COMMIT_STAMP_PREFIX + bytes(len(revision))
    require(data.count(placeholder) == 1, "The server binary needs exactly one commit placeholder.")
    binary.write_bytes(data.replace(placeholder, COMMIT_STAMP_PREFIX + revision.encode()))


def manifest(directory):
    revision = os.environ.get("HANABI_BUILD_REVISION")
    if revision is None:
        revision = git("rev-parse", "HEAD")
        dirty = bool(git("status", "--porcelain", "--untracked-files=normal"))
    else:
        # A supplied revision identifies source but cannot attest checkout cleanliness.
        dirty = None
    require(re.fullmatch(r"[a-f0-9]{40}", revision), "Invalid build revision")
    stamp(directory / "hanabi-live", revision)
    metadata = {
        "format": RELEASE_FORMAT,
        "platform": RELEASE_PLATFORM,
        "revision": revision,
        "clientVersion": (directory / "public/js/bundles/version.txt").read_text().strip(),
        "dirty": dirty,
        "bunVersion": subprocess.check_output(["bun", "--version"], text=True).strip(),
        "files": files_in(directory),
        "rustTarget": "x86_64-unknown-linux-musl",
        "rustVersion": subprocess.check_output(
            ["rustc", "--version"], cwd="server", text=True
        ).strip(),
    }
    (directory / "release.json").write_text(json.dumps(metadata, indent=2) + "\n")


def verify(directory):
    require(not directory.is_symlink(), "Release directory cannot be a symlink.")
    metadata_path = directory / "release.json"
    require(not metadata_path.is_symlink(), "Manifest cannot be a symlink.")
    metadata = json.loads(metadata_path.read_text())
    require(isinstance(metadata, dict), "Invalid release metadata")
    revision = metadata.get("revision", "")
    require(metadata.get("format") == RELEASE_FORMAT, "Unsupported release format")
    require(metadata.get("platform") == RELEASE_PLATFORM, "Unsupported platform")
    require(re.fullmatch(r"[a-f0-9]{40}", revision), "Invalid revision")
    require(metadata.get("clientVersion") == revision, "Invalid client cache version")
    expected = metadata["files"]
    require(
        isinstance(expected, dict)
        and all(
            safe_name(name) and isinstance(value, str) and re.fullmatch(r"[a-f0-9]{64}", value)
            for name, value in expected.items()
        ),
        "Unsafe manifest path or checksum",
    )
    require(files_in(directory) == expected, "Release file checksums or file set differ.")
    for name in (
        "hanabi-live",
        "public/js/bundles/version.txt",
        "public/js/bundles/git_revision.txt",
        f"public/js/bundles/main.{metadata['clientVersion']}.min.js",
        f"public/css/main.{metadata['clientVersion']}.min.css",
    ):
        require(name in expected, f"Missing required file: {name}")
    require(
        "packages/data/src/json/chatReplyCommands.json" in expected,
        "Missing required file: packages/data/src/json/chatReplyCommands.json",
    )
    for name, value in (("git_revision.txt", revision), ("version.txt", metadata["clientVersion"])):
        require(
            (directory / "public/js/bundles" / name).read_text().strip() == value,
            f"Client/server mismatch: {name}",
        )
    require(
        subprocess.check_output(
            [str(directory / "hanabi-live"), "--version"],
            stderr=subprocess.STDOUT,
            text=True,
            timeout=10,
        ).strip() == revision,
        "Compiled server revision does not match manifest.",
    )
    return metadata


def deployment_root(value):
    root = Path(value)
    require(root.is_absolute(), "Deployment root must be absolute.")
    require(root == root.resolve(), "Deployment root must be canonical, without symlinks.")
    require(root.parent != root and root.name not in ("", ".", ".."), "Unsafe deployment root")
    require((root / ".hanabi-releases").is_file(), "Run init on a NEW dedicated deployment root first.")
    for name in ("shared", "releases"):
        require((root / name).is_dir() and not (root / name).is_symlink(), f"Invalid {name} directory")
    return root


def sync_directory(directory):
    descriptor = os.open(directory, os.O_RDONLY | os.O_DIRECTORY)
    try:
        os.fsync(descriptor)
    finally:
        os.close(descriptor)


@contextlib.contextmanager
def locked(root):
    lock = root / "shared/.lifecycle.lock"
    require(lock.is_file() and not lock.is_symlink(), "Invalid lifecycle lock")
    with lock.open("r+") as stream:
        fcntl.flock(stream, fcntl.LOCK_EX | fcntl.LOCK_NB)
        yield


def init_root(value):
    root = Path(value)
    require(root.is_absolute() and root == root.resolve(), "Use a canonical absolute deployment path.")
    require(not root.exists(), "Deployment root must not already exist.")
    root.mkdir(mode=0o750)
    (root / ".hanabi-releases").touch()
    (root / "releases").mkdir()
    (root / "shared").mkdir(mode=0o750)
    for name in ("logs", "letsencrypt"):
        (root / "shared" / name).mkdir(mode=0o750)
    (root / "shared/.lifecycle.lock").touch(mode=0o600)
    print(f"Initialized: {root}")


def stage(root, archive, checksum):
    require(re.fullmatch(r"[a-f0-9]{64}", checksum), "Supply the archive's SHA-256 from its .sha256 file.")
    # Extract the exact bytes verified, even if the download path is replaced.
    archive_bytes = archive.read_bytes()
    require(hashlib.sha256(archive_bytes).hexdigest() == checksum, "Archive SHA-256 mismatch")
    with locked(root):
        staging = root / "releases/.staging"
        require(not staging.exists(), "Staging directory already exists; investigate the interrupted install.")
        staging.mkdir()
        try:
            with tarfile.open(fileobj=io.BytesIO(archive_bytes), mode="r:gz") as stream:
                members = stream.getmembers()
                seen = set()
                for member in members:
                    name = member.name.removeprefix("./").rstrip("/")
                    if name in ("", ".") and member.isdir():
                        continue
                    require(safe_name(name) and name not in seen, "Unsafe or duplicate archive path")
                    require(member.isfile() or member.isdir(), "Archive links and special files are forbidden.")
                    require(
                        name.split("/")[0] not in RUNTIME_LINKS
                        and not sensitive_path(name),
                        "Runtime state and Git data are forbidden in releases.",
                    )
                    require(member.mode & 0o7000 == 0, "Special archive permissions are forbidden.")
                    seen.add(name)
                stream.extractall(staging, members=members, filter="data")
            metadata = verify(staging)
            destination = root / "releases" / metadata["revision"]
            require(not destination.exists(), "This revision is already installed.")
            for name, target in RUNTIME_LINKS.items():
                (staging / name).symlink_to(Path("../../shared") / target)
            # Make the verified payload durable before it is renamed into place.
            directories = [staging]
            for path in staging.rglob("*"):
                if path.is_symlink():
                    continue
                if path.is_dir():
                    directories.append(path)
                else:
                    with path.open("rb") as file:
                        os.fsync(file.fileno())
            for directory in reversed(directories):
                sync_directory(directory)
            os.rename(staging, destination)
            try:
                sync_directory(root / "releases")
            except OSError as error:
                raise ReleaseStateUncertainError(
                    f"Staged release was renamed to {destination}, but directory sync failed: {error}. "
                    "Staged durability is uncertain. Inspect the staged release and repair storage "
                    "before using it."
                ) from error
            print(f"Verified and staged: {destination}")
        finally:
            if staging.exists():
                shutil.rmtree(staging)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    for command in ("manifest", "verify"):
        commands.add_parser(command).add_argument("directory", type=Path)
    commands.add_parser("init").add_argument("root")
    stage_parser = commands.add_parser("stage")
    stage_parser.add_argument("root")
    stage_parser.add_argument("archive", type=Path)
    stage_parser.add_argument("sha256", help="The checksum from the .sha256 file that the release build wrote")
    args = parser.parse_args()
    try:
        if args.command == "manifest":
            manifest(args.directory.resolve())
        elif args.command == "verify":
            verify(args.directory.absolute())
        elif args.command == "init":
            init_root(args.root)
        else:
            stage(deployment_root(args.root), args.archive, args.sha256)
    except ReleaseStateUncertainError as error:
        parser.exit(2, f"Release state changed; durability unconfirmed: {error}\n")
    except (OSError, ValueError, KeyError, subprocess.SubprocessError, tarfile.TarError) as error:
        parser.exit(1, f"Release operation refused: {error}\n")


if __name__ == "__main__":
    main()
