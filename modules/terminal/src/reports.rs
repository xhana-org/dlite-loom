use super::{Frame, Input, Result, WriteRequest};
use alacritty_terminal::term::TermMode as Mode;
use serde::Serialize;
use std::{
    sync::mpsc::SyncSender,
    time::{Duration, Instant},
};

#[derive(Clone, Default, PartialEq, Serialize)]
pub(super) struct Status {
    count: usize,
    sending: bool,
    backup: Option<String>,
    interrupted: bool,
}

#[derive(Default)]
pub(super) struct Reports {
    queue: Vec<String>,
    backup: Option<String>,
    active: Option<Batch>,
    interrupted: bool,
}

struct Batch {
    count: usize,
    before: Frame,
    deadline: Instant,
    phase: Phase,
}

enum Phase {
    Clearing,
    Writing(std::sync::mpsc::Receiver<()>),
    Restoring,
    Checking,
}

impl Reports {
    pub fn status(&self) -> Status {
        Status {
            count: self.queue.len(),
            sending: self.active.is_some(),
            backup: self.backup.clone(),
            interrupted: self.interrupted,
        }
    }

    pub fn enqueue(&mut self, report: String) -> Result<()> {
        if report.trim().is_empty()
            || report
                .chars()
                .any(|c| c.is_control() && !matches!(c, '\n' | '\t'))
        {
            return Err("unsafe");
        }
        if self.queue.len() >= 64
            || self.queue.iter().map(String::len).sum::<usize>() + report.len() > 60 * 1024
        {
            return Err("busy");
        }
        self.queue.push(report);
        Ok(())
    }

    pub fn busy(&self) -> bool {
        self.active.is_some()
    }

    pub fn dismiss(&mut self) -> Result<()> {
        if self.busy() {
            return Err("busy");
        }
        self.backup = None;
        self.interrupted = false;
        Ok(())
    }

    pub fn begin(
        &mut self,
        frame: &Frame,
        mode: Mode,
        tx: &SyncSender<WriteRequest>,
    ) -> Result<()> {
        if self.busy() || self.queue.is_empty() || self.backup.is_some() {
            return Err("busy");
        }
        if !mode.contains(Mode::BRACKETED_PASTE) {
            return Err("editor");
        }
        let draft = frame.editor_text().ok_or("editor")?;
        let count = self.queue.len();
        let phase = if draft.is_empty() {
            self.submit(count, mode, tx)?
        } else {
            let erase = Input::Key {
                key: "Backspace".into(),
                ctrl: false,
                shift: false,
                alt: false,
            }
            .encode(mode)?;
            tx.try_send((erase.repeat(draft.chars().count()), None, None))
                .map_err(|_| "busy")?;
            self.backup = Some(draft);
            Phase::Clearing
        };
        self.interrupted = false;
        self.active = Some(Batch {
            count,
            before: frame.clone(),
            phase,
            deadline: Instant::now() + Duration::from_secs(4),
        });
        Ok(())
    }

    fn submit(&self, count: usize, mode: Mode, tx: &SyncSender<WriteRequest>) -> Result<Phase> {
        let text = format!("[워커 완료보고]\n{}", self.queue[..count].join("\n\n"));
        let bytes = Input::Submit(text).encode(mode)?;
        let (receipt, written) = std::sync::mpsc::sync_channel(1);
        tx.try_send((bytes, None, Some(receipt)))
            .map_err(|_| "busy")?;
        Ok(Phase::Writing(written))
    }

    pub fn advance(&mut self, frame: &Frame, mode: Mode, tx: &SyncSender<WriteRequest>) {
        let Some(mut batch) = self.active.take() else {
            return;
        };
        let editor = frame.editor_text();
        if let Phase::Writing(receipt) = &batch.phase
            && receipt.try_recv().is_ok()
        {
            self.queue.drain(..batch.count);
            if self.backup.is_none() {
                return;
            }
            batch.phase = Phase::Restoring;
        }
        if frame.ended || Instant::now() >= batch.deadline || !mode.contains(Mode::BRACKETED_PASTE)
        {
            self.interrupted = true;
            return;
        }
        match batch.phase {
            Phase::Clearing if editor.as_deref() == Some("") => {
                let Ok(phase) = self.submit(batch.count, mode, tx) else {
                    self.interrupted = true;
                    return;
                };
                batch.phase = phase;
                batch.before = frame.clone();
            }
            Phase::Restoring
                if editor.as_deref() == Some("") && frame.screen_changed(&batch.before) =>
            {
                let backup = self.backup.as_ref().unwrap();
                if let Ok(bytes) = Input::Paste(backup.clone()).encode(mode)
                    && tx.try_send((bytes, None, None)).is_ok()
                {
                    batch.phase = Phase::Checking;
                } else {
                    self.interrupted = true;
                    return;
                }
            }
            Phase::Checking if editor == self.backup => {
                self.backup = None;
                return;
            }
            _ => {}
        }
        self.active = Some(batch);
    }
}
