use serde::Serialize;
use serde_json::Value;

#[derive(Default, Serialize)]
pub struct Output {
    pub text: String,
    pub bindings: Vec<String>,
    pub issues: Vec<Issue>,
}

#[derive(Serialize)]
pub struct Issue {
    pub code: &'static str,
    pub key: String,
    pub line: usize,
    pub column: usize,
}

enum Part<'a> {
    Text(&'a str),
    Tag {
        key: &'a str,
        at: usize,
        block: Option<(&'a str, Vec<Part<'a>>)>,
    },
}

fn parse<'a>(
    src: &'a str,
    pos: &mut usize,
    parent: Option<&str>,
    depth: usize,
) -> Result<Vec<Part<'a>>, usize> {
    let mut parts = vec![];
    while let Some(offset) = src[*pos..].find("{{") {
        let at = *pos + offset;
        parts.push(Part::Text(&src[*pos..at]));
        let rest = &src[at + 2..];
        let end = rest.find("}}").ok_or(at)?;
        *pos = at + 4 + end;
        let tag = rest[..end].trim();
        if let Some(close) = tag.strip_prefix('/') {
            return if Some(close) == parent {
                Ok(parts)
            } else {
                Err(at)
            };
        }
        if let Some(open) = tag.strip_prefix('#') {
            let (op, key) = open.split_once(char::is_whitespace).ok_or(at)?;
            if depth >= 32 || !matches!(op, "if" | "each") || key.trim().is_empty() {
                return Err(at);
            }
            let body = parse(src, pos, Some(op), depth + 1)?;
            parts.push(Part::Tag {
                key: key.trim(),
                at,
                block: Some((op, body)),
            });
        } else {
            parts.push(Part::Tag {
                key: tag,
                at,
                block: None,
            });
        }
    }
    if parent.is_some() {
        return Err(*pos);
    }
    parts.push(Part::Text(&src[*pos..]));
    Ok(parts)
}

impl Output {
    pub fn issue(&mut self, code: &'static str, key: &str, line: usize, column: usize) {
        self.issues.push(Issue {
            code,
            key: key.into(),
            line,
            column,
        });
    }
    fn located(&mut self, src: &str, at: usize, code: &'static str, key: &str) {
        let before = &src[..at];
        self.issue(
            code,
            key,
            before.matches('\n').count() + 1,
            before.rsplit('\n').next().unwrap_or("").chars().count() + 1,
        );
    }
    pub fn render(&mut self, src: &str, root: &Value) {
        match parse(src, &mut 0, None, 0) {
            Err(at) => self.located(src, at, "SYNTAX", ""),
            Ok(parts) => {
                let mut scope = vec![root];
                let mut budget = 100_000;
                for part in &parts {
                    let start = self.text.len();
                    if let Err(at) = self.expand(src, std::slice::from_ref(part), &mut scope, &mut budget) {
                        self.located(src, at, "LIMIT", "");
                        break;
                    }
                    if matches!(part, Part::Tag { .. }) {
                        self.bindings.push(self.text[start..].to_owned());
                    }
                }
            }
        }
    }
    fn expand(
        &mut self,
        src: &str,
        parts: &[Part],
        scope: &mut Vec<&Value>,
        budget: &mut usize,
    ) -> Result<(), usize> {
        for part in parts {
            if *budget == 0 || self.issues.len() >= 100 {
                return Err(0);
            }
            *budget -= 1;
            let (text, at) = match part {
                Part::Text(t) => (*t, 0),
                Part::Tag { key, at, block } => {
                    let mut path = key.split('.');
                    let first = path.next().unwrap_or("");
                    let base = if first == "this" {
                        scope.last().copied()
                    } else {
                        scope.iter().rev().find_map(|v| v.get(first))
                    };
                    let value = path.fold(base, |v, k| v.and_then(|v| v.get(k)));
                    match (block, value) {
                        (Some(("if", body)), Some(v)) => {
                            let include = match v {
                                Value::Bool(b) => *b,
                                Value::Array(a) => !a.is_empty(),
                                Value::String(s) => !s.is_empty(),
                                Value::Null => false,
                                _ => true,
                            };
                            if include {
                                self.expand(src, body, scope, budget)?
                            }
                            continue;
                        }
                        (Some(("each", body)), Some(Value::Array(rows))) => {
                            for row in rows {
                                if *budget == 0 {
                                    return Err(*at);
                                }
                                *budget -= 1;
                                scope.push(row);
                                self.expand(src, body, scope, budget)?;
                                scope.pop();
                            }
                            continue;
                        }
                        (None, Some(Value::String(s))) if !s.is_empty() => (s.as_str(), *at),
                        _ => {
                            self.located(src, *at, "UNRESOLVED", key);
                            continue;
                        }
                    }
                }
            };
            if self.text.len() + text.len() > 2_000_000 {
                return Err(at);
            }
            self.text.push_str(text);
        }
        Ok(())
    }
}
