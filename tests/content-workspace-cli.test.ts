/**
 * Story 627: pages changed in a named workspace by the `content` commands. Each writes
 * into the workspace and leaves Main as it was, finds the workspace's own pages by path,
 * and says where it acted; a workspace that cannot be used is refused with its reason.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  analyticsFiguresMigration,
  approvalNoticesMigration,
  compositionOrderMigration,
  connect,
  cromboloPlan,
  type Db,
  DbDate,
  entryAnswersMarkedMigration,
  entryWorkMigration,
  formsTablesDroppedMigration,
  formTypesMigration,
  handlerRunsEmptiedMigration,
  jobPlacesMigration,
  linkedWorkspacesMigration,
  mergeChoicesMigration,
  migrate,
  ownWorkspaceName,
  pageRequestsRemovedMigration,
  personPicturesMigration,
  rejectionThreadsMigration,
  rolledBackToMigration,
  scheduledClashesMigration,
  scratchRecordPeopleMigration,
  scratchRecordsMigration,
  userHandlesMigration,
  valuesAsTheyAreMigration,
  WorkspaceRepository,
  webhooksInDatabaseMigration,
  workspaceActionsMigration,
  workspaceHoldsMigration,
} from '@crombolo/data'
import { type CromboloConfig, STAGED_WHOLE } from '@crombolo/server'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { actAs } from '../packages/cli/src/support/acting.ts'
import { workspaceHere } from '../packages/cli/src/support/in-workspace.ts'
import { command } from './support/command.ts'
import { undoRolledBackTo } from './support/db.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

let site: string

const cli = (args: string[], extra: Record<string, string> = {}) => {
  return command(args, {
    cwd: site,
    env: {
      ...process.env,
      CROMBOLO_DB: 'sqlite',
      CROMBOLO_SQLITE_FILE: 'site.sqlite',
      CROMBOLO_MEDIA_DIR: 'media',
      CROMBOLO_COMPONENTS_DIR: 'components',
      CROMBOLO_SCHEMA_DIR: 'schema',
      CROMBOLO_ADMIN_LOGIN: 'admin@crombolo.local',
      CROMBOLO_SECRET_KEY: 'a-test-secret-key-that-is-long-enough-to-use',
      CROMBOLO_LOG_TO_CONSOLE: 'false',
      CROMBOLO_PROFILES_FILE: join(site, 'profiles'),
      ...extra,
    },
  })
}
const ok = (...args: string[]) => {
  const run = cli(args)
  expect(run.code, `${args.join(' ')}\n${run.out}${run.err}`).toBe(0)
  return run.out
}
const json = <T>(...args: string[]) => JSON.parse(ok(...args, '-o', 'json')) as T
const IN = ['--workspace', 'Spring']
type Shown = {
  key: string
  path: string
  workspace: string | null
  variants: Array<{ name: string; state: string }>
  values: Array<{ property: string; value: unknown }>
}
const show = (page: string, ...more: string[]) => json<Shown>('content', 'show', page, ...more)
const title = (page: Shown) => page.values.find((v) => v.property === 'title')?.value
const refused = (args: string[], kind: keyof typeof ERROR_KINDS, says: string) => {
  const run = cli(args)
  expect(run.code, run.out + run.err).toBe(ERROR_KINDS[kind].exitCode)
  expect(run.out + run.err).toContain(says)
}
const database = async <T>(work: (db: Db) => Promise<T>) => {
  const db = await connect({ dialect: 'sqlite', file: join(site, 'site.sqlite') })
  try {
    return await work(db)
  } finally {
    await db.close()
  }
}

beforeAll(() => {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  site = mkdtempSync(join(process.cwd(), 'output', 'content-workspace-'))
  writeFiles(site, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts': `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  get allowChildren() {
    return [contentPage]
  },
  properties: { title: { type: textstring, name: 'Title' } },
})
`,
    'components/content-types/contentPage.tsx':
      "export default ({ model }) => <main><h1>{model.text('title')}</h1></main>\n",
  })
  writeFileSync(join(site, 'crombolo.config.ts'), 'export default {}\n')
  ok('types', 'sync')
  for (const page of ['/Home', '/Home/One', '/Home/Two'])
    ok('content', 'new', page, '--type', 'contentPage', '--set', 'title=Welcome', '--publish')
  ok('workspace', 'open', 'Spring')
}, 180_000)
afterAll(() => {
  actAs(undefined)
  rmSync(site, { recursive: true, force: true })
})

describe('content commands in a named workspace', () => {
  test('a page is changed there, going live with it, and the site keeps its own', () => {
    const dry = ok('content', 'update', '/Home', '--set', 'title=Sale', ...IN, '--dry-run')
    expect(dry).toContain('Nothing was changed')
    expect(title(show('/Home', ...IN))).toBe('Welcome')

    const draft = ok('content', 'update', '/Home', '--set', 'title=Sale', ...IN)
    expect(draft).toContain('In the workspace "Spring"')
    const update = ['content', 'update', '/Home', '--set', 'title=Spring sale']
    for (const args of [
      [...update, '--publish'],
      ['content', 'publish', '/Home'],
    ])
      refused([...args, ...IN], 'refused', 'content bring-back')
    expect(title(show('/Home', ...IN))).toBe('Sale')
    expect(json<{ workspace: string }>(...update, ...IN)).toMatchObject({ workspace: 'Spring' })
    const there = show('/Home', '--workspace', 'spring')
    expect(title(there)).toBe('Spring sale')
    expect(there.workspace).toBe('Spring')
    expect(title(show('/Home'))).toBe('Welcome')
    expect(show('/Home', '--workspace', 'main').workspace).toBeNull()
  }, 120_000)

  test('a page made there is found by its path there, takes pages under it, and is nowhere else', () => {
    const made = json<{ key: string; workspace: string }>(
      ...['content', 'new', '/Home/Offers', '--type', 'contentPage', ...IN],
    )
    expect(made.workspace).toBe('Spring')
    ok('content', 'new', '/Home/Offers/Bread', '--type', 'contentPage', ...IN)
    const bread = show('/Home/Offers/Bread', ...IN)
    expect(bread.path).toBe('/Home/Offers/Bread')
    refused(['content', 'show', '/Home/Offers'], 'not_found', 'nothing named "Offers"')
    refused(['content', 'show', made.key], 'not_found', 'is not a page')
    const second = ok('content', 'new', '/Home/Offers', '--type', 'contentPage', '--dry-run', ...IN)
    expect(second).toContain('would make  /Home/Offers (1)')
    refused(
      ['content', 'publish', '/Home/Offers', '--descendants', ...IN],
      'refused',
      'content bring-back',
    )
    refused(['content', 'unpublish', '/Home/Offers', ...IN], 'refused', 'goes live with it')
  }, 120_000)

  test('unpublish, move, sort and delete act there and leave the site alone', () => {
    ok('content', 'unpublish', '/Home/One', ...IN)
    expect(show('/Home/One', ...IN).variants[0]?.state).toBe('Draft')
    expect(show('/Home/One').variants[0]?.state).toBe('Published')
    const back = json<{ workspace: string }>('content', 'bring-back', '/Home/One', ...IN)
    expect(back.workspace).toBe('Spring')
    expect(show('/Home/One', ...IN).variants[0]?.state).toBe('Published')

    // Story 788: the workspace is what has a time.
    refused(
      ['content', 'publish', '/Home/One', '--at', '2090-01-01T09:00', ...IN],
      'refused',
      'Schedule the workspace instead',
    )

    const { key } = json<{ key: string }>(
      ...['content', 'new', '/Home/Rolls', '--type', 'contentPage', ...IN],
    )
    ok('content', 'move', '/Home/Rolls', '--to', '/Home/Offers/Bread', ...IN)
    expect(show('/Home/Offers/Bread/Rolls', ...IN).key).toBe(key)
    ok('content', 'delete', '/Home/Offers/Bread/Rolls', ...IN)
    refused(['content', 'show', '/Home/Offers/Bread/Rolls', ...IN], 'not_found', 'named "Rolls"')
    const moved = json<{ workspace: string }>(
      ...['content', 'move', '/Home/Two', '--to', '/Home/One', ...IN],
    )
    expect(moved.workspace).toBe('Spring')
    expect(show('/Home/Two').path).toBe('/Home/Two')
    // Moved back, it is where Main has it, and the merge moves nothing.
    const returned = json<{ changed: boolean }>(
      ...['content', 'move', '/Home/Two', '--to', '/Home', ...IN],
    )
    expect(returned.changed).toBe(true)
    const again = json<{ changed: boolean }>(
      ...['content', 'move', '/Home/Two', '--to', '/Home', ...IN],
    )
    expect(again.changed).toBe(false)

    expect(ok('content', 'sort', '/Home', 'Two', 'One', ...IN)).toContain('workspace "Spring"')
    const order = json<{ order: Array<{ name: string }>; changed: boolean }>(
      ...['content', 'sort', '/Home', 'One', 'Two', '--dry-run'],
    )
    expect(order.order.map((o) => o.name)).toEqual(['One', 'Two'])
  }, 180_000)

  test('a page is copied there with what is below it, as the workspace has them', () => {
    const copied = json<{ key: string; workspace: string }>(
      ...['content', 'copy', '/Home', '--to', '/Home', '--descendants', ...IN],
    )
    expect(copied.workspace).toBe('Spring')
    const copy = show('/Home/Home', ...IN)
    expect(copy.key).toBe(copied.key)
    expect(title(copy)).toBe('Spring sale')
    expect(copy.variants[0]?.state).toBe('Draft')
    expect(show('/Home/Home/Offers/Bread', ...IN).path).toBe('/Home/Home/Offers/Bread')
    // Copied below itself, it does not copy its copy.
    refused(['content', 'show', '/Home/Home/Home', ...IN], 'not_found', 'nothing named "Home"')
    refused(['content', 'show', '/Home/Home'], 'not_found', 'nothing named "Home"')

    ok('content', 'copy', '/Home/Offers', '--to', '/Home/Two', '--dry-run', ...IN)
    refused(['content', 'show', '/Home/Two/Offers', ...IN], 'not_found', 'nothing named "Offers"')
  }, 120_000)

  test('what cannot be done there is refused, with its reason', () => {
    const update = ['content', 'update', '/Home', '--set', 'title=No']
    const unknown = crypto.randomUUID()
    refused([...update, '--workspace', unknown], 'not_found', `no open workspace "${unknown}"`)
    expect(cli([...update, '--workspace', unknown]).err).toContain('Open ones: Spring')
    const off = cli([...update, ...IN], { CROMBOLO_WORKSPACES: 'false' })
    expect(off.code).toBe(ERROR_KINDS.refused.exitCode)
    expect(off.out + off.err).toContain('workspaces turned off')
    // Story 684: Library items change in a workspace; showing one is Main's.
    refused(['content', 'show', 'library:/Footer', ...IN], 'usage', 'shown in Main only')
    refused(['content', 'show', '/Home', '--references', ...IN], 'usage', 'what the site holds')
    refused(['content', 'publish', '/Home', '--for-approval', ...IN], 'usage', 'is retired')
  }, 120_000)

  test('someone not in the workspace cannot name it, nor anyone change one staged or merged', async () => {
    await database(async (db) => {
      const config = { workspaces: true } as CromboloConfig
      const workspaces = new WorkspaceRepository(db)
      const spring = (await workspaces.all()).find((w) => w.name === 'Spring')
      if (!spring) throw new Error('no workspace')
      const as = (id: string) => actAs({ id, name: 'Ada', groupKeys: [] } as never)
      as(crypto.randomUUID())
      await expect(workspaceHere(db, config, 'Spring')).rejects.toThrow('no open workspace')
      as(spring.ownerKey)
      expect((await workspaceHere(db, config, spring.key))?.id).toBe(spring.id)
      actAs(undefined)
      expect(await workspaceHere(db, config, 'main')).toBeUndefined()

      await workspaces.setStaged(spring.id, [], true)
      await expect(workspaceHere(db, config, 'Spring')).rejects.toThrow(STAGED_WHOLE)
      expect(await workspaceHere(db, config, 'Spring', { reading: true })).toBeDefined()
      await workspaces.setStaged(spring.id, null, false)
    })
  })

  test('a page renamed there is found by its new name there, and by its own in Main (story 766)', () => {
    const page = ['--type', 'contentPage']
    for (const path of ['/Names', '/Names/One', '/Names/One/Below', '/Names/Last'])
      ok('content', 'new', path, ...page, '--publish')
    ok('workspace', 'open', 'Renames')
    const there = ['--workspace', 'Renames']
    const { key } = show('/Names/One')
    const update = (path: string, name: string) =>
      json<{ key: string; path: string; name: string }>(
        ...['content', 'update', path, '--name', name, ...there],
      )

    expect(update('/Names/One', 'Two')).toMatchObject({ key, path: '/Names/Two', name: 'Two' })
    expect(show('/Names/Two', ...there)).toMatchObject({ key, path: '/Names/Two' })
    expect(show(key, ...there).path).toBe('/Names/Two')
    expect(show('/Names/One').path).toBe('/Names/One')
    refused(['content', 'show', '/Names/Two'], 'not_found', 'there is "One", "Last"')
    refused(['content', 'show', '/Names/Nine', ...there], 'not_found', 'there is "Two", "Last"')

    // Through a renamed parent, and one renamed again.
    expect(show('/Names/Two/Below', ...there).path).toBe('/Names/Two/Below')
    expect(update('/Names/Two', 'Three').path).toBe('/Names/Three')
    expect(update('/Names/Three/Below', 'Under').path).toBe('/Names/Three/Under')

    // Another page there may take the name it had, and is the one that name then finds.
    const made = json<{ key: string }>('content', 'new', '/Names/One', ...page, ...there)
    expect(show('/Names/One', ...there).key).toBe(made.key)
    expect(made.key).not.toBe(key)

    expect(ok('content', 'unpublish', '/Names/Three/Under', ...there)).toContain('Under')
    expect(ok('content', 'sort', '/Names', 'Last', 'Three', '--dry-run', ...there)).toContain(
      'Three',
    )
    const moved = json<{ items: Array<{ key: string; name: string }>; target: { name: string } }>(
      ...['content', 'move', '/Names/One', '--to', '/Names/Three', ...there],
    )
    expect(moved).toMatchObject({
      items: [{ key: made.key, name: 'One' }],
      target: { name: 'Three' },
    })
    expect(ok('content', 'delete', '/Names/Three', ...there)).toContain('Three')
    expect(show('/Names/One').key).toBe(key)
    ok('workspace', 'discard', 'Renames', '--yes')
  }, 180_000)

  test('its merge takes live what was changed and made there', () => {
    ok('workspace', 'publish', 'Spring', '--yes')
    const home = show('/Home')
    expect(title(home)).toBe('Spring sale')
    expect(home.variants[0]?.state).toBe('Published')
    expect(show('/Home/Offers/Bread').variants[0]?.state).toBe('Published')
    expect(show('/Home/Two').path).toBe('/Home/Two')
    refused(['content', 'show', '/Home', ...IN], 'not_found', 'no open workspace "Spring"')
  }, 120_000)

  test('a site still setting CROMBOLO_WORKSPACES_REQUIRED changes Main, and upgrade check names its successor (story 670)', () => {
    const retired = { CROMBOLO_WORKSPACES_REQUIRED: 'true' }
    const made = cli(
      ['content', 'new', '/Home/Mine', '--type', 'contentPage', '-o', 'json'],
      retired,
    )
    expect(made.code, made.out + made.err).toBe(0)
    expect(JSON.parse(made.out).workspace).toBeNull()
    expect(show('/Home/Mine').path).toBe('/Home/Mine')
    const check = cli(['upgrade', 'check'], retired)
    expect(check.out).toContain(
      '  setting  CROMBOLO_WORKSPACES_REQUIRED is no longer read: set CROMBOLO_MAIN_WORKSPACE_ONLY in its place',
    )
    const json = cli(['upgrade', 'check', '-o', 'json'], retired)
    expect(JSON.parse(json.out).retiredSettings).toEqual(['CROMBOLO_WORKSPACES_REQUIRED'])
    expect(JSON.parse(cli(['upgrade', 'check', '-o', 'json']).out).retiredSettings).toEqual([])
  }, 120_000)

  test('workspace list shows each own workspace the upgrade named (story 670)', async () => {
    await database(async (db) => {
      const owner = String(
        (await db.q.selectFrom('user_account').select('key').executeTakeFirstOrThrow()).key,
      )
      const own = await new WorkspaceRepository(db).open({
        name: 'Changes by Administrator',
        ownerKey: owner,
        quiet: true,
      })
      const node = Number(
        (await db.q.selectFrom('node').select('id').orderBy('id').executeTakeFirstOrThrow()).id,
      )
      await db.q
        .insertInto('workspace_pending')
        .values({
          workspace_id: own.id,
          node_id: node,
          kind: 'trash',
          recorded_at: DbDate.toDb(new Date()),
        })
        .execute()
      await db.q
        .updateTable('workspace')
        .set({ personal: db.dialect.boolValue(true) as boolean })
        .where('id', '=', own.id)
        .execute()
      await undoRolledBackTo(db)
      await db.exec("DELETE FROM migration_history WHERE name = 'NameOwnWorkspaces'")
      await db.exec(
        'UPDATE key_value SET value = ? WHERE value IN (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [
          approvalNoticesMigration.to,
          rolledBackToMigration.to,
          analyticsFiguresMigration.to,
          mergeChoicesMigration.to,
          webhooksInDatabaseMigration.to,
          pageRequestsRemovedMigration.to,
          workspaceActionsMigration.to,
          jobPlacesMigration.to,
          scratchRecordsMigration.to,
          scratchRecordPeopleMigration.to,
          linkedWorkspacesMigration.to,
          formTypesMigration.to,
          entryAnswersMarkedMigration.to,
          handlerRunsEmptiedMigration.to,
          entryWorkMigration.to,
          formsTablesDroppedMigration.to,
          workspaceHoldsMigration.to,
          scheduledClashesMigration.to,
          rejectionThreadsMigration.to,
          personPicturesMigration.to,
          userHandlesMigration.to,
          compositionOrderMigration.to,
          valuesAsTheyAreMigration.to,
        ],
      )
      await migrate(db, cromboloPlan, { by: 'test' })
    })
    const name = ownWorkspaceName('Administrator', new Date())
    const listed = json<{ items: Array<{ name: string }> }>('workspace', 'list', '--all')
    expect(listed.items.map((w) => w.name)).toContain(name)
    expect(ok('workspace', 'list', '--all')).toContain(name)
  }, 120_000)
})
