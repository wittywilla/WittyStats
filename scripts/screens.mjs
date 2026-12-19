// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 WittyWilla and contributors
// Checks screens.json with the WittyScreens tools: the schema, the catalogue, and that the page's
// module view is one witty.json declares. It needs a `witty` that has the `screens` command, which
// the SDK branch sdk/sdui-0.10 (WittyModule-screens) has and the SDK branch this module builds
// with doesn't yet:
//
//   WITTY=/path/to/witty npm run screens
//
// or `cargo run -p witty-cli -- -C <this folder> screens check --strict` from WittyModule-screens.
// Without such a `witty` it says so and fails; `npm test` runs it only when WITTY is set.
import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(fileURLToPath(new URL('..', import.meta.url)))
const witty = process.env.WITTY || 'witty'
const r = spawnSync(witty, ['-C', root, 'screens', 'check', '--strict'], { encoding: 'utf8' })
process.stdout.write(r.stdout ?? '')
process.stderr.write(r.stderr ?? '')
if (r.error) {
  console.error(`Couldn't run ${witty}: ${r.error.message}. Set WITTY to a witty that has the screens command.`)
  process.exit(2)
}
process.exit(r.status ?? 1)
