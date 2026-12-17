/**
 * Story 540: member types are the site's settings, kept in `schema/member-types/`, never in
 * a workspace, a change or an extension; `crombolo upgrade definitions` moves them there.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { MEMBER_TYPES_MESSAGE } from '@crombolo/core'
import {
  ContentTypeRepository,
  type Db,
  WorkspaceFileRepository,
  WorkspaceRepository,
} from '@crombolo/data'
import { loadSchemaDirectory } from '@crombolo/schema'
import { MEMBER_TYPES_SCREEN } from '../packages/backoffice-host/plugin/live-site.js'
import { CARDS, treeFor } from '../packages/backoffice-host/plugin/settings-cards.js'
import { newRowItemHref, rowItemHref } from '../packages/backoffice-host/plugin/type-tree-model.js'
import { ConversionError } from '../packages/cli/src/support/upgrade-definitions.ts'
import {
  applyLayout,
  moveWorkspaceFiles,
  planLayout,
} from '../packages/cli/src/support/upgrade-layout.ts'
import { carriedSections } from '../packages/server/src/bundle-sections.ts'
import { withSharedMemberTypes } from '../packages/server/src/definition-tree.ts'
import { changeFileProblem, MEMBER_TYPE_PLACE } from '../packages/server/src/workspace-schema.ts'
import { migratedDb } from './support/db.ts'
import { BACKOFFICE, type Harness, signedInServer, V1 } from './support/harness.ts'

const made: string[] = []
const dbs: Db[] = []
const servers: Harness[] = []
afterEach(async () => {
  for (const h of servers.splice(0)) await h.db.close().catch(() => {})
  while (dbs.length > 0) await dbs.pop()?.close()
  while (made.length > 0) rmSync(made.pop() as string, { recursive: true, force: true })
})

const SCHEMA_TS = `import { siteSettings } from '@crombolo/crombolo/schema'

export const settings = siteSettings({ version: '1.0.0' })
`

const CUSTOMER = `import { memberType, textstring } from '@crombolo/crombolo/schema'

export const customer = memberType({
  name: 'Customer',
  properties: { nickname: { type: textstring, name: 'Nickname' } },
})
`

/** As 0.93 wrote one: in `schema/`, its folder said in a line. */
const STAFF_093 = `import { memberType } from '@crombolo/crombolo/schema'

export const staff = memberType({
  name: 'Staff',
  folder: 'People',
})
`

function siteOf(files: Record<string, string>) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'member-types-settings-'))
  made.push(root)
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  const dirs = {
    siteDir: root,
    schemaDir: join(root, 'schema'),
    componentsDir: join(root, 'components'),
  }
  mkdirSync(dirs.componentsDir, { recursive: true })
  return { root, dirs, at: (path: string) => join(root, path) }
}

describe('where member types are kept', () => {
  test('in schema/member-types/ at any depth; components/member-types/ is said to move', () => {
    const { dirs } = siteOf({
      'schema/schema.ts': SCHEMA_TS,
      'schema/member-types/shop/customer.type.ts': CUSTOMER,
    })
    const loaded = loadSchemaDirectory(dirs.schemaDir, { componentsDir: dirs.componentsDir })
    expect(loaded.problems).toEqual([])
    expect(loaded.set.memberTypes?.map((t) => t.alias)).toEqual(['customer'])

    const before = siteOf({
      'schema/schema.ts': SCHEMA_TS,
      'components/member-types/customer.type.ts': CUSTOMER,
    })
    const old = loadSchemaDirectory(before.dirs.schemaDir, {
      componentsDir: before.dirs.componentsDir,
    })
    expect(old.set.memberTypes ?? []).toEqual([])
    expect(old.problems).toContainEqual(
      expect.objectContaining({ file: 'components/member-types/', message: MEMBER_TYPES_MESSAGE }),
    )
  })
})

describe('crombolo upgrade definitions', () => {
  test('moves them from components/ and a 0.93 folder line into its folder', () => {
    const { dirs, at } = siteOf({
      'schema/schema.ts': SCHEMA_TS,
      'components/member-types/shop/customer.type.ts': CUSTOMER,
      'schema/member-types/staff.type.ts': STAFF_093,
    })
    const plan = planLayout(dirs)
    expect(plan.report.moved).toEqual([
      { from: 'schema/member-types/staff.type.ts', to: 'schema/member-types/People/staff.type.ts' },
      {
        from: 'components/member-types/shop/customer.type.ts',
        to: 'schema/member-types/shop/customer.type.ts',
      },
    ])
    applyLayout(plan)
    expect(readFileSync(at('schema/member-types/shop/customer.type.ts'), 'utf8')).toBe(CUSTOMER)
    expect(readFileSync(at('schema/member-types/People/staff.type.ts'), 'utf8')).not.toContain(
      'folder:',
    )
    expect(existsSync(at('components/member-types'))).toBe(false)
    // Where they already are, nothing moves.
    expect(planLayout(dirs).moves.size).toBe(0)
  })

  test('drops a workspace’s unchanged copies, and refuses one that changed them, naming it', async () => {
    const { dirs } = siteOf({
      'schema/schema.ts': SCHEMA_TS,
      'components/member-types/customer.type.ts': CUSTOMER,
    })
    const db = await migratedDb()
    dbs.push(db)
    const workspaces = new WorkspaceRepository(db)
    const files = new WorkspaceFileRepository(db)
    const open = async (name: string) =>
      workspaces.open({ name, ownerKey: crypto.randomUUID(), quiet: true })
    const quiet = await open('Quiet')
    await files.snapshot(
      quiet.id,
      new Map([['components/member-types/customer.type.ts', CUSTOMER]]),
    )
    const plan = planLayout(dirs)
    expect(await moveWorkspaceFiles(db, dirs, plan.moves)).toEqual(['Quiet'])
    expect([...(await files.files(quiet.id)).keys()]).toEqual([])

    const busy = await open('Busy')
    await files.snapshot(busy.id, new Map([['components/member-types/customer.type.ts', CUSTOMER]]))
    await files.write(
      busy.id,
      'components/member-types/customer.type.ts',
      CUSTOMER.replace("'Customer'", "'Client'"),
      'additive',
    )
    const refused = moveWorkspaceFiles(db, dirs, plan.moves)
    await expect(refused).rejects.toThrow(ConversionError)
    await expect(refused).rejects.toThrow('"Busy" changed member types')
  })
})

describe('a change and a bundle', () => {
  test('a change never carries a member type', () => {
    expect(changeFileProblem('schema/member-types/customer.type.ts')).toBe(MEMBER_TYPE_PLACE)
    expect(changeFileProblem('components/member-types/customer.type.ts')).toBe(MEMBER_TYPE_PLACE)
  })

  test('a bundle made by 0.95 carries its member types as settings', () => {
    const carried = carriedSections({
      set: {
        manifest: {
          carries: {
            components: [
              'components/member-types/customer.type.ts',
              'components/content-types/post.type.ts',
            ],
          },
        },
      },
      files: new Map([
        ['components/member-types/customer.type.ts', '/b/customer'],
        ['components/content-types/post.type.ts', '/b/post'],
      ]),
    } as never)
    expect(carried.carries.components).toEqual(['components/content-types/post.type.ts'])
    expect(carried.carries.schema).toEqual(['schema/member-types/customer.type.ts'])
    expect(carried.files.get('schema/member-types/customer.type.ts')).toBe('/b/customer')
    expect(carried.files.has('components/member-types/customer.type.ts')).toBe(false)
  })
})

describe('a workspace reads Shared’s member types', () => {
  test('in place of any copy of its own', () => {
    const { dirs } = siteOf({ 'schema/member-types/customer.type.ts': CUSTOMER })
    const own = withSharedMemberTypes(
      new Map([
        ['schema/member-types/old.type.ts', 'stale'],
        ['schema/schema.ts', SCHEMA_TS],
      ]),
      dirs.schemaDir,
    )
    expect([...own.keys()].sort()).toEqual([
      'schema/member-types/customer.type.ts',
      'schema/schema.ts',
    ])
  })

  test('copies none at open, and a save there is refused', async () => {
    const { dirs, root } = siteOf({
      'schema/schema.ts': SCHEMA_TS,
      'schema/member-types/customer.type.ts': CUSTOMER,
    })
    const h = await signedInServer({
      config: {
        schemaDir: dirs.schemaDir,
        componentsDir: dirs.componentsDir,
        mediaDir: join(root, 'media'),
        schemaWritable: true,
        workspaces: true,
      },
    })
    servers.push(h)
    const opened = await h.post(`${BACKOFFICE}/crombolo/api/workspaces`, { name: 'Sale' })
    expect(opened.status).toBe(201)
    const key = ((await opened.json()) as { key: string }).key
    const id = (await new WorkspaceRepository(h.server.db).byKey(key))?.id as number
    const copied = [...(await new WorkspaceFileRepository(h.server.db).files(id)).keys()]
    expect(copied.some((path) => path.includes('member-types'))).toBe(false)

    const type = await new ContentTypeRepository(h.server.db, { kind: 'member' }).byAlias(
      'customer',
    )
    const url = `${V1}/member-type/${type?.key}`
    const model = await h.json<Record<string, unknown>>(url)
    const saved = await h.call(url, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'crombolo-workspace': key },
      body: JSON.stringify({ ...model, name: 'Client' }),
    })
    expect(saved.status).toBe(409)
    expect(await saved.text()).toContain('changed in Shared')
    expect(readFileSync(join(dirs.schemaDir, 'member-types/customer.type.ts'), 'utf8')).toBe(
      CUSTOMER,
    )
    // In Shared it is saved, into schema/.
    const shared = await h.call(url, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...model, name: 'Client' }),
    })
    expect(shared.status, await shared.clone().text()).toBe(200)
    expect(readFileSync(join(dirs.schemaDir, 'member-types/customer.type.ts'), 'utf8')).toContain(
      "'Client'",
    )
  }, 30_000)
})

describe('the back office', () => {
  test('member types open in Members, or in Settings where a live site is named (633)', () => {
    expect(CARDS['Crombolo.Dashboard.MemberTypes']).toMatchObject({
      group: 'Access',
      title: 'Member types',
    })
    expect(treeFor('member-type')).toBeUndefined()
    expect(MEMBER_TYPES_SCREEN.meta).toMatchObject({
      of: 'member',
      editor: 'section/settings/workspace',
    })
    expect(rowItemHref('member', 'k')).toBe(
      'section/member-management/workspace/member-type/edit/k',
    )
    expect(newRowItemHref('member')).toStartWith(
      'section/member-management/workspace/member-type/create/',
    )
    expect(rowItemHref('media', 'k')).toStartWith('section/content/structure/')
  })
})
