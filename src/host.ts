// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 WittyWilla and contributors
// The view bridge as the page uses it, and the theme it hands over.
import type { Host } from './types.ts'

/** The parts of the bridge (sdk/ts/bridge.js) the page uses. */
export type Bridge = {
  hello: { person: { admin: boolean }; theme?: unknown }
  call: (operation: string, args?: { query?: Record<string, string | number | boolean>; body?: unknown }) => Promise<unknown>
  save: (file: { name: string; type: string; data: string }) => Promise<{ saved: boolean }>
  settings: { get: () => Promise<unknown> }
}

export function hostOf(b: Bridge): Host {
  return {
    call: <T,>(operation: string, args?: { query?: Record<string, string | number | boolean>; body?: unknown }) => b.call(operation, args) as Promise<T>,
    user: { admin: !!b.hello.person.admin },
    save: (name, type, data) => b.save({ name, type, data }),
    settings: () => b.settings.get(),
  }
}

/** Puts the host's look on the page: the mode, and every token it gives as a custom property. */
export function applyTheme(theme: unknown) {
  const t = theme as { mode?: string; tokens?: Record<string, string | number> } | null
  const root = document.documentElement
  if (t?.mode === 'light' || t?.mode === 'dark') root.dataset.mode = t.mode
  for (const [k, v] of Object.entries(t?.tokens ?? {})) {
    if (/^(--)?[a-z0-9-]{1,40}$/.test(k)) root.style.setProperty(k.startsWith('--') ? k : '--' + k, String(v))
  }
}
