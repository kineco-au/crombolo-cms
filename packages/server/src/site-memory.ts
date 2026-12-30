/**
 * A node's memory watch (story 699) wired to what it gives up: its caches, the previews and the
 * jobs that can wait, an extension's idle process; and to those told: every server's standing in
 * the database, the webhooks' outbox and `/health`. docs/operations.md, "When a site is short of
 * memory".
 */
import {
  ContentEventRepository,
  claimMemoryRestart,
  type Db,
  forgetMemoryStanding,
  type MemoryState,
  pruneMemoryStandings,
  writeMemoryStanding,
} from '@crombolo/data'
import type { CromboloConfig } from './config.ts'
import type { ExtensionProcess } from './extension-process.ts'
import { containerMemory, residentOf } from './memory-limit.ts'
import {
  createMemoryWatch,
  type MemoryEvent,
  type MemoryReport,
  type MemoryWatch,
} from './memory-watch.ts'
import type { WebhookFacts } from './webhooks.ts'

const WEBHOOKS: Record<MemoryEvent, { alias: string; kind: string }> = {
  short: { alias: 'Crombolo.MemoryShort', kind: 'memory-short' },
  recovered: { alias: 'Crombolo.MemoryRecovered', kind: 'memory-recovered' },
  restart: { alias: 'Crombolo.MemoryRestart', kind: 'memory-restart' },
  held: { alias: 'Crombolo.MemoryRestartHeld', kind: 'memory-restart-held' },
}

/** What the back office's banner says in each state: approved words. */
export const MEMORY_WORDS: Readonly<Record<Exclude<MemoryState, 'ok'>, string>> = {
  close: 'The site is close to its memory limit.',
  short: 'The site is short of memory. Previews and background jobs are paused.',
  held: 'The site is short of memory. It needs a larger instance.',
}

/** What whoever runs the process gives, and what a test gives in its place. */
export interface MemoryHooks {
  /** Stops taking requests, finishes those in hand and exits. */
  restart?: () => void
  /** Bytes held now, in place of reading them. */
  used?: () => number | Promise<number>
  now?: () => number
}

export interface SiteMemoryOptions extends MemoryHooks {
  db: Db
  config: Pick<CromboloConfig, 'memory'>
  nodeId: string
  /** While it stands aside for an upgrade, nothing is written (story 636). */
  holding: () => boolean
  /** Whether a request has been in hand for long. */
  busy: () => boolean
  extensions: () => readonly ExtensionProcess[]
  dropCaches: () => void
  resumeJobs: () => void
  /** The event outbox has work. */
  dispatch: () => void
}

/** What a server adds to a node: the workspaces' processes, and its own caches. */
export interface MemoryPreviews {
  pids(): number[]
  /** Stops every one and starts none, or lets them start again. */
  pause(off: boolean): Promise<void>
}

export interface SiteMemory extends MemoryWatch {
  /** Whether previews and the jobs that can wait are off. */
  paused(): boolean
  /** What `/health` says of it. */
  health(): { degraded: boolean; memory: MemoryReport }
  addPreviews(previews: MemoryPreviews | undefined, dropCaches: () => void): void
  /** What is free of the limit now; undefined where it can't be read. */
  room(): Promise<{ limitMb: number; freeMb: number } | undefined>
}

export function createSiteMemory(options: SiteMemoryOptions): SiteMemory | undefined {
  const { db, nodeId } = options
  const settings = options.config.memory
  if (settings.limitMb === undefined) return undefined
  const limitMb = settings.limitMb
  const container = containerMemory()
  let previews: MemoryPreviews | undefined
  const drops = [options.dropCaches]
  let paused = false

  const used = async () => {
    if (options.used) return options.used()
    if (container) return container.held()
    const started = [
      ...(previews?.pids() ?? []),
      ...options.extensions().flatMap((extension) => extension.pid ?? []),
    ]
    return process.memoryUsage().rss + (await residentOf(started))
  }

  const watch = createMemoryWatch({
    limitMb,
    warnPercent: settings.warnPercent,
    shedPercent: settings.shedPercent,
    supervised: settings.supervised,
    restartAfterMs: settings.restartMinutes * 60_000,
    restartEveryMs: settings.restartEveryMinutes * 60_000,
    used,
    async pause(off) {
      paused = off
      await previews?.pause(off)
      if (!off) options.resumeJobs()
    },
    free() {
      for (const drop of drops) drop()
      Bun.gc(true)
    },
    giveUp: [
      async () => {
        for (const extension of options.extensions()) if (await extension.rest()) return true
        return false
      },
    ],
    busy: options.busy,
    claimRestart: async (everyMs) =>
      !options.holding() &&
      (await claimMemoryRestart(db, everyMs, new Date(options.now?.() ?? Date.now()))),
    ...(options.restart ? { restart: options.restart } : {}),
    async report(report) {
      if (!options.holding()) await writeMemoryStanding(db, { nodeId, ...report })
    },
    async announce(event, report) {
      if (options.holding()) return
      const { alias, kind } = WEBHOOKS[event]
      const webhook: WebhookFacts = {
        alias,
        key: nodeId,
        memory: {
          server: nodeId,
          limitMb: report.limitMb,
          usedMb: report.usedMb,
          paused: report.paused,
        },
      }
      await new ContentEventRepository(db).record({
        kind,
        entityType: 'Site',
        entityKey: null,
        facts: { v: 1, webhook },
        actor: { kind: 'system', name: 'memory', userKey: null },
      })
      options.dispatch()
    },
    ...(options.now ? { now: options.now } : {}),
  })

  return {
    report: watch.report,
    check: () => watch.check(),
    start() {
      void pruneMemoryStandings(db).catch(() => {})
      watch.start()
    },
    async stop() {
      await watch.stop()
      if (!options.holding()) await forgetMemoryStanding(db, nodeId).catch(() => {})
    },
    paused: () => paused,
    health() {
      const memory = watch.report()
      return { degraded: memory.state === 'short' || memory.state === 'held', memory }
    },
    addPreviews(added, dropCaches) {
      previews = added
      drops.push(dropCaches)
    },
    async room() {
      const held = await used()
      return Number.isFinite(held)
        ? { limitMb, freeMb: Math.floor(limitMb - held / (1024 * 1024)) }
        : undefined
    },
  }
}
