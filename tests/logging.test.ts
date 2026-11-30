/**
 * Story 469: the console as structured lines for a log collector, and an
 * exception's causes in `@x` wherever an event is written.
 */
import { afterEach, describe, expect, spyOn, test } from 'bun:test'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { configureLogging, logger, renderException } from '@crombolo/server'

const dirs: string[] = []
const spies: { mockRestore(): void }[] = []

function logsDir(): string {
  const dir = mkdtempSync(join(process.cwd(), 'output', 'logging-'))
  dirs.push(dir)
  return dir
}

/** Catches what reaches stdout and stderr, through the console's methods or written directly. */
function captureConsole(): { stdout: string[]; stderr: string[] } {
  const out = { stdout: [] as string[], stderr: [] as string[] }
  const to =
    (lines: string[]) =>
    (...args: unknown[]) => {
      lines.push(args.map(String).join(' '))
      return true
    }
  spies.push(
    spyOn(process.stdout, 'write').mockImplementation(to(out.stdout) as never),
    spyOn(process.stderr, 'write').mockImplementation(to(out.stderr) as never),
    spyOn(console, 'debug').mockImplementation(to(out.stdout)),
    spyOn(console, 'info').mockImplementation(to(out.stdout)),
    spyOn(console, 'log').mockImplementation(to(out.stdout)),
    spyOn(console, 'warn').mockImplementation(to(out.stderr)),
    spyOn(console, 'error').mockImplementation(to(out.stderr)),
  )
  return out
}

function fileLines(dir: string): string[] {
  const files = existsSync(dir) ? readdirSync(dir) : []
  return files
    .flatMap((file) => readFileSync(join(dir, file), 'utf8').split('\n'))
    .filter((line) => line !== '')
}

/** An error inside an AggregateError, with a cause of its own, and a message over two lines. */
function tangledError(): Error {
  const root = new Error('the socket closed')
  const inner = new Error('could not reach the database', { cause: root })
  return new AggregateError([inner, new Error('the second try failed')], 'publish failed\non retry')
}

afterEach(() => {
  for (const spy of spies.splice(0)) spy.mockRestore()
  configureLogging({ logsDir: logsDir(), level: 'info', console: false })
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('an exception in @x', () => {
  test('holds its stack, the errors it gathers and every cause', () => {
    const text = renderException(tangledError())
    expect(text).toContain('AggregateError: publish failed')
    expect(text).toContain('[0] Error: could not reach the database')
    expect(text).toContain('Caused by: Error: the socket closed')
    expect(text).toContain('[1] Error: the second try failed')
    // The stacks themselves, not only the messages
    expect(text).toContain('logging.test.ts')
  })

  test('a cause that is not an error is written as text, and a cycle ends', () => {
    expect(renderException(new Error('outer', { cause: 'a plain reason' }))).toContain(
      'Caused by: a plain reason',
    )
    const a = new Error('a')
    const b = new Error('b', { cause: a })
    a.cause = b
    const text = renderException(a)
    expect(text).toContain('Caused by: Error: b')
    expect(text).toContain('(the same error again)')
  })

  test('a chain of causes stops at a depth', () => {
    let error = new Error('0')
    for (let i = 1; i < 50; i++) error = new Error(String(i), { cause: error })
    const text = renderException(error)
    expect(text).toContain('(more causes)')
    expect(text).not.toContain('Error: 0\n')
  })

  test('the files keep the causes too', () => {
    const dir = logsDir()
    configureLogging({ logsDir: dir, level: 'info', console: false })
    logger('publish').error('Could not publish {name}', { name: 'Home', error: tangledError() })
    const [line] = fileLines(dir)
    expect(JSON.parse(line ?? '{}')['@x']).toContain('Caused by: Error: the socket closed')
  })
})

describe('the console as JSON', () => {
  test('an event is one line that parses, with its level, category, template and stacks', () => {
    const out = captureConsole()
    configureLogging({ logsDir: logsDir(), level: 'info', console: true, consoleFormat: 'json' })
    logger('publish').error('Could not publish {name}\nafter {tries} tries', {
      name: 'Home\nPage',
      tries: 3,
      error: tangledError(),
    })

    expect(out.stderr).toEqual([])
    const text = out.stdout.join('')
    expect(text.endsWith('\n')).toBe(true)
    const lines = text.split('\n').filter((line) => line !== '')
    expect(lines).toHaveLength(1)
    const event = JSON.parse(lines[0] ?? '{}')
    expect(event).toMatchObject({
      '@l': 'Error',
      '@mt': 'Could not publish {name}\nafter {tries} tries',
      SourceContext: 'crombolo.publish',
      name: 'Home\nPage',
      tries: 3,
    })
    expect(event['@x']).toContain('Caused by: Error: the socket closed')
    expect(event['@x']).toContain('[1] Error: the second try failed')
  })

  test('is the line the file holds', () => {
    const out = captureConsole()
    const dir = logsDir()
    configureLogging({ logsDir: dir, level: 'info', console: true, consoleFormat: 'json' })
    logger('server').info('Started on {port}', { port: 8080 })
    const fromConsole = JSON.parse(out.stdout.join(''))
    const fromFile = JSON.parse(fileLines(dir)[0] ?? '{}')
    expect(fromConsole).toEqual(fromFile)
  })

  test('the level filter holds, and console off prints nothing', () => {
    const out = captureConsole()
    configureLogging({ logsDir: logsDir(), level: 'warning', console: true, consoleFormat: 'json' })
    logger('server').info('Quiet')
    logger('server').warning('Loud')
    expect(out.stdout.join('')).not.toContain('Quiet')
    expect(out.stdout.join('')).toContain('Loud')

    configureLogging({ logsDir: logsDir(), level: 'info', console: false, consoleFormat: 'json' })
    logger('server').error('Unseen')
    expect(out.stdout.join('') + out.stderr.join('')).not.toContain('Unseen')
  })

  test('the request trace and the not-implemented notice are JSON lines too', () => {
    const out = captureConsole()
    const dir = logsDir()
    configureLogging({ logsDir: dir, level: 'debug', console: true, consoleFormat: 'json' })
    logger('http').debug('→ {method} {path}', { method: 'GET', path: '/trace-me' })
    logger('not-implemented').warning('Operation {operationId} is not implemented', {
      operationId: 'GetThing',
    })
    const events = out.stdout
      .join('')
      .split('\n')
      .filter((line) => line !== '')
      .map((line) => JSON.parse(line))
    expect(events.map((event) => event.SourceContext)).toEqual([
      'crombolo.http',
      'crombolo.not-implemented',
    ])
    // The trace stays out of the files; the notice is kept there
    const file = fileLines(dir).join('\n')
    expect(file).not.toContain('/trace-me')
    expect(file).toContain('GetThing')
  })
})

describe('the console as text', () => {
  test('is the default and prints for a person, errors on stderr', () => {
    const out = captureConsole()
    configureLogging({ logsDir: logsDir(), level: 'info', console: true })
    logger('server').error('Could not start')
    expect(out.stderr.join('')).toContain('Could not start')
    expect(() => JSON.parse(out.stderr.join(''))).toThrow()
  })

  test('leaves the not-implemented notice to its own line', () => {
    const out = captureConsole()
    configureLogging({ logsDir: logsDir(), level: 'info', console: true, consoleFormat: 'text' })
    logger('not-implemented').warning('Operation {operationId} is not implemented', {
      operationId: 'GetThing',
    })
    expect(out.stdout.join('') + out.stderr.join('')).not.toContain('GetThing')
  })
})
