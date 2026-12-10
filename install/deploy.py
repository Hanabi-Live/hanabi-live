"""Deploy a release built from approved main to an already-running source-layout installation, or
roll back the last deployment."""

import argparse
import fcntl
import json
import os
from pathlib import Path
import re
import shutil
import signal
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request

import release
from release import GitHub, REPOSITORY


RESERVE_BYTES = 256 * 1024 * 1024
KEEP_DEPLOYMENTS = 5  # Replaced files from recent deployments are kept for rollback.
# A deployment with migrations saves the database first, in this file of its records. The dumps of
# the newest deployments are kept, so that the data that a migration changed can be found again.
DATABASE_DUMP = "database.sql.zst"
KEEP_DATABASE_DUMPS = 3
SERVICE = "hanabi-live"
# What "migrate status" writes after a pending migration that needs a stopped server, with the
# minutes of downtime from its "-- downtime-minutes: N" line, if it has one.
REQUIRES_STOP_NOTE = re.compile(r"\(requires a stopped server(?: for (\d+) minutes?)?\)$")
# The file in "backups" that asks deploy.sh, which runs as root, to start the server.
START_REQUEST = ".start-request"
# The CI jobs that must pass before a revision is deployed. A matrix job is named "lint (rust)".
GATE_JOBS = ("client-build", "server-build", "lint", "test")
# The client files that are named after their revision, by directory. Each deployment adds a set.
REVISION_FILES = {
    "public/js/bundles": re.compile(r"main\.([a-f0-9]{40})\.min\.js(?:\.map|\.br|\.gz)?"),
    "public/css": re.compile(r"main\.([a-f0-9]{40})\.(?:min\.css(?:\.br|\.gz)?|icons\.woff2)"),
}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def command(root, *arguments):
    return subprocess.check_output(arguments, cwd=root, text=True).strip()


def matching_runs(runs, revision):
    return [
        run for run in runs
        if run["head_sha"] == revision
        and run["head_branch"] == "main"
        and run["event"] == "push"
        and run["path"] == ".github/workflows/ci.yml"
        and run["head_repository"]["full_name"] == REPOSITORY
    ]


def gate_jobs(github, run):
    """The jobs of the run that the deployment waits for."""
    jobs = []
    page = 1
    while True:
        response = github.json(
            f"/actions/runs/{run['id']}/attempts/{run['run_attempt']}/jobs?per_page=100&page={page}"
        )
        jobs.extend(job for job in response["jobs"]
                    if any(job["name"] == name or job["name"].startswith(f"{name} (")
                           for name in GATE_JOBS))
        if page * 100 >= response["total_count"]:
            break
        page += 1
    for job in jobs:
        require(job["run_id"] == run["id"] and job["run_attempt"] == run["run_attempt"]
                and job["head_sha"] == run["head_sha"],
                "A CI job belongs to a different run, attempt, or revision.")
    return jobs


def await_approved_run(github, revision):
    detail = (f"CI for main {revision}: "
              f"https://github.com/{REPOSITORY}/actions/workflows/ci.yml")
    last = None

    def timed_out(_signal_number, _frame):
        raise TimeoutError(f"CI wait timed out after 5 minutes; no deployment performed.\n{detail}")

    previous_handler = signal.signal(signal.SIGALRM, timed_out)
    # Bound stalled API requests as well as the polling sleeps.
    signal.setitimer(signal.ITIMER_REAL, 300)
    try:
        while True:
            runs = github.json(
                f"/actions/workflows/ci.yml/runs?event=push&branch=main&head_sha={revision}&per_page=100"
            )["workflow_runs"]
            matches = matching_runs(runs, revision)
            if matches:
                run = max(matches, key=lambda run: run["id"])
                detail = (f"CI for main {revision}: https://github.com/{REPOSITORY}"
                          f"/actions/runs/{run['id']}/attempts/{run['run_attempt']}")
                jobs = gate_jobs(github, run)
                for job in jobs:
                    detail += f"\n{job['name']}: {job['conclusion'] or job['status']}"
                failed = [job["name"] for job in jobs
                          if job["status"] == "completed" and job["conclusion"] != "success"]
                require(not failed, f"CI checks failed; no deployment performed.\n{detail}")
                missing = [name for name in GATE_JOBS
                           if not any(job["name"] == name or job["name"].startswith(f"{name} (")
                                      for job in jobs)]
                if not missing and all(job["status"] == "completed" for job in jobs):
                    return run
                require(run["status"] != "completed",
                        f"CI finished without the jobs: {', '.join(missing)}\n{detail}")
            else:
                detail = (f"No CI run found for main {revision}. Check the CI runs: "
                          f"https://github.com/{REPOSITORY}/actions/workflows/ci.yml")
            if detail != last:
                print(f"Waiting for CI (5-minute limit).\n{detail}", flush=True)
                last = detail
            time.sleep(5)
    finally:
        signal.setitimer(signal.ITIMER_REAL, 0)
        signal.signal(signal.SIGALRM, previous_handler)


def stage_upload(archive, revision, work):
    """Verifies the uploaded release of the revision and stages it."""
    name = f"hanabi-live-{revision}-linux-amd64.tar.gz"
    require(archive.name == name, f"The uploaded release is not for main {revision}: {archive.name}")
    checksum = archive.with_name(name + ".sha256").read_text().split()
    require(len(checksum) == 2 and re.fullmatch(r"[a-f0-9]{64}", checksum[0])
            and checksum[1] == name, "Invalid release checksum file.")
    require(shutil.disk_usage(work).free > archive.stat().st_size * 4 + RESERVE_BYTES,
            "Insufficient disk headroom for staging and backups.")
    store = work / "staging"
    release.init_root(str(store))
    release.stage(store, archive, checksum[0])
    staged = store / "releases" / revision
    metadata = release.verify(staged)
    require(metadata["revision"] == revision
            and metadata.get("dirty") is False, "Release identity or clean-build provenance differs.")
    return staged, metadata


def control(port, path, method="GET"):
    request = urllib.request.Request(f"http://127.0.0.1:{port}{path}", method=method)
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            text = response.read().decode()
    except urllib.error.HTTPError as error:
        with error:
            detail = error.read(8192).decode(errors="replace").strip()
        raise urllib.error.URLError(
            f"Control request {path} returned HTTP {error.code}: {detail or error.reason}"
        ) from error
    return json.loads(text) if path == "/metrics" else text.strip()


def healthy(metrics):
    recovery = metrics["recovery"]
    return (
        metrics["draining"] is False
        and recovery["storageInitialized"] is True
        and recovery["stateHealthy"] is True
        and recovery["pendingTransactions"] == 0
    )


# How long a deployment waits for the server to become healthy. The server saves a checkpoint about
# twice a second, and a save in progress makes one sample of the metrics unhealthy.
HEALTHY_WAIT_SECONDS = 10


def await_healthy(port):
    """Whether the server becomes healthy within `HEALTHY_WAIT_SECONDS`."""
    deadline = time.monotonic() + HEALTHY_WAIT_SECONDS
    while not healthy(control(port, "/metrics")):
        if time.monotonic() >= deadline:
            return False
        time.sleep(0.5)
    return True


VERSION_FILES = ["public/js/bundles/git_revision.txt", "public/js/bundles/version.txt"]


def runtime_files(metadata):
    prefixes = ("public/", "misc/", "server/src/views/", "packages/game/src/json/",
                "packages/data/src/json/")
    return publication_order(name for name in metadata["files"]
                             if name == "hanabi-live" or name.startswith(prefixes))


def publication_order(names):
    """Orders files so that the server and the pages that name new client files come after those
    files, and the version files come last."""
    names = set(names)
    supporting = sorted(name for name in names if name not in VERSION_FILES
                        and name != "hanabi-live" and not name.endswith(".html"))
    html = sorted(name for name in names if name.endswith(".html"))
    return (supporting + (["hanabi-live"] if "hanabi-live" in names else []) + html
            + [name for name in VERSION_FILES if name in names])


def safe_target(root, name):
    require(release.safe_name(name), f"Unsafe publication path: {name}")
    target = root / name
    require(target.resolve().is_relative_to(root), f"Publication path escapes installation: {name}")
    require(not target.is_symlink(), f"Publication target is a symlink: {name}")
    return target


def backup(root, staged, names, work):
    """Copies the installation's files that the staged files replace into the deployment's records."""
    required = RESERVE_BYTES
    for name in names:
        target = safe_target(root, name)
        required += (staged / name).stat().st_size
        if target.exists():
            required += target.stat().st_size
    require(shutil.disk_usage(root).free > required, "Insufficient disk headroom for publication.")
    destination = work / "previous"
    destination.mkdir()
    for name in names:
        target = safe_target(root, name)
        if target.exists():
            saved = destination / name
            saved.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(target, saved)
            with saved.open("rb") as stream:
                os.fsync(stream.fileno())
    return destination


def dump_database(root, work):
    """Saves a compressed copy of the database in the deployment's records, before its migrations.

    It runs while the server still serves players. pg_dump reads one snapshot and blocks no writes.
    """
    nightly = [path.stat().st_size for path in (root / "backups").glob("*.sql.*")]
    require(shutil.disk_usage(work).free > max(nightly, default=0) * 2 + RESERVE_BYTES,
            "Insufficient disk headroom for a database dump.")
    partial = work / f".{DATABASE_DUMP}.partial"
    script = ('set -euo pipefail; source scripts/lib/database.sh; '
              'PGPASSWORD="$DB_PASSWORD" pg_dump --host="$DB_HOST" --port="$DB_PORT" '
              '--username="$DB_USER" --dbname="$DB_NAME" | nice zstd -3 --threads=1 --quiet > "$1"')
    try:
        subprocess.run(["bash", "-c", script, "dump", str(partial)], cwd=root, check=True)
        subprocess.run(["zstd", "--test", "--quiet", str(partial)], check=True)
        os.replace(partial, work / DATABASE_DUMP)
    finally:
        partial.unlink(missing_ok=True)
    return work / DATABASE_DUMP


def publish(root, staged, metadata):
    for name in runtime_files(metadata):
        source = staged / name
        require(release.digest(source) == metadata["files"][name], f"Staged file changed: {name}")
    replace(root, staged, runtime_files(metadata))


def replace(root, source, names):
    """Replaces each named file of the installation with the one in the source, atomically."""
    for name in names:
        target = safe_target(root, name)
        target.parent.mkdir(parents=True, exist_ok=True)
        descriptor, temporary = tempfile.mkstemp(prefix=f".{target.name}.", dir=target.parent)
        os.close(descriptor)
        temporary = Path(temporary)
        try:
            shutil.copy2(source / name, temporary)
            with temporary.open("rb") as stream:
                os.fsync(stream.fileno())
            os.replace(temporary, target)
            release.sync_directory(target.parent)
        finally:
            temporary.unlink(missing_ok=True)


def prune(backups):
    """Keep records of finished deployments, but only recent replaced files and no staged releases.

    Deployments that failed after changing production are evidence, so they are left as they are.
    One that stopped while staging changed nothing, so only its record is kept.
    """
    try:
        finished = []
        for work in backups.glob("deploy-*"):
            journal = work / "deployment.json"
            try:
                phase = json.loads(journal.read_text()).get("phase")
                if phase in ("verified", "checked", "staging"):
                    finished.append((journal.stat().st_mtime, work, phase))
            except (OSError, ValueError):
                continue
        # Checks replace no files, so only deployments count toward the rollback limit.
        rollbacks = 0
        dumps = 0
        for _, work, phase in sorted(finished, reverse=True):
            kept = {"deployment.json"}
            if phase == "verified" and rollbacks < KEEP_DEPLOYMENTS:
                kept.add("previous")
                rollbacks += 1
            if (work / DATABASE_DUMP).is_file() and dumps < KEEP_DATABASE_DUMPS:
                kept.add(DATABASE_DUMP)
                dumps += 1
            for path in work.iterdir():
                if path.name in kept:
                    continue
                if path.is_dir() and not path.is_symlink():
                    shutil.rmtree(path)
                else:
                    path.unlink()
    except OSError as error:
        print(f"Warning: could not remove old deployment files: {error}", file=sys.stderr)


def prune_client(root, backups, revisions):
    """Remove the client files of old revisions.

    Keeps the files of the given revisions, and of every deployment whose replaced files are kept,
    because a rollback to its old revision needs them. Removes nothing else.
    """
    try:
        kept = set(revisions)
        for work in backups.glob("deploy-*"):
            if (work / "previous").exists():
                record = json.loads((work / "deployment.json").read_text())
                kept.update((record["previous"], record["revision"]))
        for directory, pattern in REVISION_FILES.items():
            folder = root / directory
            require(folder.resolve() == folder, f"Client directory is a symlink: {directory}")
            with os.scandir(folder) as entries:
                for entry in entries:
                    match = pattern.fullmatch(entry.name)
                    if (match and match[1] not in kept
                            and entry.is_file(follow_symlinks=False)):
                        os.unlink(entry.path)
    except (OSError, ValueError, KeyError, TypeError) as error:
        print(f"Warning: could not remove old client files: {error}", file=sys.stderr)


def prepare(root, staged):
    shared = staged.parent.parent / "shared"
    (shared / ".env").symlink_to(root / ".env")
    if (root / "letsencrypt").exists():
        (shared / "letsencrypt").rmdir()
        (shared / "letsencrypt").symlink_to(root / "letsencrypt", target_is_directory=True)
    subprocess.run([str(staged / "hanabi-live"), "--check-startup"], cwd=staged, check=True)
    # The status command refuses a database newer than the release.
    status = subprocess.run([str(staged / "hanabi-live"), "migrate", "status"],
                            check=True, capture_output=True, text=True).stdout
    print(status, end="", flush=True)
    pending = [line for line in status.splitlines() if line.startswith("Pending: ")]
    stops = [match for line in pending if (match := REQUIRES_STOP_NOTE.search(line))]
    require(all(match[1] is not None for match in stops),
            'A pending migration that requires a stopped server needs a "-- downtime-minutes: N" '
            "line, so that players know how long the site is down. No live files were changed.")
    downtime = sum(int(match[1]) for match in stops) if stops else None
    return bool(pending), downtime


def stop_message(downtime):
    """The reason that players see when the server stops for migrations."""
    minutes = max(downtime, 1)
    unit = "minute" if minutes == 1 else "minutes"
    return f"Updating the database. The site will be back in about {minutes} {unit}."


def is_stopped():
    """Whether the server's service is stopped. A server that restarts itself keeps its process, so
    the service stays active while it restarts."""
    state = subprocess.run(["systemctl", "is-active", SERVICE], check=False,
                           capture_output=True, text=True).stdout.strip()
    return state in ("inactive", "failed")


def await_stop(timeout=180):
    """Waits until the server process exits, after a graceful stop."""
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if subprocess.run(["systemctl", "is-active", "--quiet", SERVICE], check=False).returncode != 0:
            return
        time.sleep(1)
    raise ValueError(f"The server did not stop within {timeout} seconds.")


def request_start(backups):
    """Asks deploy.sh, which runs as root, to start the stopped server."""
    (backups / START_REQUEST).touch()


def restart_previous(root, backups, port, running):
    """Starts the previous server again after a migration failed while the server was stopped.

    Such migrations run in one transaction, so a failed one undoes the others, and the previous
    release can still use the database. A "-- no-transaction" migration commits on its own, so the
    database can then be too new for the previous release. The server stays stopped then.
    """
    status = subprocess.run([str(root / "hanabi-live"), "migrate", "status"], cwd=root,
                            capture_output=True, text=True, check=False)
    if status.returncode != 0 or "No pending migrations." not in status.stdout:
        print(f"{status.stdout}{status.stderr}The database does not fit the previous release. "
              f"The server is stopped. Start it with: systemctl start {SERVICE}", file=sys.stderr)
        return
    request_start(backups)
    try:
        await_restart(port, running)
    except ValueError as error:
        print(f"The previous server did not start again: {error}", file=sys.stderr)
        return
    print(f"The migrations were undone, and the previous server ({running}) is running again.",
          file=sys.stderr)


def await_restart(port, revision, timeout=180):
    deadline = time.monotonic() + timeout
    last = "Waiting for the replacement server."
    while time.monotonic() < deadline:
        try:
            serving = control(port, "/version")
            if serving == revision and healthy(control(port, "/metrics")):
                return
            detail = f"Serving {serving}; target revision and healthy recovery are required."
        except (urllib.error.URLError, TimeoutError, ConnectionError) as error:
            detail = f"Waiting for restart: {error}"
        if detail != last:
            print(detail, flush=True)
            last = detail
        time.sleep(2)
    raise ValueError(f"Restart was not verified within {timeout} seconds. {last}")


def running_server(root):
    """The control port and revision of the installation's server, and whether it is stopped. A
    running server must be healthy. Either way, the installed files must be of one revision.

    A stopped server, such as one that a failed deployment left down, has the revision of its
    installed binary. A deployment or a rollback then starts the server at the end.
    """
    require(not (root / "release.json").exists(),
            "This script is for the running source-layout installation, not the opt-in release store.")
    require((root / ".env").is_file(), "Missing production .env.")
    require(not command(root, "git", "status", "--porcelain"), "Source checkout is dirty; preserve and resolve changes first.")
    port = int(command(root, "bash", "-c", 'set -e; source .env; printf "%s" "${LOCALHOST_PORT:-8081}"'))
    require(1 <= port <= 65535, "Invalid control port.")
    installed = command(root, str(root / "hanabi-live"), "--version")
    stopped = is_stopped()
    running = installed if stopped else control(port, "/version")
    require(re.fullmatch(r"[a-f0-9]{40}", running), "Running server did not identify a Rust revision.")
    require(installed == running,
            "Installed and running binaries differ. Investigate the unfinished deployment first.")
    require((root / "public/js/bundles/git_revision.txt").read_text().strip() == running,
            "Installed client and running server revisions differ. Investigate the unfinished deployment first.")
    installed_version = (root / "public/js/bundles/version.txt").read_text().strip()
    require(installed_version == running, "Installed client version does not match the running revision.")
    if stopped:
        print(f"The server is stopped. Its installed revision is {running}; it starts at the end.",
              flush=True)
    else:
        require(await_healthy(port), "Recovery is unhealthy, frozen, or draining; refusing deployment.")
    return port, running, stopped


def unchanged(port, running, stopped):
    """Whether the server is as `running_server` found it, before files change."""
    if stopped:
        return is_stopped()
    return control(port, "/version") == running and await_healthy(port)


def deploy(root, archive, check, apply_migrations):
    port, running, stopped = running_server(root)
    github = GitHub()
    named = re.fullmatch(r"hanabi-live-([a-f0-9]{40})-linux-amd64\.tar\.gz", archive.name)
    require(named, f"The uploaded release is not named after a revision: {archive.name}")
    revision = named[1]
    # Main can move on while the release builds and CI runs. The release still deploys, if its
    # revision is on main.
    command(root, "git", "fetch", "--quiet", "origin", "main")
    main = command(root, "git", "rev-parse", "FETCH_HEAD")
    require(subprocess.run(["git", "merge-base", "--is-ancestor", revision, main],
                           cwd=root, check=False).returncode == 0,
            f"The release's revision {revision} is not on main.")
    if revision != main:
        print(f"Main moved on to {main}. Deploying the built revision: {revision}", flush=True)
    run = await_approved_run(github, revision)
    print(f"Approved main revision {revision} in CI run: {run['id']}", flush=True)
    if running == revision and not stopped:
        print("Already serving the approved revision with healthy recovery.")
        return
    command(root, "git", "fetch", "--quiet", "origin", revision)
    subprocess.run(["git", "merge-base", "--is-ancestor", "HEAD", revision], cwd=root, check=True)
    subprocess.run(["git", "merge-base", "--is-ancestor", running, revision], cwd=root, check=True)
    backups = root / "backups"
    backups.mkdir(exist_ok=True)
    with (backups / ".deploy.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        work = Path(tempfile.mkdtemp(prefix="deploy-", dir=backups))
        print(f"Deployment records and file backups: {work}", flush=True)
        journal = work / "deployment.json"
        record = {"previous": running, "revision": revision, "run": run["id"], "phase": "staging"}

        def save():
            journal.write_text(json.dumps(record, indent=2) + "\n")

        def phase(value):
            record["phase"] = value
            save()
            print(value, flush=True)

        # Record the deployment before staging, so that pruning can find a failed one.
        save()

        needs_stop = False
        try:
            staged, metadata = stage_upload(archive, revision, work)
            pending, downtime = prepare(root, staged)
            needs_stop = downtime is not None
            if check:
                print(f"Preflight passed; pending migrations: {pending}; a stopped server: {needs_stop}"
                      + (f" ({stop_message(downtime)})" if needs_stop else "") + ". "
                      "No deployment or restart performed.")
                phase("checked")
                prune(backups)
                return
            require(not pending or apply_migrations,
                    "Pending migrations require review and --apply-migrations. No live files were changed.")
            require(unchanged(port, running, stopped),
                    "Server state changed during staging; refusing publication.")
            record["checkout"] = command(root, "git", "rev-parse", "HEAD")
            backup(root, staged, runtime_files(metadata), work)
            phase("backed-up")
            if pending:
                phase("dumping")
                print(f"Saved the database: {dump_database(root, work)}", flush=True)
            if needs_stop and not stopped:
                # A migration needs a stopped server. The site is down until the new server starts.
                phase("stopping")
                query = urllib.parse.urlencode({"message": stop_message(downtime)})
                require(control(port, f"/gracefulStop?{query}", "POST") == "success",
                        "Stop request was not acknowledged.")
                await_stop()
            if pending:
                phase("migrating")
                subprocess.run([str(staged / "hanabi-live"), "migrate", "apply"], check=True)
                # The startup check reads the live tables only once no migration is pending.
                subprocess.run([str(staged / "hanabi-live"), "--check-startup"], cwd=staged, check=True)
            phase("publishing")
            # The release holds the built files; post-merge dependency/build hooks must not run here.
            subprocess.run(["git", "-c", "core.hooksPath=/dev/null", "merge", "--ff-only", revision],
                           cwd=root, check=True)
            publish(root, staged, metadata)
            subprocess.run([str(root / "hanabi-live"), "--check-startup"], cwd=root, check=True)
            phase("restarting")
            if needs_stop or stopped:
                request_start(backups)
            else:
                require(control(port, "/gracefulRestart", "POST") == "success", "Restart request was not acknowledged.")
            await_restart(port, revision)
            for name in runtime_files(metadata):
                require(release.digest(root / name) == metadata["files"][name], f"Published file differs: {name}")
            phase("verified")
            prune(backups)
            # Clients that still run the previous revision can request its files.
            prune_client(root, backups, (running, revision))
        except (OSError, ValueError, KeyError, subprocess.SubprocessError):
            print(f"Deployment stopped in phase {record['phase']}. Preserve {work}; "
                  "no automatic rollback or state deletion was attempted.", file=sys.stderr)
            if record["phase"] == "migrating" and (needs_stop or stopped):
                restart_previous(root, backups, port, running)
            elif stopped or (record["phase"] in ("stopping", "publishing", "restarting") and needs_stop):
                print(f"The server is stopped. Start it with: systemctl start {SERVICE}", file=sys.stderr)
            raise


def rollback(root, check_only):
    """Puts back the files that the last deployment replaced, and restarts into them.

    It builds nothing and waits for no CI, so it takes about a minute. The previous release checks
    the database and the live tables before any file changes. It refuses a database that a
    deployment migrated past it.
    """
    port, running, stopped = running_server(root)
    backups = root / "backups"
    with (backups / ".deploy.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        deployments = []
        for journal in backups.glob("deploy-*/deployment.json"):
            record = json.loads(journal.read_text())
            if (record.get("phase") == "verified" and record.get("revision") == running
                    and "rollback" not in record and (journal.parent / "previous").is_dir()):
                deployments.append((journal.stat().st_mtime, journal.parent, record))
        require(deployments, f"No verified deployment of the running revision {running} kept the files "
                "that it replaced.")
        _, deployment, deployed = max(deployments, key=lambda item: item[0])
        previous, saved = deployed["previous"], deployment / "previous"
        names = publication_order(
            path.relative_to(saved).as_posix() for path in saved.rglob("*") if path.is_file())
        require("hanabi-live" in names and "public/js/bundles/version.txt" in names,
                f"{saved} does not hold a server and its client version.")
        require(command(root, str(saved / "hanabi-live"), "--version") == previous,
                f"The saved server is not the previous revision: {previous}")
        work = Path(tempfile.mkdtemp(prefix="deploy-", dir=backups))
        action = "Checking a rollback of" if check_only else "Rolling back"
        print(f"{action} {running} to {previous}. Records and file backups: {work}", flush=True)
        journal = work / "deployment.json"
        record = {"previous": running, "revision": previous, "rollback": deployment.name,
                  "phase": "checking"}

        def phase(value):
            record["phase"] = value
            journal.write_text(json.dumps(record, indent=2) + "\n")
            print(value, flush=True)

        phase("checking")
        try:
            # The previous server checks itself with its own client version, before any file
            # changes. Its migration status refuses a database newer than it.
            check = work / "check"
            (check / "public/js/bundles").mkdir(parents=True)
            shutil.copy2(saved / "public/js/bundles/version.txt", check / "public/js/bundles")
            (check / ".env").symlink_to(root / ".env")
            if (root / "letsencrypt").exists():
                (check / "letsencrypt").symlink_to(root / "letsencrypt", target_is_directory=True)
            subprocess.run([str(saved / "hanabi-live"), "migrate", "status"], cwd=check, check=True)
            subprocess.run([str(saved / "hanabi-live"), "--check-startup"], cwd=check, check=True)
            shutil.rmtree(check)
            if check_only:
                print("Rollback check passed. No file was changed and the server was not restarted.")
                phase("checked")
                prune(backups)
                return
            require(unchanged(port, running, stopped),
                    "Server state changed during the check; refusing the rollback.")
            backup(root, saved, names, work)
            phase("backed-up")
            phase("publishing")
            # The source checkout goes back too, so that the next deployment fast-forwards from it.
            subprocess.run(["git", "-c", "core.hooksPath=/dev/null", "reset", "--hard", "--quiet",
                            deployed["checkout"]], cwd=root, check=True)
            replace(root, saved, names)
            subprocess.run([str(root / "hanabi-live"), "--check-startup"], cwd=root, check=True)
            phase("restarting")
            if stopped:
                request_start(backups)
            else:
                require(control(port, "/gracefulRestart", "POST") == "success",
                        "Restart request was not acknowledged.")
            await_restart(port, previous)
            phase("verified")
            print(f"Rolled back to: {previous}")
            prune(backups)
        except (OSError, ValueError, KeyError, subprocess.SubprocessError):
            print(f"Rollback stopped in phase {record['phase']}. Preserve {work}; "
                  "no forced restart or state deletion was attempted.", file=sys.stderr)
            if stopped:
                print(f"The server is stopped. Start it with: systemctl start {SERVICE}", file=sys.stderr)
            raise


def main():
    require(sys.version_info >= (3, 12), "Python 3.12+ is required.")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--archive", type=Path,
                        help="The release of main, with its .sha256 file beside it")
    parser.add_argument("--rollback", action="store_true",
                        help="Put back the files that the last deployment replaced, and restart")
    parser.add_argument("--check", action="store_true",
                        help="Stage and verify, or check a rollback, without publication or restart")
    parser.add_argument("--apply-migrations", action="store_true", help="Approve pending forward migrations")
    args = parser.parse_args()
    os.umask(0o077)
    if args.rollback:
        require(args.archive is None and not args.apply_migrations,
                "--rollback takes no option but --check.")
        rollback(Path.cwd().resolve(), args.check)
        return
    require(args.archive is not None, "--archive is required.")
    deploy(Path.cwd().resolve(), args.archive.resolve(), args.check, args.apply_migrations)


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, KeyError, subprocess.SubprocessError) as error:
        sys.exit(f"Deployment refused: {error}")
