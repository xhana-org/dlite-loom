//! A preset file's text: TOML, `version` first, then the data's own fields. Comments are read past and not
//! kept: the app writes the text anew on every save.
use serde::{Serialize, de::DeserializeOwned};
use toml_edit::{ArrayOfTables, DocumentMut, InlineTable, Item, Table, Value};

/// The data a `.toml` text holds, when it is `version`'s.
pub(crate) fn read<F: DeserializeOwned>(text: &str, version: u32) -> Result<F, &'static str> {
    let mut doc: DocumentMut = text.parse().map_err(|_| "FORMAT")?;
    if doc.remove("version").and_then(|v| v.as_integer()) != Some(version.into()) {
        return Err("VERSION");
    }
    toml_edit::de::from_document(doc).map_err(|_| "FORMAT")
}

/// The `.toml` text of `data`: words (`text`/`en`) inline, a list of tables inside a node one table a
/// line, every other table under its own header.
pub(crate) fn write<T: Serialize>(version: u32, data: &T) -> Result<String, &'static str> {
    let mut doc = toml_edit::ser::to_document(data).map_err(|_| "FORMAT")?;
    doc.as_table_mut().insert("version", toml_edit::value(i64::from(version)));
    doc.as_table_mut().sort_values_by(|a, _, b, _| (b == "version").cmp(&(a == "version")));
    expand(doc.as_table_mut(), true);
    Ok(doc.to_string())
}

fn words(t: &InlineTable) -> bool {
    !t.is_empty() && t.iter().all(|(k, _)| k == "text" || k == "en")
}

fn expand(t: &mut Table, root: bool) {
    // A table holding only tables needs no header of its own.
    t.set_implicit(!t.is_empty() && t.iter().all(|(_, item)| matches!(item, Item::Value(Value::InlineTable(i)) if !words(i))));
    for (_, item) in t.iter_mut() {
        let Item::Value(value) = item else { continue };
        match value {
            Value::InlineTable(inline) if !words(inline) => {
                let mut sub = std::mem::take(inline).into_table();
                expand(&mut sub, false);
                *item = Item::Table(sub);
            }
            Value::Array(list) if root && !list.is_empty() && list.iter().all(Value::is_inline_table) => {
                let mut tables = ArrayOfTables::new();
                for value in std::mem::take(list) {
                    if let Value::InlineTable(inline) = value {
                        let mut sub = inline.into_table();
                        expand(&mut sub, false);
                        tables.push(sub);
                    }
                }
                *item = Item::ArrayOfTables(tables);
            }
            Value::Array(list) if list.iter().any(Value::is_inline_table) => {
                list.iter_mut().for_each(|v| v.decor_mut().set_prefix("\n    "));
                list.set_trailing("\n");
                list.set_trailing_comma(true);
            }
            _ => {}
        }
    }
}
