/**
 * Story 1285: while a site runs, its health says which type file would stop its next start: the
 * start's own check, which changes nothing, and never an error.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { ContentTypeRepository, currentSchemaState } from '@crombolo/data'
import {
  bootSchema,
  type CromboloConfig,
  fileSystemMediaStore,
  nextStart,
  nextStartResults,
  schemaStoreOver,
} from '@crombolo/server'
import { dialectUnderTest } from './support/db.ts'
import { type Harness, signedInServer, V1 } from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const made: string[] = []
const open: Harness[] = []
afterEach(async () => {
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
  while (made.length > 0) rmSync(made.pop() as string, { recursive: true, force: true })
})

const STORY = 'components/content-types/story.type.ts'
const sound = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const story = pageType({
  name: 'Story',
  properties: { words: { type: textstring, name: 'Words' } },
})
`
const BROKEN = 'export const story = pageType({\n'

async function site(config: Partial<CromboloConfig> = {}) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'next-start-'))
  made.push(root)
  writeFiles(root, { 'schema/schema.ts': SCHEMA_TS, [STORY]: sound })
  const h = await signedInServer({
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      componentsCacheDir: join(root, '.cache', 'components'),
      ...config,
    },
  })
  open.push(h)
  /** What the back office shows of it. */
  const shown = async () => {
    const answer = await h.post(`${V1}/health-check-group/Site/check`, {})
    expect(answer.status).toBe(200)
    const { checks } = (await answer.json()) as {
      checks: { id: string; results: { message: string; resultType: string }[] }[]
    }
    return checks.find(({ id }) => id.endsWith('000000000012'))?.results
  }
  const kept = async () => ({
    state: await currentSchemaState(h.server.db),
    types: (await new ContentTypeRepository(h.server.db).all()).map(({ alias }) => alias),
    file: readFileSync(join(root, STORY), 'utf8'),
    folder: readdirSync(root).sort(),
  })
  return { h, root, shown, kept, broken: () => writeFiles(root, { [STORY]: BROKEN }) }
}

const HOSTED = { development: false }

describe(`what would stop the next start (${dialectUnderTest}, story 1285)`, () => {
  for (const [where, config] of [
    ['a site being developed', {}],
    ['a hosted site', HOSTED],
  ] as const)
    test(`${where}: a broken type file is named, as the start would, and the site goes on`, async () => {
      const s = await site(config)
      expect((await s.shown())?.map(({ resultType }) => resultType)).toEqual(['Success'])
      s.broken()
      const before = await s.kept()
      const said = await s.shown()
      expect(said?.map(({ resultType }) => resultType)).toEqual(['Warning'])
      expect(said?.[0]?.message).toContain(STORY)
      expect(said?.[0]?.message).toContain('wouldn’t start again')
      expect(await s.kept()).toEqual(before)
      // What a host asks before it restarts a server.
      const probe = await s.h.server.fetch(new Request('http://site.test/health'))
      expect(probe.status).toBe(200)

      const { problems } = await nextStart(s.h.server.db, s.h.server.config)
      const stopped = bootSchema(s.h.server.db, s.h.server.config, { listed: false })
      await expect(stopped).rejects.toThrow(problems[0]?.message as string)
    })

  test('where a start reads no type files, a broken one stops nothing and isn’t named', async () => {
    const s = await site({ ...HOSTED, syncSchemaAtBoot: false })
    s.broken()
    expect((await s.shown())?.map(({ resultType }) => resultType)).toEqual(['Info'])
    await bootSchema(s.h.server.db, s.h.server.config, { listed: false })
    const web = { ...s.h.server.config, syncSchemaAtBoot: true, role: 'web' as const }
    expect((await nextStart(s.h.server.db, web)).reads).toBe(false)
  })

  test('with its files in a store, those of the store are checked, and none here changed', async () => {
    const s = await site(HOSTED)
    const store = join(s.root, 'store')
    const member = 'member-types/customer.type.ts'
    writeFiles(store, {
      'schema.ts': SCHEMA_TS,
      [member]: 'export const customer = memberType({\n',
    })
    const config = {
      ...s.h.server.config,
      schemaStore: schemaStoreOver(fileSystemMediaStore(store)),
      schemaCacheDir: join(s.root, 'kept', 'schema'),
    }
    const { problems } = await nextStart(s.h.server.db, config)
    expect(problems.map(({ file }) => file).join(' ')).toContain(member)
    expect(readdirSync(join(s.root, 'kept'))).toEqual([])
  })
})

describe('what is said of it', () => {
  const problem = { file: STORY, path: '', message: 'It is odd' }
  for (const [name, given, resultType, says] of [
    ['no files read', { reads: false, problems: [] }, 'Info', 'doesn’t read type files'],
    ['sound files', { reads: true, problems: [] }, 'Success', 'would start again'],
    [
      'a broken file',
      { reads: true, problems: [{ ...problem, line: 3 }] },
      'Warning',
      `${STORY}, line 3: It is odd. The site is running, but it wouldn’t start again with this file as it is. Put the file right before the site is restarted.`,
    ],
    [
      'a reason of no one file',
      { reads: true, problems: [], reason: 'Work is needed.' },
      'Warning',
      'with its files as they are: Work is needed.',
    ],
  ] as const)
    test(name, () => {
      const said = nextStartResults({ ...given, problems: [...given.problems] })
      expect(said.map((one) => one.resultType)).toEqual([resultType])
      expect(said[0]?.message).toContain(says)
    })
})
