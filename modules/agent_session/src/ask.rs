//! Questions a seat's agent puts to the user (`xhana askuser`): a questionnaire in steps, each a
//! question with the way the agent leans and choices it suggests. It is kept with the session
//! until the user answers or declines it; the answer goes back as a letter that starts the
//! agent's next turn. The agent never waits on it.

use crate::entry::Origin;
use crate::talk::Refusal;
use crate::{Prompt, Sessions};
use loom_contract::{AgentRuntime, SessionFact};
use serde::{Deserialize, Serialize};
use std::path::Path;

/// Steps in one questionnaire, and choices in one step.
pub const MAX_STEPS: usize = 8;
pub const MAX_SUGGESTIONS: usize = 8;
/// Questionnaires that may wait on the user in one session.
pub const MAX_WAITING: usize = 4;
/// Characters in a title, a question or a direction, a choice's label, its detail, and an answer.
const TITLE: usize = 120;
const QUESTION: usize = 500;
const LABEL: usize = 120;
const DETAIL: usize = 300;
const ANSWER: usize = 4000;

/// One questionnaire, as the agent wrote it and the user sees it.
#[derive(Clone, PartialEq, Eq, Debug, Serialize, Deserialize)]
pub struct Questionnaire {
    /// `q1`, `q2`, … within the session; the answer's letter names it.
    pub id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    pub steps: Vec<Step>,
}

#[derive(Clone, PartialEq, Eq, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Step {
    pub question: String,
    /// Why it asks, and which way the agent leans.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub direction: Option<String>,
    /// Answers it offers; the user may always write their own instead.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub suggestions: Vec<Suggestion>,
}

#[derive(Clone, PartialEq, Eq, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Suggestion {
    pub label: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub detail: Option<String>,
}

/// What the agent writes: the questionnaire without its id.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Written {
    #[serde(default)]
    title: Option<String>,
    steps: Vec<Step>,
}

fn fits(text: &str, max: usize) -> bool {
    !text.trim().is_empty() && text.chars().count() <= max
}

fn fits_opt(text: &Option<String>, max: usize) -> bool {
    text.as_deref().is_none_or(|t| fits(t, max))
}

/// Reads a questionnaire the agent wrote in YAML (JSON is YAML too), within the limits; trims
/// every text and drops empty optional ones.
pub(crate) fn read(text: &str) -> Option<(Option<String>, Vec<Step>)> {
    let Written { title, steps } = serde_yaml_ng::from_str(text).ok()?;
    let trim = |t: Option<String>| t.map(|t| t.trim().to_owned()).filter(|t| !t.is_empty());
    let title = trim(title);
    let steps: Vec<Step> = steps.into_iter().map(|s| Step {
        question: s.question.trim().to_owned(),
        direction: trim(s.direction),
        suggestions: s.suggestions.into_iter().map(|c| Suggestion { label: c.label.trim().to_owned(), detail: trim(c.detail) }).collect(),
    }).collect();
    let ok = fits_opt(&title, TITLE)
        && (1..=MAX_STEPS).contains(&steps.len())
        && steps.iter().all(|s| {
            fits(&s.question, QUESTION)
                && fits_opt(&s.direction, QUESTION)
                && s.suggestions.len() <= MAX_SUGGESTIONS
                && s.suggestions.iter().all(|c| fits(&c.label, LABEL) && fits_opt(&c.detail, DETAIL))
        });
    ok.then_some((title, steps))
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
    pub fn ask_user(&self, tab: &str, text: &str) -> Result<String, Refusal> {
        let shared = self.get(tab).ok_or("NO_SEAT")?;
        let (title, steps) = read(text).ok_or("ARGS")?;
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
                && (answers.len() != questionnaire.steps.len() || !answers.iter().all(|a| fits(a, ANSWER)))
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
