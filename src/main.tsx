// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 WittyWilla and contributors
// The view "stats" (views.stats in witty.json): the statistics page. It holds no token and asks only
// this module's own routes (api.json) through the view bridge, as the person looking.
import { createRoot } from 'react-dom/client'
import { StatsPage } from './StatsPage.tsx'
import { applyTheme, hostOf } from './host.ts'
import { connect } from './witty.js'
import './stats.css'

const root = createRoot(document.getElementById('root') as HTMLElement)

async function main() {
  const witty = await connect()
  applyTheme(witty.hello.theme)
  witty.on('theme.changed', (t: unknown) => applyTheme(t))
  root.render(<StatsPage host={hostOf(witty)} />)
}

main().catch((e) => {
  root.render(<p role="alert" className="wst-state error">{e instanceof Error ? e.message : 'Something went wrong.'}</p>)
})
