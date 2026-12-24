/**
 * Runs `crombolo` for a test and answers its output, its errors and its exit code
 * (story 776). A test file's commands share one child process, which loads the CLI
 * again for each (`command-child.ts`); docs/testing.md says which start their own.
 */
import {
  closeSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  rmSync,
  writeSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ROOT } from '../../scripts/packages.ts'

export const BIN = join(ROOT, 'packages/cli/bin/crombolo.ts')
const CHILD = join(import.meta.dir, 'command-child.ts')

export interface Ran {
  code: number
  out: string
  err: string
}

export interface RunOptions {
  cwd?: string
  /** All of its environment; the test's own when absent. */
  env?: Record<string, string | undefined>
  /** What it reads on standard input: nothing when absent. */
  stdin?: string
  /** How long it may take, in milliseconds. */
  limit?: number
  /** Starts a process for it alone, as a person's shell does. */
  own?: boolean
}

const LIMIT = 90_000
/** How long a command's child may take to come to rest once the command has exited. */
const REST = 500

/** Commands that stay running, or read standard input. */
const STAYS = new Set(['start', 'mcp'])
/** What Bun reads from the environment once, as a process starts. */
const AT_START =
  /^(BUN_.*|NODE_.*|LD_.*|SSL_.*|TZ|LANG|LC_.*|HOME|PATH|TMPDIR|TERM|COLORTERM|(NO|FORCE)_COLOR|(HTTPS?|NO|ALL)_PROXY)$/i

const cutShort = (args: readonly string[], limit: number, late: boolean, err: string) =>
  new Error(
    `crombolo ${args.join(' ')} ${late ? `did not end in ${limit / 1000} s` : 'ended its process'}. ${err.slice(-4000)}`,
  )

/** How a command ended, and how much it had written by then. */
type Ended = { code: number; out: number; err: number }
type Message = Ended | { ready: true }

class Child {
  private readonly dir = mkdtempSync(join(tmpdir(), 'crombolo-command-'))
  private readonly proc: Bun.Subprocess
  private readonly channel: number
  private unread = ''
  private from = { out: 0, err: 0 }
  busy = false
  over = false

  constructor(
    readonly key: string,
    cwd: string,
    env: Record<string, string>,
  ) {
    const out = openSync(join(this.dir, 'out'), 'a')
    const err = openSync(join(this.dir, 'err'), 'a')
    this.proc = Bun.spawn([process.execPath, CHILD], {
      cwd,
      env,
      stdio: ['ignore', out, err, 'pipe'],
    })
    this.proc.unref()
    closeSync(out)
    closeSync(err)
    this.channel = this.proc.stdio[3] as number
  }

  send(args: readonly string[], cwd: string, env: Record<string, string>): void {
    this.busy = true
    const bytes = Buffer.from(`${JSON.stringify({ args, cwd, env })}\n`)
    for (let at = 0; at < bytes.length; ) {
      try {
        at += writeSync(this.channel, bytes, at)
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EAGAIN') {
          this.over = true
          return
        }
        Bun.sleepSync(1)
      }
    }
  }

  /** What the child has said since last asked; `over` once it has gone. */
  private heard(): Message | undefined {
    const buffer = Buffer.alloc(4096)
    while (!this.over && !this.unread.includes('\n')) {
      try {
        const read = readSync(this.channel, buffer, 0, buffer.length, null)
        if (read === 0) this.over = true
        this.unread += buffer.toString('utf8', 0, read)
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'EAGAIN') return undefined
        this.over = true
      }
    }
    const end = this.unread.indexOf('\n')
    if (end < 0) return undefined
    const line = this.unread.slice(0, end)
    this.unread = this.unread.slice(end + 1)
    return JSON.parse(line) as Message
  }

  private text(name: 'out' | 'err', to?: number): string {
    return readFileSync(join(this.dir, name)).subarray(this.from[name], to).toString()
  }

  /** Yields while the command runs, then returns what it did. */
  *answer(args: readonly string[], limit: number): Generator<void, Ran> {
    const started = performance.now()
    let message = this.heard()
    while (!message) {
      const late = performance.now() - started > limit
      if (this.over || late) {
        const said = this.text('err')
        this.stop()
        throw cutShort(args, limit, late, said)
      }
      yield
      message = this.heard()
    }
    const { code, out, err } = message as Ended
    const ran = { code, out: this.text('out', out), err: this.text('err', err) }
    this.from = { out, err }
    // It has exited; what it left running decides whether another may follow it here.
    const exited = performance.now()
    while (!this.over && !this.heard()) {
      if (performance.now() - exited > REST) this.over = true
      else yield
    }
    if (this.over) this.stop()
    this.busy = false
    return ran
  }

  stop(): void {
    this.over = true
    this.proc.kill('SIGKILL')
    rmSync(this.dir, { recursive: true, force: true })
  }
}

const children = new Set<Child>()
let file = ''

function childFor(cwd: string, env: Record<string, string>): Child {
  if (file !== Bun.main) {
    for (const child of children) child.stop()
    children.clear()
    file = Bun.main
  }
  const key = JSON.stringify(
    Object.entries(env)
      .filter(([name]) => AT_START.test(name))
      .sort(([a], [b]) => (a < b ? -1 : 1)),
  )
  for (const child of children) {
    if (child.over) children.delete(child)
    else if (!child.busy && child.key === key) return child
  }
  const child = new Child(key, cwd, env)
  children.add(child)
  return child
}
process.on('exit', () => {
  for (const child of children) child.stop()
})

function given(options: RunOptions): { cwd: string; env: Record<string, string> } {
  const env: Record<string, string> = {}
  for (const [name, value] of Object.entries(options.env ?? process.env))
    if (value !== undefined) env[name] = value
  return { cwd: options.cwd ?? process.cwd(), env }
}

/** Whether a command has to start the real one: Bun reads these as a process starts. */
function startsItsOwn(args: readonly string[], options: RunOptions): boolean {
  return (
    options.own === true ||
    Bun.env.CROMBOLO_TEST_OWN_START === '1' ||
    options.stdin !== undefined ||
    STAYS.has(args[0] ?? '') ||
    readdirSync(options.cwd ?? process.cwd()).some(
      (name) => name === '.env' || name.startsWith('.env.') || name === 'bunfig.toml',
    )
  )
}

/** How to start the real one. */
function alone(options: RunOptions) {
  return {
    ...given(options),
    stdin: options.stdin === undefined ? 'ignore' : new TextEncoder().encode(options.stdin),
    stdout: 'pipe',
    stderr: 'pipe',
    timeout: options.limit ?? LIMIT,
    killSignal: 'SIGKILL',
  } as const
}

function begin(args: readonly string[], options: RunOptions): Generator<void, Ran> {
  const { cwd, env } = given(options)
  let child = childFor(cwd, env)
  child.send(args, cwd, env)
  if (child.over) {
    // It went while it was waiting, as when `bun test` stops what a timed out test left.
    child = childFor(cwd, env)
    child.send(args, cwd, env)
  }
  return child.answer(args, options.limit ?? LIMIT)
}

/** Runs a command, this process waiting: nothing here answers it meanwhile. */
export function command(args: readonly string[], options: RunOptions = {}): Ran {
  if (startsItsOwn(args, options)) {
    const given = alone(options)
    const proc = Bun.spawnSync(['bun', BIN, ...args], given)
    const [out, err] = [proc.stdout.toString(), proc.stderr.toString()]
    if (proc.signalCode) throw cutShort(args, given.timeout, proc.exitedDueToTimeout === true, err)
    return { code: proc.exitCode, out, err }
  }
  const running = begin(args, options)
  for (;;) {
    const { done, value } = running.next()
    if (done) return value
    Bun.sleepSync(1)
  }
}

/** Runs a command beside this process, whose own server can answer it. */
export async function commandBeside(
  args: readonly string[],
  options: RunOptions = {},
): Promise<Ran> {
  if (startsItsOwn(args, options)) {
    const given = alone(options)
    const started = performance.now()
    const proc = Bun.spawn(['bun', BIN, ...args], given)
    const [out, err, code] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
      proc.exited,
    ])
    if (proc.signalCode)
      throw cutShort(args, given.timeout, performance.now() - started >= given.timeout, err)
    return { code, out, err }
  }
  const running = begin(args, options)
  for (;;) {
    const { done, value } = running.next()
    if (done) return value
    await Bun.sleep(1)
  }
}
