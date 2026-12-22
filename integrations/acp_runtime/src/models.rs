//! The models an agent lists beside an opened session (`models`, changed with `session/set_model`):
//! ACP's form before config options, which some agents still speak alone. Read as the one config
//! option it amounts to, so only this crate knows of it.

use agent_client_protocol::v1::schema::{SessionConfigOption, SessionConfigOptionCategory, SessionConfigSelectOption};
use serde::Deserialize;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Model {
    model_id: String,
    name: String,
    description: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Models {
    available_models: Vec<Model>,
    pub(crate) current_model_id: String,
}

impl Models {
    /// The list as a config option, its id `model`.
    pub(crate) fn option(&self) -> SessionConfigOption {
        let choices: Vec<_> = self.available_models.iter()
            .map(|m| SessionConfigSelectOption::new(m.model_id.clone(), m.name.clone()).description(m.description.clone()))
            .collect();
        SessionConfigOption::select("model", "Model", self.current_model_id.clone(), choices).category(SessionConfigOptionCategory::Model)
    }
}
