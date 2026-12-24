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

/** The look's mode, for `color-scheme`. The bridge sets the tokens themselves. */
export function applyTheme(theme: unknown) {
  const mode = (theme as { mode?: string } | null)?.mode
  if (mode === 'light' || mode === 'dark') document.documentElement.dataset.mode = mode
}
