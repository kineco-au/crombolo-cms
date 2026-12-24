/**
 * The process a test file's commands share (`command.ts`). Each is the CLI's own entry
 * point, loaded again with the CLI and the site's files. The packages under the CLI stay
 * loaded, what they keep in a module put back (`command-state.ts`), as are the environment,
 * folder, exit code, listeners, timers and globals. A command that leaves a file or a
 * connection open is the last one here.
 */
import { fstatSync, readdirSync, readFileSync, readSync, writeSync } from 'node:fs'
import { join } from 'node:path'
import { resetSync } from '../../packages/server/node_modules/@logtape/logtape'
import { ROOT } from '../../scripts/packages.ts'
import { collectionKeeper, KEEPERS, KEEPS_STATE, type Keeper, toldOf } from './command-state.ts'

const BIN = join(ROOT, 'packages/cli/bin/crombolo.ts')
const CHANNEL = 3
/** Each command's modules stay in memory; past this the next one starts a process. */
const MOST_MEMORY = 900 * 1024 * 1024
/** What stays loaded: packages that take a process for one command are the CLI's and oclif. */
const STAYS_LOADED = (path: string) =>
  path.startsWith(join(ROOT, 'tests/support/')) ||
  path.startsWith(join(ROOT, 'scripts/')) ||
  /\/packages\/(?!cli\/)[^/]+\/src\//.test(path) ||
  /\/node_modules\/(?!@oclif\/|@crombolo\/)(@[^/]+\/)?[^/]+\/(?!.*\/node_modules\/)/.test(path)

class Exited extends Error {}

const say = (message: object) => writeSync(CHANNEL, `${JSON.stringify(message)}\n`)

let count = 0
/** Holds the process open while the command's own code is waiting, as Bun holds one for its entry point. */
let waiting: Timer | undefined
let command: { ended: boolean; settled: boolean } | undefined

/** The next command, waited for with the process at rest; undefined once the tests are over. */
function next(): { args: string[]; cwd: string; env: Record<string, string> } | undefined {
  const buffer = Buffer.alloc(65_536)
  const parts: Buffer[] = []
  for (;;) {
    try {
      const read = readSync(CHANNEL, buffer, 0, buffer.length, null)
      if (read === 0) return undefined
      parts.push(Buffer.from(buffer.subarray(0, read)))
      if (buffer[read - 1] === 10) return JSON.parse(Buffer.concat(parts).toString())
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EAGAIN') return undefined
      Bun.sleepSync(1)
    }
  }
}

const emitters = [process, process.stdout, process.stderr] as NodeJS.EventEmitter[]
const listening = () =>
  emitters.map((emitter) => new Map(emitter.eventNames().map((n) => [n, emitter.rawListeners(n)])))

/** Files, pipes and connections open now: what a process closes by ending. */
function open(): Set<number> {
  const found = new Set<number>()
  for (const name of readdirSync('/dev/fd')) {
    try {
      const stat = fstatSync(Number(name))
      if (stat.isFile() || stat.isSocket() || stat.isFIFO()) found.add(Number(name))
    } catch {}
  }
  return found
}

const setsInterval = globalThis.setInterval
const holdOpen = () => setsInterval(() => {}, 60_000)
const timers = new Set<Timer>()
for (const name of ['setTimeout', 'setInterval', 'setImmediate'] as const) {
  const real = globalThis[name] as (...args: unknown[]) => Timer
  globalThis[name] = Object.assign((...args: unknown[]) => {
    const timer = real(...args)
    timers.add(timer)
    return timer
  }, real) as never
}
// A connection kept for the next request would outlive the command that made it.
const fetched = globalThis.fetch
globalThis.fetch = Object.assign(
  (input: Parameters<typeof fetch>[0], init?: RequestInit) =>
    fetched(input as Request, { ...init, keepalive: false }),
  fetched,
) as typeof fetch

/** The command is over, whatever it still has running. */
function ended(code: number): void {
  if (!command || command.ended) return
  command.ended = true
  clearInterval(waiting)
  for (const listener of process.listeners('exit'))
    if (!atRest.listeners[0]?.get('exit')?.includes(listener)) listener.call(process, code)
  say({ code, out: fstatSync(1).size, err: fstatSync(2).size })
}

process.exit = ((code?: number) => {
  ended(Number(code ?? process.exitCode ?? 0))
  throw new Exited()
}) as typeof process.exit

const keepers: Keeper[] = []
const keep = (keeper: Keeper) => {
  keeper.take()
  keepers.push(keeper)
}
Bun.plugin({
  name: 'what a package keeps in a module',
  setup(build) {
    const files = KEEPS_STATE.map((file) => file.replaceAll('.', '\\.')).join('|')
    build.onLoad({ filter: new RegExp(`/(${files})$`) }, ({ path }) => ({
      contents: toldOf(readFileSync(path, 'utf8')),
      loader: 'ts',
    }))
  },
})
Object.assign(globalThis, {
  [KEEPERS]: {
    collection: (held: Parameters<typeof collectionKeeper>[0]) => keep(collectionKeeper(held)),
    variable: (read: () => unknown, write: (was: unknown) => void) => {
      let was: unknown
      keep({
        take: () => {
          was = read()
        },
        back: () => write(was),
      })
    },
  },
})
const { loadCli } = await import('../../packages/cli/src/load.ts')
await loadCli()

const atRest = {
  listeners: [] as Map<string | symbol, unknown[]>[],
  globals: [globalThis, console].map(
    (of) => [of, Object.getOwnPropertyDescriptors(of)] as [object, PropertyDescriptorMap],
  ),
  open: new Set<number>(),
}

function unload(): void {
  for (const path of Object.keys(require.cache))
    if (path.startsWith('/') && !STAYS_LOADED(path)) delete require.cache[path]
}

function putBack(): void {
  for (const timer of timers) clearTimeout(timer)
  timers.clear()
  emitters.forEach((emitter, i) => {
    for (const name of emitter.eventNames())
      for (const listener of emitter.rawListeners(name))
        if (!atRest.listeners[i]?.get(name)?.includes(listener))
          emitter.removeListener(name, listener as () => void)
  })
  for (const [of, was] of atRest.globals) {
    for (const key of Reflect.ownKeys(of)) if (!(key in was)) Reflect.deleteProperty(of, key)
    for (const key of Reflect.ownKeys(was)) {
      const now = Object.getOwnPropertyDescriptor(of, key)
      const before = was[key as string] as PropertyDescriptor
      if (now?.value !== before.value || now?.get !== before.get)
        Object.defineProperty(of, key, before)
    }
  }
  // Not undefined, which Bun ignores.
  process.exitCode = 0
  for (const keeper of keepers) keeper.back()
  resetSync()
  unload()
}

const leftOpen = () => [...open()].some((fd) => !atRest.open.has(fd))

process.on('beforeExit', () => {
  if (command) {
    ended(Number(process.exitCode ?? 0))
    putBack()
    if (leftOpen()) Bun.gc(true)
    if (!command.settled || leftOpen() || process.memoryUsage.rss() > MOST_MEMORY)
      process.reallyExit(0)
    say({ ready: true })
  }
  const asked = next()
  if (!asked) process.reallyExit(0)
  const running = { ended: false, settled: false }
  command = running
  process.chdir(asked.cwd)
  for (const name of Object.keys(process.env)) if (!(name in asked.env)) delete process.env[name]
  Object.assign(process.env, asked.env)
  process.argv = [process.execPath, BIN, ...asked.args]
  waiting = holdOpen()
  // A name of its own each time: Bun keeps a module that ended by throwing, as an exit here does.
  import(`${BIN}?${++count}`)
    .catch((error) => {
      if (!(error instanceof Exited)) throw error
    })
    .finally(() => {
      running.settled = true
      clearInterval(waiting)
    })
})
// One module may set another's as it loads, so each is noted once all have.
for (const keeper of keepers) keeper.take()
unload()
atRest.listeners = listening()
atRest.open = open()
