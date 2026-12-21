//! Questions a seat's agent puts to the user (`xhana askuser`): a questionnaire in steps. Every step
//! is a question, why the agent leans the way it does (`direction`) and the answer it would choose
//! (`pick`), which the user starts on; its kind says what it answers with: choices the agent
//! suggests, or every model the agents offer for a role, its checked models marked. It is kept with
//! the session until the user answers or declines it; the answer goes back as a letter that starts
//! the agent's next turn. The agent never waits on it.

use crate::entry::Origin;
use crate::talk::Refusal;
use crate::{Prompt, Sessions};
use loom_contract::{AgentRuntime, RoleModel, SessionFact};
use serde::{Deserialize, Serialize};
use std::path::Path;

/// Steps in one questionnaire, and choices in one step.
pub(crate) const MAX_STEPS: usize = 8;
const MAX_SUGGESTIONS: usize = 8;
/// Questionnaires that may wait on the user in one session.
const MAX_WAITING: usize = 4;
/// Characters in a title, a question or a direction, a choice's label, its detail, and an answer.
const TITLE: usize = 120;
const QUESTION: usize = 500;
const LABEL: usize = 120;
const DETAIL: usize = 300;
const ANSWER: usize = 4000;

/// One questionnaire, as the agent wrote it and the user sees it. The agent writes no `id`; the
/// session gives one.
#[derive(Clone, PartialEq, Eq, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Questionnaire {
    /// `q1`, `q2`, … within the session; the answer's letter names it.
    #[serde(default)]
    pub id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    pub steps: Vec<Step>,
}

/// One step, by its kind. Every kind has the same three: the question, why the agent leans
/// (`direction`) and the answer it would choose (`pick`); the kind adds what the user answers from.
#[derive(Clone, PartialEq, Eq, Debug, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum Step {
    /// Answers it offers; the user may always write their own instead. `pick` is one of their labels.
    Choice {
        question: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        direction: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        pick: Option<String>,
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        suggestions: Vec<Suggestion>,
    },
    /// The model a role opens on: the user picks from every model the agents offer, and the
    /// answer is one model key; `pick` is a model key. `checked` are the models checked for the
    /// role in its preset's wiring, filled by the session.
    Model {
        question: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        direction: Option<String>,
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

#[derive(Clone, PartialEq, Eq, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Suggestion {
    pub label: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub detail: Option<String>,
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

/// Reads a questionnaire the agent wrote in JSON, within the limits; trims every text and drops
/// empty optional ones. Its id and the checked models are the session's to fill.
pub(crate) fn read(text: &str) -> Option<(Option<String>, Vec<Step>)> {
    let Questionnaire { id, mut title, mut steps } = serde_json::from_str(text).ok()?;
    let ok = id.is_empty()
        && fit_opt(&mut title, TITLE)
        && (1..=MAX_STEPS).contains(&steps.len())
        && steps.iter_mut().all(|step| match step {
            Step::Choice { question, direction, pick, suggestions } => {
                fit(question, QUESTION)
                    && fit_opt(direction, QUESTION)
                    && fit_opt(pick, LABEL)
                    && suggestions.len() <= MAX_SUGGESTIONS
                    && suggestions.iter_mut().all(|c| fit(&mut c.label, LABEL) && fit_opt(&mut c.detail, DETAIL))
                    && pick.as_ref().is_none_or(|p| suggestions.iter().any(|c| &c.label == p))
            }
            Step::Model { question, direction, pick, role, checked } => {
                checked.is_empty()
                    && fit(question, QUESTION) && fit_opt(direction, QUESTION) && fit_opt(pick, LABEL) && fit(role, LABEL)
            }
        });
    ok.then_some((title, steps))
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
    pub fn ask_user(&self, tab: &str, text: &str) -> Result<String, Refusal> {
        let shared = self.get(tab).ok_or("NO_SEAT")?;
        let (title, mut steps) = read(text).ok_or("ARGS")?;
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
