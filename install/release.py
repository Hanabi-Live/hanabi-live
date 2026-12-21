#!/usr/bin/env python3
"""Build verification and staging of native releases."""

import argparse
import hashlib
import io
import json
import os
from pathlib import Path
import re
import subprocess
import tarfile
import urllib.error
import urllib.parse
import urllib.request


# The installation's files that a deployment links into a staged release, so that its server can
# check itself: `RUNTIME_LINKS` in server/src/release.rs.
RUNTIME_LINKS = (".env", "letsencrypt")
# The manifest format and platform that the server's release verification accepts.
RELEASE_FORMAT = 2
RELEASE_PLATFORM = "linux-amd64"
# The text in front of the server's commit in its binary: `COMMIT_STAMP_PREFIX` in
# server/src/restart.rs.
COMMIT_STAMP_PREFIX = b"HANABI_BUILD_COMMIT="
# A full Git commit hash, which names a release, and a SHA-256 checksum, in hexadecimal.
REVISION_PATTERN = r"[a-f0-9]{40}"
SHA256_PATTERN = r"[a-f0-9]{64}"
# The manifest of a release, and the file that names the revision of the client.
MANIFEST = "release.json"
VERSION_FILE = "public/js/bundles/version.txt"
REPOSITORY = "Hanabi-Live/hanabi-live"
API = f"https://api.github.com/repos/{REPOSITORY}"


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
        if name == MANIFEST:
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
    revision = git("rev-parse", "HEAD")
    dirty = bool(git("status", "--porcelain", "--untracked-files=normal"))
    require(re.fullmatch(REVISION_PATTERN, revision), "Invalid build revision")
    stamp(directory / "hanabi-live", revision)
    metadata = {
        "format": RELEASE_FORMAT,
        "platform": RELEASE_PLATFORM,
        "revision": revision,
        "dirty": dirty,
        "bunVersion": subprocess.check_output(["bun", "--version"], text=True).strip(),
        "files": files_in(directory),
        "rustTarget": "x86_64-unknown-linux-musl",
        "rustVersion": subprocess.check_output(
            ["rustc", "--version"], cwd="server", text=True
        ).strip(),
    }
    (directory / MANIFEST).write_text(json.dumps(metadata, indent=2) + "\n")


def verify(directory):
    require(not directory.is_symlink(), "Release directory cannot be a symlink.")
    metadata_path = directory / MANIFEST
    require(not metadata_path.is_symlink(), "Manifest cannot be a symlink.")
    metadata = json.loads(metadata_path.read_text())
    require(isinstance(metadata, dict), "Invalid release metadata")
    revision = metadata.get("revision", "")
    require(metadata.get("format") == RELEASE_FORMAT, "Unsupported release format")
    require(metadata.get("platform") == RELEASE_PLATFORM, "Unsupported platform")
    require(re.fullmatch(REVISION_PATTERN, revision), "Invalid revision")
    expected = metadata["files"]
    require(
        isinstance(expected, dict)
        and all(
            safe_name(name) and isinstance(value, str) and re.fullmatch(SHA256_PATTERN, value)
            for name, value in expected.items()
        ),
        "Unsafe manifest path or checksum",
    )
    require(files_in(directory) == expected, "Release file checksums or file set differ.")
    for name in (
        "hanabi-live",
        VERSION_FILE,
        f"public/js/bundles/main.{revision}.min.js",
        f"public/css/main.{revision}.min.css",
    ):
        require(name in expected, f"Missing required file: {name}")
    require(
        (directory / VERSION_FILE).read_text().strip() == revision,
        "Client/server mismatch: version.txt",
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


def sync_directory(directory):
    descriptor = os.open(directory, os.O_RDONLY | os.O_DIRECTORY)
    try:
        os.fsync(descriptor)
    finally:
        os.close(descriptor)


def stage(archive, checksum, destination):
    """Extracts the release archive to a new directory, and verifies it."""
    require(re.fullmatch(SHA256_PATTERN, checksum), "Supply the archive's SHA-256 from its .sha256 file.")
    # Extract the exact bytes verified, even if the download path is replaced.
    archive_bytes = archive.read_bytes()
    require(hashlib.sha256(archive_bytes).hexdigest() == checksum, "Archive SHA-256 mismatch")
    destination.mkdir()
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
                name.split("/")[0] not in RUNTIME_LINKS and not sensitive_path(name),
                "Runtime state and Git data are forbidden in releases.",
            )
            require(member.mode & 0o7000 == 0, "Special archive permissions are forbidden.")
            seen.add(name)
        stream.extractall(destination, members=members, filter="data")
    metadata = verify(destination)
    print(f"Verified and staged: {destination}")
    return metadata


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    for command in ("manifest", "verify"):
        commands.add_parser(command).add_argument("directory", type=Path)
    stage_parser = commands.add_parser("stage")
    stage_parser.add_argument("archive", type=Path)
    stage_parser.add_argument("sha256", help="The checksum from the .sha256 file that the release build wrote")
    stage_parser.add_argument("destination", type=Path, help="A new directory for the release")
    args = parser.parse_args()
    try:
        if args.command == "manifest":
            manifest(args.directory.resolve())
        elif args.command == "verify":
            verify(args.directory.absolute())
        else:
            stage(args.archive, args.sha256, args.destination)
    except (OSError, ValueError, KeyError, subprocess.SubprocessError, tarfile.TarError) as error:
        parser.exit(1, f"Release operation refused: {error}\n")


if __name__ == "__main__":
    main()
