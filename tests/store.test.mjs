// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 WittyWilla and contributors
// How the page asks for numbers (STA-050, STA-051): live numbers by asking every two seconds, and
// only while someone is looking, and the report, history and drives no more often than they need.
import assert from 'node:assert/strict'
import { mock, test } from 'node:test'
import { StatsStore, retryWait, statusOf } from '../src/store.ts'

const catalog = { access: { visible: true, full: true }, sections: [], series: ['cpu', 'memory'], ranges: ['15m', '1h'], everySec: 2 }

/** A host that answers from a table of functions and remembers each call. */
function fake(answers = {}) {
  const calls = []
  const host = {
    user: { admin: true },
    save: async () => ({ saved: true }),
    call: async (operation, args) => {
      calls.push([operation, args?.query])
      const a = answers[operation]
      if (a instanceof Error) throw a
      return typeof a === 'function' ? a(args) : (a ?? {})
    },
  }
  return { host, calls }
}
const refused = (status) => Object.assign(new Error('no'), { problem: { status } })
const nows = (calls) => calls.filter(([o]) => o === 'statsNow')
// Lets promises settle without moving the clock.
const settle = async () => { for (let i = 0; i < 10; i++) await Promise.resolve() }

async function opened(answers) {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_700_000_000_000 })
  const f = fake({ statsCatalog: catalog, statsNow: (a) => ({ time: Date.now(), cpu: { percent: 5, cores: [5] } }), ...answers })
  const store = new StatsStore(f.host)
  await store.loadCatalog()
  return { ...f, store }
}

test('the wait before trying again grows, to a limit', () => {
  const waits = [0, 1, 2, 3, 4, 5, 6, 20].map(retryWait)
  assert.deepEqual(waits, [1000, 2000, 4000, 8000, 16000, 30000, 30000, 30000])
})

test('a failed call says its status, whatever else is wrong', () => {
  assert.equal(statusOf(refused(403)), 403)
  assert.equal(statusOf(new Error('x')), undefined)
  assert.equal(statusOf(null), undefined)
})

test('live numbers are asked for every two seconds, for the sections of the layout, and no more often', async () => {
  const { store, calls } = await opened()
  try {
    store.setSections(['cpu', 'memory'])
    await settle()
    assert.deepEqual(nows(calls), [['statsNow', { sections: 'cpu,memory' }]], 'one at once')
    assert.equal(store.stream, 'live')
    assert.equal(store.samples, 1)
    mock.timers.tick(1999)
    await settle()
    assert.equal(nows(calls).length, 1, 'not before two seconds')
    mock.timers.tick(1)
    await settle()
    assert.equal(nows(calls).length, 2)
    for (let i = 0; i < 3; i++) { mock.timers.tick(2000); await settle() }
    assert.equal(nows(calls).length, 5, 'one every two seconds')
    assert.equal(store.samples, 5)
    assert.deepEqual(store.nowSections, ['cpu', 'memory'])
  } finally { store.close(); mock.timers.reset() }
})

test('nothing is asked while the page is hidden or paused, and it picks up again when it is shown or resumed', async () => {
  const { store, calls } = await opened()
  try {
    store.setSections(['cpu'])
    await settle()
    store.setVisible(false)
    assert.equal(store.stream, 'hidden')
    mock.timers.tick(60000)
    await settle()
    assert.equal(nows(calls).length, 1, 'a hidden page asks for nothing: the server can idle')
    store.setVisible(true)
    await settle()
    assert.equal(nows(calls).length, 2, 'shown again, it asks at once')
    store.setPaused(true)
    assert.equal(store.stream, 'paused')
    mock.timers.tick(60000)
    await settle()
    assert.equal(nows(calls).length, 2, 'paused asks for nothing')
    store.setPaused(false)
    await settle()
    assert.equal(nows(calls).length, 3)
    store.setSections([])
    assert.equal(store.stream, 'off')
    mock.timers.tick(60000)
    await settle()
    assert.equal(nows(calls).length, 3, 'a layout with no live widget asks for nothing')
  } finally { store.close(); mock.timers.reset() }
})

test('a reading that comes after the page moved on is dropped', async () => {
  let release
  const { store, calls } = await opened({ statsNow: () => new Promise((r) => { release = () => r({ time: 1, cpu: { percent: 1, cores: [] } }) }) })
  try {
    store.setSections(['cpu'])
    await settle()
    store.setPaused(true)
    release()
    await settle()
    assert.equal(store.samples, 0, 'it was asked for before pausing and is not shown after')
    assert.equal(store.stream, 'paused')
    assert.equal(nows(calls).length, 1)
  } finally { store.close(); mock.timers.reset() }
})

test('a failing server is retried at growing intervals, and says so', async () => {
  const { store, calls } = await opened({ statsNow: new Error('down') })
  try {
    store.setSections(['cpu'])
    await settle()
    assert.equal(store.stream, 'retrying')
    for (const wait of [1000, 2000, 4000]) {
      const before = nows(calls).length
      mock.timers.tick(wait - 1)
      await settle()
      assert.equal(nows(calls).length, before, `not yet after ${wait - 1} ms`)
      mock.timers.tick(1)
      await settle()
      assert.equal(nows(calls).length, before + 1, `again after ${wait} ms`)
    }
    assert.equal(store.samples, 0, 'a failure is never a reading')
  } finally { store.close(); mock.timers.reset() }
})

test('told no, the page asks what it may see now, and stops if the answer is nothing', async () => {
  let asked = 0
  const { store, calls } = await opened({ statsNow: refused(403), statsCatalog: () => (asked++ ? { ...catalog, access: { visible: false, full: false } } : catalog) })
  try {
    store.setSections(['cpu'])
    await settle()
    assert.equal(store.denied, true)
    assert.equal(store.catalog.access.visible, false, 'the catalogue is asked again')
    mock.timers.tick(120000)
    await settle()
    assert.equal(nows(calls).length, 1, 'no more asking once the answer is no')
  } finally { store.close(); mock.timers.reset() }
})

test('the report, the history and the drives are asked for when wanted, and no more than once a minute', async () => {
  const hist = (a) => ({ from: 0, to: 1, stepSec: 60, times: [1, 2], series: Object.fromEntries(a.query.series.split(',').map((n) => [n, [1, 2]])) })
  const { store, calls } = await opened({ statsReport: { generatedAt: 1, libraries: [], byType: [], codecs: [], resolutions: [], mostWatched: [] }, statsDrives: { drives: [] }, statsHistory: hist })
  try {
    store.setNeeds(true, ['cpu', 'memory', 'nope'], '1h')
    await settle()
    const ops = () => calls.map(([o]) => o).filter((o) => o !== 'statsCatalog')
    assert.deepEqual(ops().sort(), ['statsDrives', 'statsHistory', 'statsReport'])
    assert.deepEqual(calls.find(([o]) => o === 'statsHistory')[1], { range: '1h', series: 'cpu,memory' }, 'only series the catalogue lists')
    store.ensure()
    await settle()
    assert.equal(ops().length, 3, 'nothing again at once')
    mock.timers.tick(60000)
    await settle()
    assert.equal(ops().filter((o) => o === 'statsReport').length, 2, 'the report again after a minute')
    assert.equal(ops().filter((o) => o === 'statsDrives').length, 1, 'drives wait ten minutes')
    mock.timers.tick(10 * 60000)
    await settle()
    assert.ok(ops().filter((o) => o === 'statsDrives').length >= 2)
    assert.ok(store.seriesData('cpu', '1h')?.values.length, 'what came is there to draw')
  } finally { store.close(); mock.timers.reset() }
})

test('a person without the whole machine never asks for history or drives', async () => {
  const { store, calls } = await opened({ statsCatalog: { access: { visible: true, full: false }, sections: [], series: [], ranges: ['1h'], everySec: 2 }, statsReport: { generatedAt: 1, libraries: [], byType: [], codecs: [], resolutions: [], mostWatched: [] } })
  try {
    store.setNeeds(true, ['cpu'], '1h')
    await settle()
    assert.deepEqual(calls.map(([o]) => o).filter((o) => o !== 'statsCatalog'), ['statsReport'])
  } finally { store.close(); mock.timers.reset() }
})

test('a reading that never answers is shown as retrying after 15 seconds, and asked for again', async () => {
  const { store, calls } = await opened({ statsNow: () => new Promise(() => {}) })
  try {
    store.setSections(['cpu'])
    await settle()
    mock.timers.tick(14999)
    await settle()
    assert.equal(store.stream, 'connecting')
    mock.timers.tick(1)
    await settle()
    assert.equal(store.stream, 'retrying')
    mock.timers.tick(1000)
    await settle()
    assert.equal(nows(calls).length, 2)
  } finally { store.close(); mock.timers.reset() }
})
