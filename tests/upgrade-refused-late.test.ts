/**
 * Story 1068: an upgrade whose files are refused as they are taken in, after a check that passed,
 * says so and isn't recorded. A sensitive field its asker may not remove is one the check misses.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import {
  asMainWriter,
  ContentTypeRepository,
  currentSchemaState,
  type Db,
  readLedger,
  readReport,
  seedContent,
} from '@crombolo/data'
import { loadSchemaDirectory, runCheck, runUpgrade } from '@crombolo/schema'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { dialectUnderTest, migratedDb } from './support/db.ts'
import { cli, type LocalSite, localSite, withSiteDb } from './support/local-site.ts'
import { schemaTs, writeFiles } from './support/schema-files.ts'

const WHY = 'Only the Sensitive data group can change or remove “Tax number”'
const NOTE = {
  'components/content-types/note.type.ts': `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const note = pageType({ name: 'Note', properties: { title: { type: textstring, name: 'Title' } } })
`,
}

/** A member type the site's files don't have, its field kept from others or not. */
async function trader(db: Db, isSensitive: boolean) {
  const types = new ContentTypeRepository(db, { kind: 'member' })
  const note = await new ContentTypeRepository(db).byAlias('note')
  const title = note?.properties[0]
  if (!note || !title) throw new Error('no type to copy')
  const was = await types.byAlias('trader')
  await types.save({
    ...note,
    key: was?.key ?? crypto.randomUUID(),
    alias: 'trader',
    name: 'Trader',
    containers: [],
    properties: [
      {
        ...title,
        key: was?.properties[0]?.key ?? crypto.randomUUID(),
        containerKey: null,
        alias: 'taxNumber',
        name: 'Tax number',
        isSensitive,
      },
    ],
  })
}
const isThere = async (db: Db) =>
  (await new ContentTypeRepository(db, { kind: 'member' }).byAlias('trader')) !== undefined
const upgradesOf = async (db: Db) =>
  (await readLedger(db)).filter((row) => row.kind === 'upgrade').map((row) => row.name)

describe(`files refused as they are taken in (${dialectUnderTest})`, () => {
  let db: Db
  let root: string
  beforeAll(async () => {
    db = await migratedDb()
    await seedContent(db)
    mkdirSync(join(process.cwd(), 'output'), { recursive: true })
    root = mkdtempSync(join(process.cwd(), 'output', 'refused-late-'))
  })
  afterAll(async () => {
    await db.close()
    rmSync(root, { recursive: true, force: true })
  })

  test('are said to be, with why, are no upgrade made, and go in once that is gone', async () => {
    const files = (version: string) => {
      writeFiles(root, { 'schema/schema.ts': schemaTs(version), ...NOTE })
      return loadSchemaDirectory(join(root, 'schema'))
    }
    const node = { nodeId: 'cli', version: '1.0.0', revision: '0' }
    const options = {
      mode: 'production' as const,

      migrations: [],
    }
    const how = { ...options, by: 'cli', policy: 'strict' as const }
    expect((await runUpgrade(db, files('1.0.0'), node, how)).action).toBe('upgraded')
    await trader(db, true)
    const next = files('2.0.0')
    const at = { ...node, version: '2.0.0' }
    const asked = <T>(work: () => Promise<T>) =>
      asMainWriter(
        { asked: { groups: [{ alias: 'admin' }] }, goesAhead: true, since: new Date() },
        work,
      )
    expect((await asked(() => runCheck(db, next, at, options))).outstanding).toEqual([])
    const refused = await asked(() => runUpgrade(db, next, at, how))
    expect(refused.action).toBe('refused')
    expect(refused.reasons.map(({ kind, message }) => [kind, message])).toEqual([
      ['blocking', expect.stringContaining(WHY)],
    ])
    expect(await upgradesOf(db)).toEqual(['upgrade 1.0.0+0'])
    expect((await currentSchemaState(db)).version).toBe('1.0.0')
    expect(await isThere(db)).toBe(true)
    expect(JSON.stringify(await readReport(db))).toContain('Tax number')

    expect((await runUpgrade(db, next, at, how)).action).toBe('upgraded')
    expect(await upgradesOf(db)).toEqual(['upgrade 1.0.0+0', 'upgrade 2.0.0+0'])
    expect(await isThere(db)).toBe(false)
  }, 60_000)
})

describe('crombolo upgrade, its files refused as they are taken in', () => {
  let site: LocalSite
  beforeAll(() => {
    site = localSite('refused-late')
  })
  afterAll(() => rmSync(site.dir, { recursive: true, force: true }))

  test('ends as a refusal does, says what was applied before it, and goes through after', async () => {
    writeFiles(site.dir, { 'schema/schema.ts': schemaTs('1.0.0'), ...NOTE })
    expect((await cli(site, ['upgrade', '--backup-taken'])).code).toBe(0)
    await withSiteDb(site, (db) => trader(db, true))
    writeFiles(site.dir, {
      'schema/schema.ts': schemaTs('2.0.0'),
      'crombolo.config.ts': `import { defineSiteTables, setProcessWriter } from '@crombolo/data'

export default {
  database: {
    tables: defineSiteTables([
      { name: 'one', release: '1.0.0', up: (s) => {
        setProcessWriter({ keepsSensitiveFields: true, goesAhead: true, since: new Date() })
        return s.createTable('one', { id: s.integer().primaryKey() })
      } },
    ]),
  },
}
`,
    })
    const refused = await cli(site, ['upgrade', '--backup-taken'])
    expect(refused.out + refused.err).toContain(WHY)
    expect(refused.code).toBe(ERROR_KINDS.refused.exitCode)
    expect(refused.out + refused.err).toMatch(/applied .*one/)
    expect(await withSiteDb(site, upgradesOf)).toEqual(['upgrade 1.0.0+0'])

    await withSiteDb(site, (db) => trader(db, false))
    const done = await cli(site, ['upgrade', '--backup-taken'])
    expect(`${done.code} ${done.out}${done.err}`).toStartWith('0 ')
    expect(await withSiteDb(site, upgradesOf)).toEqual(['upgrade 1.0.0+0', 'upgrade 2.0.0+0'])
    expect(await withSiteDb(site, isThere)).toBe(false)
  }, 120_000)
})
