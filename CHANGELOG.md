# Changelog

What changed in WittyStats, newest first.

## Unreleased

- **Statistics is in Settings**, and no longer in the main menu. Its heading stands in line with the other pages there, and someone who may not see the figures is told who can allow it.
- **The page follows the look.** Its ground is the app's own, and its colors, corners and font are the look's.
- **On a television** everything is drawn larger and the remote's arrows move between the controls.
- The page has one heading, with no line of text above the view.
- **Escape and Back leave the page** when nothing on it uses them.
- **Live figures on apps with no web view** (televisions, phones): read again every two seconds while showing, with Pause and Resume, and longer waits when the server is having a bad time.

## 0.5.0

Ported to module API 7, in Rust, for servers 0.10.0-alpha and newer. The statistics page is a view of its own that asks the module's routes through the view bridge, as the person looking. The server still measures the numbers and decides who sees what (the new stats.read capability). Live numbers are asked for every two seconds while the page is showing and live numbers are on, and not at all while it is hidden or paused. Each person's layouts (up to 8) are kept in the module's store, and your time range, view and live numbers are settings of your own. Your settings are read through the view bridge (`witty.settings`), so the module has no settings route of its own. Files you save (CSV, JSON) go through the app's save dialog, in the shape the current view bridge takes. Layouts saved by the 0.9 version are not carried over.

## 0.4.0

### What's new

- **Made for WittyMediaServer 0.9.** Module API 6, built with WittyModule 0.6.0, for servers 0.9.0-alpha to 0.9.x. Servers 0.8.x keep the 0.3.x line.

## 0.3.1

### What's new

- On a new server, Statistics says it is collecting its first readings and that this takes up to a minute, instead of only "Waiting".

### Developer notes

- The README's picture is retaken from WittyMediaServer 0.8.0-alpha, on a test server with open media only.
- `NOT_YET` in `src/views.ts` is the new wording (WittyMediaServer #553).

## 0.3.0

- **Module API 5 (0.3.0):** carries `integration.json` (web host API 5, SDUI catalogue revision 8) and its bundle exports `register(host)`, claiming nothing: Statistics is its SDUI page on every app, TV included, and the dashboard its view on the web and desktop apps. The numbers and who may see them stay the server's.
- Built with WittyModule 0.5.2 and its web builder; the module's own copy of `build-bundle.mjs` is gone, and the SDUI kit in `sdui/kit/` is WittyModule 0.5.2's (catalogue revision 8).

- **Statistics is WittyStats' own server-driven page and menu entry** (`sdui.json`), drawn in every look. On the web and desktop apps it is the dashboard (`wittystats.dashboard`); on televisions and phones the server's figures, time in each library and the most watched titles and shows. The old module page (`/m/wittystats/stats`, `pages` in module.json) is gone.
- **Settings**, each profile's own, under Settings, Modules: the time range and Charts or Tables it opens on, and whether it opens with live numbers or paused.
- **Module API 4**, for WittyMediaServer 0.8.0-alpha and later: the module carries its own server-driven UI in `sdui.json`, which `wittymodule pack` puts in every archive.
- Carries `sdui.json` with its theme scope. Its Statistics page stays a page of its web bundle, on the web and desktop apps.
- **WittyStats 0.2.0:** Fits WittyMediaServer 0.8.x.

- A **Help** link at the top of the page opens the Server statistics guide, and the page says where the owner chooses who may look.
- The workflows use WittyModule 0.3.0, as the other modules do.

## 0.1.1

- The disk space widget says what each drive reports about its own health, where the system will say.

## 0.1.0

The first version: the statistics screen for WittyMediaServer 0.6.0-alpha.

- **29 widgets:** the processor overall and per core, temperature, memory, swap, graphics and encoder sessions, disk space,
  disk speed, network per connection, the server program itself, uptime, modules and updates, background work, who is playing what
  and how, converting, game sessions, libraries, video formats, picture sizes, duplicates and possible savings (marked as
  estimates), scan times, the database, caches, warnings and errors, most watched, data by person, the busiest moment, and playing
  over time.
- **Arrange it yourself:** add, remove, move and resize widgets, with buttons from a keyboard or remote, and by dragging with a
  mouse or finger. Up to eight saved layouts per person, three presets (Simple, Standard, Advanced), undo, and reset to stock.
- **Charts and tables:** every widget has a real table as well, one at a time or all at once. Charts have a summary in words.
- **Details:** each widget opens to more series, every row, and CSV and JSON exports made in the browser.
- **Every device:** phones, tablets, desktops and TV remotes, in any theme.
- **Costs little:** live numbers come on one stream, only while the page is showing and only for widgets on the layout. Nothing is
  polled. Widgets that are scrolled away aren't redrawn or fetched for.
