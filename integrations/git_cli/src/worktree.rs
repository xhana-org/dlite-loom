use super::{GitCli, Result, fields, git, listing, run};
use loom_contract::{FileImage, GitError, WorktreeFiles};
use std::{
    fs,
    io::{ErrorKind, Read},
    path::{Component, Path},
};

fn relative(path: &Path) -> bool {
    !path.as_os_str().is_empty()
        && path
            .components()
            .all(|c| matches!(c, Component::Normal(name) if !name.eq_ignore_ascii_case(".git")))
}

impl WorktreeFiles<Path> for GitCli {
    type Text = String;
    type Paths = Vec<String>;

    fn candidates(&self, root: &Path, paths: &[String]) -> Result<Self::Paths> {
        let mut cmd = git(root);
        cmd.args(["ls-files", "-z", "--others", "--exclude-standard"]);
        if paths.is_empty() {
            cmd.arg("--modified");
        } else {
            cmd.arg("--cached").arg("--").args(paths);
        }
        let bytes = listing(cmd)?;
        Ok(fields(&bytes)
            .into_iter()
            .filter_map(|f| std::str::from_utf8(f).ok())
            .filter(|p| relative(Path::new(p)))
            .map(str::to_owned)
            .collect())
    }

    fn image(
        &self,
        root: &Path,
        path: &str,
        index: bool,
        limit: usize,
    ) -> Result<FileImage<String>> {
        if !relative(Path::new(path)) {
            return Err(GitError::Failed);
        }
        let data = if index {
            let mut cmd = git(root);
            cmd.args(["cat-file", "blob", &format!(":0:{path}")]);
            match run(cmd, &[0], limit as u64) {
                Ok((_, true)) => return Ok(FileImage::Omitted),
                Ok((bytes, false)) => bytes,
                Err(GitError::Refused(_)) => return Ok(FileImage::Missing),
                Err(e) => return Err(e),
            }
        } else {
            let mut full = root.to_owned();
            for part in Path::new(path).components() {
                full.push(part);
                match fs::symlink_metadata(&full) {
                    Ok(m) if m.is_symlink() => return Ok(FileImage::Omitted),
                    Ok(_) => (),
                    Err(e) if e.kind() == ErrorKind::NotFound => return Ok(FileImage::Missing),
                    Err(_) => return Err(GitError::Failed),
                }
            }
            let meta = fs::metadata(&full).map_err(|_| GitError::Failed)?;
            if !meta.is_file() || meta.len() > limit as u64 {
                return Ok(FileImage::Omitted);
            }
            let mut data = Vec::new();
            fs::File::open(full)
                .and_then(|f| f.take(limit as u64 + 1).read_to_end(&mut data))
                .map_err(|_| GitError::Failed)?;
            data
        };
        if data.len() > limit || data.contains(&0) {
            return Ok(FileImage::Omitted);
        }
        Ok(match String::from_utf8(data) {
            Ok(s) => FileImage::Text(s.replace("\r\n", "\n")),
            Err(_) => FileImage::Omitted,
        })
    }
}
