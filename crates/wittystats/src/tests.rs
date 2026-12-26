// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 WittyWilla and contributors

//! The module's routes and layouts, with a stand-in for the server that records what it is asked and
//! answers as the Host API does. The page's own tests are in `tests/` (`npm test`); the numbers
//! themselves are the server's, and the SDK's `witty-host` tests how they are limited to a person.

use crate::{
    host::Server,
    layouts::{self, MAX_LAYOUTS, MAX_NAME, MAX_STORED},
    routes::{self, HistoryQuery, NowQuery},
};
use serde_json::{Value, json};
use std::{collections::BTreeMap, sync::Mutex};
use witty::{
    Problem,
    host::{
        GetStatsHistoryParams, GetStatsNowParams, StatsAccess, StatsCatalog, StatsDriveHealth, StatsDrives, StatsHistory, StatsNow,
        StatsReport,
    },
};

/// The server, as one person.
#[derive(Default)]
struct Fake {
    person: Option<String>,
    /// Who may not see anything.
    refuse: bool,
    store: Mutex<BTreeMap<String, Value>>,
    asked: Mutex<Vec<String>>,
}

impl Fake {
    fn as_person(id: &str) -> Self {
        Self { person: Some(id.into()), ..Default::default() }
    }

    fn said(&self, what: impl Into<String>) {
        self.asked.lock().unwrap().push(what.into());
    }

    fn allowed(&self) -> Result<(), Problem> {
        if self.refuse { Err(Problem::new(403, "WM4007", "Statistics aren't for this call", "no")) } else { Ok(()) }
    }
}

impl Server for Fake {
    async fn catalog(&self) -> Result<StatsCatalog, Problem> {
        self.said("catalog");
        self.allowed()?;
        Ok(StatsCatalog {
            access: StatsAccess { visible: true, full: true },
            ranges: ["15m", "1h"].map(Into::into).into(),
            every_sec: 2,
            ..Default::default()
        })
    }

    async fn now(&self, q: GetStatsNowParams) -> Result<StatsNow, Problem> {
        self.said(format!("now {:?}", q.sections));
        self.allowed()?;
        Ok(StatsNow { time: 7, ..Default::default() })
    }

    async fn history(&self, q: GetStatsHistoryParams) -> Result<StatsHistory, Problem> {
        self.said(format!("history {} {:?}", q.range, q.series));
        self.allowed()?;
        Ok(StatsHistory { step_sec: 60, ..Default::default() })
    }

    async fn drives(&self) -> Result<StatsDrives, Problem> {
        self.said("drives");
        self.allowed()?;
        Ok(StatsDrives { drives: vec![StatsDriveHealth { mount: "/".into(), checked: true, ..Default::default() }] })
    }

    async fn report(&self) -> Result<StatsReport, Problem> {
        self.said("report");
        self.allowed()?;
        Ok(StatsReport { generated_at: 9, ..Default::default() })
    }

    async fn stored(&self, key: &str) -> Result<Option<Value>, Problem> {
        Ok(self.store.lock().unwrap().get(key).cloned())
    }

    async fn store(&self, key: &str, value: Value) -> Result<(), Problem> {
        self.store.lock().unwrap().insert(key.into(), value);
        Ok(())
    }

    async fn forget(&self, key: &str) -> Result<(), Problem> {
        self.store.lock().unwrap().remove(key);
        Ok(())
    }

    fn person(&self) -> Option<String> {
        self.person.clone()
    }
}

fn layout(i: &str, n: &str, w: &[&str]) -> Value {
    json!({"i": i, "n": n, "w": w})
}

fn saved(layouts: Vec<Value>) -> Value {
    let a = layouts[0]["i"].clone();
    json!({"v": 1, "a": a, "r": "1h", "g": "c", "l": layouts})
}

fn stock() -> Value {
    saved(vec![layout("l1", "My dashboard", &["cpu:2:1", "memory:2:1:t", "streams:2:1"])])
}

#[tokio::test]
async fn the_statistics_routes_pass_the_servers_answers_on() {
    let s = Fake::as_person("1");
    assert!(routes::do_catalog(&s).await.unwrap().0.access.full);
    let now = routes::do_now(&s, NowQuery { sections: Some("cpu,memory".into()) }).await.unwrap().0;
    assert_eq!(now.time, 7);
    // Nothing named is every section, so an empty text is nothing, not a section called "".
    let _ = routes::do_now(&s, NowQuery { sections: Some(String::new()) }).await.unwrap();
    let _ = routes::do_now(&s, NowQuery::default()).await.unwrap();
    assert_eq!(routes::do_history(&s, HistoryQuery { range: "1h".into(), series: Some("cpu,swap".into()) }).await.unwrap().0.step_sec, 60);
    let _ = routes::do_history(&s, HistoryQuery { range: "15m".into(), series: Some(String::new()) }).await.unwrap();
    assert_eq!(routes::do_drives(&s).await.unwrap().0.drives[0].mount, "/");
    assert_eq!(routes::do_report(&s).await.unwrap().0.generated_at, 9);
    assert_eq!(
        *s.asked.lock().unwrap(),
        [
            "catalog",
            "now Some(\"cpu,memory\")",
            "now None",
            "now None",
            "history 1h Some(\"cpu,swap\")",
            "history 15m None",
            "drives",
            "report"
        ]
    );
}

#[tokio::test]
async fn a_history_needs_its_range() {
    let s = Fake::as_person("1");
    let e = routes::do_history(&s, HistoryQuery::default()).await.unwrap_err();
    assert_eq!((e.status, e.code.as_str()), (400, "WM3002"));
    assert!(s.asked.lock().unwrap().is_empty(), "the server isn't asked");
}

#[tokio::test]
async fn what_the_server_refuses_is_refused_the_same_way() {
    let s = Fake { refuse: true, ..Fake::as_person("2") };
    let want = |p: Problem| (p.status, p.code);
    assert_eq!(want(routes::do_catalog(&s).await.unwrap_err()), (403, "WM4007".into()));
    assert_eq!(want(routes::do_now(&s, NowQuery::default()).await.unwrap_err()), (403, "WM4007".into()));
    assert_eq!(want(routes::do_drives(&s).await.unwrap_err()), (403, "WM4007".into()));
    assert_eq!(want(routes::do_report(&s).await.unwrap_err()), (403, "WM4007".into()));
}

#[tokio::test]
async fn what_is_saved_comes_back_the_same_and_is_each_persons_own() {
    let (a, b) = (Fake::as_person("1"), Fake::as_person("2"));
    assert_eq!(
        routes::do_get_layouts(&a).await.unwrap().0,
        json!({}),
        "nothing saved yet is an empty object, which the page reads as stock"
    );
    let _ = routes::do_put_layouts(&a, stock()).await.unwrap();
    assert_eq!(routes::do_get_layouts(&a).await.unwrap().0, stock());
    assert_eq!(a.store.lock().unwrap().keys().collect::<Vec<_>>(), ["layouts/1"]);
    assert_eq!(routes::do_get_layouts(&b).await.unwrap().0, json!({}), "another person has their own");
    let two = saved(vec![layout("l1", "My dashboard", &[]), layout("l2", "Machine", &["cpu:4:3:t"])]);
    let _ = routes::do_put_layouts(&a, two.clone()).await.unwrap();
    assert_eq!(routes::do_get_layouts(&a).await.unwrap().0, two, "saving again replaces");
}

#[tokio::test]
async fn an_account_that_goes_takes_its_layouts() {
    let s = Fake::as_person("1");
    let _ = routes::do_put_layouts(&s, stock()).await.unwrap();
    for other in [json!({}), json!({"user": ""}), json!({"user": 1}), json!({"user": "10"})] {
        routes::do_user_deleted(&s, &other).await.unwrap();
    }
    assert_eq!(routes::do_get_layouts(&s).await.unwrap().0, stock(), "someone else went");
    for _ in 0..2 {
        routes::do_user_deleted(&s, &json!({"user": "1"})).await.unwrap();
    }
    assert!(s.store.lock().unwrap().is_empty());
    assert_eq!(file("witty.json")["events"]["subscribe"], json!([{"type": "user.deleted", "wake": true}]));
}

#[tokio::test]
async fn layouts_are_for_a_person() {
    let nobody = Fake::default();
    assert_eq!(routes::do_get_layouts(&nobody).await.unwrap_err().code, "WM4003");
    assert_eq!(routes::do_put_layouts(&nobody, stock()).await.unwrap_err().code, "WM4003");
}

#[test]
fn the_stock_layout_and_a_full_set_of_the_longest_fit() {
    assert!(layouts::check(&stock()).is_ok());
    let all = [
        "cpu",
        "cores",
        "temperature",
        "memory",
        "swap",
        "gpu",
        "disks",
        "diskio",
        "network",
        "process",
        "uptime",
        "modules",
        "tasks",
        "database",
        "caches",
        "logs",
        "streams",
        "transcodes",
        "games",
        "libraries",
        "codecs",
        "resolutions",
        "duplicates",
        "savings",
        "scans",
        "watched",
        "bandwidth",
        "peak",
        "activity",
    ];
    let widgets: Vec<String> = all.iter().map(|w| format!("{w}:4:3:t")).collect();
    let w: Vec<&str> = widgets.iter().map(String::as_str).collect();
    let layouts: Vec<Value> =
        (1..=MAX_LAYOUTS).map(|n| layout(&format!("l{n}"), &format!("{n}{}", "x".repeat(MAX_NAME - 1)), &w)).collect();
    let all = saved(layouts);
    assert!(all.to_string().len() <= MAX_STORED, "{} bytes", all.to_string().len());
    assert!(layouts::check(&all).is_ok());
}

#[test]
fn layouts_are_held_to_their_limits() {
    let one = |v: Value| layouts::check(&v);
    let with = |f: &dyn Fn(&mut Value)| {
        let mut v = stock();
        f(&mut v);
        v
    };
    assert!(one(with(&|v| v["v"] = json!(2))).is_err(), "a version this module doesn't know");
    assert!(one(json!([1])).is_err() && one(json!("x")).is_err() && one(json!({})).is_err());
    assert!(one(with(&|v| v["l"] = json!([]))).is_err(), "one always stays");
    let nine: Vec<Value> = (1..=MAX_LAYOUTS + 1).map(|n| layout(&format!("l{n}"), &format!("Layout {n}"), &[])).collect();
    assert!(one(saved(nine)).is_err(), "no more than 8 layouts");
    let eight: Vec<Value> = (1..=MAX_LAYOUTS).map(|n| layout(&format!("l{n}"), &format!("Layout {n}"), &[])).collect();
    assert!(one(saved(eight)).is_ok());
    assert!(one(saved(vec![layout("l1", &"n".repeat(MAX_NAME + 1), &[])])).is_err(), "a name of 41 characters");
    assert!(one(saved(vec![layout("l1", &"é".repeat(MAX_NAME), &[])])).is_ok(), "40 characters, not 40 bytes");
    assert!(one(saved(vec![layout("l1", "", &[])])).is_err() && one(saved(vec![layout("l1", "  ", &[])])).is_err());
    assert!(one(saved(vec![layout("l1", " padded", &[])])).is_err() && one(saved(vec![layout("l1", "tab\there", &[])])).is_err());
    assert!(one(saved(vec![layout("l1", "Mine", &[]), layout("l2", "mine", &[])])).is_err(), "names are compared without regard to case");
    assert!(one(saved(vec![layout("l1", "A", &[]), layout("l1", "B", &[])])).is_err(), "an id twice");
    for id in ["", "1", "L1", "l", "l12345", "l-1", "lx"] {
        assert!(one(saved(vec![layout(id, "A", &[])])).is_err(), "{id:?}");
    }
    assert!(one(with(&|v| v["a"] = json!("l9"))).is_err(), "the one on screen is one of them");
    for r in ["", "h", "1x", "1hour", "12345m"] {
        assert!(one(with(&|v| v["r"] = json!(r))).is_err(), "{r:?}");
    }
    for r in ["15m", "1h", "24h", "7d", "90d"] {
        assert!(one(with(&|v| v["r"] = json!(r))).is_ok(), "{r:?}");
    }
    assert!(one(with(&|v| v["g"] = json!("x"))).is_err());
    assert!(one(with(&|v| v["extra"] = json!(1))).is_err(), "nothing else is kept");
    let many: Vec<String> = (0..201).map(|n| format!("w{n}:1:1")).collect();
    let many: Vec<&str> = many.iter().map(String::as_str).collect();
    assert!(one(saved(vec![layout("l1", "A", &many[..200])])).is_ok());
    assert!(one(saved(vec![layout("l1", "A", &many)])).is_err(), "more than 200 widgets");
    assert!(one(saved(vec![layout("l1", "A", &[&"w".repeat(65)])])).is_err(), "a widget of 65 characters");
    assert!(one(with(&|v| v["l"][0]["w"] = json!([1]))).is_err(), "a widget is text");
    // Too much written out, with every part within its own limit.
    let wide: Vec<&str> = vec!["abcdefghijklmnopqrstuvwxyz0123456789abcdefghijklmnopqrstuvwxyz01"; 200];
    let fat: Vec<Value> = (1..=MAX_LAYOUTS).map(|n| layout(&format!("l{n}"), &format!("Layout {n}"), &wide)).collect();
    assert!(one(saved(fat)).is_err(), "more than 10 KB");
}

#[tokio::test]
async fn what_does_not_fit_is_not_kept() {
    let s = Fake::as_person("1");
    let _ = routes::do_put_layouts(&s, stock()).await.unwrap();
    let e = routes::do_put_layouts(&s, json!({"v": 1})).await.unwrap_err();
    assert_eq!((e.status, e.code.as_str()), (400, "WM3002"));
    assert_eq!(routes::do_get_layouts(&s).await.unwrap().0, stock(), "what was kept stays");
}

/// The files that say what the module is, read from the module's folder.
fn file(name: &str) -> Value {
    let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
    serde_json::from_str(&std::fs::read_to_string(dir.join(name)).unwrap()).unwrap()
}

#[test]
fn manifest_matches_the_program() {
    let m = file("witty.json");
    assert_eq!((m["id"].as_str(), m["api"].as_str()), (Some("wittystats"), Some("7")));
    let caps: Vec<&str> = m["permissions"].as_array().unwrap().iter().map(|p| p["capability"].as_str().unwrap()).collect();
    assert_eq!(caps, ["stats.read", "store"], "what the program calls, and nothing more");
    assert!(m["permissions"].as_array().unwrap().iter().all(|p| !p["why"].as_str().unwrap().is_empty()));
    assert_eq!(m["build"]["main"]["main"], "wittystats");
    assert_eq!(m["views"]["stats"]["root"], "web/dist/stats");
    assert_eq!(m["version"], env!("CARGO_PKG_VERSION"), "the program and the manifest say the same version");
    // Every route of api.json is one the program serves, for a signed-in person, and for an administrator where it is the machine's.
    let api = file("api.json");
    let mut seen = Vec::new();
    for (path, item) in api["paths"].as_object().unwrap() {
        for (method, op) in item.as_object().unwrap() {
            let machine = ["statsHistory", "statsDrives"].contains(&op["operationId"].as_str().unwrap());
            assert_eq!(op["x-witty-auth"], if machine { "admin" } else { "user" }, "{method} {path}: the machine is for administrators");
            seen.push(format!("{method} {path} {}", op["operationId"].as_str().unwrap()));
        }
    }
    seen.sort();
    assert_eq!(
        seen,
        [
            "get /layouts getLayouts",
            "get /stats statsCatalog",
            "get /stats/drives statsDrives",
            "get /stats/history statsHistory",
            "get /stats/now statsNow",
            "get /stats/report statsReport",
            "put /layouts putLayouts",
        ]
    );
}

#[test]
fn the_settings_are_each_persons_own_and_the_servers_stay_the_servers() {
    let s = file("settings.json");
    let props = s["properties"].as_object().unwrap();
    assert_eq!(props.keys().collect::<Vec<_>>(), ["openOn", "view", "live"]);
    for (k, p) in props {
        assert_eq!(p["x-witty-scope"], "person", "{k}");
        assert!(p.get("default").is_some(), "{k} has a default");
    }
    assert_eq!(
        (props["openOn"]["default"].as_str(), props["view"]["default"].as_str(), props["live"]["default"].as_bool()),
        (Some("last"), Some("last"), Some(true))
    );
    let ranges: Vec<&str> = props["openOn"]["oneOf"].as_array().unwrap().iter().map(|o| o["const"].as_str().unwrap()).collect();
    assert_eq!(ranges, ["last", "15m", "1h", "6h", "24h", "7d", "30d", "90d"]);
    // Who may see statistics (statsViewers) is the server's own setting: the module has no copy of it.
    assert!(props.get("statsViewers").is_none());
}

#[test]
fn the_page_has_a_view_and_something_for_apps_that_have_none() {
    let screens = file("screens.json");
    let page = &screens["pages"][0];
    assert_eq!((page["id"].as_str(), page["kind"].as_str()), (Some("wittystats"), Some("custom")));
    assert_eq!(page["sections"][0]["props"]["ownHeading"], true, "the view draws the one heading");
    let view = page["sections"].as_array().unwrap().last().unwrap();
    assert_eq!((view["component"].as_str(), view["props"]["view"].as_str()), (Some("NativeView"), Some("wittystats.stats")));
    assert!(!view["children"].as_array().unwrap().is_empty(), "a module view needs sections for apps without web views");
    let m = file("witty.json");
    assert!(m["views"].get("stats").is_some(), "the view the page places is one the manifest declares");
    assert!(screens.get("navigation").is_none(), "the page is in Settings, not in the main menu");
    let entry = &m["extends"]["menus"][0];
    assert_eq!((entry["menu"].as_str(), entry["run"]["page"].as_str()), (Some("account"), Some("wittystats")));
}

#[tokio::test]
async fn live_figures_say_when_to_ask_again_pause_and_are_nothing_for_those_refused() {
    use crate::live;
    let watching = live::Watching::default();
    let s = Fake::as_person("7");
    let live = live::do_source(&s, &watching).await.unwrap();
    assert_eq!(live.refresh_sec, Some(2));
    assert_eq!(live.items[0]["action"]["op"], "wittystats:live.pause");
    live::do_pause(&s, true).await.unwrap();
    let paused = live::do_source(&s, &watching).await.unwrap();
    assert_eq!(paused.refresh_sec, None, "nothing is asked while paused");
    assert_eq!(paused.items[0]["action"]["op"], "wittystats:live.resume");
    live::do_pause(&s, false).await.unwrap();
    assert_eq!(live::do_source(&s, &watching).await.unwrap().refresh_sec, Some(2));
    let no = Fake { refuse: true, ..Fake::as_person("8") };
    let none = live::do_source(&no, &watching).await.unwrap();
    assert!(none.items.is_empty() && none.refresh_sec.is_none());
    assert_eq!([0, 1, 2, 3, 4, 5, 9].map(live::retry_wait), [1, 2, 4, 8, 16, 30, 30]);
}
