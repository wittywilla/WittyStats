// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 WittyWilla and contributors

//! The live figures for apps that draw no web view (STA-050): a source that answers with one
//! reading and says when to ask again. An app asks only while the page is showing, so nothing is
//! read while it is hidden. A person can pause and resume it; a server having a bad time is asked
//! again after longer and longer waits, up to half a minute; a person who may see nothing gets
//! nothing.

use crate::host::Server;
use serde_json::{Value, json};
use std::{
    collections::{BTreeMap, HashMap},
    sync::{LazyLock, Mutex},
    time::Duration,
};
use witty::{
    Answer, Cx, Problem,
    host::{GetStatsNowParams, StatsNow},
    module::{CommandRequest, SourceAnswer, SourceRequest},
};

/// The source, by its short name.
pub const NOW: &str = "now";
/// Seconds between readings while all is well.
const EVERY: i64 = 2;
/// A reading not answered in this long is given up on, and shown as reconnecting.
const QUIET: Duration = Duration::from_secs(15);
/// The longest wait after failures, in seconds.
const LONGEST: i64 = 30;
/// The most people remembered; past this the memory starts over.
const MOST_PEOPLE: usize = 1000;

type Row = BTreeMap<String, Value>;

/// What is kept of each person's watching, only while the module runs.
#[derive(Default)]
pub struct Watching(Mutex<HashMap<String, Seen>>);

#[derive(Default, Clone)]
struct Seen {
    failures: u32,
    last: Option<StatsNow>,
}

impl Watching {
    fn of(&self, person: &str) -> Seen {
        self.0.lock().unwrap_or_else(|e| e.into_inner()).get(person).cloned().unwrap_or_default()
    }

    fn keep(&self, person: &str, seen: Seen) {
        let mut map = self.0.lock().unwrap_or_else(|e| e.into_inner());
        if map.len() >= MOST_PEOPLE && !map.contains_key(person) {
            map.clear();
        }
        map.insert(person.to_owned(), seen);
    }

    fn forget(&self, person: &str) {
        self.0.lock().unwrap_or_else(|e| e.into_inner()).remove(person);
    }
}

static WATCHING: LazyLock<Watching> = LazyLock::new(Watching::default);

/// How long before trying again after `failures` in a row: it doubles, up to half a minute.
pub fn retry_wait(failures: u32) -> i64 {
    (1_i64 << failures.min(5)).min(LONGEST)
}

/// Where a person's choice to pause is kept.
pub fn paused_key(person: &str) -> String {
    format!("paused/{person}")
}

fn row(id: &str, title: &str, trailing: &str, icon: &str) -> Row {
    [("id", id), ("kind", "view"), ("title", title), ("trailing", trailing), ("icon", icon)]
        .into_iter()
        .map(|(k, v)| (k.to_owned(), json!(v)))
        .collect()
}

fn rate(bytes: f64) -> String {
    const UNITS: [&str; 4] = ["B/s", "KB/s", "MB/s", "GB/s"];
    let mut v = bytes.max(0.0);
    let mut unit = 0;
    while v >= 1000.0 && unit + 1 < UNITS.len() {
        v /= 1000.0;
        unit += 1;
    }
    format!("{v:.*} {}", usize::from(unit > 1), UNITS[unit])
}

/// The figures of one reading, leaving out what the person isn't told.
fn figures(n: &StatsNow) -> Vec<Row> {
    let mut out = Vec::new();
    if let Some(c) = &n.cpu {
        out.push(row("cpu", "Processor", &format!("{:.0}%", c.percent), "chart"));
    }
    if let Some(m) = &n.memory
        && m.total > 0
    {
        out.push(row("memory", "Memory", &format!("{}%", m.used.saturating_mul(100) / m.total), "chart"));
    }
    if !n.net.is_empty() {
        let (rx, tx) = n.net.iter().fold((0.0, 0.0), |a, x| (a.0 + x.rx_rate, a.1 + x.tx_rate));
        out.push(row("network", "Network in and out", &format!("{} · {}", rate(rx), rate(tx)), "chart"));
    }
    out.push(row("streams", "Playing now", &n.streams.len().to_string(), "play"));
    if !n.games.is_empty() {
        out.push(row("games", "Games being played", &n.games.len().to_string(), "game"));
    }
    if let Some(t) = &n.transcodes {
        out.push(row("transcodes", "Conversions", &t.active.to_string(), "chart"));
    }
    out
}

fn control(paused: bool, state: &str) -> Row {
    let (title, op, icon) = if paused {
        ("Resume live numbers", "wittystats:live.resume", "play")
    } else {
        ("Pause live numbers", "wittystats:live.pause", "clock")
    };
    let mut r = row("live", title, state, icon);
    r.insert("action".into(), json!({ "type": "command", "op": op, "item": "live", "params": {} }));
    r
}

fn answer(items: Vec<Row>, refresh_sec: Option<i64>) -> SourceAnswer {
    SourceAnswer { total: Some(i64::try_from(items.len()).unwrap_or(i64::MAX)), items, refresh_sec, ..Default::default() }
}

/// The rows of the source, and when to ask again.
pub async fn do_source<S: Server>(s: &S, watching: &Watching) -> Result<SourceAnswer, Problem> {
    let Some(person) = s.person() else { return Ok(SourceAnswer::default()) };
    let paused = s.stored(&paused_key(&person)).await?.and_then(|v| v.as_bool()).unwrap_or(false);
    let mut seen = watching.of(&person);
    if paused {
        let mut rows = vec![control(true, "Paused")];
        rows.extend(seen.last.as_ref().map(figures).unwrap_or_default());
        return Ok(answer(rows, None));
    }
    let reading = tokio::time::timeout(QUIET, s.now(GetStatsNowParams::default())).await;
    let (state, wait) = match reading {
        Ok(Ok(n)) => {
            seen = Seen { failures: 0, last: Some(n) };
            ("Live", EVERY)
        }
        // Not allowed: nothing is shown and nothing is asked again.
        Ok(Err(p)) if p.status == 401 || p.status == 403 => {
            watching.forget(&person);
            return Ok(SourceAnswer::default());
        }
        _ => {
            let wait = retry_wait(seen.failures);
            seen.failures = seen.failures.saturating_add(1);
            ("Reconnecting", wait)
        }
    };
    let mut rows = vec![control(false, state)];
    rows.extend(seen.last.as_ref().map(figures).unwrap_or_default());
    watching.keep(&person, seen);
    Ok(answer(rows, Some(wait)))
}

/// Pauses or resumes a person's live figures.
pub async fn do_pause<S: Server>(s: &S, paused: bool) -> Result<Answer, Problem> {
    let person = s.person().ok_or_else(|| Problem::new(403, "WM4003", "No person", "pausing is a person's own"))?;
    let key = paused_key(&person);
    if paused {
        s.store(&key, json!(true)).await?;
    } else {
        s.forget(&key).await?;
    }
    Ok(Answer::refresh())
}

/// Forgets a person who has gone.
pub async fn do_forget<S: Server>(s: &S, person: &str) -> Result<(), Problem> {
    WATCHING.forget(person);
    s.forget(&paused_key(person)).await
}

/// The source `wittystats.now`.
pub async fn source(cx: Cx, _req: SourceRequest) -> Result<SourceAnswer, Problem> {
    do_source(&crate::host::CxServer(&cx), &WATCHING).await
}

/// The command `wittystats:live.pause`.
pub async fn pause(cx: Cx, _req: CommandRequest) -> Result<Answer, Problem> {
    do_pause(&crate::host::CxServer(&cx), true).await
}

/// The command `wittystats:live.resume`.
pub async fn resume(cx: Cx, _req: CommandRequest) -> Result<Answer, Problem> {
    do_pause(&crate::host::CxServer(&cx), false).await
}
