//! ACP schema values → the contract's borrowed views, handed to the sink as they arrive.

use agent_client_protocol::v1::schema::{
    AvailableCommandInput, ContentBlock, PermissionOptionKind, SessionConfigKind, SessionConfigOption,
    SessionConfigSelectOptions, SessionUpdate, StopReason as AcpStop, ToolCallStatus, Usage,
};
use loom_contract::{
    AgentCommand, AgentSink, AgentUpdate, ConfigChoice, ConfigOption, ConfigValue, Content, Cost, PermissionKind,
    Speaker, StopReason, ToolStatus, TurnUsage,
};

pub(crate) fn json<T: agent_client_protocol::__private::serde::Serialize>(value: &T) -> String {
    serde_json::to_string(value).unwrap_or_else(|_| "null".into())
}

/// A JSON string value as plain text (`"thought_level"` → `thought_level`).
fn word<T: agent_client_protocol::__private::serde::Serialize>(value: &T) -> String {
    match serde_json::to_value(value) {
        Ok(serde_json::Value::String(s)) => s,
        other => other.map(|v| v.to_string()).unwrap_or_default(),
    }
}

pub(crate) fn forward(sink: &dyn AgentSink, update: &SessionUpdate) {
    match update {
        SessionUpdate::UserMessageChunk(c) => chunk(sink, Speaker::User, c.message_id.as_ref().map(|m| &*m.0), &c.content),
        SessionUpdate::AgentMessageChunk(c) => chunk(sink, Speaker::Agent, c.message_id.as_ref().map(|m| &*m.0), &c.content),
        SessionUpdate::AgentThoughtChunk(c) => chunk(sink, Speaker::Thought, c.message_id.as_ref().map(|m| &*m.0), &c.content),
        SessionUpdate::ToolCall(call) => sink.update(AgentUpdate::Tool {
            id: &call.tool_call_id.0,
            started: true,
            status: Some(status(call.status)),
            fields: &json(call),
        }),
        SessionUpdate::ToolCallUpdate(change) => sink.update(AgentUpdate::Tool {
            id: &change.tool_call_id.0,
            started: false,
            status: change.fields.status.map(status),
            fields: &json(&change.fields),
        }),
        SessionUpdate::Plan(plan) => sink.update(AgentUpdate::Plan(&json(&plan.entries))),
        SessionUpdate::UsageUpdate(usage) => sink.update(AgentUpdate::Usage {
            used: usage.used,
            size: usage.size,
            cost: usage.cost.as_ref().map(|c| Cost { amount: c.amount, currency: &c.currency }),
        }),
        SessionUpdate::ConfigOptionUpdate(update) => options(sink, &update.config_options),
        SessionUpdate::AvailableCommandsUpdate(update) => {
            let commands: Vec<_> = update.available_commands.iter().map(|c| AgentCommand {
                name: &c.name,
                description: &c.description,
                hint: match &c.input {
                    Some(AvailableCommandInput::Unstructured(input)) => Some(input.hint.as_str()),
                    _ => None,
                },
            }).collect();
            sink.update(AgentUpdate::Commands(&commands));
        }
        SessionUpdate::SessionInfoUpdate(info) => {
            if let Some(title) = info.title.value() {
                sink.update(AgentUpdate::Title(title));
            }
        }
        // The mode is also a config option; the rest needs client capabilities this client does not offer.
        _ => {}
    }
}

fn chunk(sink: &dyn AgentSink, speaker: Speaker, message: Option<&str>, content: &ContentBlock) {
    let other;
    let content = match content {
        ContentBlock::Text(text) => Content::Text(&text.text),
        block => {
            other = json(block);
            Content::Other(&other)
        }
    };
    sink.update(AgentUpdate::Chunk { speaker, message, content });
}

fn status(status: ToolCallStatus) -> ToolStatus {
    match status {
        ToolCallStatus::Pending => ToolStatus::Pending,
        ToolCallStatus::InProgress => ToolStatus::Running,
        ToolCallStatus::Completed => ToolStatus::Done,
        _ => ToolStatus::Failed,
    }
}

pub(crate) fn options(sink: &dyn AgentSink, options: &[SessionConfigOption]) {
    let choices: Vec<Vec<ConfigChoice>> = options.iter().map(|option| match &option.kind {
        SessionConfigKind::Select(select) => {
            let flat: Vec<_> = match &select.options {
                SessionConfigSelectOptions::Ungrouped(list) => list.iter().collect(),
                SessionConfigSelectOptions::Grouped(groups) => groups.iter().flat_map(|g| &g.options).collect(),
                _ => Vec::new(),
            };
            flat.into_iter().map(|c| ConfigChoice { value: &c.value.0, name: &c.name, description: c.description.as_deref() }).collect()
        }
        _ => Vec::new(),
    }).collect();
    let categories: Vec<Option<String>> = options.iter().map(|o| o.category.as_ref().map(word)).collect();
    let views: Vec<ConfigOption> = options.iter().zip(&choices).zip(&categories).filter_map(|((option, choices), category)| {
        let current = match &option.kind {
            SessionConfigKind::Select(select) => ConfigValue::Choice(&select.current_value.0),
            SessionConfigKind::Boolean(flag) => ConfigValue::Flag(flag.current_value),
            _ => return None,
        };
        Some(ConfigOption {
            id: &option.id.0,
            name: &option.name,
            description: option.description.as_deref(),
            category: category.as_deref(),
            current,
            choices,
        })
    }).collect();
    sink.update(AgentUpdate::Options(&views));
}

pub(crate) fn permission_kind(kind: PermissionOptionKind) -> PermissionKind {
    match kind {
        PermissionOptionKind::AllowOnce => PermissionKind::AllowOnce,
        PermissionOptionKind::AllowAlways => PermissionKind::AllowAlways,
        PermissionOptionKind::RejectOnce => PermissionKind::RejectOnce,
        _ => PermissionKind::RejectAlways,
    }
}

pub(crate) fn stop(stop: AcpStop) -> StopReason {
    match stop {
        AcpStop::EndTurn => StopReason::EndTurn,
        AcpStop::MaxTokens => StopReason::MaxTokens,
        AcpStop::MaxTurnRequests => StopReason::MaxTurnRequests,
        AcpStop::Refusal => StopReason::Refusal,
        _ => StopReason::Cancelled,
    }
}

pub(crate) fn usage(usage: &Usage) -> TurnUsage {
    TurnUsage {
        total: usage.total_tokens,
        input: usage.input_tokens,
        output: usage.output_tokens,
        thought: usage.thought_tokens,
        cached_read: usage.cached_read_tokens,
        cached_write: usage.cached_write_tokens,
    }
}
