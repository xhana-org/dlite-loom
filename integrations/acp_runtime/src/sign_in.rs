//! The ways an agent lets the user sign in, as it lists them when it connects.

use crate::adapters::Adapter;
use agent_client_protocol::v1::schema::AuthMethod;

#[derive(Clone, PartialEq, Eq, Debug)]
pub struct Way {
    pub id: String,
    pub name: String,
    pub description: Option<String>,
    /// What the user goes through in a terminal; None: the agent sees to it when asked.
    pub terminal: Option<Terminal>,
}

#[derive(Clone, PartialEq, Eq, Debug)]
pub struct Terminal {
    pub command: Vec<String>,
    pub env: Vec<(String, String)>,
}

pub(crate) fn ways(adapter: &Adapter, methods: &[AuthMethod]) -> Vec<Way> {
    methods.iter().map(|method| Way {
        id: method.id().0.to_string(),
        name: method.name().to_owned(),
        description: method.description().map(str::to_owned),
        terminal: match method {
            // The agent's own command line with more to it.
            AuthMethod::Terminal(more) => Some(Terminal {
                command: adapter.command.iter().chain(&more.args).cloned().collect(),
                env: adapter.env.iter().cloned().chain(more.env.iter().map(|(name, value)| (name.clone(), value.clone()))).collect(),
            }),
            _ => named(method),
        },
    }).collect()
}

/// How agents said it before the protocol had terminal sign-ins: a whole command line in `_meta`.
fn named(method: &AuthMethod) -> Option<Terminal> {
    let way = method.meta()?.get("terminal-auth")?;
    let args = way["args"].as_array().into_iter().flatten().filter_map(|arg| arg.as_str());
    Some(Terminal {
        command: std::iter::once(way["command"].as_str()?).chain(args).map(str::to_owned).collect(),
        env: way["env"].as_object().into_iter().flatten().filter_map(|(name, value)| Some((name.clone(), value.as_str()?.to_owned()))).collect(),
    })
}
