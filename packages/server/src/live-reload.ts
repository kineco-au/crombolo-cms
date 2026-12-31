/**
 * Live reload in development (story 214): the event stream open pages listen
 * on, the changes it carries, and the background type check whose findings it
 * shows. docs/writing-components.md, "The development loop".
 */
import { watch } from 'node:fs'
import type { LiveChange, LiveStyles, LiveTypes } from '@crombolo/render'
import { isPreparedPath } from './prepared-names.ts'

export interface LiveReloadOptions {
  /** This process's identity; a page that reconnects to a different one reloads. */
  bootId?: string
  /** A burst of changes within this long is one reload. */
  collectMs?: number
  /** A comment this often keeps a quiet stream open through proxies. */
  heartbeatMs?: number
}

export interface LiveReload {
  readonly bootId: string
  /** Something open pages show has changed. */
  changed(what: LiveChange): void
  /** The background type check's latest findings, sent now and to each page that connects. */
  types(findings: LiveTypes): void
  /** The stylesheet's latest problem, or none (story 452), sent now and to each page that connects. */
  styles(styles: LiveStyles): void
  /** The `text/event-stream` answer for a page's `EventSource`. */
  stream(request: Request): Response
  /** How many pages are listening. */
  listeners(): number
  close(): void
}

const encoder = new TextEncoder()
const frame = (event: string, data: unknown) =>
  encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)

export function createLiveReload(options: LiveReloadOptions = {}): LiveReload {
  const bootId = options.bootId ?? crypto.randomUUID()
  const collectMs = options.collectMs ?? 200
  const listeners = new Set<ReadableStreamDefaultController<Uint8Array>>()
  let latestTypes: LiveTypes = { count: 0 }
  let latestStyles: LiveStyles = {}
  const pending = new Set<LiveChange>()
  let timer: ReturnType<typeof setTimeout> | undefined

  const send = (chunk: Uint8Array) => {
    for (const listener of listeners) {
      try {
        listener.enqueue(chunk)
      } catch {
        listeners.delete(listener)
      }
    }
  }
  const heartbeat = setInterval(
    () => send(encoder.encode(': still here\n\n')),
    options.heartbeatMs ?? 15_000,
  )
  heartbeat.unref?.()

  return {
    bootId,
    changed(what) {
      pending.add(what)
      if (timer) return
      timer = setTimeout(() => {
        timer = undefined
        const reasons = [...pending]
        pending.clear()
        send(frame('reload', { reasons }))
      }, collectMs)
    },
    types(findings) {
      latestTypes = findings
      send(frame('types', findings))
    },
    styles(styles) {
      latestStyles = styles
      send(frame('styles', styles))
    },
    stream(request) {
      let self: ReadableStreamDefaultController<Uint8Array> | undefined
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          self = controller
          listeners.add(controller)
          // A short retry, so a page finds a restarted server quickly.
          controller.enqueue(encoder.encode('retry: 500\n\n'))
          controller.enqueue(frame('hello', { boot: bootId }))
          controller.enqueue(frame('types', latestTypes))
          controller.enqueue(frame('styles', latestStyles))
          request.signal.addEventListener('abort', () => {
            listeners.delete(controller)
            try {
              controller.close()
            } catch {}
          })
        },
        cancel() {
          if (self) listeners.delete(self)
        },
      })
      return new Response(body, {
        headers: {
          'content-type': 'text/event-stream; charset=utf-8',
          'cache-control': 'no-store',
          connection: 'keep-alive',
        },
      })
    },
    listeners: () => listeners.size,
    close() {
      clearInterval(heartbeat)
      clearTimeout(timer)
      for (const listener of listeners) {
        try {
          listener.close()
        } catch {}
      }
      listeners.clear()
    },
  }
}

/** One of `tsc`'s errors, its file as `tsc` names it. */
export interface TypeProblem {
  file: string
  line: number
  message: string
}

/** What a type check came to, or that it has not yet; `note` is why it did not, or did not finish. */
export interface TypeFindings {
  state: 'checked' | 'checking' | 'unchecked' | 'off'
  problems: TypeProblem[]
  note?: string
}

/** The type check as a developer report asks for it. */
export interface TypeChecks {
  latest(): TypeFindings
  /** Once no check is running. */
  settled(): Promise<TypeFindings>
}

export interface TypeWatchOptions {
  /** One check; aborted when a newer change starts another. */
  check(signal: AbortSignal): Promise<{ checked: boolean; problems: string[]; note?: string }>
  /** A finished check's findings, only when they differ from the last. */
  onFindings(findings: { problems: string[]; types: LiveTypes }): void
}

/**
 * Runs the type check one at a time: a change while one runs stops it and
 * starts again, so the findings are always of the latest files.
 */
export function createTypeWatch(options: TypeWatchOptions) {
  let running: AbortController | undefined
  let under: Promise<void> | undefined
  let last: string | undefined
  let latest: TypeFindings = { state: 'checking', problems: [] }

  const run = async () => {
    running?.abort()
    const controller = new AbortController()
    running = controller
    latest = { state: 'checking', problems: [] }
    try {
      const result = await options.check(controller.signal)
      if (controller.signal.aborted) return
      latest = typeFindings(result)
      if (!result.checked) return
      const key = result.problems.join('\n')
      if (key === last) return
      last = key
      options.onFindings({ problems: result.problems, types: typesOf(result.problems) })
    } catch (error) {
      if (controller.signal.aborted) return
      latest = notChecked('the check failed to run')
      throw error
    } finally {
      if (running === controller) running = undefined
    }
  }

  return {
    /** Checks again, stopping a check already running. */
    schedule(): Promise<void> {
      under = run()
      return under
    },
    latest: () => latest,
    async settled(): Promise<TypeFindings> {
      while (running) await under?.catch(() => {})
      return latest
    },
    stop() {
      running?.abort()
    },
  }
}

const TSC_LINE = /^(.+?)\((\d+),\d+\):\s*error\s+TS(\d+):\s*(.*)$/

const errorsIn = (problems: readonly string[]) =>
  problems.flatMap((line) => {
    const [, file, row, code, message] = TSC_LINE.exec(line) ?? []
    return file && message !== undefined
      ? [{ file, line: Number(row), code: Number(code), message }]
      : []
  })

export const notChecked = (why: string): TypeFindings => ({
  state: 'unchecked',
  problems: [],
  note: `types were not checked: ${why}`,
})

/**
 * A check's findings. `tsc` checks no types at all while a file does not parse (its TS1 errors), and
 * may not where its own set-up is wrong, so neither counts as checked.
 */
export function typeFindings(result: {
  checked: boolean
  problems: readonly string[]
  note?: string
}): TypeFindings {
  if (!result.checked)
    return {
      state: 'unchecked',
      problems: [],
      note: result.note ?? 'types were not checked',
    }
  const errors = errorsIn(result.problems)
  const problems = errors.map(({ file, line, message }) => ({ file, line, message }))
  const loose = result.problems.find((line) => /^error TS\d+/.test(line))
  const setUp = errors.find(({ file }) => file.endsWith('.json'))
  const wrong =
    loose ??
    (setUp && `${setUp.file}: ${setUp.message}`) ??
    (errors.length === 0 ? result.problems[0] : undefined)
  if (wrong) return { ...notChecked(wrong), problems }
  const unread = errors[0]
  return unread && errors.every(({ code }) => code >= 1000 && code < 2000)
    ? { ...notChecked(`${unread.file} does not parse`), problems }
    : { state: 'checked', problems }
}

/** The banner's summary of `tsc`'s lines: how many errors, and the first. */
export function typesOf(problems: readonly string[]): LiveTypes {
  const errors = errorsIn(problems)
  const [first] = errors
  return {
    count: errors.length,
    ...(first ? { first: { file: first.file, line: first.line, message: first.message } } : {}),
  }
}

/** Calls `onChange` once a burst of changes under `dir` has settled; development only. */
export function watchDirectory(dir: string, onChange: () => void, settleMs = 100) {
  let timer: ReturnType<typeof setTimeout> | undefined
  const watcher = watch(dir, { recursive: true }, (_event, name) => {
    if (name && isPreparedPath(name.toString())) return
    clearTimeout(timer)
    timer = setTimeout(onChange, settleMs)
  })
  watcher.unref()
  return {
    close() {
      clearTimeout(timer)
      watcher.close()
    },
  }
}
