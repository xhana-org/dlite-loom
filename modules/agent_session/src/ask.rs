//! Questions a seat's agent puts to the user (`xhana askuser`): a questionnaire of questions, each
//! one `--question` on the command line, with the candidates it offers, the first recommended, and
//! why (`--why`). A question with `--model` offers model keys: the user picks one of them or any
//! other model. Any other offers its options, and the user may always write their own. It is kept
//! with the session until the user answers or declines it; the answer goes back as a letter that
//! starts the agent's next turn. The agent never waits on it.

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

/// One question as `xhana askuser` writes it: a `--question` and the flags after it.
#[derive(Clone, PartialEq, Eq, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct AskStep {
    pub question: String,
    #[serde(default)]
    pub suggest: Vec<String>,
    /// Candidate model keys, none for the whole picker; given, the question is a model question.
    #[serde(default)]
    pub model: Option<Vec<String>>,
    pub why: Option<String>,
}

/// One questionnaire, as the user sees it and the session keeps it.
#[derive(Clone, PartialEq, Eq, Debug, Serialize, Deserialize)]
pub struct Questionnaire {
    /// `q1`, `q2`, … within the session; the answer's letter names it.
    pub id: String,
    pub steps: Vec<Step>,
}

/// One question: what it asks, why the agent leans, and its candidates, the first recommended. The
/// kind says what the candidates are and what else the user may answer.
#[derive(Clone, PartialEq, Eq, Debug, Serialize, Deserialize)]
pub struct Step {
    pub kind: StepKind,
    pub question: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub why: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub options: Vec<String>,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum StepKind {
    /// Options; the user may write their own instead.
    Choice,
    /// Model keys; the user may pick any other model instead. The answer is one model key.
    Model,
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

/// Reads the questions the agent wrote, within the limits, every text trimmed and an empty why
/// dropped. A question gives options or model keys, not both.
pub(crate) fn read(asked: Vec<AskStep>) -> Option<Vec<Step>> {
    if !(1..=MAX_STEPS).contains(&asked.len()) {
        return None;
    }
    asked.into_iter().map(|AskStep { mut question, suggest, model, mut why }| {
        let (kind, mut options) = match model {
            None => (StepKind::Choice, suggest),
            Some(model) if suggest.is_empty() => (StepKind::Model, model),
            Some(_) => return None,
        };
        (fit(&mut question, QUESTION) && fit_opt(&mut why, QUESTION)
            && options.len() <= MAX_OPTIONS && options.iter_mut().all(|o| fit(o, LABEL)))
            .then_some(Step { kind, question, why, options })
    }).collect()
}

/// The answer's letter body: a line per step, `1. <question> → <answer>`; `declined` when the
/// user closed it unanswered.
pub(crate) fn letter(questionnaire: &Questionnaire, answers: Option<&[String]>) -> String {
    let Some(answers) = answers else { return "declined".to_owned() };
    questionnaire.steps.iter().zip(answers).enumerate()
        .map(|(n, (step, answer))| format!("{}. {} → {}", n + 1, step.question, answer.trim()))
        .collect::<Vec<_>>()
        .join("\n")
}

impl<R> Sessions<R>
where
    R: AgentRuntime<Text = String, Directory = Path> + Send + Sync + 'static,
{
    /// Puts a questionnaire from `tab`'s agent to the user. Seats only; answers its id. The
    /// first one waiting is heard as [`SessionFact::WaitingOnUser`].
    pub fn ask_user(&self, tab: &str, asked: Vec<AskStep>) -> Result<String, Refusal> {
        let shared = self.get(tab).ok_or("NO_SEAT")?;
        let steps = read(asked).ok_or("ARGS")?;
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
