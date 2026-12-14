use super::Frame;
use std::time::{Duration, Instant};

const INTERVAL: Duration = Duration::from_millis(33);

#[derive(Default)]
pub(crate) struct ChatCadence {
    pub revision: u64,
    last_draw: Option<Instant>,
    last_chat: Option<bool>,
    pending: bool,
    immediate: bool,
    visible_links: std::collections::HashSet<String>,
}

impl ChatCadence {
    pub fn interact(&mut self) {
        self.immediate = true;
    }

    pub fn idle(&self) -> bool {
        !self.pending
    }

    pub fn changed(&mut self, old: Option<&Frame>, next: &Frame, view_changed: bool) {
        if view_changed || old != Some(next) {
            use std::sync::atomic::{AtomicU64, Ordering};
            static NEXT: AtomicU64 = AtomicU64::new(1);
            self.revision = NEXT.fetch_add(1, Ordering::Relaxed);
            self.pending = true;
        }
        self.immediate |= view_changed || next.ended || old.is_none_or(|f| f.reports != next.reports);
    }

    pub fn shows_link(&self, target: &str) -> bool {
        self.visible_links.contains(target)
    }

    pub fn take(&mut self, latest: &Frame, chat: bool, now: Instant) -> Option<Frame> {
        if self.last_chat != Some(chat) {
            self.pending = true;
            self.immediate = true;
        }
        if !self.pending || (chat && !self.immediate
            && self.last_draw.is_some_and(|last| now.duration_since(last) < INTERVAL))
        {
            return None;
        }
        self.last_draw = Some(now);
        self.last_chat = Some(chat);
        self.pending = false;
        self.immediate = false;
        self.visible_links.clear();
        self.visible_links.extend(latest.rows.iter().flat_map(|r| &r.runs).filter_map(|r| r.link.clone()));
        Some(latest.clone())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::display::chat::tests::with_turns;

    #[test]
    fn batching_and_reentry_deliver_the_full_latest_screen() {
        let now = Instant::now();
        let mut cadence = ChatCadence::default();
        let first = with_turns(&["one", "two"], &[]);
        let next = with_turns(&["one", "replacement"], &[]);
        cadence.changed(None, &first, false);
        assert!(cadence.take(&first, true, now).is_some());
        cadence.changed(Some(&first), &next, false);
        assert!(cadence.take(&next, true, now).is_none());
        assert!(!cadence.idle());
        assert!(cadence.take(&next, true, now + INTERVAL).as_ref() == Some(&next));
        assert!(cadence.idle());
        assert!(cadence.take(&next, false, now + INTERVAL).as_ref() == Some(&next));
        assert!(cadence.take(&next, true, now + INTERVAL).as_ref() == Some(&next));
        assert!(cadence.take(&next, true, now + INTERVAL).is_none());
    }
}
