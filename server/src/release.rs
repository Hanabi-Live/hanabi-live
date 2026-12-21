use crate::restart::CLIENT_VERSION_FILE;
use anyhow::{Context, Result, ensure};
use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::{
    collections::BTreeMap,
    fs::File,
    io::Read,
    path::{Component, Path},
};

/// The release manifest format that `install/release.py` writes.
const RELEASE_FORMAT: u32 = 2;
/// The platform that native releases are built for.
const RELEASE_PLATFORM: &str = "linux-amd64";
/// The installation's files that a deployment links into a staged release, so that its server can
/// check itself: `RUNTIME_LINKS` in `install/release.py`.
/// The manifest of a release, which lists its files with their checksums.
const MANIFEST: &str = "release.json";
const RUNTIME_LINKS: &[&str] = &[".env", "letsencrypt"];

#[derive(Deserialize)]
struct Manifest {
    format: u32,
    platform: String,
    revision: String,
    files: BTreeMap<String, String>,
}

fn safe_path(name: &str) -> bool {
    !name.is_empty()
        && !name.contains('\\')
        && Path::new(name)
            .components()
            .all(|part| matches!(part, Component::Normal(_)))
}

fn private_path(name: &str) -> bool {
    name.split('/').any(|part| {
        part == ".git"
            || part == ".env"
            || part.starts_with(".env.")
            || matches!(part, "logs" | "GitHub_private_key.pem")
    })
}

/// The bytes read from a release file at a time while hashing it.
const HASH_BUFFER_BYTES: usize = 64 * crate::KIB;

fn hash_file(path: &Path) -> Result<String> {
    let mut file = File::open(path)?;
    let mut digest = Sha256::new();
    let mut buffer = vec![0; HASH_BUFFER_BYTES];
    loop {
        let size = file.read(&mut buffer)?;
        if size == 0 {
            break;
        }
        digest.update(&buffer[..size]);
    }
    Ok(hex::encode(digest.finalize()))
}

fn inventory(root: &Path, directory: &Path, files: &mut BTreeMap<String, String>) -> Result<()> {
    for entry in std::fs::read_dir(directory)? {
        let entry = entry?;
        let path = entry.path();
        let relative = path
            .strip_prefix(root)?
            .to_str()
            .context("Invalid release filename")?
            .to_owned();
        if RUNTIME_LINKS.contains(&relative.as_str()) || relative == MANIFEST {
            continue;
        }
        ensure!(
            !private_path(&relative),
            "Private/runtime data included in immutable release assets"
        );
        let kind = entry.file_type()?;
        ensure!(
            !kind.is_symlink(),
            "Immutable release assets must not be symlinks"
        );
        if kind.is_dir() {
            inventory(root, &path, files)?;
        } else {
            ensure!(kind.is_file(), "Invalid immutable release asset");
            files.insert(relative, hash_file(&path)?);
        }
    }
    Ok(())
}

pub fn verify(root: &Path) -> Result<()> {
    let path = root.join(MANIFEST);
    ensure!(
        std::fs::symlink_metadata(&path)?.is_file(),
        "Release manifest is not a regular file"
    );
    let manifest: Manifest = serde_json::from_slice(&std::fs::read(path)?)?;
    ensure!(
        manifest.format == RELEASE_FORMAT && manifest.platform == RELEASE_PLATFORM,
        "Unsupported native release"
    );
    ensure!(
        manifest.revision == crate::restart::version()
            && crate::git::is_revision(&manifest.revision),
        "Release does not match the compiled Rust revision"
    );
    ensure!(
        manifest.files.keys().all(|name| safe_path(name)),
        "Unsafe release path"
    );
    for required in ["hanabi-live", CLIENT_VERSION_FILE] {
        ensure!(
            manifest.files.contains_key(required),
            "Missing release asset: {required}"
        );
    }
    for required in [
        format!("public/js/bundles/main.{}.min.js", manifest.revision),
        format!("public/css/main.{}.min.css", manifest.revision),
    ] {
        ensure!(
            manifest.files.contains_key(&required),
            "Missing paired client bundle: {required}"
        );
    }
    let mut actual = BTreeMap::new();
    inventory(root, root, &mut actual)?;
    ensure!(
        actual == manifest.files,
        "Release assets do not match the verified manifest"
    );
    ensure!(
        std::fs::read_to_string(root.join(CLIENT_VERSION_FILE))?.trim() == manifest.revision,
        "Client/server version mismatch"
    );
    Ok(())
}

/// When the server runs from a staged release, verifies the release and runs from its directory.
pub fn enter() -> Result<()> {
    let executable = std::env::current_exe()?;
    let root = executable
        .parent()
        .context("Missing executable directory")?
        .canonicalize()?;
    match std::fs::symlink_metadata(root.join(MANIFEST)) {
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(()),
        Err(error) => return Err(error.into()),
        Ok(_) => {}
    }
    verify(&root)?;
    std::env::set_current_dir(&root)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn verify_requires_paired_sha_assets() {
        let root = crate::tls::fixture_root("hanabi-sha-release").unwrap();
        let revision = crate::restart::version();
        for (name, value) in [
            ("hanabi-live".into(), "binary"),
            (CLIENT_VERSION_FILE.into(), revision),
            (format!("public/js/bundles/main.{revision}.min.js"), "js"),
            (format!("public/css/main.{revision}.min.css"), "css"),
        ] {
            let path = root.join(name);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(path, value).unwrap();
        }
        let mut files = BTreeMap::new();
        inventory(&root, &root, &mut files).unwrap();
        let mut manifest = json!({
            "format": RELEASE_FORMAT,
            "platform": RELEASE_PLATFORM,
            "revision": revision,
            "files": files,
        });
        let write_manifest = |manifest: &serde_json::Value| {
            std::fs::write(root.join(MANIFEST), manifest.to_string()).unwrap();
        };
        write_manifest(&manifest);
        assert!(verify(&root).is_ok());
        std::fs::write(root.join(CLIENT_VERSION_FILE), "42").unwrap();
        manifest["files"][CLIENT_VERSION_FILE] =
            json!(hash_file(&root.join(CLIENT_VERSION_FILE)).unwrap());
        write_manifest(&manifest);
        assert_eq!(
            verify(&root).unwrap_err().to_string(),
            "Client/server version mismatch"
        );
        std::fs::remove_dir_all(root).unwrap();
    }
}
