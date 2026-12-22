// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 WittyWilla and contributors
// The statistics page, checked without a browser:
//  - witty.json's view is the one the build makes, in the folder it names, and that folder holds a page
//    that runs under a view's strict content rules: one module script, one stylesheet, no inline
//    script or style, and nothing loaded from outside;
//  - every route the page calls is one api.json documents, for a signed-in person (for an administrator where it is the whole machine), with the
//    parameters it sends, and the page reaches nothing but the bridge: no request, no storage, no
//    download of its own;
//  - src/witty.js is the SDK's bridge, which has save (a frame can't download), and the Save buttons use it;
//  - the settings the page reads are the ones settings.json declares for each person.
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildViews, views } from './build.mjs'

const root = resolve(fileURLToPath(new URL('..', import.meta.url)))
const read = (f) => readFileSync(join(root, f), 'utf8')
const manifest = JSON.parse(read('witty.json'))
const api = JSON.parse(read('api.json'))
const sources = readdirSync(join(root, 'src')).filter((f) => /\.(tsx?|js)$/.test(f))

test('witty.json declares the view the build makes, and the page holds nothing a view may not load', async () => {
  assert.deepEqual(Object.keys(manifest.views), Object.keys(views))
  const out = mkdtempSync(join(tmpdir(), 'wittystats-'))
  try {
    await buildViews(out)
    const v = manifest.views.stats
    assert.equal(v.root, 'web/dist/stats')
    assert.equal(v.title, views.stats.title)
    assert.deepEqual(readdirSync(join(out, 'stats')).sort(), ['app.css', 'app.js', 'index.html'])
    const html = readFileSync(join(out, 'stats/index.html'), 'utf8')
    assert.deepEqual([...html.matchAll(/<script\b[^>]*>/g)].map((m) => m[0]), ['<script type="module" src="./app.js">'], 'one module script')
    assert.ok(!/<script[^>]*>\s*[^<\s]/.test(html), 'no inline script')
    assert.ok(!/<style|\sstyle=|\son\w+=/i.test(html), 'no inline style or handler')
    assert.ok(!/(?:src|href)=["']?(?:https?:)?\/\//.test(html), 'nothing from outside')
    const css = readFileSync(join(out, 'stats/app.css'), 'utf8')
    assert.ok(!/url\(\s*["']?(?:https?:)?\/\//.test(css) && !/@import/.test(css), 'the stylesheet loads nothing from outside')
    assert.equal(v.images, undefined, 'the page loads no pictures from outside')
    console.log(`page size: ${(statSync(join(out, 'stats/app.js')).size / 1024).toFixed(0)} KiB (reported, not a limit)`)
  } finally {
    rmSync(out, { recursive: true, force: true })
  }
})

test('the manifest asks for what the page needs and says why', () => {
  assert.deepEqual(manifest.permissions.map((p) => p.capability), ['stats.read', 'store'])
  for (const p of manifest.permissions) assert.ok(p.why.length > 20, p.capability)
  assert.equal(manifest.views.stats.fallback, false, 'the page carries its own sections for apps without web views')
  assert.equal(manifest.api, '7')
})

test('every route the page calls is one api.json documents, for a signed-in person (for an administrator where it is the whole machine), with the parameters it sends', () => {
  const documented = new Map()
  for (const [path, item] of Object.entries(api.paths)) for (const op of Object.values(item)) documented.set(op.operationId, { path, op })
  const used = new Map()
  for (const f of sources) {
    const text = read(`src/${f}`)
    for (const m of text.matchAll(/\.call(?:<[^()]*>)?\(\s*'(\w+)'(?:,\s*\{([^}]*)\})?/g)) used.set(m[1], (used.get(m[1]) ?? '') + (m[2] ?? ''))
  }
  assert.deepEqual([...used.keys()].sort(), ['getLayouts', 'putLayouts', 'statsCatalog', 'statsDrives', 'statsHistory', 'statsNow', 'statsReport'])
  // History and drives are the whole machine's, which only an administrator has.
  for (const name of used.keys()) assert.equal(documented.get(name)?.op['x-witty-auth'], ['statsHistory', 'statsDrives'].includes(name) ? 'admin' : 'user', name)
  const params = (id) => (documented.get(id).op.parameters ?? []).map((p) => p.name)
  assert.deepEqual(params('statsNow'), ['sections'])
  assert.deepEqual(params('statsHistory'), ['range', 'series'])
  assert.match(used.get('statsNow'), /sections/)
  assert.match(used.get('statsHistory'), /range[\s\S]*series/)
  assert.match(used.get('putLayouts'), /body/)
  assert.ok(documented.get('putLayouts').op.requestBody.required)
})

test('the page reaches nothing but the bridge', () => {
  for (const f of sources.filter((f) => f !== 'witty.js')) {
    const text = read(`src/${f}`)
    assert.ok(!/\bfetch\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon|localStorage|sessionStorage|indexedDB|document\.cookie|createObjectURL|\.download\b|window\.open/.test(text), `src/${f} makes no request, keeps nothing and downloads nothing itself`)
  }
  assert.ok(!/@import|url\(\s*["']?(?:https?:)?\/\//.test(read('src/stats.css')))
})

test('src/witty.js is the SDK bridge, which has save, and every file the page makes goes through it', () => {
  const bridge = read('src/witty.js')
  assert.ok(/params:\s*hello\.params/.test(bridge) && /ask\('save'/.test(bridge), 'a bridge with witty.params and witty.save')
  assert.match(read('src/host.ts'), /b\.save\(/)
  assert.match(read('src/Detail.tsx'), /makeExport\(kind, /)
  assert.match(read('src/Detail.tsx'), /onSave\(file\.name, file\.type, file\.text\)/)
  assert.match(read('src/exports.ts'), /type: 'text\/csv; charset=utf-8'/)
  assert.match(read('src/exports.ts'), /type: 'application\/json'/)
  // What the bridge accepts of a name and a type, so a file the page names is never refused.
  const schema = JSON.parse(readFileSync(join(root, 'scripts/save-rules.json'), 'utf8'))
  assert.match('wittystats-cpu-2026-12-16-09-30.csv', new RegExp(schema.name))
  assert.match('text/csv; charset=utf-8', new RegExp(schema.type))
  assert.match('application/json', new RegExp(schema.type))
})

test('the settings the page reads are the ones settings.json declares, each for the person', () => {
  const settings = JSON.parse(read('settings.json'))
  const props = Object.keys(settings.properties)
  const text = read('src/settings.ts')
  assert.match(read('src/host.ts'), /b\.settings\.get\(\)/, 'read through the bridge, not a route of the module')
  for (const k of props) assert.match(text, new RegExp(`\\b${k}\\b`), `${k} is read`)
  for (const k of props) assert.equal(settings.properties[k]['x-witty-scope'], 'person', k)
  assert.ok(!props.includes('statsViewers'), 'who may see statistics is the server’s own setting')
})

test('screens.json passes the WittyScreens check (when a witty with the screens command is given)', { skip: !process.env.WITTY && 'set WITTY to a witty that has the screens command' }, () => {
  const r = spawnSync(process.env.WITTY, ['-C', root, 'screens', 'check', '--strict'], { encoding: 'utf8' })
  assert.equal(r.status, 0, `${r.stdout}${r.stderr}`)
  assert.match(r.stdout, /no problems/)
})
