# WittyStats on module API 7

What changed in the port, which old test became which new test, what each row of the parity list
(STA-001 to STA-059, SET-147, RT4-072 to RT4-077) is now, and what is not proven.

## What it is now

- **A view, `views.stats`**: the old TypeScript page (`src/*.ts`, `*.tsx`), built by `scripts/build.mjs`
  into `web/dist/stats` (one module script, one stylesheet, no inline script or style). It runs in the
  host's sandboxed frame and its only network is the bridge: `witty.call` for the module's own routes
  and `witty.save` for files. `src/host.ts` is the one place that touches the bridge (`src/witty.js` is the
  SDK's `sdk/ts/bridge.js`).
- **A small Rust process** (`crates/wittystats`): its routes pass the five Host API calls
  (`getStatsCatalog`, `getStatsNow`, `getStatsHistory`, `getStatsDrives`, `getStatsReport`, capability
  `stats.read`) on **for the person asking**, and keep each person's named layouts under `layouts/{person}`
  in the module's `store`.
- **`screens.json`**: a page with a NativeView `wittystats.stats`, with the server-status and statistics
  widgets as the fallback children for apps that draw no web view, and a navigation entry.
- **`settings.json`**: the old profile settings as person-scoped properties.

## Old tests, new tests

| Old test file | Now |
|---|---|
| `tests/data.test.mjs` (every widget, every state) | unchanged, `tests/data.test.mjs` |
| `data.test.mjs`: the three frame-reader tests (frames whole, split character, Windows line ends) | **gone with the stream**: there are no server-sent events now. Replaced by `tests/store.test.mjs` |
| `data.test.mjs`: the wait before trying again grows | `tests/store.test.mjs`: the wait before trying again grows, to a limit |
| `tests/exports.test.mjs`, `tests/format.test.mjs`, `tests/layout.test.mjs` | unchanged |
| `tests/settings.test.mjs` | `src/settings.ts` reads what `witty.settings.get` gives; there is no settings route (the server answers `settings/` itself) |
| the layout store tests in `layout.test.mjs` (limits, stock, damaged store) | also proven on the Rust side that now keeps them: `crates/wittystats/src/tests.rs` |

New:

- `tests/store.test.mjs` (9): polling every 2 s and no more often; nothing asked while hidden, paused or
  with no live widget; a reading that arrives after the page moved on is dropped; backoff on failure;
  403 asks for the catalogue again and stops when the answer is "nothing"; report, history and drives are
  asked for only when wanted and no more than once a minute (drives every ten); a person without the
  machine never asks for history or drives.
- `scripts/test-web.mjs` (6): the manifest's view is the one built; the page holds nothing a view may not
  load; the permissions have reasons; every route the page calls is one `api.json` documents, with the
  right auth; the page makes no request of its own; saves use the bridge with names and types it accepts;
  settings match `settings.json`; and, with `WITTY` set to a build with the `screens` command,
  `screens.json` passes `screens check --strict`.
- `cargo test` (11): the routes pass the answers on and refuse the way the server does; layouts are each
  person's own, held to their limits (8, 40 characters, 200 widgets, 10 KB, no extra keys); what does not
  fit is not kept; the manifest matches the program; the settings are the person's own and
  `statsViewers` is not among them; the page has a view and something for apps with none.
- `scripts/browser.mjs`: headless Chrome with a made-up host (see the gaps).

## The parity rows

"Full" means it works as before and a test covers it. Looks may have changed.

| Rows | State | Proven by | Not proven |
|---|---|---|---|
| STA-001 | Full | `browser.mjs` (page draws, widgets show numbers); `screens.json` check | Not seen on a real server |
| STA-002 to STA-031 (the 29 widgets) | Full | `data.test.mjs` (every widget in words and in a table); `browser.mjs` (the standard layout draws) | With real numbers from a real server's host; most of the history and report widgets with real rows |
| STA-032 | Full | `layout.test.mjs` (no frame for what a person can't see); `browser.mjs` (a person without the machine); `store.test.mjs` | The server's own enforcement is the host's, in the real server |
| STA-033, STA-034, STA-053 to STA-057 | Full | `data.test.mjs`, `format.test.mjs` | |
| STA-035 | Full | `views` range tests; `browser.mjs` (time chips) | |
| STA-036, STA-037, STA-038 | Full, as settings with `x-witty-scope: person` | `settings.test.mjs`; `the_settings_are_each_persons_own...` | How a real app draws the person's settings page |
| STA-039, STA-040 | Full | `data.test.mjs`; `browser.mjs` | A screen reader; Safari |
| STA-041 | Full | `browser.mjs` (details open, table has rows) | |
| STA-042, STA-043 | Full | `exports.test.mjs`; `browser.mjs` (the file's name, type, byte order mark, line ends) | |
| STA-044 | Partly: everything but a real app's save dialog, which has not been seen. the file is made in the page (`makeExport`: CSV with a byte order mark and line ends, or JSON) and handed to the app through `witty.save`, because a frame can't download. The SDK's `download` action (a file the server makes) is not in the pinned catalogue | `data.test.mjs` (`every widget’s CSV and JSON is a file the app will accept, made in the page`: all 29 widgets, name and type against the bridge's rules; `the file goes to the app as it was made, and what the app says comes back`); `host.test.mjs` (`a saved file and the settings go to the bridge in the shape it takes`); `exports.test.mjs`; `test-web.mjs`; `browser.mjs` | A real app's save dialog |
| STA-045 to STA-048 | Full | `layout.test.mjs`; `browser.mjs` (remove saved and back after a reload) | Dragging by finger |
| STA-049 | Full, but kept in the module's `store` per person, by the Rust process, not by the page | `crates/wittystats/src/tests.rs`; `browser.mjs` | Layouts saved by the old module are not carried over (alpha) |
| STA-050 | Partly: **no stream**. The page asks `getStatsNow` every 2 s while shown, live numbers are on and it isn't paused. Checked on 2026-12-18: no SDK branch (`sdk/witty-0.10` at 32e077c, and the others) has `Node.live` in `schemas/sdui/9`, so there is nothing to use instead of the page's own timer; when it lands, a live section replaces `store.ts`'s poll for the apps that draw natively | `store.test.mjs` (every two seconds for the layout's sections and no oftener; nothing while hidden or paused, and it picks up again; an old reading is dropped; growing retries; a "no" stops it); `browser.mjs` (readings keep coming; pause stops them; resume starts them) | SDK gap: `Node.live` (`everySec`, `topic`) |
| STA-051 | Full for the requests: catalogue, drives every 10 minutes, report, history | `store.test.mjs` | The old paths are gone |
| STA-052 | Full (off, connecting, live, retrying, hidden, paused) | `store.test.mjs`; `browser.mjs` (live, paused) | |
| STA-058 | Full: id, name, version, categories, `api` 7, `minServer` `>=0.10.0-alpha`, permissions with reasons | `witty check --strict`; `manifest_matches_the_program` | The Help link was removed: no Help page to link to yet |
| STA-059 | Full: one web view for every system, and `screens.json` for the apps that draw natively | `witty check --strict`; screens check | A real TV, phone or desktop app drawing the NativeView |
| SET-147 `statsViewers` | **Stays the server's.** The module has no copy, and `stats.read` gives each call only what the setting lets that person see | `statistics_are_for_the_person_asking` (SDK, `witty-host`); a test that it is not among the module's settings | |
| RT4-072 to RT4-077 | **The server's routes**, now reached as Host API calls. The first five are mirrored by `getStatsCatalog`, `getStatsNow`, `getStatsHistory`, `getStatsDrives`, `getStatsReport` | `witty-host` tests (SDK) and the module's route tests | RT4-077 (the stream) has no call: polling replaces it. Nothing here proves the real server's numbers |

## Gaps and decisions

- **No stream.** The Host API has no stream: the page polls. The server's sampler can idle between
  pages.
- **Settings choices** are carried by `oneOf` with `const` and `title`, so each choice has a name.
- **History and drives are the machine's**, so their routes are `x-witty-auth: admin`; a person without
  the machine never asks for them.
- **The Studio and `witty-host` stand-ins** show made-up numbers. `witty-host` defaults `statsViewers`
  to everyone.
- **`browser.mjs` uses a made-up host**, not a real one: it proves the page, not the host. Chrome gets a
  throwaway profile and `--mute-audio`.
- **Layouts of the old module are not imported.**
- **`screens.json` is checked with the screens branch of the SDK** (`WittyModule-screens`,
  `sdk/sdui-0.10`). The SDK this module builds with has no `screens` command yet; run
  `WITTY=<path> npm run screens`, or `npm test` with `WITTY` set.
- **The SDK dependency** is the git branch `sdk/witty-0.10`. Until the commit that adds `stats.read` is
  pushed there, a gitignored `.cargo/config.toml` patches `witty` to a local checkout. Regenerate
  `Cargo.lock` after the push.
