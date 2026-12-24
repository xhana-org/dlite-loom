//! A docs node says what to write down and how; what agents write goes in a file of the app's, one for each
//! node id, shared by every preset and project. The document names the file and never holds its content.
use crate::model::{Block, Kind, Preset, TextBlock, Words};
use crate::phrases::{fill, phrases};
use crate::seed::default_blocks;
use std::path::{Path, PathBuf};

/// Puts the file there, empty, for the agent to open; one already written stays. When it cannot be put
/// there, the agent's own write says why.
pub(crate) fn keep_record(file: &Path) {
    let _ = file.parent().map_or(Ok(()), std::fs::create_dir_all).and_then(|()| std::fs::File::create_new(file).map(drop));
}

impl Preset {
    /// Ends each docs node with the file its records are in.
    pub(crate) fn fill_records(&mut self, file: &dyn Fn(&str) -> PathBuf) {
        for (id, doc) in &mut self.docs {
            if doc.blocks.is_empty() {
                doc.blocks = default_blocks(Kind::Docs);
            }
            let said = |text: String| Words { text, en: None };
            doc.blocks.push(Block::Text(TextBlock {
                title: said(phrases().record.clone()),
                body: said(fill(&phrases().record_file, &[("path", &file(id).display().to_string())])),
            }));
        }
    }
}
