/**
 * Keeps a site under its memory limit (story 699). Past the warning it says so; past the shed
 * threshold it gives up what can wait, in order, until it is back under; still over with nothing
 * left to give up, it asks for one clean restart, where a supervisor starts it again and a restart
 * would help. docs/operations.md, "When a site is short of memory".
 */
import type { MemoryState } from '@crombolo/data'
import { logger } from './logging.ts'

const MB = 1024 * 1024
/** Under the warning for this long, it has recovered. */
export const RECOVERED_AFTER_MS = 60_000
/** Caches are dropped, and a collection made, at most this often while it stays short. */
const FREE_EVERY_MS = 30_000
/** Told that a restart was made lately, it asks again after this long. */
const ASK_AGAIN_MS = 60_000

/** What a site short of memory has off until it recovers. */
export const MEMORY_PAUSES = ['previews', 'background jobs'] as const

export interface MemoryReport {
  state: MemoryState
  limitMb: number
  usedMb: number
  since: string
  paused: string[]
}

export type MemoryEvent = 'short' | 'recovered' | 'restart' | 'held'

export interface MemoryWatchOptions {
  limitMb: number
  warnPercent: number
  shedPercent: number
  /** Whether a supervisor starts the site again once it exits. */
  supervised: boolean
  /** How long over, all given up, before a restart; over within as long of starting, none is made. */
  restartAfterMs: number
  restartEveryMs: number
  /** Bytes the site holds now. */
  used: () => number | Promise<number>
  /** Stops every preview and the jobs that can wait, or lets them run again. */
  pause: (off: boolean) => void | Promise<void>
  /** Drops the caches and collects. */
  free: () => void
  /** Each gives up one thing, in this order, and says whether there was one. */
  giveUp: ReadonlyArray<() => Promise<boolean>>
  /** Whether something in hand has taken long enough that a restart waits for it. */
  busy?: () => boolean
  /** Takes the site's turn to restart; false when one was taken within `everyMs`. */
  claimRestart: (everyMs: number) => Promise<boolean>
  /** Stops taking requests, finishes those in hand and exits; absent, it never restarts. */
  restart?: () => void
  /** Told of each state it comes to, and each reading once a minute. */
  report?: (report: MemoryReport) => Promise<void>
  /** Told once of each change a webhook hears of. */
  announce?: (event: MemoryEvent, report: MemoryReport) => Promise<void>
  intervalMs?: number
  now?: () => number
}

export interface MemoryWatch {
  report(): MemoryReport
  /** Reads the memory and does what follows; the timer calls this too. */
  check(): Promise<void>
  start(): void
  stop(): Promise<void>
}

export function createMemoryWatch(options: MemoryWatchOptions): MemoryWatch {
  const log = logger('memory')
  const now = options.now ?? Date.now
  const shedAt = (options.limitMb * MB * options.shedPercent) / 100
  const warnAt = Math.min(shedAt, (options.limitMb * MB * options.warnPercent) / 100)
  const startedAt = now()
  let state: MemoryState = 'ok'
  let since = startedAt
  let used = 0
  /** Since when it has been under the warning, over it with nothing left to give up, and short. */
  let under: number | undefined
  let spent: number | undefined
  let shortSince = 0
  let freedAt = Number.NEGATIVE_INFINITY
  let askedAt = Number.NEGATIVE_INFINITY
  let reportedAt = Number.NEGATIVE_INFINITY
  let restarting = false
  let stopped = false
  let checking: Promise<void> | undefined
  let timer: ReturnType<typeof setInterval> | undefined

  const report = (): MemoryReport => ({
    state,
    limitMb: options.limitMb,
    usedMb: Math.round(used / MB),
    since: new Date(since).toISOString(),
    paused: state === 'short' || state === 'held' ? [...MEMORY_PAUSES] : [],
  })
  const read = async () => {
    used = await options.used()
    return used
  }
  const tell = async () => {
    reportedAt = now()
    await options
      .report?.(report())
      .catch((error: unknown) => log.warning('Could not say how memory stands: {error}', { error }))
  }
  const announce = (event: MemoryEvent, said = report()) =>
    options
      .announce?.(event, said)
      .catch((error: unknown) =>
        log.warning('Could not announce how memory stands: {error}', { error }),
      )
  /** `first` runs once the state is set: what cannot wait for it to be told. */
  const become = async (next: MemoryState, first?: () => Promise<void>) => {
    state = next
    since = now()
    const said = report()
    const { limitMb, usedMb } = said
    await first?.()
    log[next === 'ok' ? 'info' : 'warning'](
      {
        ok: 'Memory is back under the warning: {usedMb} of {limitMb} MB',
        close: 'Close to the memory limit: {usedMb} of {limitMb} MB',
        short: 'Short of memory: {usedMb} of {limitMb} MB. Previews and background jobs are paused',
        held: 'Short of memory: {usedMb} of {limitMb} MB, and a restart would not help',
      }[next],
      { limitMb, usedMb },
    )
    await tell()
    return said
  }

  /** Gives things up in turn until it is under the shed threshold, or nothing is left. */
  const shed = async () => {
    if (now() - freedAt >= FREE_EVERY_MS) {
      freedAt = now()
      options.free()
      await read()
    }
    for (const giveUp of options.giveUp)
      while (used >= shedAt && !stopped && (await giveUp())) await read()
    spent = used >= shedAt ? (spent ?? now()) : undefined
  }

  const hold = async () => {
    if (state === 'held') return
    await become('held')
    await announce('held')
  }

  const restartIfItHelps = async () => {
    if (!options.supervised || !options.restart || stopped) return
    if (spent === undefined || now() - spent < options.restartAfterMs) return
    if (shortSince - startedAt < options.restartAfterMs) return hold()
    if (options.busy?.() || now() - askedAt < ASK_AGAIN_MS) return
    askedAt = now()
    if (!(await options.claimRestart(options.restartEveryMs))) return hold()
    restarting = true
    log.warning('Still short of memory: restarting', {})
    await announce('restart')
    options.restart()
  }

  const look = async () => {
    await read()
    if (!Number.isFinite(used)) return
    under = used < warnAt ? (under ?? now()) : undefined
    const recovered = under !== undefined && now() - under >= RECOVERED_AFTER_MS
    if (state === 'ok' || state === 'close') {
      if (used >= shedAt) {
        shortSince = now()
        // Announced with what it held as it came to this, not once it had given things up.
        await announce(
          'short',
          await become('short', async () => {
            await options.pause(true)
            await read()
            await shed()
          }),
        )
      } else if (state === 'ok' && used >= warnAt) await become('close')
      else if (state === 'close' && recovered) await become('ok')
    } else if (recovered) {
      await options.pause(false)
      spent = undefined
      await become('ok')
      await announce('recovered')
    } else {
      await shed()
      await restartIfItHelps()
    }
    if (now() - reportedAt >= 60_000) await tell()
  }

  return {
    report,
    async check() {
      if (stopped || restarting) return
      checking ??= look()
        .catch((error: unknown) => log.warning('Memory could not be read: {error}', { error }))
        .finally(() => {
          checking = undefined
        })
      await checking
    },
    start() {
      if (timer || stopped) return
      timer = setInterval(() => void this.check(), options.intervalMs ?? 5_000)
      timer.unref()
      // At once, so what this server's name said before it started is not told of it.
      void this.check()
    },
    async stop() {
      stopped = true
      if (timer) clearInterval(timer)
      timer = undefined
      await checking
    },
  }
}
