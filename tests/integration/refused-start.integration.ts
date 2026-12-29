/**
 * Story 975: a development start refused over what items hold says which, and the commands it
 * gives work on that site while no server runs. The real CLI, on a site of its own.
 *
 * Named `*.integration.ts`, so `bun test` does not collect it.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { dropSiteDatabases, type SiteDatabase, siteDatabase } from './support/database.ts'

const ROOT = resolve(import.meta.dir, '..', '..')
const CLI = join(ROOT, 'packages/cli/bin/crombolo.ts')
const NAMES = Array.from({ length: 7 }, (_, i) => `Article ${i + 1}`)

const type = (n: number, name: string, editor: string) => `import { ${[
  ...new Set(['pageType', 'textstring', editor]),
]
  .sort()
  .join(', ')} } from '@crombolo/crombolo/schema'

export const ${name.toLowerCase()} = pageType({
  key: '7c3f91a2-2222-4b2c-9d3e-00000000000${n}',
  name: '${name}',
  allowAtRoot: true,
  properties: {
    title: { key: '7c3f91a2-2222-4b2c-9d3e-00000000001${n}', type: ${editor}, name: 'Title' },
    intro: { key: '7c3f91a2-2222-4b2c-9d3e-00000000002${n}', type: textstring, name: 'Intro' },
  },
})
`

/** Seeds and reads through the repositories. */
const SEED = `
import { ContentTypeRepository, currentSchemaState, DocumentRepository } from '@crombolo/data'
import { bootstrapDatabase, loadConfig } from '@crombolo/server'
const [, , mode, alias, ...names] = Bun.argv
const { db } = await bootstrapDatabase(loadConfig({}, process.cwd()))
if (mode === 'ledger') {
  const rows = await db.q.selectFrom('migration_history').selectAll().where('kind', '=', 'upgrade').execute()
  console.log(JSON.stringify(rows))
} else {
  const state = await currentSchemaState(db)
  const docs = new DocumentRepository(db, { nodeState: { version: state.version, revision: state.revision }, nodeId: 'seed' })
  const type = await new ContentTypeRepository(db).byAlias(alias)
  for (const name of names)
    await docs.create({
      key: crypto.randomUUID(), contentTypeKey: type.key, parentKey: null, userId: 1,
      variants: [{ culture: null, segment: null, name }],
      values: ['title', 'intro'].map((alias) => ({ alias, culture: null, segment: null, value: name })),
    })
}
await db.close()
`

let dir: string
let database: SiteDatabase
const file = (name: string) => join(dir, 'components', 'content-types', `${name}.type.ts`)

const environment = (): Record<string, string> => ({
  ...(process.env as Record<string, string>),
  ...database.env,
  CROMBOLO_SCHEMA_DIR: join(dir, 'schema'),
  CROMBOLO_COMPONENTS_DIR: join(dir, 'components'),
  CROMBOLO_MEDIA_DIR: join(dir, 'media'),
  CROMBOLO_LOGS_DIR: join(dir, 'logs'),
  CROMBOLO_LOG_TO_CONSOLE: 'true',
  CROMBOLO_ADMIN_PASSWORD: 'integration-password',
  CROMBOLO_PG_DUMP: 'true',
  CROMBOLO_BOOT_ATTEMPTS: '1',
  NODE_ENV: 'development',
  PORT: '0',
})

async function run(...command: string[]): Promise<{ code: number; out: string }> {
  const proc = Bun.spawn(['bun', ...command], {
    cwd: dir,
    env: environment(),
    stdin: 'ignore',
    stdout: 'pipe',
    stderr: 'pipe',
  })
  const timer = setTimeout(() => proc.kill(), 90_000)
  const [out, err] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
  ])
  clearTimeout(timer)
  return { code: await proc.exited, out: `${out}${err}` }
}
const cli = (...args: string[]) => run(CLI, ...args)

/** A development server: all it has printed so far, and until it prints something. */
function start() {
  const proc = Bun.spawn(['bun', CLI, 'start'], {
    cwd: dir,
    env: environment(),
    stdin: 'ignore',
    stdout: 'pipe',
    stderr: 'pipe',
  })
  let out = ''
  for (const stream of [proc.stdout, proc.stderr])
    void (async () => {
      const decoder = new TextDecoder()
      for await (const chunk of stream) out += decoder.decode(chunk)
    })()
  return {
    async says(text: string) {
      for (let i = 0; i < 600 && !out.includes(text) && proc.exitCode === null; i++)
        await Bun.sleep(100)
      expect(out).toContain(text)
      return out
    },
    async stop() {
      proc.kill()
      await proc.exited
      return out
    },
  }
}

const CHECK = 'crombolo upgrade check'
const FORCE = 'crombolo upgrade --force "<reason>"'
const RETIRE = 'crombolo types sync --force-retire-types'
const BOTH = 'crombolo upgrade --force "<reason>" --force-retire-types'

beforeAll(async () => {
  mkdirSync(join(ROOT, 'output'), { recursive: true })
  dir = mkdtempSync(join(ROOT, 'output', 'integration-refused-start-'))
  database = await siteDatabase(dir, 'refused_start')
  mkdirSync(join(dir, 'schema'))
  mkdirSync(join(dir, 'components', 'content-types'), { recursive: true })
  writeFileSync(
    join(dir, 'schema', 'schema.ts'),
    "import { siteSettings } from '@crombolo/crombolo/schema'\n\nexport const settings = siteSettings({ version: '1.0.0' })\n",
  )
  writeFileSync(file('article'), type(1, 'Article', 'textstring'))
  writeFileSync(file('note'), type(2, 'Note', 'textstring'))
  writeFileSync(join(dir, 'seed.ts'), SEED)
  const first = await cli('upgrade')
  if (first.code !== 0) throw new Error(first.out)
  for (const [alias, names] of [
    ['article', NAMES],
    ['note', ['Kept note']],
  ] as const) {
    const seeded = await run(join(dir, 'seed.ts'), 'seed', alias, ...names)
    if (seeded.code !== 0) throw new Error(seeded.out)
  }
}, 180_000)

afterAll(async () => {
  if (dir) rmSync(dir, { recursive: true, force: true })
  await dropSiteDatabases()
})

/** What is said of the articles: the first five with why, a count of the others and both commands. */
const saysWhatIsLost = (out: string) => {
  for (const name of NAMES.slice(0, 5))
    expect(out).toMatch(new RegExp(`"${name}" \\(Article\\): its "Title" \\S+`))
  expect(out).not.toContain('"Article 6"')
  expect(out).toContain('and 2 more')
  expect(out).toContain(CHECK)
  expect(out).toContain(FORCE)
}

describe('a development start refused over what items hold (story 975)', () => {
  test('saved while the server runs, the change is refused with the same message, and it serves on', async () => {
    const server = start()
    const url = /site\s+(http:\/\/\S+)/.exec(await server.says('└─'))?.[1] as string
    writeFileSync(file('article'), type(1, 'Article', 'trueFalse'))
    saysWhatIsLost(await server.says(FORCE))
    expect((await fetch(new URL('/health', url))).status).toBe(200)
    await server.stop()
  }, 180_000)

  test('the start names them, the check lists each, and the force goes ahead and is recorded', async () => {
    const refused = await cli('start')
    expect(refused.code).not.toBe(0)
    saysWhatIsLost(refused.out)

    const check = await cli('upgrade', 'check')
    for (const name of NAMES) expect(check.out).toContain(`"Title" on "${name}"`)
    const without = await cli('upgrade')
    expect(without.code).not.toBe(0)

    const forced = await cli('upgrade', '--force', 'Titles are switches now')
    expect(forced.code, forced.out).toBe(0)
    const ledger = await run(join(dir, 'seed.ts'), 'ledger')
    expect(ledger.out).toContain('forced: Titles are switches now')
    const rows = JSON.parse(ledger.out.trim().split('\n').at(-1) as string)
    expect(rows.at(-1)).toMatchObject({ applied_by: expect.stringMatching(/\S/) })

    const server = start()
    await server.says('└─')
    await server.stop()
  }, 300_000)

  test('a removed type with an item names it, and gives the command that retires it', async () => {
    rmSync(file('note'))
    const refused = await cli('start')
    expect(refused.code).not.toBe(0)
    expect(refused.out).toContain('"Kept note"')
    expect(refused.out).toContain(RETIRE)
    const forced = await cli('types', 'sync', '--force-retire-types')
    expect(forced.code, forced.out).toBe(0)
    const server = start()
    await server.says('└─')
    await server.stop()
  }, 300_000)
})

describe('a development start refused for a removed type and a lost value at once (story 1062)', () => {
  const LOST = /"Kept event" \(Event\): its "Title" \S+/
  const REMOVED = /"story" was removed.*"Kept story"/

  beforeAll(async () => {
    writeFileSync(file('event'), type(3, 'Event', 'textstring'))
    writeFileSync(file('story'), type(4, 'Story', 'textstring'))
    const synced = await cli('types', 'sync')
    if (synced.code !== 0) throw new Error(synced.out)
    for (const [alias, name] of [
      ['event', 'Kept event'],
      ['story', 'Kept story'],
    ] as const) {
      const seeded = await run(join(dir, 'seed.ts'), 'seed', alias, name)
      if (seeded.code !== 0) throw new Error(seeded.out)
    }
    writeFileSync(file('event'), type(3, 'Event', 'trueFalse'))
    rmSync(file('story'))
  }, 180_000)

  test('the start names both and the commands for both, and the check lists both', async () => {
    const refused = await cli('start')
    expect(refused.code).not.toBe(0)
    expect(refused.out).toMatch(LOST)
    expect(refused.out).toMatch(REMOVED)
    expect(refused.out).toContain(CHECK)
    expect(refused.out).toContain(BOTH)
    expect(refused.out).not.toContain(RETIRE)

    const check = await cli('upgrade', 'check')
    expect(check.out).toContain('"Title" on "Kept event"')
    expect(check.out).toContain('"story" was removed')
  }, 180_000)

  test('neither command goes over what the other is for, and each names the one for both', async () => {
    const forced = await cli('upgrade', '--force', 'Titles are switches now')
    expect(forced.code).not.toBe(0)
    expect(forced.out).toContain('"story" was removed')
    expect(forced.out).toContain('--force-retire-types')

    const retired = await cli('types', 'sync', '--force-retire-types')
    expect(retired.code).not.toBe(0)
    expect(retired.out).toMatch(LOST)
    expect(retired.out).toContain(BOTH)

    const unexplained = await cli('upgrade', '--force-retire-types')
    expect(unexplained.code).not.toBe(0)
  }, 180_000)

  test('told both, it says what goes, goes ahead and records both, and the site starts', async () => {
    const forced = await cli('upgrade', '--force', 'Stories have gone', '--force-retire-types')
    expect(forced.code, forced.out).toBe(0)
    expect(forced.out).toContain('"Title" on "Kept event"')
    expect(forced.out).toContain('"story" was removed')

    const ledger = await run(join(dir, 'seed.ts'), 'ledger')
    const row = JSON.parse(ledger.out.trim().split('\n').at(-1) as string).at(-1)
    expect(row.note).toContain('forced: Stories have gone')
    expect(row.note).toContain('story')
    expect(row.applied_by).toMatch(/\S/)

    const server = start()
    await server.says('└─')
    await server.stop()
  }, 180_000)
})
