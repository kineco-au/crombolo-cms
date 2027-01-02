/**
 * `crombolo start` as the supervisor of its own server (story 241). The server
 * runs as a child process; a restart starts a new child beside it on the same
 * port (`reusePort`), switches to it once it is serving, then stops the old
 * one, so a restart is never an outage and a new server that fails to boot
 * leaves the old one serving. A small instance has no room for two, so there the
 * old one stops first (story 718). docs/operations.md, "Restarting".
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { totalmem } from 'node:os'
import { dirname, join } from 'node:path'
import { packagesMissing } from '@crombolo/server/packages-wait'
import type { Subprocess } from 'bun'

/** Set on the server child, so `start` serves instead of supervising. */
export const CHILD_ENV = 'CROMBOLO_SUPERVISED_CHILD'
/** Set on a child started by a restart: it boots before it listens, and does not retry. */
export const RESTART_ENV = 'CROMBOLO_SUPERVISED_RESTART'

/** Where a running supervisor says who it is, under the site's directory. */
export const SUPERVISOR_FILE = join('.crombolo', 'supervisor.json')
/** The outcome of the last restart, under the site's directory. */
export const RESTART_FILE = join('.crombolo', 'restart.json')

/** How long a restarted server gets to boot before the old one is kept. */
const READY_MS = 120_000
/** How long the old server keeps serving once the new one is up, so in-flight answers finish. */
const HANDOVER_MS = 1_000
/** How long a stop gets before the children are killed. */
const STOP_MS = 12_000
/** How long a server that stops first gets for the answers in hand, and then to close. */
const LEAVE_MS = 25_000

export interface SupervisorRecord {
  pid: number
  /** The server child serving now. */
  child: number
  port: number
  startedAt: string
}

export interface RestartRecord {
  at: string
  ok: boolean
  reason?: string
  /** Nothing serves: the old server had stopped, and the new one did not start. */
  stopped?: boolean
}

type Outcome = Omit<RestartRecord, 'at'>

const STOPPING = 'the site is stopping'

/** What a child says to its supervisor, and the supervisor's answer. */
export type ChildMessage = { type: 'ready'; port: number } | { type: 'restart'; id: number }
export type SupervisorMessage =
  | { type: 'restarted'; id: number; ok: boolean; reason?: string }
  /** The server that asked stops first; restart.json, written after `at`, says how it went. */
  | { type: 'restarting'; id: number; at: string }
  /** Take no more requests, finish those in hand, and exit. */
  | { type: 'leave' }
  /** A newer server serves on this port: take no new connections, and finish those open. */
  | { type: 'retire' }

export const isSupervisedChild = (): boolean => Bun.env[CHILD_ENV] === '1'
export const isRestartChild = (): boolean => Bun.env[RESTART_ENV] === '1'

/**
 * Whether a command line is a `start` that only supervises, so nothing else of the command
 * line need load. `--from` makes the site first, in this process; what is wrong with the
 * flags, the child says.
 */
export const supervisesAlone = (args: readonly string[]): boolean =>
  args[0] === 'start' &&
  !isSupervisedChild() &&
  !args.some((arg) => arg === '--from' || arg.startsWith('--from='))

const writeJson = (file: string, value: unknown) => {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`)
}

/** The supervisor running for a site, when one is. */
export function readSupervisor(siteDir: string): SupervisorRecord | undefined {
  const file = join(siteDir, SUPERVISOR_FILE)
  if (!existsSync(file)) return undefined
  try {
    const record = JSON.parse(readFileSync(file, 'utf8')) as SupervisorRecord
    process.kill(record.pid, 0)
    return record
  } catch {
    return undefined
  }
}

/** The last restart's outcome, when there has been one. */
export function readRestart(siteDir: string): RestartRecord | undefined {
  const file = join(siteDir, RESTART_FILE)
  if (!existsSync(file)) return undefined
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as RestartRecord
  } catch {
    return undefined
  }
}

/**
 * The arguments a server child runs with. `--from` made the site already, in
 * the supervisor, so a child only serves it; a restart never resets the
 * administrator's password, as a first development start does.
 */
export function childArgv(argv: readonly string[], restart: boolean, made: boolean): string[] {
  const valued = new Set(['--from', '--name'])
  const bare = new Set(['--postgres', '--no-install', '--allow-missing-media'])
  const out: string[] = []
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] as string
    const flag = arg.split('=')[0] as string
    if (made && valued.has(flag)) {
      if (!arg.includes('=')) i++
      continue
    }
    if (made && bare.has(arg)) continue
    out.push(arg)
  }
  if ((restart || made) && !out.includes('--keep-admin')) out.push('--keep-admin')
  return out
}

/** The most memory a site may have for its server's heap to be sized for it. */
const SMALL_MB = 1_024

/**
 * On an instance of a gigabyte or less, the server's heap is sized for half of it: the
 * runtime sizes it by the machine's memory, not the container's, and the rest of the site
 * needs the other half (story 698, docs/operations.md, "The memory a site needs").
 */
export function heapSizing(
  bytes: number,
  env: Record<string, string | undefined> = Bun.env,
): Record<string, string> {
  if (!(bytes > 0) || bytes > SMALL_MB * 1024 * 1024 || env.BUN_JSC_forceRAMSize) return {}
  return { BUN_JSC_forceRAMSize: String(Math.floor(bytes / 2)) }
}

/**
 * Whether there is no room for two servers at once, so a restart stops the old one first:
 * a site with a gigabyte or less, by its container's limit, else the one it is told.
 */
export function stopsFirst(
  bytes: number,
  env: Record<string, string | undefined> = Bun.env,
  machine = totalmem(),
): boolean {
  const mb =
    bytes > 0 && bytes < machine ? bytes / 1024 / 1024 : Number(env.CROMBOLO_MEMORY_LIMIT_MB)
  return mb > 0 && mb <= SMALL_MB
}

/** The last lines a child wrote to stderr, which say why it did not start. */
function tailOf(text: string): string {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(-5)
    .join(' / ')
}

interface Child {
  proc: Subprocess<'inherit' | 'ignore', 'inherit', 'pipe'>
  stderr: string
  /** Once all it wrote to stderr has been passed on. */
  drained: Promise<void>
  ready: Promise<number | undefined>
}

/**
 * Supervises the server until a signal stops it, or the serving child exits
 * on its own, whose exit code it leaves with.
 */
export async function supervise(argv: readonly string[], siteDir: string, made: boolean) {
  const bin = argv[0] as string
  const args = argv.slice(1)
  let port = 0
  let current: Child | undefined
  let replacing: Child | undefined
  let stopping = false
  let restarting: Promise<Outcome> | undefined
  const alone = stopsFirst(process.constrainedMemory())
  const retired = new Set<Subprocess>()
  const leaving = new AbortController()

  /** Before a server reads the site's code: the packages of what was published, where they wait. */
  const packagesFirst = async () => {
    if (!packagesMissing(siteDir)) return
    // Loaded only where something waits: it costs this process, which stays, some 30 MB.
    const why = await import('@crombolo/server/folder-install')
      .then((install) => install.installBeforeStart(siteDir, { signal: leaving.signal }))
      .catch(String)
    if (why && !stopping) process.stderr.write(`crombolo: ${why}\n`)
  }

  const spawnChild = (asRestart: boolean): Child => {
    let readied: (port: number | undefined) => void = () => {}
    const ready = new Promise<number | undefined>((resolve) => {
      readied = resolve
    })
    const child: Child = {
      proc: undefined as never,
      stderr: '',
      drained: Promise.resolve(),
      ready,
    }
    child.proc = Bun.spawn([process.execPath, bin, ...childArgv(args, asRestart, made)], {
      env: {
        ...process.env,
        ...heapSizing(process.constrainedMemory()),
        [CHILD_ENV]: '1',
        ...(asRestart ? { [RESTART_ENV]: '1', PORT: String(port) } : {}),
      },
      stdin: asRestart ? 'ignore' : 'inherit',
      stdout: 'inherit',
      stderr: 'pipe',
      ipc(message: ChildMessage) {
        if (message.type === 'ready') readied(message.port)
        if (message.type !== 'restart') return
        const { id } = message
        if (alone && !stopping) {
          tell(child, { type: 'restarting', id, at: new Date().toISOString() })
          void restart()
        } else
          void restart().then(({ ok, reason }) =>
            tell(child, { type: 'restarted', id, ok, ...(reason ? { reason } : {}) }),
          )
      },
    })
    child.drained = (async () => {
      const decoder = new TextDecoder()
      for await (const chunk of child.proc.stderr) {
        process.stderr.write(chunk)
        child.stderr = (child.stderr + decoder.decode(chunk)).slice(-8_192)
      }
    })()
    void child.proc.exited.then(() => readied(undefined))
    return child
  }

  /** Says something to a server, which may have gone; the outcome is in restart.json as well. */
  const tell = (child: Child, message: SupervisorMessage) => {
    try {
      child.proc.send(message)
    } catch {}
  }

  const record = () => {
    if (!current) return
    const now: SupervisorRecord = {
      pid: process.pid,
      child: current.proc.pid,
      port,
      startedAt: new Date().toISOString(),
    }
    writeJson(join(siteDir, SUPERVISOR_FILE), now)
  }

  const leave = (code: number) => {
    rmSync(join(siteDir, SUPERVISOR_FILE), { force: true })
    process.exit(code)
  }

  /** Starts a new server and waits until it serves, or has failed. */
  const boot = async (): Promise<
    { next: Child; failed?: string } | { next?: undefined; failed: string }
  > => {
    await packagesFirst()
    if (stopping) return { failed: STOPPING }
    const next = spawnChild(true)
    replacing = next
    const timer = setTimeout(() => next.proc.kill('SIGKILL'), READY_MS)
    const ready = await next.ready
    clearTimeout(timer)
    replacing = undefined
    if (ready !== undefined && !stopping) return { next }
    next.proc.kill('SIGKILL')
    await Promise.all([next.proc.exited, next.drained])
    return {
      next,
      failed: stopping
        ? STOPPING
        : tailOf(next.stderr) || `the new server exited with code ${next.proc.exitCode}`,
    }
  }

  const serveWith = (next: Child) => {
    current = next
    record()
    watch(next)
  }

  /** The new server beside the old one, which goes once the new one serves. */
  const swap = async (): Promise<Outcome> => {
    const { next, failed } = await boot()
    if (!next || failed) return { ok: false, reason: failed ?? STOPPING }
    const old = current
    serveWith(next)
    if (old) {
      retired.add(old.proc)
      // Both listen on the port until the old one stops, and the kernel shares new
      // connections between them, so a request made once the restart is reported
      // could reach the server it replaced. It stops listening now, and goes once
      // the answers it has started are sent.
      tell(old, { type: 'retire' })
      setTimeout(() => old.proc.kill('SIGTERM'), HANDOVER_MS).unref()
      void old.proc.exited.then(() => retired.delete(old.proc))
    }
    return { ok: true }
  }

  /** The old server stopped, then the new one, where there is no room for both. */
  const stopThenStart = async (): Promise<Outcome> => {
    const old = current
    current = undefined
    if (old) {
      retired.add(old.proc)
      tell(old, { type: 'leave' })
      const timer = setTimeout(() => old.proc.kill('SIGKILL'), LEAVE_MS)
      await old.proc.exited
      clearTimeout(timer)
      retired.delete(old.proc)
    }
    if (stopping) return { ok: false, reason: STOPPING }
    const { next, failed } = await boot()
    if (next && !failed) {
      serveWith(next)
      return { ok: true }
    }
    if (!stopping) failedWith = next?.proc.exitCode || 1
    return { ok: false, reason: failed ?? STOPPING, stopped: true }
  }
  /** What to leave with, when a new server did not start and nothing is left serving. */
  let failedWith: number | undefined

  const restart = (): Promise<Outcome> => {
    restarting ??= (async () => {
      const outcome = await (alone ? stopThenStart() : swap())
      const result: RestartRecord = { at: new Date().toISOString(), ...outcome }
      writeJson(join(siteDir, RESTART_FILE), result)
      process.stderr.write(
        outcome.ok
          ? 'crombolo: restarted; the new server is serving.\n'
          : outcome.stopped
            ? `crombolo: the restart failed, and the site is stopped: ${outcome.reason}\n`
            : `crombolo: the restart failed, and the server that was running still is: ${outcome.reason}\n`,
      )
      if (failedWith !== undefined) leave(failedWith)
      return outcome
    })().finally(() => {
      restarting = undefined
    })
    return restarting
  }

  /** The serving child exiting by itself takes the supervisor with it, as the server did before. */
  const watch = (child: Child) => {
    void child.proc.exited.then(async (code) => {
      if (current !== child) return
      if (stopping) return
      await child.drained
      leave(code ?? 1)
    })
  }

  const stop = (signal: string) => {
    if (stopping) {
      for (const child of [current, replacing]) child?.proc.kill('SIGKILL')
      for (const proc of retired) proc.kill('SIGKILL')
      leave(130)
    }
    stopping = true
    leaving.abort()
    setTimeout(() => {
      for (const child of [current, replacing]) child?.proc.kill('SIGKILL')
      leave(130)
    }, STOP_MS).unref()
    for (const child of [current, replacing]) child?.proc.kill('SIGTERM')
    for (const proc of retired) proc.kill('SIGTERM')
    void (async () => {
      const code = current ? await current.proc.exited : 0
      await Promise.all([...retired].map((proc) => proc.exited))
      leave(signal === 'SIGINT' && code === 130 ? 130 : (code ?? 0))
    })()
  }
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => stop(signal))
  process.on('SIGHUP', () => {
    if (!stopping && current) void restart()
  })

  await packagesFirst()
  const first = spawnChild(false)
  current = first
  watch(first)
  const ready = await first.ready
  if (ready === undefined) return // It exited before serving; `watch` leaves with its code.
  port = ready
  record()
  // Serves until a signal, or the child, ends it.
  await new Promise(() => {})
}
