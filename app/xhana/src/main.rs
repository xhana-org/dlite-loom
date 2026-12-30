//! `xhana`: what an agent runs in its own shell to read its role's skills and reach the agents it is
//! wired to. It parses its words by the command table in `loom_contract::XHANA`, makes one call to
//! the running DliteLoom as the session that started it (`XHANA_HOST`, `XHANA_SESSION`), and prints the answer.
//! It holds no state and decides nothing: the host does. What a command is for and how to use it
//! is the preset's to say, in the documents `xhana read` gives; this program says only why a call failed.

use loom_contract::{ArgForm, HOST_PORT, XHANA, XHANA_ERRORS, XHANA_HOST, XHANA_SESSION, XHANA_UNLISTED, XhanaVerb};
use serde_json::{Map, Value};
use std::io::Read;
use std::process::ExitCode;
use std::time::Duration;

const RECEIVE: &str = "agent_receive";

fn main() -> ExitCode {
    let words: Vec<String> = std::env::args().skip(1).collect();
    let Some(first) = words.first() else { return refuse("ARGS", &[]) };
    let Some(verb) = XHANA.iter().find(|v| v.word == first) else { return refuse("NO_COMMAND", &[("{detail}", first.clone())]) };
    let Some(args) = parse(verb, &words[1..], &mut std::io::stdin()) else { return refuse("ARGS", &[]) };
    let Ok(session) = std::env::var(XHANA_SESSION) else { return refuse("NO_SEAT", &[]) };
    let host = std::env::var(XHANA_HOST).unwrap_or_else(|_| format!("127.0.0.1:{HOST_PORT}"));
    let wait = args.get("wait").and_then(Value::as_u64).unwrap_or(0);
    let Some(seconds) = loom_contract::xhana_group_timeout_secs(wait) else { return refuse("ARGS", &[]) };
    let more = Duration::from_secs(seconds);
    let mut answer = web_host::client::call(&host, &session, verb.command, args.clone(), more);
    // The host says nothing came yet; whoever receives goes on waiting.
    while verb.command == RECEIVE && matches!(answer, Ok(Ok(Value::Null))) {
        answer = web_host::client::call(&host, &session, verb.command, args.clone(), more);
    }
    match answer {
        Ok(Ok(answer)) => {
            print!("{}", render(&answer));
            ExitCode::SUCCESS
        }
        Ok(Err(refusal)) => {
            let code = refusal.get("code").or(Some(&refusal)).and_then(Value::as_str).unwrap_or("ARGS");
            let named = |key| refusal.get(key).and_then(Value::as_str).unwrap_or_default().to_owned();
            refuse(code, &[("{peer}", named("peer")), ("{root}", named("root")), ("{detail}", named("detail"))])
        }
        Err(web_host::client::Unanswered::Unconfirmed) => refuse("UNCONFIRMED", &[]),
        Err(web_host::client::Unanswered::Unreachable) => refuse("UNREACHABLE", &[]),
        Err(web_host::client::Unanswered::Rejected) => refuse("NO_SEAT", &[]),
    }
}

/// The arguments by the verb's table, as the host reads them; None when one is missing or malformed.
/// `stdin` is read only when the message is `-`: an agent's shell may leave it open and empty.
fn parse(verb: &XhanaVerb, words: &[String], stdin: &mut impl Read) -> Option<Value> {
    let mut args = Map::new();
    let mut positional = verb.args.iter().filter(|a| a.form == ArgForm::Word).peekable();
    let rest_form = verb.args.iter().find(|a| matches!(a.form, ArgForm::Message | ArgForm::Words));
    let group = verb.args.iter().position(|a| matches!(a.form, ArgForm::Group(..)));
    let mut message: Option<Vec<String>> = None;
    let flag = |word: &str| verb.args.iter().position(|a| matches!(a.form,
        ArgForm::Flag(f) | ArgForm::Many(f) | ArgForm::Count(f) | ArgForm::Switch(f) | ArgForm::List(f) | ArgForm::Group(f, _) if f == word));
    let mut rest = words.iter().peekable();
    while let Some(word) = rest.next() {
        if let Some(text) = &mut message {
            text.push(word.clone());
            continue;
        }
        if let Some(at) = flag(word) {
            let arg = &verb.args[at];
            if let ArgForm::List(_) = arg.form {
                let into = entry(&mut args, verb, group, at)?;
                let mut list = Vec::new();
                while let Some(more) = rest.next_if(|w| flag(w).is_none()) {
                    list.push(Value::from(more.as_str()));
                }
                if into.insert(arg.key.into(), list.into()).is_some() {
                    return None;
                }
                continue;
            }
            if let ArgForm::Switch(_) = arg.form {
                if entry(&mut args, verb, group, at)?.insert(arg.key.into(), true.into()).is_some() {
                    return None;
                }
                continue;
            }
            // A flag's value is never another flag.
            let value = rest.next().filter(|v| flag(v).is_none())?;
            if let ArgForm::Group(_, inner) = arg.form {
                let entry = Map::from_iter([(inner.to_owned(), value.clone().into())]);
                args.entry(arg.key).or_insert_with(|| Value::Array(Vec::new())).as_array_mut()?.push(entry.into());
                continue;
            }
            let into = entry(&mut args, verb, group, at)?;
            match arg.form {
                ArgForm::Many(_) => into.entry(arg.key).or_insert_with(|| Value::Array(Vec::new())).as_array_mut()?.push(value.clone().into()),
                ArgForm::Count(_) => { into.insert(arg.key.into(), value.parse::<u64>().ok()?.into()); }
                _ => { into.insert(arg.key.into(), value.clone().into()); }
            }
        } else if let Some(arg) = positional.next_if(|arg| arg.required || word != "-") {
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
    for arg in verb.args.iter().filter(|a| a.form == ArgForm::Cwd) {
        args.insert(arg.key.into(), std::env::current_dir().ok()?.to_string_lossy().into_owned().into());
    }
    verb.args.iter().filter(|a| a.required).all(|a| args.get(a.key).is_some_and(|v| v.as_str().is_none_or(|s| !s.trim().is_empty())))
        .then_some(Value::Object(args))
}

/// Where the argument at `at` of the table goes: one after a group goes in the group's last entry, which must be
/// open; any other at the top.
fn entry<'a>(args: &'a mut Map<String, Value>, verb: &XhanaVerb, group: Option<usize>, at: usize) -> Option<&'a mut Map<String, Value>> {
    match group.filter(|&g| at > g) {
        Some(g) => args.get_mut(verb.args[g].key)?.as_array_mut()?.last_mut()?.as_object_mut(),
        None => Some(args),
    }
}

/// The answer as the host's module wrote it for agents, as it is: a value the next command takes
/// (an address, an id) stands bare on its line.
fn render(value: &Value) -> String {
    let text = value.as_str().map_or_else(|| value.to_string(), str::to_owned);
    format!("{}\n", text.trim_end())
}

/// Says why and exits with the code's number: every refusal, the CLI's own or the host's, is said
/// here and only here.
fn refuse(code: &str, named: &[(&str, String)]) -> ExitCode {
    let (code, text) = refusal(code, named);
    eprint!("{text}");
    ExitCode::from(XHANA_ERRORS.iter().position(|(c, _)| *c == code).map_or(1, |i| i as u8 + 2))
}

/// A refusal as the agent reads it: the code's message with the addresses it names filled in. A
/// command the host does not have means this xhana is newer or older than the host.
fn refusal<'a>(code: &'a str, named: &[(&str, String)]) -> (&'a str, String) {
    let code = if code == "UNKNOWN" { "OUTDATED" } else { code };
    let template = XHANA_ERRORS.iter().find(|(c, _)| *c == code).map_or(XHANA_UNLISTED, |(_, t)| t);
    let message = named.iter().fold(template.to_owned(), |text, (slot, value)| text.replace(slot, value));
    (code, format!("{code}: {message}\n"))
}

#[cfg(test)]
mod tests {
    use super::{parse, refusal, render};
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
        assert_eq!(parse(verb("respond"), &[], &mut stdin), None, "the address is required");
        // A plugin's script names no one: what is left is the message.
        assert_eq!(parse(verb("request"), &words("--wait 30 -"), &mut "news".as_bytes()), Some(json!({"wait": 30, "text": "news"})));
        assert_eq!(parse(verb("create"), &words("worker --branch x"), &mut stdin), None, "--model is required");
        assert_eq!(parse(verb("create"), &words("worker --model claude/opus/high"), &mut stdin),
            Some(json!({"role": "worker", "model": "claude/opus/high"})));
        assert_eq!(parse(verb("create"), &words("worker --agent claude --model claude/opus"), &mut stdin), None, "one key names the agent");
        assert_eq!(parse(verb("peek"), &words("corn -n 30"), &mut stdin), Some(json!({"of": "corn", "lines": 30})));
        assert_eq!(parse(verb("read"), &[], &mut stdin), None, "read names what it reads");
        assert_eq!(parse(verb("read"), &words("roles.worker skills.ask"), &mut stdin), Some(json!({"ids": ["roles.worker", "skills.ask"]})));
        let here = std::env::current_dir().unwrap().to_string_lossy().into_owned();
        assert_eq!(parse(verb("code"), &words("def src/a.rs:3:7 -n 5"), &mut stdin),
            Some(json!({"query": "def", "target": "src/a.rs:3:7", "limit": 5, "root": here})), "the folder it runs in goes along");
        assert_eq!(parse(verb("code"), &words("ref Store src/b.rs"), &mut stdin),
            Some(json!({"query": "ref", "target": "Store", "context": "src/b.rs", "root": here})));
        assert_eq!(parse(verb("code"), &words("ref Store src/b.rs --all -n 5"), &mut stdin),
            Some(json!({"query": "ref", "target": "Store", "context": "src/b.rs", "all": true, "limit": 5, "root": here})), "a switch takes no value");
        assert_eq!(parse(verb("code"), &words("ref Store --all --all"), &mut stdin), None, "a switch at most once");
        assert_eq!(parse(verb("code"), &words("def"), &mut stdin), None, "what to look for is required");
    }

    #[test]
    fn askuser_questions_gather_the_flags_after_each() {
        let mut stdin = "".as_bytes();
        let line = ["--question", "어느 브랜치에 병합할까?", "--suggest", "release", "main 그대로", "--why", "main은 이번 주 동결",
            "--model", "roles.harnesser"];
        let line: Vec<String> = line.iter().map(|w| (*w).to_owned()).collect();
        assert_eq!(parse(verb("askuser"), &line, &mut stdin), Some(json!({"steps": [
            {"question": "어느 브랜치에 병합할까?", "suggest": ["release", "main 그대로"], "why": "main은 이번 주 동결"},
            {"model": "roles.harnesser"},
        ]})));
        assert_eq!(parse(verb("askuser"), &words("--suggest a --question q"), &mut stdin), None, "a question's flag before any question");
        assert_eq!(parse(verb("askuser"), &words("--model roles.harnesser"), &mut stdin), Some(json!({"steps": [{"model": "roles.harnesser"}]})));
        assert_eq!(parse(verb("askuser"), &words("--model"), &mut stdin), None, "a model question names its role");
        assert_eq!(parse(verb("askuser"), &words("--question q --suggest --why w"), &mut stdin),
            Some(json!({"steps": [{"question": "q", "suggest": [], "why": "w"}]})), "a list may be empty");
        assert_eq!(parse(verb("askuser"), &words("--question q --suggest a --suggest b"), &mut stdin), None, "one list a question");
        assert_eq!(parse(verb("askuser"), &[], &mut stdin), None, "a question is required");
        assert_eq!(parse(verb("askuser"), &words("stray --question q"), &mut stdin), None, "no message");
    }

    #[test]
    fn a_refusal_reads_the_same_whichever_side_made_it() {
        // `respond --help` passes the parser (`--help` as the address) and the host refuses it with
        // the same words as a command line the parser itself refuses.
        let (code, text) = refusal("ARGS", &[]);
        assert_eq!((code, text.as_str()), ("ARGS", "ARGS: Missing or malformed arguments. Run `xhana read <your role>` for the documents your role can use.\n"));
        assert_eq!(refusal("UNKNOWN", &[]).0, "OUTDATED");
        assert!(refusal("UNKNOWN_ID", &[("{detail}", "skills.x".into())]).1.contains("skills.x"));
        assert_eq!(refusal("NO_COMMAND", &[("{detail}", "open".into())]).1, "NO_COMMAND: xhana has no \"open\" command.\n");
    }

    #[test]
    fn a_value_the_next_command_takes_prints_bare() {
        // `create`'s address and `askuser`'s id: one line, nothing around it.
        assert_eq!(render(&json!("apple")), "apple\n");
    }
}
