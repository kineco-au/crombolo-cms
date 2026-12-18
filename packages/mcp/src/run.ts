/**
 * Running one tool call as its own `crombolo` process: no shell, a time limit
 * and a cap on what it may print, and its JSON or its error read back.
 */

export interface RunOptions {
  /** The command line to start, `bun` and the CLI's bin first. */
  command: readonly string[]
  /** The tool's args, from `argvFor`. */
  argv: readonly string[]
  cwd: string
  env?: Record<string, string | undefined>
  timeoutMs?: number
  maxBytes?: number
}

/** A call's answer: the command's JSON, or its error as the command line gives it. */
export type RunResult =
  | { ok: true; json: unknown; text: string }
  | { ok: false; kind: string; message: string; hint?: string }

export const DEFAULT_TIMEOUT_MS = 120_000
export const DEFAULT_MAX_BYTES = 4 * 1024 * 1024

async function readCapped(stream: ReadableStream<Uint8Array>, max: number): Promise<string> {
  const reader = stream.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > max) {
      await reader.cancel()
      throw new Error('too-much')
    }
    chunks.push(value)
  }
  return Buffer.concat(chunks).toString('utf8')
}

/** The last line of stderr that is the command line's `{ error }` envelope. */
function errorOf(stderr: string): { kind: string; message: string; hint?: string } | undefined {
  const lines = stderr.trim().split('\n').reverse()
  for (const line of lines) {
    if (!line.startsWith('{')) continue
    try {
      const parsed = JSON.parse(line) as {
        error?: { kind?: string; message?: string; hint?: string }
      }
      if (parsed.error?.kind)
        return {
          kind: parsed.error.kind,
          message: parsed.error.message ?? '',
          ...(parsed.error.hint ? { hint: parsed.error.hint } : {}),
        }
    } catch {}
  }
  return undefined
}

export async function runCommand(options: RunOptions): Promise<RunResult> {
  const max = options.maxBytes ?? DEFAULT_MAX_BYTES
  const child = Bun.spawn([...options.command, ...options.argv], {
    cwd: options.cwd,
    env: options.env,
    stdin: 'ignore',
    stdout: 'pipe',
    stderr: 'pipe',
  })
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    child.kill()
  }, options.timeoutMs ?? DEFAULT_TIMEOUT_MS)
  try {
    const read = await Promise.all([
      readCapped(child.stdout, max),
      readCapped(child.stderr, max),
    ]).catch(() => {
      child.kill()
      return undefined
    })
    const code = await child.exited
    const [stdout, stderr = ''] = read ?? []
    if (timedOut) return { ok: false, kind: 'timeout', message: 'The command took too long.' }
    if (stdout === undefined)
      return { ok: false, kind: 'internal', message: 'The command printed too much.' }
    const failed = code === 0 ? undefined : errorOf(stderr)
    if (failed) return { ok: false, ...failed }
    const text = stdout.trim()
    if (!text && code !== 0)
      return { ok: false, kind: 'internal', message: `The command stopped with code ${code}.` }
    try {
      return { ok: true, json: text ? JSON.parse(text) : {}, text }
    } catch {
      return { ok: true, json: undefined, text }
    }
  } finally {
    clearTimeout(timer)
  }
}
