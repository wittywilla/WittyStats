// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 WittyWilla and contributors

// Opens WittyStats' view in a headless Chrome the way a host does, and uses it as a person would: the
// page draws and its widgets show numbers, the live numbers move, pausing stops them, a change to
// the layout is saved and is there again after a reload, a widget's CSV and JSON are handed to the
// app to save, and a person without the whole machine gets only their part. No request may be blocked
// by the view's content rules and nothing may be said on the page's console as an error. It needs
// Node 22 or later, Chrome and a built module (npm run build), and nothing from npm:
//
//   node scripts/browser.mjs [screenshots-folder]
//
// The host is made up (scripts/browser-host.mjs): a page that puts the view in a sandboxed frame
// under the content rules the SDK gives a view (no origin, scripts of its own files only), answers the
// view bridge, and gives the module's routes from made-up numbers. The Rust tests prove the routes.
// Chrome gets a new profile that is thrown away, and makes no sound (--mute-audio).
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createInterface } from 'node:readline'
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { fixtures } from './browser-host.mjs'

const [shots] = process.argv.slice(2)
const module = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const chrome = [
  process.env.CHROME,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].find((f) => f && existsSync(f))
assert(chrome, 'Chrome is missing. Set CHROME to its program.')

const profile = mkdtempSync(join(tmpdir(), 'witty-studio-'))
const running = []
const start = (file, args) => {
  const p = spawn(file, args, { stdio: ['ignore', 'pipe', 'pipe'] })
  running.push(p)
  return p
}
/** The first line of a stream that matches. The rest is read too, so the program never waits. */
const line = (stream, re) =>
  new Promise((ok, no) => {
    const late = setTimeout(() => no(new Error(`nothing said ${re}`)), 180_000)
    createInterface({ input: stream }).on('line', (l) => {
      const m = re.exec(l)
      if (m) {
        clearTimeout(late)
        ok(m[1])
      }
    })
  })

let server
try {
  server = createServer(fixtures(module)).listen(0, '127.0.0.1')
  await new Promise((ok) => server.on('listening', ok))
  const page = `http://127.0.0.1:${server.address().port}/`
  const browser = start(chrome, ['--headless=new', '--mute-audio', '--no-first-run', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--window-size=1280,900', 'about:blank'])
  const ws = new WebSocket(await line(browser.stderr, /(ws:\S+)/))
  await new Promise((ok, no) => {
    ws.onopen = ok
    ws.onerror = no
  })

  let last = 0
  const waiting = new Map()
  const bad = []
  const frames = new Map()
  const send = (method, params = {}, sessionId) =>
    new Promise((ok, no) => {
      const id = ++last
      waiting.set(id, (m) => (m.error ? no(new Error(`${method}: ${m.error.message}`)) : ok(m.result)))
      ws.send(JSON.stringify({ id, method, params, sessionId }))
    })
  const ready = (s) =>
    Promise.all([
      send('Runtime.enable', {}, s),
      send('Log.enable', {}, s),
      send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: false, flatten: true }, s),
    ])
  ws.onmessage = ({ data }) => {
    const m = JSON.parse(data)
    if (m.id) {
      waiting.get(m.id)(m)
      return
    }
    const p = m.params
    if (m.method === 'Runtime.exceptionThrown') bad.push(p.exceptionDetails.exception?.description ?? p.exceptionDetails.text)
    if (m.method === 'Log.entryAdded' && p.entry.level === 'error') bad.push(`${p.entry.text} ${p.entry.url ?? ''}`)
    if (m.method === 'Runtime.executionContextCreated') frames.set(p.context.auxData.frameId, { session: m.sessionId, context: p.context.id })
    if (m.method === 'Target.attachedToTarget') ready(p.sessionId).catch(() => {}) // it may be gone already
  }
  const { targetInfos } = await send('Target.getTargets')
  const { sessionId } = await send('Target.attachToTarget', { targetId: targetInfos.find((t) => t.type === 'page').targetId, flatten: true })
  await ready(sessionId)

  const run = async (expression, at = { session: sessionId }) => {
    const r = await send('Runtime.evaluate', { expression, contextId: at.context, awaitPromise: true, returnByValue: true }, at.session)
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text)
    return r.result.value
  }
  const seen = async () => { let out = ''; for (const [id, at] of frames) out += `[${id === top ? 'page' : 'frame'}] ${(await run('document.body.innerText', at).catch(() => '?')).slice(0, 400)}\n`; return out }
  let top = ''
  const until = async (what, f, ms = 15_000) => {
    const end = Date.now() + ms
    for (;;) {
      const v = await f().catch(() => null)
      if (v) return v
      if (Date.now() > end) throw new Error(`it never came: ${what}\n${bad.join('\n')}\n${await seen().catch(() => '')}`)
      await new Promise((r) => setTimeout(r, 100))
    }
  }
  const shot = async (name) => {
    if (!shots) return
    const { data } = await send('Page.captureScreenshot', {}, sessionId)
    writeFileSync(join(shots, `${name}.png`), Buffer.from(data, 'base64'))
  }

  if (shots) mkdirSync(shots, { recursive: true })
  const frameOf = async () => {
    for (const [id, at] of frames) if (id !== top && (await run('location.protocol', at).catch(() => '')) === 'http:' && (await run('!!document.getElementById("root")', at).catch(() => false))) return at
    return null
  }
  const open = async (person = '') => {
    await send('Page.navigate', { url: `${page}${person ? `?person=${person}` : ''}` }, sessionId)
    top = (await send('Page.getFrameTree', {}, sessionId)).frameTree.frame.id
    return until('the statistics page is there', async () => {
      const at = await frameOf()
      return at && (await run('document.querySelectorAll(".wst-card").length > 0', at)) ? at : null
    })
  }
  const hostLog = async () => JSON.parse(await run('JSON.stringify(window.__log)'))
  const calls = async (name) => (await hostLog()).filter(([o]) => o === name)
  const click = (at, sel) => run(`document.querySelector(${JSON.stringify(sel)}).click()`, at)
  const text = (at) => run('document.body.innerText', at)

  // The page draws, and its widgets show numbers.
  let view = await open()
  assert.equal(await run('origin', view), 'null', 'a view has no origin')
  assert.equal(await run("fetch('/api/statsCatalog', { method: 'POST' }).then(() => 'let in', () => 'refused')", view), 'refused', 'a view reaches nothing itself')
  bad.length = 0 // refused on purpose
  assert.equal(await run("document.querySelectorAll('style, script:not([src])').length", view), 0, 'no inline script or style is in the page')
  const cards = await run('document.querySelectorAll(".wst-card").length', view)
  assert(cards >= 10, `the standard layout draws its widgets (${cards})`)
  await until('the processor shows a number', async () => /Processor[\s\S]*\d+(\.\d+)?\s?%/.test(await text(view)))
  assert.match(await text(view), /Statistics/, 'the page has its title')
  assert.equal(await run('getComputedStyle(document.body).backgroundColor', view), 'rgb(18, 19, 24)', 'the page brings its own look: the frame has none of the app\u2019s')
  await shot('dashboard')

  // Live numbers: asked for again and again, and the sections are the layout's.
  const readings = async () => (await calls('statsNow')).length
  await until('readings come every two seconds', async () => (await readings()) >= 3, 12_000)
  const sections = (await calls('statsNow'))[0][1].sections
  assert.match(sections, /cpu/)
  assert.equal(await run('document.querySelector(".wst-page").dataset.stream', view), 'live')
  // Pausing stops the asking, and resuming starts it again.
  await click(view, '[data-wst-act=pause]')
  await until('it says it is paused', async () => (await run('document.querySelector(".wst-page").dataset.stream', view)) === 'paused')
  await new Promise((r) => setTimeout(r, 300))
  const paused = await readings()
  await new Promise((r) => setTimeout(r, 4500))
  assert.equal(await readings(), paused, 'nothing is asked while paused')
  await click(view, '[data-wst-act=pause]')
  await until('it asks again after Resume', async () => (await readings()) > paused)

  // A change to the layout is saved, and is there again on a new visit.
  await click(view, '[data-wst-act=customise]')
  await until('the arranging bar opens', () => run("!!document.querySelector('[data-wst-act=add]')", view))
  await click(view, '[data-wst-act=remove][data-wst-for=cpu]')
  await until('the change is saved', async () => (await calls('putLayouts')).length > 0, 5000)
  const [, , kept] = (await calls('putLayouts')).at(-1)
  assert.equal(kept.v, 1)
  assert.equal(kept.l[0].w.length, cards - 1, 'one widget fewer')
  assert.ok(!kept.l[0].w.some((w) => w.startsWith('cpu:')), 'the processor is the one that went')
  await shot('arranged')
  view = await open()
  assert.equal(await run('document.querySelectorAll(".wst-card").length', view), cards - 1, 'the layout is as it was left')
  assert.equal((await calls('getLayouts')).length, 1, 'it was read back from the module')

  // A widget's details can be saved as CSV and JSON: the page hands the file to the app.
  await click(view, '[data-wst-act=detail][data-wst-for=memory]')
  await until('the details open', () => run("!!document.querySelector('.wst-dialog [data-wst-act=csv]')", view))
  await until('the table has rows', () => run("document.querySelectorAll('.wst-dialog table tbody tr').length > 0", view))
  await shot('detail')
  await click(view, '.wst-dialog [data-wst-act=csv]')
  await until('the CSV is handed over', () => run('window.__saved.length >= 1'))
  await click(view, '.wst-dialog [data-wst-act=json]')
  await until('the JSON is handed over', () => run('window.__saved.length >= 2'))
  const [csv, json] = JSON.parse(await run('JSON.stringify(window.__saved)'))
  assert.match(csv.name, /^wittystats-memory-\d{4}-\d\d-\d\d-\d\d-\d\d\.csv$/)
  assert.equal(csv.type, 'text/csv; charset=utf-8')
  assert.ok(csv.text.startsWith('\ufeff') && csv.text.includes('\r\n'), 'a CSV with a byte order mark and its own line ends')
  assert.match(json.name, /\.json$/)
  assert.equal(json.type, 'application/json')
  assert.equal(JSON.parse(json.text).title, 'Memory')
  await run("document.querySelector('.wst-dialog [data-wst-act=done]').click()", view)
  await until('the details close', () => run("!document.querySelector('.wst-dialog')", view))

  // A person without the whole machine gets the widgets that are theirs, and asks for no history.
  view = await open('sam')
  assert.equal(await run("document.querySelectorAll('[data-wst-card=cpu], [data-wst-card=database], [data-wst-card=network]').length", view), 0, 'no widget of the machine')
  assert.ok((await run('document.querySelectorAll(".wst-card").length', view)) > 0, 'but widgets of their own')
  await until('the server widget shows', async () => /Server|Uptime/.test(await text(view)))
  assert.equal((await calls('statsHistory')).length + (await calls('statsDrives')).length, 0, 'the machine\u2019s history and drives are never asked for')

  // Nothing blocked, nothing broken. A script-made click isn't a person's, so the frame refuses the focus
  // the page moves to a dialog and back; that is the only thing left out.
  const ignored = (m) => /focus-without-user-activation/.test(m)
  assert.deepEqual(bad.filter((m) => !ignored(m)), [], 'the page loads without an error or a blocked request')
  console.log('WittyStats page works')
} finally {
  server?.close()
  for (const p of running) p.kill('SIGINT')
  await Promise.all(running.map((p) => p.exitCode ?? p.signalCode ?? new Promise((r) => p.on('exit', r))))
  rmSync(profile, { recursive: true, force: true, maxRetries: 5 })
}
