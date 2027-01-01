/**
 * Story 1339: while a restart is under way, and after one that fails, the server that was running
 * answers every page as before. Real processes, so an integration test.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import {
  dropSiteDatabases,
  postgresEnv,
  type SiteDatabase,
  siteDatabase,
} from './support/database.ts'

const ROOT = resolve(import.meta.dir, '..', '..')
const CLI = join(ROOT, 'packages/cli/bin/crombolo.ts')
const ROUTE = `import { word } from 'kept-here'
import { ok, route } from '@crombolo/crombolo/routes'

export const needs = route('/needs', { GET: () => ok(word) })
`

describe('a restart leaves the running site whole', () => {
  let dir: string
  let proc: Bun.Subprocess<'ignore', 'pipe', 'inherit'> | undefined
  let url = ''
  let database: SiteDatabase | undefined
  let drawn = ''
  const at = (path: string) => join(dir, 'site', path)
  const page = () => at('components/content-types/contentPage.tsx')
  const write = (path: string, text: string) => {
    mkdirSync(dirname(at(path)), { recursive: true })
    writeFileSync(at(path), text)
  }
  const child = () => JSON.parse(readFileSync(at('.crombolo/supervisor.json'), 'utf8')).child

  function environment(): Record<string, string> {
    const inherited = { ...(process.env as Record<string, string>) }
    for (const name of [
      'CROMBOLO_SQLITE_FILE',
      'CROMBOLO_COMPONENTS_DIR',
      'CROMBOLO_SCHEMA_DIR',
      'CROMBOLO_MEDIA_DIR',
      'CROMBOLO_CSS_DIR',
      'CROMBOLO_SITE_NAME',
    ])
      delete inherited[name]
    return {
      ...inherited,
      CROMBOLO_DB: 'sqlite',
      ...postgresEnv(database),
      CROMBOLO_LOGS_DIR: join(dir, 'logs'),
      CROMBOLO_LOG_TO_CONSOLE: 'false',
      CROMBOLO_ADMIN_PASSWORD: 'integration-password',
    }
  }

  async function cli(...args: string[]): Promise<{ code: number; out: string }> {
    const run = Bun.spawn(['bun', CLI, ...args], {
      cwd: join(dir, 'site'),
      env: environment(),
      stdout: 'pipe',
      stderr: 'pipe',
    })
    const [out, err] = await Promise.all([
      new Response(run.stdout).text(),
      new Response(run.stderr).text(),
    ])
    return { code: await run.exited, out: `${out}${err}` }
  }

  const home = async () => {
    const answer = await fetch(url, { keepalive: false })
    return { status: answer.status, text: await answer.text() }
  }

  /** Asks for the home page all through `run`: each answer that wasn't the page, and for how long. */
  async function asking<T>(run: () => Promise<T>) {
    let done = false
    const began = performance.now()
    const wrong: Array<{ status: number | string; at: number }> = []
    let asked = 0
    const visitor = async () => {
      while (!done) {
        const sent = Math.round(performance.now() - began)
        const got = await home().catch((error: unknown) => ({ status: String(error), text: '' }))
        asked++
        if (got.status !== 200 || !got.text.includes('data-drawn='))
          wrong.push({ status: got.status, at: sent })
      }
    }
    const visitors = [visitor(), visitor()]
    const answer = await run()
    await Bun.sleep(500)
    done = true
    await Promise.all(visitors)
    const last = wrong.at(-1)
    return {
      answer,
      wrong: wrong.length,
      said: `${wrong.length} of ${asked} wrong, from ${wrong[0]?.at} to ${last?.at} ms: ${[...new Set(wrong.map((w) => w.status))].join(', ')}`,
    }
  }

  /** The home page's template, saying which it is. */
  const draw = (word: string) =>
    writeFileSync(page(), drawn.replace('<body ', `<body data-drawn="${word}" `))

  const start = async () => {
    proc = Bun.spawn(['bun', CLI, 'start', '--keep-admin'], {
      cwd: join(dir, 'site'),
      env: { ...environment(), NODE_ENV: 'production', PORT: '0' },
      stdout: 'pipe',
      stderr: 'inherit',
    })
    const decoder = new TextDecoder()
    let banner = ''
    for await (const chunk of proc.stdout) {
      banner += decoder.decode(chunk)
      if (banner.includes('└─')) break
    }
    url = /(?:site|backoffice)\s+(http:\/\/[^/\s]+\/)/.exec(banner)?.[1] ?? ''
    expect(url, banner).not.toBe('')
    for (let i = 0; i < 40 && !existsSync(at('.crombolo/supervisor.json')); i++)
      await Bun.sleep(250)
  }

  beforeAll(async () => {
    mkdirSync(join(ROOT, 'output'), { recursive: true })
    dir = mkdtempSync(join(ROOT, 'output', 'restart-whole-'))
    database = await siteDatabase(dir, 'restartwhole')
    mkdirSync(join(dir, 'site'), { recursive: true })
    const init = await cli('init', '--name', 'Whole', '--template', 'basic')
    expect(init.code, init.out).toBe(0)
    drawn = readFileSync(page(), 'utf8')
    expect(drawn).toContain('<body ')
    draw('first')
    write(
      'node_modules/kept-here/package.json',
      '{ "name": "kept-here", "version": "1.0.0", "main": "index.js", "type": "module" }',
    )
    write('node_modules/kept-here/index.js', "export const word = 'kept'\n")
  })
  afterAll(async () => {
    proc?.kill()
    await proc?.exited
    rmSync(dir, { recursive: true, force: true })
    await dropSiteDatabases()
  })

  test('one that works, with the components as they were', async () => {
    await start()
    const before = child()
    const { answer, wrong, said } = await asking(() => cli('restart'))
    expect(answer.code, answer.out).toBe(0)
    expect(child()).not.toBe(before)
    expect(wrong, said).toBe(0)
  }, 120_000)

  test('one that works, with components changed', async () => {
    draw('second')
    const { answer, wrong, said } = await asking(() => cli('restart'))
    expect(answer.code, answer.out).toBe(0)
    expect((await home()).text).toContain('data-drawn="second"')
    expect(wrong, said).toBe(0)
  }, 120_000)

  test('one that fails, with the components as they were', async () => {
    write('components/routes/needs.ts', ROUTE)
    const ready = await cli('restart')
    expect(ready.code, ready.out).toBe(0)
    expect((await home()).status).toBe(200)
    // The running server has the package in its memory; one that starts looks for it.
    renameSync(at('node_modules/kept-here'), at('node_modules/taken-away'))
    try {
      const { answer, wrong, said } = await asking(() => cli('restart'))
      expect(answer.code).not.toBe(0)
      expect(answer.out).toContain('components/routes/needs.ts')
      expect(wrong, said).toBe(0)
    } finally {
      renameSync(at('node_modules/taken-away'), at('node_modules/kept-here'))
    }
  }, 120_000)

  test('one that fails, with components changed, and what it left behind is not taken', async () => {
    const mended = await cli('restart')
    expect(mended.code, mended.out).toBe(0)
    const serving = child()
    draw('third')
    write('components/routes/needs.ts', ROUTE.replaceAll('kept-here', 'not-there'))
    const { answer, wrong, said } = await asking(() => cli('restart'))
    expect(answer.code).not.toBe(0)
    expect(child()).toBe(serving)
    expect(wrong, said).toBe(0)
    // Long enough for the running server to look at its files again: it refuses them too.
    await Bun.sleep(12_000)
    const after = await home()
    expect(after.status).toBe(200)
    expect(after.text).toContain('data-drawn="second"')

    write('components/routes/needs.ts', ROUTE)
    const next = await asking(() => cli('restart'))
    expect(next.answer.code, next.answer.out).toBe(0)
    expect((await home()).text).toContain('data-drawn="third"')
    expect(next.wrong, next.said).toBe(0)
  }, 180_000)
})
