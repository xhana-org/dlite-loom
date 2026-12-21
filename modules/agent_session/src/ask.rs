//! Questions a seat's agent puts to the user (`xhana askuser`): a questionnaire in steps, each one
//! `--step` on the command line. Every step is a question, why the agent leans the way it does
//! (`why`) and the answer it would choose (`pick`), which the user starts on. A step that names a
//! role (`--model`) asks which model that role opens on: the user picks from every model the agents
//! offer, the role's checked models marked, and the answer is one model key. Any other step offers
//! its options, and the user may always write their own. It is kept with the session until the
//! user answers or declines it; the answer goes back as a letter that starts the agent's next turn.
//! The agent never waits on it.

use crate::entry::Origin;
use crate::talk::Refusal;
use crate::{Prompt, Sessions};
use loom_contract::{AgentRuntime, RoleModel, SessionFact};
use serde::{Deserialize, Serialize};
use std::path::Path;

/// Steps in one questionnaire, and options in one step.
pub(crate) const MAX_STEPS: usize = 8;
const MAX_OPTIONS: usize = 8;
/// Questionnaires that may wait on the user in one session.
const MAX_WAITING: usize = 4;
/// Characters in a title, a question or a why, an option or a pick or a role, and an answer.
const TITLE: usize = 120;
const QUESTION: usize = 500;
const LABEL: usize = 120;
const ANSWER: usize = 4000;

/// One step as `xhana askuser` writes it: a `--step` and the flags after it.
#[derive(Clone, PartialEq, Eq, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct AskStep {
    pub question: String,
    #[serde(default)]
    pub options: Vec<String>,
    /// The role whose model the step asks for.
    pub model: Option<String>,
    pub pick: Option<String>,
    pub why: Option<String>,
}

/// One questionnaire, as the user sees it and the session keeps it.
#[derive(Clone, PartialEq, Eq, Debug, Serialize, Deserialize)]
pub struct Questionnaire {
    /// `q1`, `q2`, … within the session; the answer's letter names it.
    pub id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    pub steps: Vec<Step>,
}

/// One step, by its kind. Every kind has the same three: the question, why the agent leans
/// (`why`) and the answer it would choose (`pick`); the kind adds what the user answers from.
#[derive(Clone, PartialEq, Eq, Debug, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Step {
    /// Options it offers; the user may always write their own instead. `pick` is one of them.
    Choice {
        question: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        why: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        pick: Option<String>,
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        options: Vec<String>,
    },
    /// The model `role` opens on, any the agents offer; `pick` is a model key. `checked` are the
    /// models checked for the role in its preset's wiring, filled by the session.
    Model {
        question: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        why: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        pick: Option<String>,
        role: String,
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        checked: Vec<RoleModel<String>>,
    },
}

impl Step {
    pub fn question(&self) -> &str {
        match self {
            Step::Choice { question, .. } | Step::Model { question, .. } => question,
        }
    }
}

/// Trimmed text within `max` characters, not empty.
fn fit(text: &mut String, max: usize) -> bool {
    *text = text.trim().to_owned();
    !text.is_empty() && text.chars().count() <= max
}

/// Trimmed optional text within `max` characters; empty becomes none.
fn fit_opt(text: &mut Option<String>, max: usize) -> bool {
    if let Some(t) = text.as_mut() {
        *t = t.trim().to_owned();
    }
    text.take_if(|t| t.is_empty());
    text.as_mut().is_none_or(|t| t.chars().count() <= max)
}

/// Reads the steps the agent wrote, within the limits, every text trimmed and empty optional ones
/// dropped: a step naming a role is a model step and offers no options; a choice's pick is one of
/// its options. The checked models are the session's to fill.
pub(crate) fn read(mut title: Option<String>, asked: Vec<AskStep>) -> Option<(Option<String>, Vec<Step>)> {
    if !fit_opt(&mut title, TITLE) || !(1..=MAX_STEPS).contains(&asked.len()) {
        return None;
    }
    let steps = asked.into_iter().map(|AskStep { mut question, mut options, model, mut pick, mut why }| {
        if !(fit(&mut question, QUESTION) && fit_opt(&mut why, QUESTION) && fit_opt(&mut pick, LABEL)) {
            return None;
        }
        match model {
            Some(mut role) => (options.is_empty() && fit(&mut role, LABEL))
                .then_some(Step::Model { question, why, pick, role, checked: Vec::new() }),
            None => (options.len() <= MAX_OPTIONS
                && options.iter_mut().all(|o| fit(o, LABEL))
                && pick.as_ref().is_none_or(|p| options.contains(p)))
                .then_some(Step::Choice { question, why, pick, options }),
        }
    });
    Some((title, steps.collect::<Option<_>>()?))
}

/// The answer's letter body: a line per step, `1. <question> → <answer>`; `declined` when the
/// user closed it unanswered.
pub(crate) fn letter(questionnaire: &Questionnaire, answers: Option<&[String]>) -> String {
    let Some(answers) = answers else { return "declined".to_owned() };
    questionnaire.steps.iter().zip(answers).enumerate()
        .map(|(n, (step, answer))| format!("{}. {} → {}", n + 1, step.question(), answer.trim()))
        .collect::<Vec<_>>()
        .join("\n")
}

impl<R> Sessions<R>
where
    R: AgentRuntime<Text = String, Directory = Path> + Send + Sync + 'static,
{
    /// Puts a questionnaire from `tab`'s agent to the user. Seats only; answers its id. The
    /// first one waiting is heard as [`SessionFact::WaitingOnUser`].
    pub fn ask_user(&self, tab: &str, title: Option<String>, asked: Vec<AskStep>) -> Result<String, Refusal> {
        let shared = self.get(tab).ok_or("NO_SEAT")?;
        let (title, mut steps) = read(title, asked).ok_or("ARGS")?;
        for step in &mut steps {
            if let Step::Model { role, checked, .. } = step {
                *checked = self.role_models(tab, role)?;
            }
        }
        let (id, first) = {
            let mut inner = shared.lock();
            if inner.meta.seat.is_none() {
                return Err("NO_SEAT".into());
            }
            if inner.meta.questions.len() >= MAX_WAITING {
                return Err("BUSY".into());
            }
            inner.meta.asked += 1;
            let id = format!("q{}", inner.meta.asked);
            let first = inner.meta.questions.is_empty();
            inner.meta.questions.push(Questionnaire { id: id.clone(), title, steps });
            inner.save_meta();
            (id, first)
        };
        shared.changed();
        if first {
            (shared.hear)(tab, SessionFact::WaitingOnUser);
        }
        Ok(id)
    }

    /// The user answers the questionnaire `question` in `tab`, one answer per step in order, or
    /// declines it (`None`). The answer goes to the agent as the user's own prompt, after what
    /// waits in its queue. `NO_QUESTION` when there is no such questionnaire, `ARGS` when the
    /// answers do not match its steps.
    pub fn answer_questions(&self, tab: &str, question: &str, answers: Option<Vec<String>>) -> Result<(), &'static str> {
        let text = {
            let shared = self.get(tab).ok_or("NO_SESSION")?;
            let inner = shared.lock();
            let questionnaire = inner.meta.questions.iter().find(|q| q.id == question).ok_or("NO_QUESTION")?;
            if let Some(answers) = &answers
                && (answers.len() != questionnaire.steps.len() || !answers.iter().all(|a| !a.trim().is_empty() && a.chars().count() <= ANSWER))
            {
                return Err("ARGS");
            }
            letter(questionnaire, answers.as_deref())
        };
        // A seat whose agent ended is brought back to hear it.
        if !self.awake(tab) {
            return Err("ENDED");
        }
        // Taken off before it is sent, so an answer given twice goes once.
        let shared = self.get(tab).ok_or("NO_SESSION")?;
        let (at, taken) = {
            let mut inner = shared.lock();
            let at = inner.meta.questions.iter().position(|q| q.id == question).ok_or("NO_QUESTION")?;
            let taken = inner.meta.questions.remove(at);
            inner.save_meta();
            (at, taken)
        };
        let sent = self.prompt(tab, Prompt { text, files: Vec::new(), origin: Origin::Answer { question: question.to_owned() } });
        if sent.is_err() {
            let mut inner = shared.lock();
            let at = at.min(inner.meta.questions.len());
            inner.meta.questions.insert(at, taken);
            inner.save_meta();
        }
        shared.changed();
        sent
    }
}
