// SPDX-License-Identifier: AGPL-3.0-or-later
//
// WittyStats - A statistics page you arrange yourself.
// Copyright (C) 2026 WittyWilla and contributors
//
// This program is free software: you can redistribute it and/or modify
// it under the terms of the GNU Affero General Public License as published
// by the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.
//
// This program is distributed in the hope that it will be useful,
// but WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
// GNU Affero General Public License for more details.
//
// You should have received a copy of the GNU Affero General Public License
// along with this program. If not, see <https://www.gnu.org/licenses/>.

//! WittyStats, a module for WittyMediaServer (module API 7): the statistics page. The page is the
//! module's view `stats`, which holds no token and can only ask this program's routes. They do two
//! things. They pass the server's statistics on, as the person asking (the Host API's
//! `getStats*` calls, capability `stats.read`): the server measures the numbers and decides who
//! sees what. And they keep each person's named layouts (up to 8) in the module's store.

mod host;
mod layouts;
mod live;
mod routes;
#[cfg(test)]
mod tests;

// One thread is enough for work that is mostly waiting, and it keeps the module small.
#[tokio::main(flavor = "current_thread")]
async fn main() -> std::process::ExitCode {
    witty::Module::new()
        .event(witty::events::USER_DELETED, routes::user_deleted)
        .routes(routes::router())
        .source(live::NOW, live::source)
        .command("live.pause", live::pause)
        .command("live.resume", live::resume)
        .run()
        .await
}
