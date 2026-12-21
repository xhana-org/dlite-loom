//! `xhana`: what an agent runs in its own shell to read its role's skills and reach the agents it is
//! wired to. It parses its words by the command table in `loom_contract::XHANA`, makes one call to
//! the running DliteLoom as the session that started it (`XHANA_HOST`, `XHANA_SESSION`), and prints the answer.
//! It holds no state and decides nothing: the host does.

use loom_contract::{ArgForm, HOST_PORT, XHANA, XHANA_ERRORS, XHANA_HOST, XHANA_SESSION, XhanaVerb};
use serde_json::{Map, Value};
use std::io::Read;
use std::process::ExitCode;

fn main() -> ExitCode {
    let words: Vec<String> = std::env::args().skip(1).collect();
    let Some(first) = words.first() else { return usage(None) };
    if matches!(first.as_str(), "-h" | "--help" | "help") {
        print!("{}", help());
        return ExitCode::SUCCESS;
    }
    let Some(verb) = XHANA.iter().find(|v| v.word == first) else { return usage(None) };
    let args = match parse(verb, &words[1..], &mut std::io::stdin()) {
        Some(args) => args,
        None => return refuse("ARGS", &[], Some(verb)),
    };
    let Ok(session) = std::env::var(XHANA_SESSION) else { return refuse("NO_SEAT", &[], None) };
    let host = std::env::var(XHANA_HOST).unwrap_or_else(|_| format!("127.0.0.1:{HOST_PORT}"));
    match web_host::client::call(&host, &session, verb.command, args) {
        Ok(Ok(answer)) => {
            print!("{}", render(&answer, 0));
            ExitCode::SUCCESS
        }
        Ok(Err(refusal)) => {
            let code = refusal.get("code").or(Some(&refusal)).and_then(Value::as_str).unwrap_or("ARGS");
            // A command the host does not have: this xhana is newer or older than the host.
            let code = if code == "UNKNOWN" { "OUTDATED" } else { code }.to_owned();
            let named = |key| refusal.get(key).and_then(Value::as_str).unwrap_or_default().to_owned();
            refuse(&code, &[("{peer}", named("peer")), ("{root}", named("root")), ("{detail}", named("detail"))], None)
        }
        Err(web_host::client::Unanswered::Unreachable) => refuse("UNREACHABLE", &[], None),
        Err(web_host::client::Unanswered::Outdated) => refuse("OUTDATED", &[], None),
        Err(web_host::client::Unanswered::Rejected) => refuse("NO_SEAT", &[], None),
    }
}

/// The arguments by the verb's table, as the host reads them; None when one is missing or malformed.
/// `stdin` is read only when the message is `-`: an agent's shell may leave it open and empty.
fn parse(verb: &XhanaVerb, words: &[String], stdin: &mut impl Read) -> Option<Value> {
    let mut args = Map::new();
    let mut positional = verb.args.iter().filter(|a| a.form == ArgForm::Word);
    let rest_form = verb.args.iter().find(|a| matches!(a.form, ArgForm::Message | ArgForm::Words));
    let mut message: Option<Vec<String>> = None;
    let mut rest = words.iter();
    while let Some(word) = rest.next() {
        if let Some(text) = &mut message {
            text.push(word.clone());
            continue;
        }
        let flagged = verb.args.iter().find(|a| matches!(a.form, ArgForm::Flag(f) | ArgForm::Many(f) | ArgForm::Count(f) if f == word));
        if let Some(arg) = flagged {
            let value = rest.next()?;
            match arg.form {
                ArgForm::Many(_) => args.entry(arg.key).or_insert_with(|| Value::Array(Vec::new())).as_array_mut()?.push(value.clone().into()),
                ArgForm::Count(_) => { args.insert(arg.key.into(), value.parse::<u64>().ok()?.into()); }
                _ => { args.insert(arg.key.into(), value.clone().into()); }
            }
        } else if let Some(arg) = positional.next() {
            args.insert(arg.key.into(), word.clone().into());
        } else if rest_form.is_some() {
            message = Some(vec![word.clone()]);
        } else {
            return None;
        }
    }
    if let Some(arg) = rest_form.filter(|a| a.form == ArgForm::Words) {
        args.extend(message.map(|words| (arg.key.to_owned(), words.into())));
    } else if let Some(arg) = rest_form {
        let text = match message {
            Some(words) if words == ["-"] => {
                let mut text = String::new();
                stdin.read_to_string(&mut text).ok()?;
                text
            }
            Some(words) => words.join(" "),
            None => String::new(),
        };
        args.insert(arg.key.into(), text.into());
    }
    verb.args.iter().filter(|a| a.required).all(|a| args.get(a.key).is_some_and(|v| v.as_str().is_none_or(|s| !s.trim().is_empty())))
        .then_some(Value::Object(args))
}

/// An answer as indented `key: value` lines; a string as it is, and a list of plain values one to
/// a line, bare, so each can go straight into the next command.
fn render(value: &Value, depth: usize) -> String {
    let pad = "  ".repeat(depth);
    match value {
        Value::String(text) => format!("{text}\n"),
        Value::Object(map) => map.iter().filter(|(_, v)| !v.is_null()).map(|(k, v)| match v {
            Value::Object(_) | Value::Array(_) => format!("{pad}{k}:\n{}", render(v, depth + 1)),
            _ => format!("{pad}{k}: {}\n", scalar(v)),
        }).collect(),
        Value::Array(items) => items.iter().map(|item| match item {
            Value::Object(map) => {
                let fields: Vec<String> = map.iter().filter(|(_, v)| !v.is_null()).map(|(k, v)| format!("{k}: {}", scalar(v))).collect();
                format!("{pad}- {}\n", fields.join(", "))
            }
            other => format!("{pad}{}\n", scalar(other)),
        }).collect(),
        other => format!("{}\n", scalar(other)),
    }
}

fn scalar(value: &Value) -> String {
    match value {
        Value::String(text) => text.clone(),
        other => other.to_string(),
    }
}

/// Says why, by the code's message with the addresses it names filled in, and exits with the code's number.
fn refuse(code: &str, named: &[(&str, String)], verb: Option<&XhanaVerb>) -> ExitCode {
    let at = XHANA_ERRORS.iter().position(|(c, _)| *c == code);
    let template = at.map_or("The host refused this.", |i| XHANA_ERRORS[i].1);
    let message = named.iter().fold(template.to_owned(), |text, (slot, value)| text.replace(slot, value));
    eprintln!("{code}: {message}");
    if let Some(verb) = verb {
        eprintln!("usage: {}", verb.usage);
    }
    ExitCode::from(at.map_or(1, |i| i as u8 + 2))
}

fn usage(_: Option<&XhanaVerb>) -> ExitCode {
    eprint!("{}", help());
    ExitCode::from(1)
}

fn help() -> String {
    let mut text = String::from("xhana: read your role's skills and talk to the agents it is wired to, from an agent DliteLoom started.\n\n");
    for verb in XHANA {
        text.push_str(&format!("  {}\n      {}\n", verb.usage, verb.summary));
    }
    text
}

#[cfg(test)]
mod tests {
    use super::{parse, render};
    use serde_json::json;

    fn verb(word: &str) -> &'static loom_contract::XhanaVerb {
        loom_contract::XHANA.iter().find(|v| v.word == word).unwrap()
    }

    fn words(line: &str) -> Vec<String> {
        line.split(' ').map(str::to_owned).collect()
    }

    #[test]
    fn a_file_alone_is_a_message_and_stdin_is_read_only_for_a_dash() {
        // stdin would answer, but nothing asked it to.
        let mut stdin = "from stdin".as_bytes();
        assert_eq!(parse(verb("request"), &words("pear --file C:/spec.md"), &mut stdin),
            Some(json!({"to": "pear", "files": ["C:/spec.md"], "text": ""})));
        assert_eq!(parse(verb("respond"), &words("apple done, see above"), &mut stdin),
            Some(json!({"to": "apple", "text": "done, see above"})));
        assert_eq!(parse(verb("request"), &words("pear -"), &mut stdin), Some(json!({"to": "pear", "text": "from stdin"})));
        assert_eq!(parse(verb("request"), &[], &mut stdin), None, "the address is required");
        assert_eq!(parse(verb("open"), &words("worker --branch x"), &mut stdin), None, "--model is required");
        assert_eq!(parse(verb("open"), &words("worker --model claude/opus/high"), &mut stdin),
            Some(json!({"role": "worker", "model": "claude/opus/high"})));
        assert_eq!(parse(verb("open"), &words("worker --agent claude --model claude/opus"), &mut stdin), None, "one key names the agent");
        assert_eq!(parse(verb("peek"), &words("corn -n 30"), &mut stdin), Some(json!({"of": "corn", "lines": 30})));
        assert_eq!(parse(verb("read"), &[], &mut stdin), Some(json!({})));
        assert_eq!(parse(verb("read"), &words("roles.worker skills.ask"), &mut stdin), Some(json!({"ids": ["roles.worker", "skills.ask"]})));
    }

    #[test]
    fn a_value_the_next_command_takes_prints_bare() {
        // `open`'s address and `askuser`'s id: one line. `read`'s list: one path to a line.
        assert_eq!(render(&json!("apple"), 0), "apple\n");
        assert_eq!(render(&json!(["worker", "guide"]), 0), "worker\nguide\n");
    }
}
