/**
 * What the servers under test answered (story 948): a change refused that nobody looked at, and
 * a server error nobody expected, each fail the test. `isolate.ts` settles it after every test.
 */
import { closeSync, fstatSync, openSync, readdirSync, readSync } from 'node:fs'
import { join } from 'node:path'
// Types alone: the preload loads this before it has set the run's environment.
import type { ServerHandle } from '@crombolo/server'

interface Fault {
  what: string
  from: string
}

interface Expected {
  match: string | RegExp
  from: string
  met: boolean
}

interface Sent {
  refused?: Fault & { status: number; read: boolean; body: Response }
}

class Answers {
  /** Changes sent since the last test was settled. */
  sent: Sent[] = []
  errors: Fault[] = []
  expected: Expected[] = []
  /** Requests and changes yet to be answered, but for those of a server that is closing. */
  readonly waiting = new Map<Promise<unknown>, { closing: boolean }>()
  readonly logDirs = new Set<string>()
}

// On the global, so the preload and the tests share one however each loads this file.
const KEY = Symbol.for('crombolo.tests.answers')
const holder = globalThis as unknown as Record<symbol, Answers | undefined>
const answers = (): Answers => {
  holder[KEY] ??= new Answers()
  return holder[KEY]
}

/** How long a test's last requests may take to answer once it has ended. */
const SETTLE_MS = 1_000

const LOOKED_AT = ['status', 'ok', 'statusText', 'headers', 'body'] as const
const READ_WITH = ['text', 'json', 'arrayBuffer', 'blob', 'bytes', 'formData', 'clone'] as const

/** The line of the test, or failing that of the helper, the call came from. */
function caller(): string {
  const lines = (new Error().stack ?? '')
    .split('\n')
    .map((line) => /((?:[\w.-]+\/)*tests\/[^\s():]+:\d+)/.exec(line)?.[1])
    .filter((line): line is string => line !== undefined)
    .map((line) => line.slice(line.indexOf('tests/')))
    .filter((line) => !/^tests\/support\/(answers|harness)\.ts:/.test(line))
  return lines.find((line) => !line.startsWith('tests/support/')) ?? lines[0] ?? 'a helper'
}

/** Keeps the answer to a change a test sent, until the test is settled or looks at it. */
export function watchChange(
  method: string,
  path: string,
  send: () => Promise<Response>,
): Promise<Response> {
  // Waited for whole: it may be more than one request, and is noted only once answered.
  const answering = noteChange(method, path, send)
  const { waiting } = answers()
  waiting.set(answering, { closing: false })
  const over = () => waiting.delete(answering)
  answering.then(over, over)
  return answering
}

async function noteChange(
  method: string,
  path: string,
  send: () => Promise<Response>,
): Promise<Response> {
  const sent: Sent = {}
  answers().sent.push(sent)
  const from = caller()
  const response = await send()
  const { status } = response
  if (status < 400) return response
  const refused = {
    what: `${method} ${path} was refused with ${status}`,
    from,
    status,
    read: false,
    body: response.clone(),
  }
  sent.refused = refused
  // One that arrives once its test was settled is the next one's to tell.
  if (!answers().sent.includes(sent)) answers().sent.push(sent)
  for (const name of LOOKED_AT) {
    const get = Object.getOwnPropertyDescriptor(Response.prototype, name)?.get
    Object.defineProperty(response, name, {
      configurable: true,
      get() {
        refused.read = true
        return get?.call(response)
      },
    })
  }
  for (const name of READ_WITH) {
    const read = Response.prototype[name] as (this: Response) => unknown
    Object.defineProperty(response, name, {
      configurable: true,
      value() {
        refused.read = true
        return read.call(response)
      },
    })
  }
  return response
}

/** What the servers logged as errors since `since`, the last few. */
function loggedSince(since: number): string {
  const lines: string[] = []
  for (const dir of answers().logDirs)
    for (const file of logFiles(dir))
      for (const line of tail(file)) {
        let event: Record<string, unknown>
        try {
          event = JSON.parse(line)
        } catch {
          continue
        }
        if (event['@l'] !== 'Error' && event['@l'] !== 'Fatal') continue
        if (Date.parse(String(event['@t'])) < since) continue
        // An `error` property is what the log keeps as `@x`.
        const said = String(event['@mt'])
          .replace(/:? ?\{error\}/, event['@x'] ? '' : '$&')
          .replace(/\{(\w+)\}/g, (hole, name) => String(event[name] ?? hole))
        lines.push(`${event.SourceContext}: ${said}${event['@x'] ? `\n${event['@x']}` : ''}`)
      }
  return lines.length > 0 ? `\nlogged:\n${lines.slice(-5).join('\n')}` : '\nnothing was logged'
}

/** Today's, and yesterday's in case the day has just turned: a name ends in its day. */
function logFiles(dir: string): string[] {
  try {
    return readdirSync(dir)
      .sort()
      .slice(-2)
      .map((name) => join(dir, name))
  } catch {
    return []
  }
}

const TAIL_BYTES = 256 * 1024

function tail(file: string): string[] {
  let handle: number
  try {
    handle = openSync(file, 'r')
  } catch {
    return []
  }
  try {
    const { size } = fstatSync(handle)
    const bytes = Buffer.alloc(Math.min(size, TAIL_BYTES))
    readSync(handle, bytes, 0, bytes.length, size - bytes.length)
    return bytes.toString('utf8').split('\n')
  } finally {
    closeSync(handle)
  }
}

const describeError = (error: unknown) =>
  error instanceof Error ? (error.stack ?? `${error.name}: ${error.message}`) : String(error)

/** Notes each request `server` throws on or answers 500, whoever sent it. */
export function watchServer(server: ServerHandle): ServerHandle {
  const state = { closing: false }
  answers().logDirs.add(server.config.logsDir)
  const watched =
    <Rest extends unknown[], Answer extends Response | undefined>(
      fetch: (request: Request, ...rest: Rest) => Promise<Answer>,
    ) =>
    async (request: Request, ...rest: Rest): Promise<Answer> => {
      const from = caller()
      const since = Date.now()
      const closed = state.closing
      const { pathname, search } = new URL(request.url)
      const call = `${request.method} ${pathname}${search}`
      const note = (what: string) => answers().errors.push({ what: `${call} ${what}`, from })
      const answering = fetch(request, ...rest)
      answers().waiting.set(answering, state)
      try {
        const response = await answering
        if (response?.status === 500) note(`was answered 500${loggedSince(since)}`)
        return response
      } catch (error) {
        // A caller that left, or a server closed under it, is no fault of the server's.
        if (!request.signal.aborted && (closed || !state.closing))
          note(`threw: ${describeError(error)}`)
        throw error
      } finally {
        answers().waiting.delete(answering)
      }
    }
  server.fetch = watched(server.fetch)
  server.serveOptions.fetch = watched(server.serveOptions.fetch)
  const close = server.close.bind(server)
  server.close = () => {
    state.closing = true
    return close()
  }
  return server
}

/**
 * Says this test is about a server error: a request whose method, path or error holds `match`.
 * The test fails if there is none. Each is listed in docs/testing.md, "Tests about server errors".
 */
export function expectServerError(match: string | RegExp): void {
  answers().expected.push({ match, from: caller(), met: false })
}

/** What the last test left unsaid, having let its requests answer; forgotten once told. */
export async function settleAnswers(): Promise<string[]> {
  const state = answers()
  const left = [...state.waiting].filter(([, server]) => !server.closing).map(([sent]) => sent)
  if (left.length > 0) await Promise.race([Promise.allSettled(left), Bun.sleep(SETTLE_MS)])
  const { sent, errors, expected } = state
  state.sent = []
  state.errors = []
  state.expected = []
  const problems: string[] = []
  for (const error of errors) {
    const meant = expected.filter(({ match }) =>
      typeof match === 'string' ? error.what.includes(match) : match.test(error.what),
    )
    for (const one of meant) one.met = true
    if (meant.length === 0) problems.push(`${error.what}\n  sent from ${error.from}`)
  }
  for (const { match, from, met } of expected)
    if (!met) problems.push(`${from} expects a server error of ${match}, and there was none`)
  for (const one of sent) {
    if (!one.refused || one.refused.read) continue
    const { what, from, status, body } = one.refused
    // A server error is told above, with what was logged.
    if (status === 500) continue
    const said = await body.text().catch(() => '')
    problems.push(`${what}, and the test never looked: ${said.slice(0, 600)}\n  sent from ${from}`)
  }
  return problems
}
