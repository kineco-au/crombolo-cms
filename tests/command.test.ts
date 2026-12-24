/**
 * Story 776: the process a test file's commands share (`support/command.ts`). Each command
 * there does what one started for it alone does, finds nothing the last one left, and one
 * that never ends or ends its process fails alone.
 */
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ERROR_KINDS, OUTCOMES } from '../packages/cli/src/errors.ts'
import { ROOT } from '../scripts/packages.ts'
import { command, commandBeside, type RunOptions } from './support/command.ts'
import { findKeepsState, KEEPS_STATE } from './support/command-state.ts'
import { BACKOFFICE, type Harness } from './support/harness.ts'
import { type LocalSite, localSite, serveSite } from './support/local-site.ts'

setDefaultTimeout(60_000)

const sites: LocalSite[] = []
const site = (name: string, config?: string): LocalSite => {
  const made = localSite(`command-${name}`)
  sites.push(made)
  if (config) writeFileSync(join(made.dir, 'crombolo.config.ts'), config)
  return made
}
afterAll(() => {
  for (const { dir } of sites) rmSync(dir, { recursive: true, force: true })
})
const at = (here: LocalSite, more: RunOptions = {}, env: Record<string, string> = {}) => ({
  cwd: here.dir,
  env: here.env(env),
  ...more,
})

describe('a command does the same as one started for it alone', () => {
  let here: LocalSite
  beforeAll(() => {
    here = site('same')
    expect(command(['types', 'sync'], at(here, { own: true })).code).toBe(0)
  })

  const KINDS: Array<[string, string[], number]> = [
    ['help', ['workspace', 'list', '--help'], 0],
    ['the version', ['--version'], 0],
    ['an answer', ['users', 'list', '-o', 'json'], 0],
    ['an answer as text', ['types', 'list'], 0],
    ['more than a pipe holds', ['schema'], 0],
    ['a wrong flag', ['types', 'list', '--nonsense'], ERROR_KINDS.usage.exitCode],
    ['an unknown command', ['nonsense'], ERROR_KINDS.usage.exitCode],
    [
      'what is not there',
      ['types', 'show', 'nothing', '-o', 'json'],
      ERROR_KINDS.not_found.exitCode,
    ],
    [
      'a profile not kept',
      ['users', 'list', '--profile', 'nowhere'],
      ERROR_KINDS.not_found.exitCode,
    ],
  ]
  test.each(KINDS)('%s', (_, args, code) => {
    const alone = command(args, at(here, { own: true }))
    expect(alone.code, alone.err).toBe(code)
    expect(command(args, at(here))).toEqual(alone)
  })

  test('a check that finds problems', () => {
    const wrong = site('wrong')
    mkdirSync(join(wrong.dir, 'components', 'content-types'), { recursive: true })
    writeFileSync(
      join(wrong.dir, 'components', 'content-types', 'article.type.ts'),
      "import { pageType } from '@crombolo/crombolo/schema'\n\nexport const article = pageType({ name: 'Article', compose: ['nothing'] })\n",
    )
    const alone = command(['types', 'check'], at(wrong, { own: true }))
    expect(alone.code, alone.out + alone.err).toBe(OUTCOMES.problems_found.code)
    expect(command(['types', 'check'], at(wrong))).toEqual(alone)
  })

  test('one waiting on what does not hold a process open', () => {
    const waits = site(
      'waits',
      "await new Promise((done) => AbortSignal.timeout(300).addEventListener('abort', done))\nconsole.error('WAITED')\nexport default {}\n",
    )
    const alone = command(['types', 'list'], at(waits, { own: true }))
    expect(alone.err).toContain('WAITED')
    expect(command(['types', 'list'], at(waits))).toEqual(alone)
  })

  test('a change, which the other sees', () => {
    for (const [own, alias] of [
      [true, 'alone'],
      [false, 'shared'],
    ] as const) {
      const made = command(
        ['users', 'groups', 'new', alias, '--name', alias, '--section', 'content'],
        at(here, { own }),
      )
      expect(made.code, made.err).toBe(0)
      expect(command(['users', 'groups', 'list'], at(here, { own: !own })).out).toContain(alias)
    }
  })

  test('with --profile, answered by a server in this process', async () => {
    const hosted: Harness = await serveSite(here, {
      cliTokens: true,
      remote: {
        enabled: true,
        environment: 'production',
        protected: false,
        approvals: false,
        maxUploadBytes: 1024 ** 2,
      },
    })
    const listening = Bun.serve({ port: 0, fetch: (request) => hosted.server.fetch(request) })
    try {
      const { token } = (await (
        await hosted.post(`${BACKOFFICE}/crombolo/api/cli-tokens`, { name: 'command' })
      ).json()) as { token: string }
      const profiles = join(here.dir, 'profiles')
      writeFileSync(profiles, `[prod]\nurl = "http://localhost:${listening.port}"\n`)
      const env = { ...process.env, CROMBOLO_PROFILES_FILE: profiles, CROMBOLO_TOKEN: token }
      const args = ['users', 'list', '--profile', 'prod', '-o', 'json']
      const alone = await commandBeside(args, { cwd: here.dir, env, own: true })
      expect(alone.code, alone.err).toBe(0)
      expect(await commandBeside(args, { cwd: here.dir, env })).toEqual(alone)
    } finally {
      listening.stop(true)
      await hosted.db.close()
    }
  })
})

/**
 * Settings that say what an earlier command left, then with `LEAVES` leave some of
 * everything a process holds.
 */
const LEAVING = `import { Database } from 'bun:sqlite'
import { join } from 'node:path'
import { currentAuditContext, setProcessAuditContext } from '${ROOT}/packages/data/src/audit.ts'
import { findConverter, registerConverter } from '${ROOT}/packages/schema/src/value-migrations.ts'
import { held } from './held.ts'

const holder = globalThis as unknown as Record<string, unknown>
const database = new Database(join(process.cwd(), 'left.sqlite'))
let locked = false
try {
  database.run('CREATE TABLE IF NOT EXISTS held (a)')
} catch {
  locked = true
}
console.error('FOUND ' + JSON.stringify({
  folder: process.cwd(),
  environment: process.env.LEFT ?? null,
  global: holder.left ?? null,
  code: process.exitCode || null,
  listeners: process.listenerCount('SIGUSR2'),
  siteModule: held.length,
  variable: currentAuditContext() ?? null,
  collection: findConverter('Test.Left', 'Test.Right') !== undefined,
  locked,
}))
if (process.env.LEAVES) {
  process.env.LEFT = 'left'
  holder.left = 'left'
  process.exitCode = 7
  process.on('SIGUSR2', () => {})
  held.push('left')
  setProcessAuditContext({})
  registerConverter({ from: 'Test.Left', to: 'Test.Right', convert: (value) => value })
  setInterval(() => console.error('STILL HERE'), 1).unref()
  database.run('BEGIN EXCLUSIVE')
} else database.close()
export default {}
`

describe('a command leaves nothing for the next', () => {
  const found = (run: { err: string }) => JSON.parse(/^FOUND (.*)$/m.exec(run.err)?.[1] ?? 'null')
  const leaving = (name: string) => {
    const here = site(name, LEAVING)
    writeFileSync(join(here.dir, 'held.ts'), 'export const held: string[] = []\n')
    return here
  }
  const nothing = (here: LocalSite) => ({
    folder: here.dir,
    environment: null,
    global: null,
    code: null,
    listeners: 0,
    siteModule: 0,
    variable: null,
    collection: false,
    locked: false,
  })

  test.each([
    ['one that leaves everything, then one that looks', [true, false, false]],
    [
      'one that looks, then one that leaves everything, then both again',
      [false, true, true, false],
    ],
  ])('%s', (_, order) => {
    const [first, second] = [leaving('leaves'), leaving('leaves-too')]
    for (const [i, leaves] of order.entries()) {
      const here = i % 2 ? second : first
      const run = command(['types', 'list'], at(here, {}, leaves ? { LEAVES: '1' } : {}))
      expect(found(run), run.err).toEqual(nothing(here))
      expect(run.code, run.err).toBe(leaves ? 7 : 0)
      if (!leaves) expect(run.err).not.toContain('STILL HERE')
    }
  })

  test("a site's files are read again", () => {
    const here = site('read-again', "console.error('FIRST')\nexport default {}\n")
    expect(command(['types', 'list'], at(here)).err).toContain('FIRST')
    writeFileSync(
      join(here.dir, 'crombolo.config.ts'),
      "console.error('SECOND')\nexport default {}\n",
    )
    const again = command(['types', 'list'], at(here))
    expect(again.err).toContain('SECOND')
    expect(again.err).not.toContain('FIRST')
  })

  test('each package file that keeps something in a module is put back', async () => {
    expect(await findKeepsState(ROOT)).toEqual([...KEEPS_STATE])
  })
})

describe('a command that does not end as it should fails alone', () => {
  const fine = (here: LocalSite) => {
    const run = command(['--version'], at(here))
    expect(run.code, run.err).toBe(0)
  }

  test('one that never ends', async () => {
    const here = site(
      'never',
      'setInterval(() => {}, 1000)\nawait new Promise(() => {})\nexport default {}\n',
    )
    const never = ['types', 'list']
    expect(() => command(never, at(here, { limit: 3_000 }))).toThrow(
      'crombolo types list did not end in 3 s',
    )
    fine(here)
    // One given up on by its test is still running: the next has a process of its own.
    const running = commandBeside(never, at(here, { limit: 5_000 }))
    const refused = expect(running).rejects.toThrow('did not end in 5 s')
    fine(here)
    await refused
    fine(here)
  })

  test('one that ends its process', () => {
    const here = site('killed', "process.kill(process.pid, 'SIGKILL')\nexport default {}\n")
    expect(() => command(['types', 'list'], at(here))).toThrow(
      'crombolo types list ended its process',
    )
    fine(here)
  })

  test('one that exits early, with something still running', () => {
    const here = site(
      'early',
      "setInterval(() => console.log('LATER'), 1)\nconsole.log('BEFORE')\nprocess.exit(9)\nexport default {}\n",
    )
    const run = command(['types', 'list'], at(here))
    expect(run).toEqual({ code: 9, out: 'BEFORE\n', err: '' })
    expect(command(['types', 'list'], at(here, { own: true }))).toEqual(run)
    fine(here)
  })
})
