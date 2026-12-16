// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 WittyWilla and contributors
// The made-up host scripts/browser.mjs uses: serves a page that holds the view in a sandboxed frame
// and answers the view bridge, serves the built view under the content rules a host gives a view,
// and answers the module's routes (api.json) with made-up statistics. The Rust tests prove the routes
// themselves; this proves the page. Nothing here plays sound or touches a real server.
import { existsSync, readFileSync } from 'node:fs'
import { extname, join } from 'node:path'

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' }

const HOST_PAGE = `<!doctype html><meta charset="utf-8"><title>host</title>
<style>html,body,iframe{margin:0;width:100%;height:100%;border:0}</style>
<iframe id="v" sandbox="allow-scripts"></iframe>
<script src="/host.js"></script>`

// The host's side of the bridge. window.__log has what the view asked, window.__saved the files it
// handed over to be saved, and ?person=sam makes the person someone without the whole machine.
const HOST_JS = `
const query = new URLSearchParams(location.search)
const sam = query.get('person') === 'sam'
const frame = document.getElementById('v')
window.__log = []
window.__saved = []
const answers = {
  hello: () => ({ api: '7.0', module: 'wittystats', view: 'stats', params: {}, person: { name: sam ? 'Sam' : 'Alex', admin: !sam }, platform: 'web', theme: { mode: 'dark', tokens: {} }, locale: 'en' }),
  call: async (p) => {
    window.__log.push([p.operation, p.query ?? null, p.body ?? null])
    const r = await fetch('/api/' + p.operation + '?person=' + (sam ? 'sam' : 'alex'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(p) })
    const j = await r.json()
    if (!r.ok) throw { code: -32000, message: j.title || 'failed', data: j }
    return j
  },
  save: (p) => { window.__saved.push(p); return { saved: true } },
  navigate: () => ({}), play: () => ({}), notify: () => ({}), resize: () => ({}), close: () => ({}), theme: () => ({ mode: 'dark', tokens: {} }),
}
frame.addEventListener('load', () => {
  const { port1, port2 } = new MessageChannel()
  port1.onmessage = async ({ data: m }) => {
    if (!m.method || m.id === undefined) return
    try { port1.postMessage({ jsonrpc: '2.0', id: m.id, result: await answers[m.method](m.params) }) }
    catch (e) { port1.postMessage({ jsonrpc: '2.0', id: m.id, error: e && e.message !== undefined ? e : { code: -32000, message: String(e) } }) }
  }
  frame.contentWindow.postMessage({ witty: 7 }, '*', [port2])
})
frame.src = '/view/stats/index.html'
`

const SECTIONS = ['server', 'cpu', 'temperature', 'memory', 'gpu', 'disks', 'diskio', 'network', 'process', 'modules', 'streams', 'games', 'libraries', 'logs']
const OWN = ['server', 'streams', 'games', 'libraries']
const SERIES = ['cpu', 'memory', 'swap', 'netRx', 'netTx', 'diskRead', 'diskWrite', 'processCpu', 'rss', 'heap', 'goroutines', 'streams', 'transcodes', 'games']
const GB = 2 ** 30

/** The request handler of the made-up host. */
export function fixtures(module) {
  const store = new Map()
  let readings = 0
  return (req, res) => {
    const url = new URL(req.url, 'http://x')
    const send = (code, type, body, extra = {}) => { res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store', ...extra }); res.end(body) }
    const json = (o, code = 200) => send(code, 'application/json', JSON.stringify(o))
    if (url.pathname === '/favicon.ico') return send(204, 'text/plain', '')
    if (url.pathname === '/') return send(200, 'text/html', HOST_PAGE)
    if (url.pathname === '/host.js') return send(200, 'text/javascript', HOST_JS)
    if (url.pathname.startsWith('/view/')) {
      const [, , name, ...rest] = url.pathname.split('/')
      const file = join(module, 'web/dist', name, rest.join('/') || 'index.html')
      if (!existsSync(file)) return send(404, 'text/plain', 'no')
      // What a host gives a view: nothing, except its own files.
      const csp = "sandbox allow-scripts; default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; base-uri 'none'; form-action 'none'"
      return send(200, TYPES[extname(file)] || 'application/octet-stream', readFileSync(file), { 'content-security-policy': csp, 'access-control-allow-origin': '*' })
    }
    const op = /^\/api\/(\w+)$/.exec(url.pathname)
    if (!op) return send(404, 'text/plain', 'no')
    let body = ''
    req.on('data', (c) => (body += c))
    req.on('end', () => {
      const full = url.searchParams.get('person') !== 'sam'
      const { query = {}, body: b } = body ? JSON.parse(body) : {}
      const denied = (title) => json({ title, status: 403, code: 'WM4004' }, 403)
      switch (op[1]) {
        case 'statsCatalog':
          return json({ access: { visible: true, full }, sections: (full ? SECTIONS : OWN).map((id) => ({ id, title: id, available: id !== 'gpu', ...(id === 'gpu' && { why: 'No graphics card here reports its use.' }), ...(!OWN.includes(id) && { full: true }) })), series: full ? SERIES : [], ranges: ['15m', '1h', '6h', '24h', '7d', '30d', '90d'], everySec: 2 })
        case 'statsNow': {
          const n = readings++
          const want = (id) => (full || OWN.includes(id)) && (!query.sections || String(query.sections).split(',').includes(id))
          const out = { time: Math.floor(Date.now() / 1000) }
          if (want('server')) out.server = { version: '0.10.0-alpha', os: 'linux', arch: 'amd64', uptimeSec: 100000 + n, ...(full && { name: 'Test server' }) }
          if (want('streams')) out.streams = [{ id: 's1', userId: full ? 1 : 2, user: full ? 'Alex' : 'Sam', device: 'TV', decision: 'direct', reasons: [], sendingKbps: 8000 + n, bytes: 1e9, startedAt: 1700000000, title: 'Sample film one' }]
          if (!full) return json(out)
          if (want('cpu') || want('temperature')) out.cpu = { percent: 20 + (n % 7), cores: [10 + n, 30, 20, 25], temps: [{ name: 'Package', celsius: 55 }] }
          if (want('memory')) out.memory = { total: 16 * GB, used: 6 * GB + n * 1e6, available: 9 * GB, swapTotal: 2 * GB, swapUsed: GB / 8 }
          if (want('disks') || want('diskio')) { out.disks = [{ name: 'sda', readRate: 4e7, writeRate: 8e6, busyPercent: 20 }]; out.volumes = [{ mount: '/', kind: 'fixed', total: 500 * GB, free: 200 * GB }] }
          if (want('network')) out.net = [{ name: 'eth0', up: true, rxRate: 2e6, txRate: 1e7, rxBytes: 9e10, txBytes: 4e11, rxErrs: 0, txErrs: 0 }]
          if (want('process')) out.process = { cpuPercent: 3, rss: 1.8e8, heapAlloc: 7e7, heapSys: 1.2e8, goroutines: 90, gcPauseMs: 0.4, numGC: 1200, uptimeSec: 100000 }
          if (want('streams')) { out.transcodes = { active: 1, max: 4 }; out.tasks = { active: 1, queued: 2, paused: 0, percent: 40 } }
          return json(out)
        }
        case 'statsHistory': {
          if (!full) return denied('Only for administrators')
          const to = Math.floor(Date.now() / 1000)
          const times = Array.from({ length: 40 }, (_, i) => to - (39 - i) * 60)
          const names = String(query.series || SERIES.join(',')).split(',')
          return json({ from: times[0], to, stepSec: 60, times, series: Object.fromEntries(names.map((s, k) => [s, times.map((_, i) => 20 + 10 * Math.sin(i / 4 + k))])) })
        }
        case 'statsDrives': return full ? json({ drives: [{ mount: '/', checked: true, lines: ['PASSED'] }] }) : denied('Only for administrators')
        case 'statsReport':
          return json({ generatedAt: Math.floor(Date.now() / 1000), libraries: [{ id: 1, name: 'Films', type: 'movies', items: 120, bytes: 40 * GB, missing: 0 }], byType: [], codecs: [{ name: 'h264', items: 90, bytes: 900 * GB }], resolutions: [{ name: '1080p', items: 70, bytes: 800 * GB }], mostWatched: [{ itemId: 1, title: 'Sample film one', seconds: 36000, people: 3 }], ...(full && { database: { bytes: 9e7, walBytes: 4e6 } }) })
        case 'mySettings': return json({ values: { openOn: 'last', view: 'last', live: true } })
        case 'getLayouts': return json(store.get(url.searchParams.get('person')) ?? {})
        case 'putLayouts': store.set(url.searchParams.get('person'), b); return json({ saved: true })
        default: return json({ title: `no route ${op[1]}`, status: 404, code: 'WM3001' }, 404)
      }
    })
  }
}
