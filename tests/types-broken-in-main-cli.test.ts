/** Story 1285: a type that is broken in Main, or has no file there, from the command line. */
import { afterAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ContentTypeRepository, currentSchemaState, updateSchemaStateHash } from '@crombolo/data'
import { hashSchemaSet, loadSchemaDirectory } from '@crombolo/schema'
import { bootSchema, bootstrapDatabase } from '@crombolo/server'
import { typeWithNoFileLine } from '../packages/cli/src/support/upgrade-types.ts'
import { cli, localSite } from './support/local-site.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

setDefaultTimeout(120_000)
const made: string[] = []
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true })
})

const fileOf = (alias: string) => `components/content-types/${alias}.type.ts`
const page = (alias: string, more = '', imports = '') => ({
  [fileOf(alias)]: `import { pageType, textstring } from '@crombolo/crombolo/schema'
${imports}
export const ${alias} = pageType({
  name: '${alias}',${more}
  properties: { ${alias}Words: { type: textstring, name: 'Words' } },
})
`,
})

/** A site with two page types, started once; `left` is then without its file. */
async function site({ unfiled = true } = {}) {
  const here = localSite('types-broken-cli')
  made.push(here.dir)
  writeFiles(here.dir, { 'schema/schema.ts': SCHEMA_TS, ...page('kept'), ...page('left') })
  /** The types of Main once the site has started on its files. */
  const started = async () => {
    const { db } = await bootstrapDatabase(here.config)
    try {
      await bootSchema(db, here.config, { listed: false })
      return (await new ContentTypeRepository(db).all()).map(({ alias }) => alias)
    } finally {
      await db.close()
    }
  }
  await started()
  if (unfiled) rmSync(join(here.dir, fileOf('left')))
  /** As an earlier release left it: what the site recorded of its files is without the type. */
  const leftBehind = async () => {
    const { db } = await bootstrapDatabase(here.config)
    try {
      const { schemaDir, componentsDir } = here.config
      const { set } = loadSchemaDirectory(schemaDir, { componentsDir })
      const { id } = await currentSchemaState(db)
      await updateSchemaStateHash(db, id, hashSchemaSet(set))
    } finally {
      await db.close()
    }
  }
  const run = (...args: string[]) => cli(here, args, { CROMBOLO_WORKSPACES: 'true' })
  const ok = (...args: string[]) => {
    const done = run(...args)
    expect(done.code, `${args.join(' ')}: ${done.out}${done.err}`).toBe(0)
    return done.out
  }
  return { here, at: (path: string) => join(here.dir, path), run, ok, started, leftBehind }
}

test('what is said of one', () => {
  const one = { alias: 'left', name: 'Left', file: fileOf('left') }
  expect(typeWithNoFileLine(one, 'fixes')).toBe(
    `  type     "Left" has no file. Run again with \`--fix\` to write ${one.file}`,
  )
  expect(typeWithNoFileLine(one, 'left')).toBe(
    '  type     "Left" has no file, and `--fix` can\'t write it because the site\'s files have changed. Save the type and publish it, or delete it.',
  )
  expect(typeWithNoFileLine(one, 'written')).toBe(
    `  type     "Left" had no file: wrote ${one.file}`,
  )
})

describe('a type with no file (story 1285)', () => {
  test('stops no other, and is given its file as it is changed in a workspace', async () => {
    const s = await site()
    s.ok('types', 'new', 'content-type', 'other', '--workspace', 'Cards', '--new')
    s.ok('workspace', 'publish', 'Cards', '--yes')
    expect(existsSync(s.at(fileOf('other')))).toBe(true)
    expect(existsSync(s.at(fileOf('left')))).toBe(false)
    expect(await s.started()).toEqual(expect.arrayContaining(['kept', 'left', 'other']))
  })

  test('upgrade check names it, and --fix writes its file', async () => {
    const s = await site()
    await s.leftBehind()
    expect(s.ok('upgrade', 'check')).toContain(`"left" has no file. Run again with \`--fix\``)
    expect(existsSync(s.at(fileOf('left')))).toBe(false)
    expect(s.ok('upgrade', 'check', '--fix', '--backup-taken')).toContain(
      `"left" had no file: wrote ${fileOf('left')}`,
    )
    expect(readFileSync(s.at(fileOf('left')), 'utf8')).toContain('leftWords')
    s.ok('types', 'check')
    expect(s.ok('upgrade', 'check')).not.toContain('has no file')
    expect(await s.started()).toContain('left')
  })

  test('one a deployment took away is not brought back, by --fix or a start', async () => {
    const s = await site()
    const settings = s.at('schema/schema.ts')
    const before = readFileSync(settings, 'utf8')
    const raised = before.replace(/version: '[^']+'/, "version: '9.0.0'")
    expect(raised).not.toBe(before)
    writeFileSync(settings, raised)
    s.run('upgrade', 'check', '--fix', '--backup-taken')
    expect(existsSync(s.at(fileOf('left')))).toBe(false)
    const now = await s.started()
    expect(now).toContain('kept')
    expect(now).not.toContain('left')
    expect(existsSync(s.at(fileOf('left')))).toBe(false)
  })
})

test('upgrade check names a file that is broken and what to take out of it (story 1285)', async () => {
  const s = await site({ unfiled: false })
  writeFileSync(
    s.at(fileOf('left')),
    `import { formType, textstring } from '@crombolo/crombolo/schema'
import { kept } from './kept.type.ts'

export const left = formType({
  name: 'left',
  compositions: [kept],
  properties: { leftWords: { type: textstring, name: 'Words' } },
})
`,
  )
  const check = s.run('upgrade', 'check')
  expect(check.code).toBe(21)
  expect(check.out + check.err).toContain(fileOf('left'))
  expect(check.out + check.err).toContain('`kept` is a page type')
  // A start is stopped by it, as the check says.
  await expect(s.started()).rejects.toThrow('kept')
})

test('health names a file that would stop the next start, as a warning (story 1285)', async () => {
  const s = await site({ unfiled: false })
  type Said = {
    groups: { checks: { name: string; results: { type: string; message: string }[] }[] }[]
    warnings: number
  }
  const json = (env: Record<string, string> = {}) => {
    const done = cli(s.here, ['health', '--group', 'Site', '-o', 'json'], env)
    expect(done.code, done.out + done.err).toBe(0)
    const said = JSON.parse(done.out) as Said
    return said.groups[0]?.checks.find(({ name }) => name === 'Type files')?.results
  }
  expect(json()?.[0]?.type).toBe('Success')
  writeFileSync(s.at(fileOf('left')), 'export const left = pageType({\n')
  const text = s.ok('health', '--group', 'Site')
  expect(text).toContain(fileOf('left'))
  expect(text).toContain('wouldn’t start again')
  expect(json()).toEqual([
    { type: 'Warning', message: expect.stringContaining(fileOf('left')) as unknown as string },
  ])
  expect(json({ CROMBOLO_SYNC_SCHEMA_AT_BOOT: 'false' })?.[0]?.type).toBe('Info')
})
