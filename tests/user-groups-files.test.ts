/**
 * Story 228: user groups a site declares in `schema/user-groups/`. The file
 * owns what a group is; each environment's Users section keeps where it starts
 * and who is in it. In development a save writes the file back; elsewhere the
 * file's fields are read-only.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { UserGroupRepository } from '@crombolo/data'
import { loadSchemaDirectory, type SchemaUserGroup, setupText } from '@crombolo/schema'
import { type Harness, signedInServer, V1 } from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const open: Harness[] = []
const dirs: string[] = []
afterEach(async () => {
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

/** The group's file; `owners` is the getter's list, as written. */
const subEditors = (
  owners?: string,
) => `import { ${owners?.includes('editor') ? 'editor, ' : ''}userGroup } from '@crombolo/crombolo/schema'

export const subEditors = userGroup({
  name: 'Sub-editors',
  icon: 'icon-edit',
  sections: ['site', 'media'],
  permissions: ['Umb.Document.Read', 'Umb.Document.Update'],
  languages: 'all',${
    owners === undefined
      ? ''
      : `
  get owners() {
    return [${owners}]
  },`
  }
})
`
const SUB_EDITORS = subEditors()
const GROUP_FILE = 'schema/user-groups/subEditors.ts'

/** The groups a site's files declare, and what is wrong with them. */
function declared(files: Record<string, string>) {
  const root = mkdtempSync(join(process.cwd(), 'output', 'user-groups-'))
  dirs.push(root)
  writeFiles(root, { 'schema/schema.ts': SCHEMA_TS, ...files })
  const loaded = loadSchemaDirectory(join(root, 'schema'))
  return {
    root,
    groups: loaded.set.userGroups ?? [],
    said: loaded.problems.map((p) => p.message).join('\n'),
  }
}

const declaredGroup = () => declared({ [GROUP_FILE]: SUB_EDITORS }).groups[0] as SchemaUserGroup

async function site(schemaWritable: boolean, source = SUB_EDITORS) {
  const root = mkdtempSync(join(process.cwd(), 'output', 'user-groups-'))
  dirs.push(root)
  writeFiles(root, { 'schema/schema.ts': SCHEMA_TS, [GROUP_FILE]: source })
  const h = await signedInServer({
    config: { schemaDir: join(root, 'schema'), schemaWritable },
  })
  open.push(h)
  const groups = new UserGroupRepository(h.server.db)
  const group = (await groups.byAlias('subEditors')) as NonNullable<
    Awaited<ReturnType<UserGroupRepository['byAlias']>>
  >
  const read = () => h.json<Record<string, unknown>>(`${V1}/user-group/${group.key}`)
  const put = (body: Record<string, unknown>) => h.put(`${V1}/user-group/${group.key}`, body)
  return { h, root, groups, group, read, put }
}

describe('a user group file', () => {
  test('reads, writes back the same, and refuses what a group cannot hold', () => {
    const { root, groups, said } = declared({ [GROUP_FILE]: SUB_EDITORS })
    expect(said).toBe('')
    expect(groups[0]).toMatchObject({ alias: 'subEditors', languages: 'all' })
    const file = join(root, ...GROUP_FILE.split('/'))
    expect(
      setupText(
        file,
        SUB_EDITORS,
        { kind: 'userGroup', group: groups[0] as SchemaUserGroup },
        { schemaDir: join(root, 'schema') },
      ),
    ).toBe(SUB_EDITORS)
    const bad = declared({
      'schema/user-groups/admin.ts': `import { userGroup } from '@crombolo/crombolo/schema'

export const admin = userGroup({
  name: 'x',
  sections: ['nowhere'],
  permissions: ['Umb.Document.Fly'],
  languages: 'all',
})
`,
    }).said
    expect(bad).toContain('administrators group is built in')
    expect(bad).toContain('"nowhere" is not a section')
    expect(bad).toContain('"Umb.Document.Fly" is not a permission verb')
  })

  test('names its owners, and a group that can move sites cannot have any (story 302)', () => {
    const owned = declared({ [GROUP_FILE]: subEditors('subEditors, editor') })
    expect(owned.said).toBe('')
    expect(owned.groups[0]?.owners).toEqual(['subEditors', 'editor'])
    expect(declaredGroup().owners).toBeUndefined()
    const movers = declared({
      'schema/user-groups/movers.ts': `import { editor, userGroup } from '@crombolo/crombolo/schema'

export const movers = userGroup({
  name: 'Movers',
  sections: [],
  permissions: ['Crombolo.Remote.Push'],
  languages: 'all',
  get owners() {
    return [editor]
  },
})
`,
    })
    expect(movers.said).toContain('cannot have owners')
  })

  test('a file naming the Packages section still loads, without it (story 238)', () => {
    const { groups, said } = declared({
      'schema/user-groups/old.ts': `import { userGroup } from '@crombolo/crombolo/schema'

export const old = userGroup({
  name: 'Old',
  sections: ['settings', 'packages'],
  permissions: [],
  languages: 'all',
})
`,
    })
    expect(said).toBe('')
    expect(groups[0]?.sections).toEqual(['settings'])
  })
})

describe('a declared group', () => {
  test('exists after the boot with what its file says', async () => {
    const { group } = await site(false)
    expect(group).toMatchObject({
      name: 'Sub-editors',
      icon: 'icon-edit',
      hasAccessToAllLanguages: true,
    })
    expect(group.sections.sort()).toEqual(['media', 'site'])
    expect(group.permissions.sort()).toEqual(['Umb.Document.Read', 'Umb.Document.Update'])
  })

  test('outside development: its start node is changed in Users, its file fields are not', async () => {
    const { h, group, groups, read, put } = await site(false)
    const before = await read()
    expect(before.isDeletable).toBe(false)
    expect(before.aliasCanBeChanged).toBe(false)
    expect((await put({ ...before, documentRootAccess: true })).status).toBe(200)
    expect((await groups.byKey(group.key))?.startNodes.document.root).toBe(true)
    const renamed = await put({ ...(await read()), name: 'Copy desk' })
    expect(renamed.status).toBe(409)
    expect(JSON.stringify(await renamed.json())).toContain("comes from the site's files")
    expect((await groups.byKey(group.key))?.name).toBe('Sub-editors')
    const removed = await h.call(`${V1}/user-group/${group.key}`, { method: 'DELETE' })
    expect(removed.status).toBe(409)
  })

  test('in development: a save writes the file back, without its start node', async () => {
    const { root, read, put } = await site(true)
    expect(
      (await put({ ...(await read()), name: 'Copy desk', documentRootAccess: true })).status,
    ).toBe(200)
    const file = readFileSync(join(root, ...GROUP_FILE.split('/')), 'utf8')
    expect(file).toContain("name: 'Copy desk'")
    expect(file).not.toContain('root')
  })

  test('the sync keeps its start node and per-page permissions, and only writes a change', async () => {
    const { group, groups } = await site(false)
    await groups.save({
      ...group,
      startNodes: { ...group.startNodes, document: { root: true, key: null } },
    })
    const declared = declaredGroup() as never
    expect(await groups.syncDeclared([declared])).toEqual({ created: [], updated: [] })
    const renamed = { ...(declared as object), name: 'Copy desk' } as never
    expect(await groups.syncDeclared([renamed])).toEqual({ created: [], updated: ['subEditors'] })
    const after = await groups.byKey(group.key)
    expect(after?.name).toBe('Copy desk')
    expect(after?.startNodes.document.root).toBe(true)
    await expect(
      groups.syncDeclared([{ ...(declared as object), languages: ['xx-XX'] } as never]),
    ).rejects.toThrow('names a language the site does not have')
  })

  test('the sync sets the owners a file names, and refuses one the site does not have (story 302)', async () => {
    const { group, groups } = await site(false)
    const declared = declaredGroup() as object
    const editor = (await groups.byAlias('editor'))?.key as string
    expect(
      await groups.syncDeclared([{ ...declared, owners: ['subEditors', 'editor'] } as never]),
    ).toEqual({ created: [], updated: ['subEditors'] })
    expect((await groups.byKey(group.key))?.owners.sort()).toEqual([group.key, editor].sort())
    expect(
      await groups.syncDeclared([{ ...declared, owners: ['editor', 'subEditors'] } as never]),
    ).toEqual({ created: [], updated: [] })
    // A file that names no owners leaves the environment's alone
    expect(await groups.syncDeclared([declared as never])).toEqual({ created: [], updated: [] })
    expect((await groups.byKey(group.key))?.owners).toHaveLength(2)
    await expect(
      groups.syncDeclared([{ ...declared, owners: ['nobody'] } as never]),
    ).rejects.toThrow('names an owner the site does not have: nobody')
  })

  test('a group a file names as its owner is not deleted in Users (story 1255)', async () => {
    const { h, groups } = await site(true, subEditors('editor'))
    const remove = async (alias: string) =>
      h.call(`${V1}/user-group`, {
        method: 'DELETE',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ userGroupIds: [{ id: (await groups.byAlias(alias))?.key }] }),
      })
    const refused = await remove('editor')
    expect(refused.status).toBe(409)
    expect(await refused.json()).toMatchObject({ operationStatus: 'OwnerInFiles' })
    expect(await groups.byAlias('editor')).toBeDefined()
    expect((await remove('writer')).status).toBe(200)
  })

  test("owners are the environment's unless the file names them (story 302)", async () => {
    const { root, group, groups, read, put } = await site(false)
    const editor = (await groups.byAlias('editor'))?.key as string
    expect((await put({ ...(await read()), owners: [{ id: editor }] })).status).toBe(200)
    expect((await groups.byKey(group.key))?.owners).toEqual([editor])
    const file = join(root, ...GROUP_FILE.split('/'))
    expect(readFileSync(file, 'utf8')).not.toContain('owners')
    const named = await site(false, subEditors('editor'))
    expect((await named.groups.byKey(named.group.key))?.owners).toEqual([editor])
    const fixed = await named.put({ ...(await named.read()), owners: [{ id: named.group.key }] })
    expect(fixed.status).toBe(409)
  })

  test('in development: changing owners a file names writes them back (story 302)', async () => {
    const { root, group, read, put } = await site(true, subEditors('editor'))
    expect((await put({ ...(await read()), owners: [{ id: group.key }] })).status).toBe(200)
    const file = readFileSync(join(root, ...GROUP_FILE.split('/')), 'utf8')
    expect(file).toContain('return [subEditors]')
  })
})
