// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 WittyWilla and contributors

//! What the module asks of the server: always as the person asking.

use serde_json::Value;
use std::future::Future;
use witty::{
    Cx, Problem,
    host::{
        GetStatsHistoryParams, GetStatsNowParams, PutStoreParams, StatsCatalog, StatsDrives, StatsHistory, StatsNow, StatsReport, StorePut,
    },
};

/// The server, as the person who is asking.
pub trait Server: Send + Sync {
    /// What this person may see, and what there is.
    fn catalog(&self) -> impl Future<Output = Result<StatsCatalog, Problem>> + Send;
    /// One reading.
    fn now(&self, q: GetStatsNowParams) -> impl Future<Output = Result<StatsNow, Problem>> + Send;
    /// Past readings.
    fn history(&self, q: GetStatsHistoryParams) -> impl Future<Output = Result<StatsHistory, Problem>> + Send;
    /// What each disk says about its health.
    fn drives(&self) -> impl Future<Output = Result<StatsDrives, Problem>> + Send;
    /// The report.
    fn report(&self) -> impl Future<Output = Result<StatsReport, Problem>> + Send;
    /// What the module keeps under a key, if anything.
    fn stored(&self, key: &str) -> impl Future<Output = Result<Option<Value>, Problem>> + Send;
    /// Keeps something under a key.
    fn store(&self, key: &str, value: Value) -> impl Future<Output = Result<(), Problem>> + Send;
    /// Forgets what is kept under a key; nothing there is as good.
    fn forget(&self, key: &str) -> impl Future<Output = Result<(), Problem>> + Send;
    /// Who is asking.
    fn person(&self) -> Option<String>;
}

/// The server, from inside a route.
pub struct CxServer<'a>(pub &'a Cx);

impl Server for CxServer<'_> {
    async fn catalog(&self) -> Result<StatsCatalog, Problem> {
        self.0.host().get_stats_catalog().await
    }

    async fn now(&self, q: GetStatsNowParams) -> Result<StatsNow, Problem> {
        self.0.host().get_stats_now(&q).await
    }

    async fn history(&self, q: GetStatsHistoryParams) -> Result<StatsHistory, Problem> {
        self.0.host().get_stats_history(&q).await
    }

    async fn drives(&self) -> Result<StatsDrives, Problem> {
        self.0.host().get_stats_drives().await
    }

    async fn report(&self) -> Result<StatsReport, Problem> {
        self.0.host().get_stats_report().await
    }

    async fn stored(&self, key: &str) -> Result<Option<Value>, Problem> {
        match self.0.host().get_store(key).await {
            Ok(v) => Ok(Some(v.value)),
            Err(p) if p.status == 404 => Ok(None),
            Err(p) => Err(p),
        }
    }

    async fn store(&self, key: &str, value: Value) -> Result<(), Problem> {
        self.0.host().put_store(key, &PutStoreParams::default(), &StorePut { value }).await.map(drop)
    }

    async fn forget(&self, key: &str) -> Result<(), Problem> {
        match self.0.host().delete_store(key).await {
            Err(p) if p.status != 404 => Err(p),
            _ => Ok(()),
        }
    }

    fn person(&self) -> Option<String> {
        self.0.person().map(|p| p.id.clone())
    }
}
