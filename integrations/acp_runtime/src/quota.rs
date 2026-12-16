//! Converts ACP `quota/status` pools and meters into `loom_contract::QuotaWindow` entries.

use agent_client_protocol::v1::schema::{QuotaMeter, QuotaPool};
use loom_contract::QuotaWindow;

/// Turns ACP quota pools into the flat window list the quota module summarizes.
pub fn windows_from_pools(pools: &[QuotaPool]) -> Vec<QuotaWindow<String>> {
    let multi_pool = pools.len() > 1;
    let mut out = Vec::new();
    for pool in pools {
        let scope = if multi_pool {
            pool.label.clone().or_else(|| Some(pool.pool_id.0.to_string()))
        } else {
            pool.label.clone().filter(|label| !is_generic_pool(label))
        };
        for meter in &pool.meters {
            if let Some(window) = meter_window(meter, scope.clone()) {
                out.push(window);
            }
        }
    }
    out
}

fn is_generic_pool(label: &str) -> bool {
    let lower = label.trim().to_ascii_lowercase();
    matches!(lower.as_str(), "plan" | "plan usage" | "default" | "account")
}

fn meter_window(meter: &QuotaMeter, scope: Option<String>) -> Option<QuotaWindow<String>> {
    let used_pct = match meter.used_percent {
        Some(pct) => pct as f32,
        None => match (meter.used, meter.limit) {
            (Some(used), Some(limit)) if limit > 0.0 => (used / limit * 100.0) as f32,
            _ => return None,
        },
    };
    let label = meter
        .window
        .as_deref()
        .and_then(window_label)
        .or_else(|| window_label(&meter.meter_id.0))
        .unwrap_or_else(|| meter.label.clone().unwrap_or_else(|| meter.meter_id.0.to_string()));
    let resets_at = meter.resets_at.as_deref().and_then(parse_iso).filter(|&at| at > 0);
    Some(QuotaWindow { label, scope, used_pct, resets_at })
}

fn window_label(raw: &str) -> Option<String> {
    match raw.trim().to_ascii_uppercase().as_str() {
        "PT5H" | "5H" | "FIVE_HOUR" => Some("five_hour".to_owned()),
        "P7D" | "P1W" | "7D" | "WEEKLY" | "SEVEN_DAY" => Some("seven_day".to_owned()),
        _ => None,
    }
}

/// `2026-12-13T04:00:00.123+09:00` or `…Z` → Unix seconds.
pub fn parse_iso(text: &str) -> Option<i64> {
    let (date, time) = text.split_once('T')?;
    let num = |s: &str| s.parse::<i64>().ok();
    let mut d = date.splitn(3, '-').map(num);
    let (y, m, day) = (d.next()??, d.next()??, d.next()??);
    let mut t = time.get(..8)?.splitn(3, ':').map(num);
    let (h, min, s) = (t.next()??, t.next()??, t.next()??);
    let zone = time[8..].trim_start_matches(|c: char| c == '.' || c.is_ascii_digit());
    let offset = match zone {
        "" | "Z" => 0,
        _ => {
            let (zh, zm) = zone[1..].split_once(':')?;
            let sign = if zone.starts_with('-') { -1 } else { 1 };
            sign * (num(zh)? * 3600 + num(zm)? * 60)
        }
    };
    let y = if m <= 2 { y - 1 } else { y };
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let doy = (153 * (if m > 2 { m - 3 } else { m + 9 }) + 2) / 5 + day - 1;
    let days = era * 146_097 + yoe * 365 + yoe / 4 - yoe / 100 + doy - 719_468;
    Some(days * 86_400 + h * 3600 + min * 60 + s - offset)
}
