// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 WittyWilla and contributors
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { hostOf } from '../src/host.ts'

test('a saved file and the settings go to the bridge in the shape it takes', async () => {
  const sent = []
  const bridge = {
    hello: { person: { admin: true } },
    call: async () => ({}),
    save: async (file) => (sent.push(file), { saved: true }),
    settings: { get: async () => ({ values: { live: false } }) },
  }
  const host = hostOf(bridge)
  assert.deepEqual(await host.save('a.csv', 'text/csv; charset=utf-8', 'x'), { saved: true })
  assert.deepEqual(sent, [{ name: 'a.csv', type: 'text/csv; charset=utf-8', data: 'x' }])
  assert.deepEqual(await host.settings(), { values: { live: false } })
})
