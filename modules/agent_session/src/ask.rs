//! Questions a seat's agent puts to the user (`xhana askuser`): a questionnaire of steps. A
//! `--question` offers its options, the first recommended, and says why (`--why`); the user may always
//! write their own. A `--model` names a role alone, and the user picks the model a seat of it opens on:
//! the role's model node says which are pointed out, never the agent. It is kept
//! with the session until the user answers or cancels it; an answer goes back as a letter that
//! starts the agent's next turn, while cancelling simply dismisses it without messaging the agent.
//! The agent never waits on it.

use crate::entry::Origin;
use crate::talk::Refusal;
use crate::{Prompt, Sessions};
use loom_contract::{AgentRuntime, SessionFact};
use serde::{Deserialize, Serialize};
use std::path::Path;

/// Questions in one questionnaire, and candidates in one question.
pub(crate) const MAX_STEPS: usize = 8;
const MAX_OPTIONS: usize = 8;
/// Questionnaires that may wait on the user in one session.
const MAX_WAITING: usize = 4;
/// Characters in a question or a why, a candidate, and an answer.
const QUESTION: usize = 500;
const LABEL: usize = 120;
const ANSWER: usize = 4000;

/// One step as `xhana askuser` writes it.
#[derive(Clone, PartialEq, Eq, Debug, Serialize, Deserialize)]
#[serde(untagged)]
pub enum AskStep {
    Question(AskQuestion),
    Model(AskModel),
}

/// A `--question` and the flags after it.
#[derive(Clone, PartialEq, Eq, Debug, Default, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct AskQuestion {
    pub question: String,
    #[serde(default)]
    pub suggest: Vec<String>,
    pub why: Option<String>,
}

/// `--model <role> [--suggest <model>] [--why <reason>]`: the role a seat is to open as, with optional AI recommendation.
#[derive(Clone, PartialEq, Eq, Debug, Default, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct AskModel {
    pub model: String,
    #[serde(default)]
    pub suggest: Vec<String>,
    pub why: Option<String>,
}

/// One questionnaire, as the user sees it and the session keeps it.
#[derive(Clone, PartialEq, Eq, Debug, Serialize, Deserialize)]
pub struct Questionnaire {
    /// `q1`, `q2`, … within the session; the answer's letter names it.
    pub id: String,
    pub steps: Vec<Step>,
}

/// One step: what it asks, and what it offers.
#[derive(Clone, PartialEq, Eq, Debug, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Step {
    /// A question, why the agent leans, and its options, the first recommended; the user may write their own instead.
    Choice {
        question: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        why: Option<String>,
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        options: Vec<String>,
    },
    /// The model a seat of `role` opens on, `models` being those its model node holds, with optional AI recommendation and reason.
    Model {
        role: String,
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        models: Vec<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        recommend: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        why: Option<String>,
    },
}

impl Step {
    /// What it asks, as its answer's letter says it back.
    fn asks(&self) -> String {
        match self {
            Step::Choice { question, .. } => question.clone(),
            Step::Model { role, .. } => format!("model for {role}"),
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

/// Reads the steps the agent wrote, within the limits, every text trimmed and an empty why dropped.
/// `models` answers the models of a role the agent can open, or why it cannot.
fn read(asked: Vec<AskStep>, models: impl Fn(&str) -> Result<Vec<String>, Refusal>) -> Result<Vec<Step>, Refusal> {
    if !(1..=MAX_STEPS).contains(&asked.len()) {
        return Err("ARGS".into());
    }
    asked.into_iter().map(|step| match step {
        AskStep::Question(AskQuestion { mut question, suggest: mut options, mut why }) => {
            (fit(&mut question, QUESTION) && fit_opt(&mut why, QUESTION)
                && options.len() <= MAX_OPTIONS && options.iter_mut().all(|o| fit(o, LABEL)))
                .then_some(Step::Choice { question, why, options }).ok_or_else(|| "ARGS".into())
        }
        AskStep::Model(AskModel { model, suggest, mut why }) => {
            let role = model.trim().to_owned();
            let mut recommend = suggest.into_iter().next();
            if !fit_opt(&mut recommend, LABEL) || !fit_opt(&mut why, QUESTION) {
                return Err("ARGS".into());
            }
            Ok(Step::Model { models: models(&role)?, role, recommend, why })
        }
    }).collect()
}

/// The answer's letter body: a line per step, `1. <question> → <answer>`, `1. model for <role> → <model key>`.
pub(crate) fn letter(questionnaire: &Questionnaire, answers: &[String]) -> String {
    questionnaire.steps.iter().zip(answers).enumerate()
        .map(|(n, (step, answer))| format!("{}. {} → {}", n + 1, step.asks(), answer.trim()))
        .collect::<Vec<_>>()
        .join("\n")
}

impl<R> Sessions<R>
where
    R: AgentRuntime<Text = String, Directory = Path> + Send + Sync + 'static,
{
    /// Puts a questionnaire from `tab`'s agent to the user. Seats only; answers its id. The
    /// first one waiting is heard as [`SessionFact::WaitingOnUser`].
    pub fn ask_user(&self, tab: &str, binding: u64, asked: Vec<AskStep>) -> Result<String, Refusal> {
        let shared = self.get(tab).ok_or("NO_SEAT")?;
        let steps = self.question_steps(tab, binding, asked)?;
        let (id, first) = {
            let mut inner = shared.lock();
            if inner.closed || inner.meta.binding != Some(binding) || inner.caller.is_none() {
                return Err("NO_SEAT".into());
            }
            if inner.meta.questions.len() >= MAX_WAITING {
                return Err("BUSY".into());
            }
            inner.meta.asked += 1;
            let id = format!("q{}", inner.meta.asked);
            let first = inner.meta.questions.is_empty();
            inner.meta.questions.push(Questionnaire { id: id.clone(), steps });
            inner.save_meta();
            (id, first)
        };
        shared.changed();
        if first {
            (shared.ties.hear)(tab, SessionFact::WaitingOnUser);
        }
        Ok(id)
    }

    pub(super) fn prepare_questions(&self, tab: &str, asked: Vec<AskStep>) -> Result<Vec<Step>, Refusal> {
        read(asked, |role| {
            let (preset, _) = self.may_open(tab, role)?;
            Ok(crate::talk::wiring(&self.groups, &preset).and_then(|mut w| w.models.remove(role)).unwrap_or_default())
        })
    }

    /// The user answers the questionnaire `question` in `tab`, one answer per step in order, or
    /// cancels it (`None`). An answer goes to the agent as the user's own prompt, after what
    /// waits in its queue; cancelling drops the questionnaire without messaging the agent.
    /// `NO_QUESTION` when there is no such questionnaire, `ARGS` when the answers do not match its steps.
    pub(super) fn answer_questions_local(&self, tab: &str, question: &str, answers: Option<Vec<String>>) -> Result<(), &'static str> {
        let Some(answers) = answers else {
            let shared = self.get(tab).ok_or("NO_SESSION")?;
            {
                let mut inner = shared.lock();
                let at = inner.meta.questions.iter().position(|q| q.id == question).ok_or("NO_QUESTION")?;
                inner.meta.questions.remove(at);
                inner.save_meta();
            }
            shared.changed();
            return Ok(());
        };
        let text = {
            let shared = self.get(tab).ok_or("NO_SESSION")?;
            let inner = shared.lock();
            let questionnaire = inner.meta.questions.iter().find(|q| q.id == question).ok_or("NO_QUESTION")?;
            if answers.len() != questionnaire.steps.len()
                || !answers.iter().all(|a| !a.trim().is_empty() && a.chars().count() <= ANSWER)
            {
                return Err("ARGS");
            }
            letter(questionnaire, &answers)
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
