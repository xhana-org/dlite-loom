use super::{GitCli, Result, fields, git, listing, plain, run};
use loom_contract::{FileImage, GitError, WorktreeFiles};
use std::{
    collections::BTreeSet,
    fs,
    io::{ErrorKind, Read},
    path::{Component, Path},
};

pub(super) fn relative(path: &Path) -> bool {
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
        // Git lists untracked files first; tracked ones matter more to a reader that stops early.
        Ok(fields(&bytes)
            .into_iter()
            .rev()
            .filter_map(|f| std::str::from_utf8(f).ok())
            .filter(|p| relative(Path::new(p)))
            .map(str::to_owned)
            .collect())
    }

    fn ignored(&self, root: &Path, paths: &[String]) -> Result<Self::Paths> {
        let mut asked = BTreeSet::new();
        if paths.is_empty() {
            let mut cmd = git(root);
            cmd.args(["ls-files", "-z", "--others", "--ignored", "--exclude-standard", "--directory"]);
            let bytes = listing(cmd)?;
            asked.extend(fields(&bytes).into_iter()
                .filter_map(|f| std::str::from_utf8(f).ok())
                .filter(|p| p.ends_with('/'))
                .map(str::to_owned));
        } else {
            for p in paths {
                asked.insert(p.clone());
                asked.extend(p.match_indices('/').map(|(i, _)| p[..=i].to_owned()));
            }
        }
        // The listing also names a folder that only holds ignored files; check-ignore tells them apart.
        // It takes names as they are, but for a leading `:`.
        let asked: Vec<_> = asked.into_iter().filter(|p| !p.starts_with(':')).collect();
        let mut found = Vec::new();
        let mut rest = asked.as_slice();
        while !rest.is_empty() {
            let mut len = 0;
            let n = rest.iter().take_while(|p| { len += p.len() + 3; len < 12000 }).count().max(1);
            let mut cmd = plain(root);
            cmd.args(["check-ignore", "--"]).args(&rest[..n]);
            // 1: none of them is ignored.
            let (bytes, _) = run(cmd, &[0, 1], 64 * 1024)?;
            // A name git has to quote is left out: it is only looked at again.
            found.extend(String::from_utf8_lossy(&bytes).lines().filter(|p| !p.starts_with('"')).map(str::to_owned));
            rest = &rest[n..];
        }
        Ok(found)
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
