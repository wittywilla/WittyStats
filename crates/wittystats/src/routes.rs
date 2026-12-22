// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 WittyWilla and contributors

//! The module's own routes (api.json), which the page calls through the view bridge as the person
//! looking at it. The statistics ones pass the Host API's answers on as they are.

use crate::{
    host::{CxServer, Server},
    layouts,
};
use serde::Deserialize;
use serde_json::{Value, json};
use witty::{
    Cx, Problem,
    host::{GetStatsHistoryParams, GetStatsNowParams, StatsCatalog, StatsDrives, StatsHistory, StatsNow, StatsReport},
    web::{Json, Query, Router, get},
};

/// What `statsNow` is asked.
#[derive(Debug, Clone, Default, Deserialize)]
pub struct NowQuery {
    /// The sections wanted, separated by commas; every one the person may have when left out.
    #[serde(default)]
    pub sections: Option<String>,
}

/// What `statsHistory` is asked.
#[derive(Debug, Clone, Default, Deserialize)]
pub struct HistoryQuery {
    /// 15m, 1h, 6h, 24h, 7d, 30d or 90d.
    #[serde(default)]
    pub range: String,
    /// The series wanted, separated by commas; every one when left out.
    #[serde(default)]
    pub series: Option<String>,
}

/// GET /stats
pub async fn do_catalog<S: Server>(s: &S) -> Result<Json<StatsCatalog>, Problem> {
    s.catalog().await.map(Json)
}

/// GET /stats/now
pub async fn do_now<S: Server>(s: &S, q: NowQuery) -> Result<Json<StatsNow>, Problem> {
    s.now(GetStatsNowParams { sections: q.sections.filter(|s| !s.is_empty()) }).await.map(Json)
}

/// GET /stats/history
pub async fn do_history<S: Server>(s: &S, q: HistoryQuery) -> Result<Json<StatsHistory>, Problem> {
    if q.range.is_empty() {
        return Err(Problem::missing("range"));
    }
    s.history(GetStatsHistoryParams { range: q.range, series: q.series.filter(|s| !s.is_empty()) }).await.map(Json)
}

/// GET /stats/drives
pub async fn do_drives<S: Server>(s: &S) -> Result<Json<StatsDrives>, Problem> {
    s.drives().await.map(Json)
}

/// GET /stats/report
pub async fn do_report<S: Server>(s: &S) -> Result<Json<StatsReport>, Problem> {
    s.report().await.map(Json)
}

fn whose<S: Server>(s: &S) -> Result<String, Problem> {
    s.person().map(|p| layouts::key(&p)).ok_or_else(|| Problem::new(403, "WM4003", "No person", "layouts are a person's own"))
}

/// GET /layouts: this person's layouts as they were saved, or an empty object when none were.
pub async fn do_get_layouts<S: Server>(s: &S) -> Result<Json<Value>, Problem> {
    Ok(Json(s.stored(&whose(s)?).await?.unwrap_or_else(|| json!({}))))
}

/// PUT /layouts: keeps this person's layouts, if they are within the limits.
pub async fn do_put_layouts<S: Server>(s: &S, body: Value) -> Result<Json<Value>, Problem> {
    let key = whose(s)?;
    layouts::check(&body)?;
    s.store(&key, body).await?;
    Ok(Json(json!({ "saved": true })))
}

/// `user.deleted`: forgets that person's layouts.
pub async fn do_user_deleted<S: Server>(s: &S, data: &Value) -> Result<(), Problem> {
    match data["user"].as_str().filter(|u| !u.is_empty()) {
        Some(user) => {
            crate::live::do_forget(s, user).await?;
            s.forget(&layouts::key(user)).await
        }
        None => Ok(()),
    }
}

/// The server's `user.deleted` event.
pub async fn user_deleted(cx: Cx, e: witty::module::Event) -> Result<(), Problem> {
    do_user_deleted(&CxServer(&cx), &json!(e.data)).await
}

async fn catalog(cx: Cx) -> Result<Json<StatsCatalog>, Problem> {
    do_catalog(&CxServer(&cx)).await
}
async fn now(cx: Cx, Query(q): Query<NowQuery>) -> Result<Json<StatsNow>, Problem> {
    do_now(&CxServer(&cx), q).await
}
async fn history(cx: Cx, Query(q): Query<HistoryQuery>) -> Result<Json<StatsHistory>, Problem> {
    do_history(&CxServer(&cx), q).await
}
async fn drives(cx: Cx) -> Result<Json<StatsDrives>, Problem> {
    do_drives(&CxServer(&cx)).await
}
async fn report(cx: Cx) -> Result<Json<StatsReport>, Problem> {
    do_report(&CxServer(&cx)).await
}
async fn get_layouts(cx: Cx) -> Result<Json<Value>, Problem> {
    do_get_layouts(&CxServer(&cx)).await
}
async fn put_layouts(cx: Cx, Json(body): Json<Value>) -> Result<Json<Value>, Problem> {
    do_put_layouts(&CxServer(&cx), body).await
}

/// The routes of `api.json`.
pub fn router() -> Router {
    Router::new()
        .route("/stats", get(catalog))
        .route("/stats/now", get(now))
        .route("/stats/history", get(history))
        .route("/stats/drives", get(drives))
        .route("/stats/report", get(report))
        .route("/layouts", get(get_layouts).put(put_layouts))
}
