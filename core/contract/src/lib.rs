#![no_std]

pub trait FileProbe<P: ?Sized> {
    fn is_file(&self, path: &P) -> bool;
}

pub struct BundleFile<P, B> {
    pub relative: P,
    pub bytes: B,
}

pub trait Shell: Sized {
    type Reader;
    type Writer;
    fn open(cols: u16, rows: u16) -> Option<(Self, Self::Reader, Self::Writer)>;
    fn resize(&self, cols: u16, rows: u16) -> bool;
}

/// A coding agent whose subscription quota can be read.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Agent {
    Claude,
    Codex,
    Antigravity,
}

/// One quota window: how much of it is used and when it resets (Unix seconds).
/// `label` names the window's span (`five_hour`, `seven_day`, or the agent's own word) and
/// `scope` the models it covers, when it covers only some.
pub struct QuotaWindow<L> {
    pub label: L,
    pub scope: Option<L>,
    pub used_pct: f32,
    pub resets_at: Option<i64>,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum QuotaError {
    /// No local sign-in for the agent.
    SignedOut,
    /// The local token is past its expiry; the agent itself refreshes it.
    Expired,
    /// The service refused the token or the request.
    Rejected,
    /// The call failed or the answer had no quota.
    Failed,
}

pub trait QuotaSource {
    type Label: AsRef<str>;
    type Windows: IntoIterator<Item = QuotaWindow<Self::Label>>;
    fn fetch(&self, agent: Agent) -> Result<Self::Windows, QuotaError>;
}
