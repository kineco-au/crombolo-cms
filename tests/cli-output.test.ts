/**
 * Story 763: a command's standard output is its answer alone, with the console log on, as a
 * person's shell leaves it. The other command tests turn that log off.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { ROOT } from '../scripts/packages.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const BIN = join(ROOT, 'packages/cli/bin/crombolo.ts')
const LOGGED = /crombolo[·.](server|jobs)/
const WAITING = 'Background work is waiting'

let site: string
let running: ReturnType<typeof Bun.spawn> | undefined

const env = (extra: Record<string, string> = {}) => ({
  ...process.env,
  CROMBOLO_DB: 'sqlite',
  CROMBOLO_SQLITE_FILE: 'site.sqlite',
  CROMBOLO_MEDIA_DIR: 'media',
  CROMBOLO_COMPONENTS_DIR: 'components',
  CROMBOLO_SCHEMA_DIR: 'schema',
  CROMBOLO_ADMIN_LOGIN: 'admin@crombolo.local',
  CROMBOLO_SECRET_KEY: 'a-test-secret-key-that-is-long-enough-to-use',
  CROMBOLO_PROFILES_FILE: join(site, 'profiles'),
  CROMBOLO_LOG_TO_CONSOLE: 'true',
  CROMBOLO_LOG_LEVEL: 'info',
  ...extra,
})

const cli = (args: string[], extra?: Record<string, string>) => {
  const run = Bun.spawnSync(['bun', BIN, ...args], { cwd: site, stdin: 'ignore', env: env(extra) })
  return { code: run.exitCode, out: run.stdout.toString(), err: run.stderr.toString() }
}

beforeAll(() => {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  site = mkdtempSync(join(process.cwd(), 'output', 'cli-output-'))
  writeFiles(site, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts': `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  properties: { title: { type: textstring, name: 'Title' } },
})
`,
    'components/content-types/contentPage.tsx':
      "export default ({ model }) => <main><h1>{model.text('title')}</h1></main>\n",
    'crombolo.config.ts': 'export default {}\n',
  })
  expect(cli(['types', 'sync']).code).toBe(0)
}, 60_000)

afterAll(async () => {
  running?.kill()
  await running?.exited
  rmSync(site, { recursive: true, force: true })
})

const COMMANDS = [['workspace', 'list'], ['changes'], ['webhooks', 'list'], ['translation', 'list']]

function answersAlone(args: string[], extra?: Record<string, string>) {
  const said = cli([...args, '-o', 'json'], extra)
  expect(said.code, said.out + said.err).toBe(0)
  expect(() => JSON.parse(said.out), said.out.slice(0, 300)).not.toThrow()
  // The log was on, so this is the log kept apart and not the log left out.
  expect(said.err).toMatch(LOGGED)
  expect(said.err).not.toContain(WAITING)
}

describe('a command prints only its answer', () => {
  test('with the site stopped, as JSON and as text', () => {
    for (const args of COMMANDS) answersAlone(args)
    const text = cli(['workspace', 'list'])
    expect(text.code, text.err).toBe(0)
    expect(text.out).toContain('Main')
    expect(text.out).not.toMatch(LOGGED)
  }, 60_000)

  test('with the log itself as JSON', () => {
    const said = cli(['workspace', 'list', '-o', 'json'], { CROMBOLO_LOG_CONSOLE_FORMAT: 'json' })
    expect(() => JSON.parse(said.out), said.out.slice(0, 300)).not.toThrow()
    expect(said.err).toContain('"@mt"')
  }, 60_000)

  test('beside the running site, which logs to standard output and has no work waiting', async () => {
    running = Bun.spawn(['bun', BIN, 'start'], {
      cwd: site,
      stdin: 'ignore',
      stdout: 'pipe',
      stderr: 'ignore',
      env: env({ PORT: '0' }),
    })
    const reader = (running.stdout as ReadableStream<Uint8Array>).getReader()
    let started = ''
    while (!/started on node/.test(started)) {
      const { value, done } = await reader.read()
      if (done) throw new Error(`the site stopped: ${started}`)
      started += new TextDecoder().decode(value)
    }
    for (const args of COMMANDS) answersAlone(args)
  }, 90_000)

  test('every command that opens the site does so beside it, which is what keeps its log apart', () => {
    const src = join(ROOT, 'packages/cli/src')
    const files = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((f) =>
      f.endsWith('.ts'),
    )
    const wrong: string[] = []
    let made = 0
    for (const file of files) {
      const text = readFileSync(join(src, file), 'utf8')
      for (const { index } of text.matchAll(/\bcreate(?:Server|Core)\(/g)) {
        // `crombolo start` serves the site, and logs as it says.
        if (file === join('support', 'serve.ts')) continue
        made++
        if (!/besideSite: true/.test(text.slice(index, index + 400))) wrong.push(file)
      }
    }
    expect(wrong).toEqual([])
    expect(made).toBeGreaterThan(0)
  })
})
