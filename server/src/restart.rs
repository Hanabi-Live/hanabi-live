use crate::{config::Config, tls};
use anyhow::{Context, Result, ensure};
use std::{
    path::{Path, PathBuf},
    process::Command,
};
use time::OffsetDateTime;

pub fn validate_assets(config: &Config) -> Result<String> {
    tls::validate_static_roots(config)?;
    let client_version = std::fs::read_to_string(config.root.join("public/js/bundles/version.txt"))
        .context("Missing paired client version file")?;
    let client_version = client_version.trim();
    ensure!(
        client_version.len() == crate::git::GIT_REVISION_LENGTH
            && client_version.bytes().all(|c| c.is_ascii_hexdigit()),
        "Invalid paired client version"
    );
    ensure!(
        client_version == version(),
        "Client assets do not match the compiled server revision"
    );
    Ok(client_version.to_owned())
}

/// How long the new binary's startup check may take before a restart is abandoned.
const PREFLIGHT_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(30);

pub async fn prepare(root: &Path) -> Result<()> {
    let executable = executable(root)?;
    let status = tokio::time::timeout(
        PREFLIGHT_TIMEOUT,
        tokio::process::Command::new(executable)
            .arg("--check-startup")
            .current_dir(root)
            .kill_on_drop(true)
            .status(),
    )
    .await
    .context("Restart preflight timed out")??;
    ensure!(
        status.success(),
        "Restart preflight rejected the replacement runtime"
    );
    Ok(())
}
/// Tells the replacement process when a restart without a reason began. Such a restart is
/// announced only to the development channel, so the lobby chat has no record of it.
const QUIET_RESTART_VARIABLE: &str = "HANABI_QUIET_RESTART_AT";

/// When the previous process restarted into this one without a reason.
pub fn quiet_restart() -> Option<OffsetDateTime> {
    let value = std::env::var(QUIET_RESTART_VARIABLE).ok()?;
    crate::clock::parse_rfc3339(&value)
}

/// A restart that replaces this process.
pub enum Replacement {
    /// A restart with a reason. The lobby chat records when it began.
    Announced,
    /// A restart without a reason, which began to turn players away at this time.
    Quiet(OffsetDateTime),
}

/// Replaces this process with the installed executable.
pub fn replace(root: &Path, replacement: &Replacement) -> Result<()> {
    use std::os::unix::process::CommandExt;
    let executable = executable(root)?;
    let mut command = Command::new(executable);
    command.current_dir(root);
    match replacement {
        Replacement::Quiet(down) => {
            command.env(QUIET_RESTART_VARIABLE, crate::clock::rfc3339(*down));
        }
        Replacement::Announced => {
            command.env_remove(QUIET_RESTART_VARIABLE);
        }
    }
    Err(command.exec()).context("Native process replacement failed")
}
fn executable(root: &Path) -> Result<PathBuf> {
    // Keep the original launch symlink so an atomically replaced release can be selected.
    if let Some(argument) = std::env::args_os().next() {
        let candidate = root.join(argument);
        if candidate.is_file() {
            return Ok(candidate);
        }
    }
    let current = std::env::current_exe().context("Cannot identify the executable for restart")?;
    let current = if current.is_file() {
        current
    } else {
        let text = current.to_str().context("Invalid executable path")?;
        PathBuf::from(text.strip_suffix(" (deleted)").unwrap_or(text))
    };
    ensure!(
        current.is_file(),
        "The running executable has been removed; install a replacement before restarting"
    );
    Ok(current)
}
/// The text in front of the commit that `install/release.py` writes into a release binary. It
/// finds the place by this text and the zero bytes after it. The script has its own copy of it.
const COMMIT_STAMP_PREFIX: &[u8] = b"HANABI_BUILD_COMMIT=";
const COMMIT_STAMP_LENGTH: usize = COMMIT_STAMP_PREFIX.len() + crate::git::GIT_REVISION_LENGTH;
/// The place for the commit. It has zero bytes after the prefix until a release build stamps it.
/// The commit is not compiled in, so that a new commit does not recompile the server.
static COMMIT_STAMP: [u8; COMMIT_STAMP_LENGTH] = commit_stamp_placeholder();

const fn commit_stamp_placeholder() -> [u8; COMMIT_STAMP_LENGTH] {
    let mut stamp = [0; COMMIT_STAMP_LENGTH];
    let mut index = 0;
    while index < COMMIT_STAMP_PREFIX.len() {
        stamp[index] = COMMIT_STAMP_PREFIX[index];
        index += 1;
    }
    stamp
}

/// The commit in a stamp, or `None` when the binary was not stamped.
fn stamped_commit(stamp: &[u8]) -> Option<&str> {
    let commit = stamp.strip_prefix(COMMIT_STAMP_PREFIX)?;
    let valid = commit.len() == crate::git::GIT_REVISION_LENGTH
        && commit
            .iter()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(byte));
    if !valid {
        return None;
    }
    std::str::from_utf8(commit).ok()
}

/// The commit of this server: the one that its release build stamped, or the checkout's when a
/// binary that was not stamped starts, such as a debug build.
pub fn version() -> &'static str {
    // Without `black_box`, the compiler can use the zero bytes that it compiled instead of reading
    // the stamp.
    stamped_commit(std::hint::black_box(&COMMIT_STAMP)).unwrap_or_else(checkout_commit)
}

fn checkout_commit() -> &'static str {
    static COMMIT: std::sync::OnceLock<String> = std::sync::OnceLock::new();
    COMMIT.get_or_init(|| {
        crate::git::git(
            Path::new(env!("CARGO_MANIFEST_DIR")),
            &["rev-parse", "--verify", "HEAD^{commit}"],
        )
        .ok()
        .filter(|output| output.status.success())
        .and_then(|output| String::from_utf8(output.stdout).ok())
        .map(|commit| commit.trim().to_owned())
        .filter(|commit| {
            commit.len() == crate::git::GIT_REVISION_LENGTH
                && commit.bytes().all(|byte| byte.is_ascii_hexdigit())
        })
        .unwrap_or_else(|| "unknown".into())
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn version_reads_only_a_stamped_commit() {
        assert_eq!(stamped_commit(&commit_stamp_placeholder()), None);
        let commit = "0123456789abcdef0123456789abcdef01234567";
        let stamp = [COMMIT_STAMP_PREFIX, commit.as_bytes()].concat();
        assert_eq!(stamped_commit(&stamp), Some(commit));
    }

    #[test]
    fn restart_preflight_checks_version_without_sources() -> Result<()> {
        let root = tls::fixture_root("restart")?;
        std::fs::create_dir_all(root.join("public/js/bundles"))?;
        let config = Config::from_values(
            &root,
            &[("SESSION_SECRET", "x".repeat(128))]
                .into_iter()
                .map(|(k, v)| (k.into(), v))
                .collect(),
        )?;
        assert!(validate_assets(&config).is_err());
        std::fs::write(
            root.join("public/js/bundles/version.txt"),
            format!("{}\n", version()),
        )?;
        assert_eq!(validate_assets(&config)?, version());
        for invalid in ["123", &version()[..12], &"g".repeat(40)] {
            std::fs::write(root.join("public/js/bundles/version.txt"), invalid)?;
            assert_eq!(
                validate_assets(&config).unwrap_err().to_string(),
                "Invalid paired client version"
            );
        }
        std::fs::write(root.join("public/js/bundles/version.txt"), "a".repeat(40))?;
        assert_eq!(
            validate_assets(&config).unwrap_err().to_string(),
            "Client assets do not match the compiled server revision"
        );
        std::fs::remove_dir_all(root)?;
        Ok(())
    }
}
