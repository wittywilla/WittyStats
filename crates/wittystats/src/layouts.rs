// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 WittyWilla and contributors

//! A person's named layouts, as the page saves them (STA-045 to STA-049). The page makes the
//! layouts and reads them back with care, dropping widgets it doesn't know; what is kept here is
//! held to the limits, so no one can fill the store: at most 8 layouts, names of at most 40
//! characters that differ without regard to case, and at most 10 KB written out.
//!
//! The stored form is small on purpose: `{v: 1, a: active, r: range, g: "c"|"t", l: [{i: id, n: name,
//! w: ["cpu:2:1", "memory:2:1:t"]}]}`. A widget is its id, width, height and, for a table, `:t`.

use serde_json::Value;
use witty::Problem;

/// The most layouts a person keeps.
pub const MAX_LAYOUTS: usize = 8;
/// The longest name of a layout, in characters.
pub const MAX_NAME: usize = 40;
/// The most the layouts take up when written out.
pub const MAX_STORED: usize = 10 * 1024;
/// The most widgets on one layout.
pub const MAX_WIDGETS: usize = 200;
/// The longest text of one widget.
pub const MAX_WIDGET: usize = 64;

/// Where a person's layouts are kept.
pub fn key(person: &str) -> String {
    format!("layouts/{person}")
}

fn bad(what: impl Into<String>) -> Problem {
    Problem::mismatch(what)
}

fn layout_id(s: &str) -> bool {
    s.strip_prefix('l').is_some_and(|d| (1..=4).contains(&d.len()) && d.bytes().all(|b| b.is_ascii_digit()))
}

fn range(s: &str) -> bool {
    let n = s.len();
    (2..=4).contains(&n) && s.ends_with(['m', 'h', 'd']) && s[..n - 1].bytes().all(|b| b.is_ascii_digit())
}

fn tidy(name: &str) -> String {
    name.chars().map(|c| if c.is_control() { ' ' } else { c }).collect::<String>().split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Checks what the page wants kept, and says what is wrong with it.
pub fn check(v: &Value) -> Result<(), Problem> {
    let o = v.as_object().ok_or_else(|| bad("the layouts are an object"))?;
    if o.get("v") != Some(&Value::from(1)) {
        return Err(bad("v is 1"));
    }
    let list = o.get("l").and_then(Value::as_array).ok_or_else(|| bad("l is a list of layouts"))?;
    if list.is_empty() || list.len() > MAX_LAYOUTS {
        return Err(bad(format!("there are 1 to {MAX_LAYOUTS} layouts")));
    }
    let mut ids = Vec::new();
    let mut names: Vec<String> = Vec::new();
    for (n, l) in list.iter().enumerate() {
        let id = l["i"].as_str().filter(|i| layout_id(i)).ok_or_else(|| bad(format!("layout {n}: i is l and 1 to 4 digits")))?;
        if ids.contains(&id) {
            return Err(bad(format!("layout {n}: the id {id} is there twice")));
        }
        ids.push(id);
        let name = l["n"].as_str().ok_or_else(|| bad(format!("layout {n}: n is its name")))?;
        if name.chars().count() > MAX_NAME || name.trim().is_empty() || tidy(name) != name {
            return Err(bad(format!("layout {n}: the name is 1 to {MAX_NAME} characters, with single spaces and nothing but text")));
        }
        let lower = name.to_lowercase();
        if names.contains(&lower) {
            return Err(bad(format!("layout {n}: the name {name:?} is taken (names are compared without regard to case)")));
        }
        names.push(lower);
        let widgets = l["w"].as_array().ok_or_else(|| bad(format!("layout {n}: w is a list of widgets")))?;
        if widgets.len() > MAX_WIDGETS {
            return Err(bad(format!("layout {n}: at most {MAX_WIDGETS} widgets")));
        }
        if !widgets.iter().all(|w| w.as_str().is_some_and(|w| w.len() <= MAX_WIDGET)) {
            return Err(bad(format!("layout {n}: a widget is a text of at most {MAX_WIDGET} characters")));
        }
    }
    if !o.get("a").and_then(Value::as_str).is_some_and(|a| ids.contains(&a)) {
        return Err(bad("a is the id of a layout"));
    }
    if !o.get("r").and_then(Value::as_str).is_some_and(range) {
        return Err(bad("r is a time range such as 1h"));
    }
    if !matches!(o.get("g").and_then(Value::as_str), Some("c" | "t")) {
        return Err(bad("g is c (charts) or t (tables)"));
    }
    if let Some(extra) = o.keys().find(|k| !["v", "a", "r", "g", "l"].contains(&k.as_str())) {
        return Err(bad(format!("{extra} isn't part of the layouts")));
    }
    if v.to_string().len() > MAX_STORED {
        return Err(bad(format!("the layouts are more than {} KB", MAX_STORED / 1024)));
    }
    Ok(())
}
