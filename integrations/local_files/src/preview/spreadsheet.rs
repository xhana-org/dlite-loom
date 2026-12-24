//! Spreadsheet (.xlsx, .xlsm, .xls, .csv) grid preview with encoding auto-detection.

use encoding_rs::{Encoding, UTF_16BE, UTF_16LE, UTF_8};
use serde::Serialize;
use std::path::Path;

const MAX_ROWS: u32 = 100;
const MAX_COLS: u32 = 30;
const CFB_MAGIC: [u8; 8] = [0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1];

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SpreadsheetData {
    pub sheet_names: Vec<String>,
    pub sheet_name: String,
    pub rows: Vec<Vec<String>>,
    pub truncated: bool,
}

pub fn decode_text(bytes: &[u8]) -> String {
    if let Some((enc, body)) = bom(bytes) {
        return enc.decode(body).0.into_owned();
    }
    if let Ok(text) = std::str::from_utf8(bytes) {
        return text.to_owned();
    }
    let mut detector = chardetng::EncodingDetector::new();
    detector.feed(bytes, true);
    detector.guess(None, false).decode(bytes).0.into_owned()
}

fn bom(bytes: &[u8]) -> Option<(&'static Encoding, &[u8])> {
    match bytes {
        [0xEF, 0xBB, 0xBF, body @ ..] => Some((UTF_8, body)),
        [0xFF, 0xFE, body @ ..] => Some((UTF_16LE, body)),
        [0xFE, 0xFF, body @ ..] => Some((UTF_16BE, body)),
        _ => None,
    }
}

pub fn preview_spreadsheet(path: &Path) -> Result<SpreadsheetData, String> {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(str::to_ascii_lowercase);
    match ext.as_deref() {
        Some("csv") => {
            let bytes = std::fs::read(path).map_err(|e| e.to_string())?;
            let text = decode_text(&bytes);
            preview_delimited(&text, b',')
        }
        Some("xls") => preview_xls_by_content(path),
        _ => {
            let mut book = umya_spreadsheet::reader::xlsx::lazy_read(path)
                .map_err(|e| e.to_string())?;
            let sheet_names: Vec<String> = book
                .sheet_collection_no_check()
                .iter()
                .map(|s| s.name().to_string())
                .collect();
            if sheet_names.is_empty() {
                return Err("no sheets in workbook".into());
            }
            book.read_sheet(0);
            let sheet = book.sheet(0).map_err(|e| e.to_string())?;
            let (total_cols, total_rows) = sheet.highest_column_and_row();
            let rows = (1..=total_rows.min(MAX_ROWS))
                .map(|row| {
                    (1..=total_cols.min(MAX_COLS))
                        .map(|col| sheet.formatted_value((col, row)))
                        .collect()
                })
                .collect();
            Ok(SpreadsheetData {
                sheet_name: sheet.name().to_string(),
                sheet_names,
                rows,
                truncated: total_rows > MAX_ROWS || total_cols > MAX_COLS,
            })
        }
    }
}

fn preview_xls_by_content(path: &Path) -> Result<SpreadsheetData, String> {
    let bytes = std::fs::read(path).map_err(|e| e.to_string())?;
    if bytes.get(..8) == Some(&CFB_MAGIC) {
        let book = xlrd::open(path).map_err(|e| e.to_string())?;
        let sheet_names: Vec<String> = book
            .get_sheet_collection_no_check()
            .iter()
            .map(|s| s.get_name().to_string())
            .collect();
        let sheet = book.get_sheet(&0).ok_or("no sheets in workbook")?;
        let total_rows = sheet.get_highest_row();
        let total_cols = sheet.get_highest_column();
        let rows = (1..=total_rows.min(MAX_ROWS))
            .map(|row| {
                (1..=total_cols.min(MAX_COLS))
                    .map(|col| sheet.get_formatted_value((col, row)))
                    .collect()
            })
            .collect();
        return Ok(SpreadsheetData {
            sheet_name: sheet.get_name().to_string(),
            sheet_names,
            rows,
            truncated: total_rows > MAX_ROWS || total_cols > MAX_COLS,
        });
    }
    let text = decode_text(&bytes);
    let trimmed = text.trim_start_matches('\u{feff}').trim_start();
    if trimmed.starts_with('<') {
        return preview_html_table(trimmed);
    }
    let delimiter = if trimmed.lines().next().is_some_and(|l| l.contains('\t')) {
        b'\t'
    } else {
        b','
    };
    preview_delimited(&text, delimiter)
}

fn preview_delimited(text: &str, delimiter: u8) -> Result<SpreadsheetData, String> {
    let mut reader = csv::ReaderBuilder::new()
        .has_headers(false)
        .flexible(true)
        .delimiter(delimiter)
        .from_reader(text.as_bytes());
    let mut rows = Vec::new();
    let mut truncated = false;
    for record in reader.records() {
        let record = record.map_err(|e| e.to_string())?;
        if rows.len() as u32 >= MAX_ROWS {
            truncated = true;
            break;
        }
        if record.len() as u32 > MAX_COLS {
            truncated = true;
        }
        rows.push(record.iter().take(MAX_COLS as usize).map(str::to_string).collect());
    }
    Ok(SpreadsheetData {
        sheet_names: Vec::new(),
        sheet_name: String::new(),
        rows,
        truncated,
    })
}

fn preview_html_table(html: &str) -> Result<SpreadsheetData, String> {
    let dom = tl::parse(html, tl::ParserOptions::default()).map_err(|e| e.to_string())?;
    let parser = dom.parser();
    let mut rows = Vec::new();
    let mut truncated = false;
    for tr in dom.query_selector("tr").into_iter().flatten() {
        let Some(tr_tag) = tr.get(parser).and_then(|n| n.as_tag()) else { continue };
        if rows.len() as u32 >= MAX_ROWS {
            truncated = true;
            break;
        }
        let mut cells = Vec::new();
        for child in tr_tag.children().top().iter() {
            let Some(tag) = child.get(parser).and_then(|n| n.as_tag()) else { continue };
            let name = tag.name().as_utf8_str();
            if name != "td" && name != "th" {
                continue;
            }
            if cells.len() as u32 >= MAX_COLS {
                truncated = true;
                break;
            }
            let cleaned = tag
                .inner_text(parser)
                .replace("&nbsp;", " ")
                .replace("&lt;", "<")
                .replace("&gt;", ">")
                .replace("&quot;", "\"")
                .replace("&#39;", "'")
                .replace("&amp;", "&");
            cells.push(cleaned.split_whitespace().collect::<Vec<_>>().join(" "));
        }
        if !cells.is_empty() {
            rows.push(cells);
        }
    }
    if rows.is_empty() {
        return Err("no table rows found".into());
    }
    Ok(SpreadsheetData {
        sheet_names: Vec::new(),
        sheet_name: String::new(),
        rows,
        truncated,
    })
}
