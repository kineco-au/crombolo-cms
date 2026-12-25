/**
 * The lines a developer render or a watched post writes (story 803). While one is under way, and
 * only then, the methods of `console` are wrapped: each does what it did, and a copy goes to the
 * recorder of the code that called it, by its async scope. docs/logging.md, "What a preview logged".
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import { formatWithOptions, stripVTControlCharacters } from 'node:util'
import {
  isInformation,
  LINES_KEPT,
  type ReportLine,
  type ReportLogs,
  type ReportText,
} from '@crombolo/common'
import { drawingsHere } from './developer-render.ts'

/** The longest a line is shown, in characters. */
export const MOST_LINE = 1_000
/** The longest one is looked through for what must be withheld; a longer one is held as too large. */
const MOST_READ = 20_000
/** What the lines of one page come to, for the site's and for Crombolo's information apart. */
const MOST_LINES = 100_000
/** How long one recorder listens at a time, for work that never ends. */
const LISTENS_MS = 5 * 60_000
/** How often a process sends on what its code has written. */
const SENT_EVERY_MS = 100

/** A line as it is recorded: its text whole, unless `length` says how long it was. */
export interface WrittenLine extends Pick<ReportLine, 'level' | 'from' | 'middleware'> {
  at: number
  text: string
  length?: number
  /** The drawings whose code was running, the innermost first. */
  drawings?: number[]
}

/** Lines on their way from another process, with how many there were of each kind. */
export interface WrittenLines {
  lines: WrittenLine[]
  site: number
  information: number
}

type Numbered = WrittenLine & { n: number }

/** The newest lines of one kind, by their number and their size. */
class Newest {
  lines: Numbered[] = []
  count = 0
  #size = 0

  constructor(private readonly most: number) {}

  add(line: Numbered): void {
    this.lines.push(line)
    this.#size += shownSize(line)
    while (this.lines.length > LINES_KEPT || (this.#size > this.most && this.lines.length > 1))
      this.#size -= shownSize(this.lines.shift() as Numbered)
  }

  clear(): void {
    this.lines = []
    this.count = 0
    this.#size = 0
  }
}

const shownSize = ({ text }: WrittenLine) => Math.min(text.length, MOST_LINE)

/** A line's text cut to a size. */
export const lineText = ({ text, length = text.length }: WrittenLine): ReportText =>
  length > MOST_LINE ? { $: 'text', start: text.slice(0, MOST_LINE), length } : text

interface Here {
  recorder: LineRecorder
  middleware?: string
}

const scopes = new AsyncLocalStorage<Here>()
/** How many recorders listen in this process: with none, nothing is asked and `console` is itself. */
let listening = 0
/** A line is being written by what is wrapped, which has it already. */
let writing = false

/** Where the code running now is recorded; undefined for any other. */
export function linesHere(): Here | undefined {
  if (listening === 0) return undefined
  const here = scopes.getStore()
  return here?.recorder.listens ? here : undefined
}

/** Runs what is no part of the page or the post it was started in, such as a job. */
export const outsideLines = <T>(run: () => T): T => (listening === 0 ? run() : scopes.exit(run))

/** Runs a middleware, whose lines go by its name. */
export function linesOfMiddleware<T>(middleware: string, run: () => T): T {
  const here = linesHere()
  return here ? scopes.run({ ...here, middleware }, run) : run()
}

/** Writes to the console what is recorded another way, such as the log's own lines. */
export function unheard(write: () => void): void {
  const before = writing
  writing = true
  try {
    write()
  } finally {
    writing = before
  }
}

/** Records a line of the code running now; nothing where it is not recorded. */
export function recordLine(from: WrittenLine['from'], level: WrittenLine['level'], said: string) {
  const here = linesHere()
  if (!here) return
  const text = stripVTControlCharacters(said)
  if (!text.trim()) return
  const drawings = drawingsHere()
  here.recorder.add({
    at: Date.now(),
    level,
    from,
    text: text.slice(0, MOST_READ),
    ...(text.length > MOST_READ ? { length: text.length } : {}),
    ...(drawings.length > 0 ? { drawings } : {}),
    ...(here.middleware ? { middleware: here.middleware } : {}),
  })
}

/** What one page or one post writes, for as long as it is asked to listen. */
export class LineRecorder {
  readonly #site: Newest
  readonly #information: Newest
  #listeners = 0
  #waiting = 0
  #next = 1
  #keeping: Promise<void> = Promise.resolve()
  /** Raised by whatever changes what `logs()` answers. */
  changes = 0
  /** Writes them again, once what they are kept with has been kept. */
  keep: (() => Promise<void>) | undefined

  constructor(
    most = MOST_LINES,
    private readonly listensMs = LISTENS_MS,
  ) {
    this.#site = new Newest(most)
    this.#information = new Newest(most)
  }

  get listens(): boolean {
    return this.#listeners > 0
  }

  add(line: WrittenLine): void {
    const kind = isInformation(line) ? this.#information : this.#site
    kind.count++
    kind.add({ ...line, n: this.#next++ })
    this.changes++
  }

  /** Those another process recorded, with how many it had let go of. */
  absorb({ lines, site, information }: WrittenLines, middleware?: string): void {
    for (const line of lines) this.add(middleware ? { ...line, middleware } : line)
    const own = lines.filter(isInformation).length
    this.#information.count += information - own
    this.#site.count += site - (lines.length - own)
  }

  /** Gives up what it has, for another process to have. */
  take(): WrittenLines {
    const all = [this.#site, this.#information] as const
    const lines = all.flatMap((kind) => kind.lines).sort((a, b) => a.n - b.n)
    const [site, information] = all.map((kind) => kind.count) as [number, number]
    for (const kind of all) kind.clear()
    return { lines: lines.map(({ n: _, ...line }) => line), site, information }
  }

  /** Runs work whose lines are its own, until the work ends. */
  async run<T>(work: () => Promise<T>, here: Omit<Here, 'recorder'> = {}): Promise<T> {
    const stop = this.#listen()
    try {
      return await scopes.run({ ...here, recorder: this }, work)
    } finally {
      stop()
    }
  }

  /** `after()` has been given something, which will be run or dropped. */
  asked(): void {
    this.#waiting++
    this.changes++
  }

  /** What `after()` was given will not be run. */
  dropped(): void {
    this.#waiting--
    this.changes++
    void this.#kept()
  }

  /** Runs what `after()` was given, and adds its lines to those kept. */
  async after(work: () => Promise<void>, here: Omit<Here, 'recorder'>): Promise<void> {
    try {
      await this.run(work, here)
    } finally {
      this.#waiting--
      this.changes++
      await this.#kept()
    }
  }

  /** They are read back by whoever keeps them, which changes nothing of the work itself. */
  async #kept(): Promise<void> {
    // One at a time, so that the last to be written is the latest.
    this.#keeping = this.#keeping
      .then(() => outsideLines(async () => this.keep?.()))
      .catch(() => {})
    await this.#keeping
  }

  /** Those kept, newest first, each text as `say` has it. */
  logs<T>(say: (line: WrittenLine) => T): Omit<ReportLogs, 'lines'> & {
    lines: Array<Omit<ReportLine, 'text'> & { text: T; drawings?: number[] }>
  } {
    return {
      lines: [...this.#site.lines, ...this.#information.lines]
        .sort((a, b) => b.at - a.at || b.n - a.n)
        .map(({ n, at, level, from, drawings, middleware, ...line }) => ({
          n,
          at: new Date(at).toISOString(),
          level,
          text: say({ at, level, from, ...line }),
          from,
          ...(drawings ? { drawings } : {}),
          ...(middleware ? { middleware } : {}),
        })),
      site: this.#site.count,
      information: this.#information.count,
      ...(this.#waiting > 0 ? { waiting: true as const } : {}),
    }
  }

  #listen(): () => void {
    let on = true
    const stop = () => {
      if (!on) return
      on = false
      clearTimeout(timer)
      this.#listeners--
      if (--listening === 0) unwrapConsole()
    }
    const timer = setTimeout(stop, this.listensMs)
    timer.unref?.()
    this.#listeners++
    if (listening++ === 0) wrapConsole()
    return stop
  }
}

/**
 * Runs work in a process that renders for another, sending on what it writes as it goes;
 * `flush` sends all there is so far, for what is said of the work to come after it.
 */
export async function sendingLines<T>(
  send: (lines: WrittenLines) => void,
  work: (flush: () => void) => Promise<T>,
): Promise<T> {
  const recorder = new LineRecorder()
  let sent = 0
  const flush = () => {
    if (recorder.changes === sent) return
    sent = recorder.changes
    send(recorder.take())
  }
  const timer = setInterval(flush, SENT_EVERY_MS)
  try {
    return await recorder.run(() => work(flush))
  } finally {
    clearInterval(timer)
    flush()
  }
}

// ------------------------------------------------------------------ the console

/** Not `trace`, whose output would have the wrapper in its stack. */
type Method = 'log' | 'info' | 'debug' | 'dir' | 'table' | 'warn' | 'error' | 'assert'

const LEVELS: Record<Method, WrittenLine['level']> = {
  log: 'info',
  info: 'info',
  debug: 'info',
  dir: 'info',
  table: 'info',
  warn: 'warning',
  error: 'error',
  assert: 'error',
}

/** What was given to the console, as text. The site's own code is not run again to write it. */
function said(method: Method, given: unknown[]): string | undefined {
  let args = given
  if (method === 'assert') {
    if (given[0]) return undefined
    args = ['Assertion failed', ...given.slice(1)]
  } else if (method === 'dir' || method === 'table') args = given.slice(0, 1)
  return formatWithOptions(
    // A text inside an object is whole, so that one that must be withheld is found in it.
    { customInspect: false, depth: 3, maxArrayLength: 50, maxStringLength: null, breakLength: 100 },
    ...args.map((one) => (one instanceof URL ? one.href : one)),
  )
}

type Write = (...args: unknown[]) => unknown

/** What each wrapper wraps, for one the site puts back once it is no longer needed. */
const wraps = new WeakMap<Write, Write>()
const wrapped = new Map<Method, { wrapper: Write; was: PropertyDescriptor }>()

function wrapperOf(method: Method, write: Write): Write {
  const wrapper = function (this: unknown, ...args: unknown[]): unknown {
    const outermost = !writing
    writing = true
    try {
      return Reflect.apply(write, this, args)
    } finally {
      if (outermost) {
        try {
          const text = linesHere() && said(method, args)
          if (text) recordLine('site', LEVELS[method], text)
        } catch {
          // It has been written, which is all the site asked for.
        }
        writing = false
      }
    }
  }
  Object.defineProperty(wrapper, 'name', { value: write.name, configurable: true })
  wraps.set(wrapper, write)
  return wrapper
}

function wrapConsole(): void {
  for (const method of Object.keys(LEVELS) as Method[]) {
    const was = Object.getOwnPropertyDescriptor(console, method)
    if (typeof was?.value !== 'function' || !was.configurable) continue
    const write = wraps.get(was.value) ?? was.value
    const wrapper = wrapperOf(method, write)
    Object.defineProperty(console, method, { ...was, value: wrapper })
    wrapped.set(method, { wrapper, was: { ...was, value: write } })
  }
}

/** Puts back what was there, unless the site has put something else there since. */
function unwrapConsole(): void {
  for (const [method, { wrapper, was }] of wrapped)
    if (Object.getOwnPropertyDescriptor(console, method)?.value === wrapper)
      Object.defineProperty(console, method, was)
  wrapped.clear()
}
