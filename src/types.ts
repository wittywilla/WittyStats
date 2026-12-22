// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 WittyWilla and contributors
// What the module is given, and the answers it reads. The shapes are the Host API's statistics
// calls (schemas/7/host-api.json, Stats*), which keep the names the server's own routes use.

// The one thing the page gets from the app: the view bridge, in the few parts it uses. Every call
// goes to this module's own routes (api.json) and is made as the person looking.
export type Host = {
  call: <T = unknown>(operation: string, args?: { query?: Record<string, string | number | boolean>; body?: unknown }) => Promise<T>
  user: { admin: boolean }
  /** What this person has set for themselves (settings.json): `{ values }`, defaults filled in. */
  settings: () => Promise<unknown>
  /** Saves a file made here, for the person looking: a view's frame can't download. */
  save: (name: string, type: string, text: string) => Promise<{ saved: boolean }>
}

export type Access = { visible: boolean; full: boolean }
export type Section = { id: string; title: string; available: boolean; why?: string; full?: boolean }
export type Catalog = { access: Access; sections: Section[]; series: string[]; ranges: string[]; everySec: number }

export type CpuNow = { percent: number; cores: number[]; temps?: { name: string; celsius: number }[] }
export type MemoryNow = { total: number; used: number; available: number; swapTotal: number; swapUsed: number }
export type GpuNow = {
  name: string; percent?: number; encoderPercent?: number; decoderPercent?: number; memoryUsed?: number; memoryTotal?: number
  celsius?: number; encoderSessions?: number; encoderFps?: number
}
export type DiskNow = { name: string; readRate: number; writeRate: number; busyPercent?: number }
export type VolumeNow = { mount: string; device?: string; type?: string; kind: string; total: number; free: number }
export type NetNow = { name: string; up: boolean; speedMbps?: number; rxRate: number; txRate: number; rxBytes: number; txBytes: number; rxErrs: number; txErrs: number }
export type ProcessNow = {
  cpuPercent: number; rss: number; heapAlloc: number; heapSys: number; goroutines: number; threads?: number; handles?: number
  gcPauseMs: number; numGC: number; uptimeSec: number
}
export type ServerNow = { name?: string; version: string; os: string; arch: string; uptimeSec: number; updateAvailable?: string }
export type ModuleNow = { id: string; name: string; version: string; latest?: string; phase?: string; error?: string; installed: boolean }
export type StreamNow = {
  id: string; userId: number; user: string; device?: string; where?: string; itemId?: number; title?: string; decision: string; reasons: string[]
  width?: number; height?: number; fileKbps?: number; sendingKbps: number; bytes: number; startedAt: number
}
export type GameNow = {
  id: string; userId: number; user: string; title: string; core?: string; encoder?: string; gameFps: number; sentFps: number; encodeMs: number
  kbps: number; droppedFrames: number; width?: number; height?: number; paused?: boolean; startedAt: number
}
export type MetricsNow = {
  time: number; server?: ServerNow; cpu?: CpuNow; memory?: MemoryNow; gpu?: GpuNow[]; disks?: DiskNow[]; volumes?: VolumeNow[]; net?: NetNow[]
  process?: ProcessNow; modules?: ModuleNow[]; streams?: StreamNow[]; games?: GameNow[]; transcodes?: { active: number; max: number }
  tasks?: { active: number; queued: number; paused: number; percent: number }
}

export type History = {
  from: number; to: number; stepSec: number; times: number[]; series: Record<string, number[]>; peak?: Record<string, number[]>
}

export type ReportCount = { name: string; items: number; bytes: number }
export type DriveHealth = { mount: string; checked: boolean; bad?: boolean; lines: string[]; note?: string }
export type Report = {
  generatedAt: number
  drives?: DriveHealth[] // from getStatsDrives, added here by the store
  libraries: { id: number; name: string; type: string; items: number; bytes: number; missing: number; lastScanAt?: number }[]
  byType: ReportCount[]
  codecs: ReportCount[]
  resolutions: ReportCount[]
  duplicates?: { groups: number; wastedBytes: number; top: { title: string; year?: number; copies: number; bytes: number; wasted: number }[] }
  savings?: { items: number; bytes: number; estimatedSaved: number }
  scans?: { library: string; state: string; files: number; tookSec: number; finishedAt: number }[]
  database?: { bytes: number; walBytes: number }
  caches?: { name: string; bytes: number; files: number; partial?: boolean }[]
  logs?: { hour: number; warnings: number; errors: number }[]
  mostWatched: { itemId: number; title: string; seconds: number; people: number }[]
  bandwidth?: { userId: number; user: string; bytes: number }[]
  peak?: { streams: number; at?: number }
}
