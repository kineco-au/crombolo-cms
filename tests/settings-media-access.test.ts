/**
 * Story 544: media access settings travel in a change. A rule or an item's own policies saved
 * in Main is recorded as the person's edit; in a workspace it lands in the workspace's copy
 * of the media access file, Main's rows untouched; a locked site refuses a rule. An item a
 * member uploaded keeps its policies on the site, never in the file.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { SYSTEM_MEDIA_TYPE_KEYS } from '@crombolo/core'
import {
  ChangeRepository,
  MediaAccessRepository,
  SETTINGS_MEDIA_ACCESS_FILE,
  WorkspaceFileRepository,
  WorkspaceRepository,
} from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, signedInServer, V1 } from './support/harness.ts'
import { SCHEMA_TS } from './support/schema-files.ts'

const API = `${BACKOFFICE}/crombolo/api/media-access`
const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`
const MEMBER = 'aaaaaaaa-0000-4000-8000-000000000001'

const open: Harness[] = []
const dirs: string[] = []
afterEach(async () => {
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const RULE = {
  publicRead: false,
  groups: [{ name: 'Staff', read: true, write: false }],
  newRead: null,
  newWrite: null,
  memberTypes: [],
  memberMaxBytes: null,
}

async function site(extra: Record<string, unknown> = {}) {
  const root = mkdtempSync(join(process.cwd(), 'output', 'settings-media-access-'))
  dirs.push(root)
  mkdirSync(join(root, 'schema'), { recursive: true })
  mkdirSync(join(root, 'components', 'content-types'), { recursive: true })
  writeFileSync(join(root, 'schema', 'schema.ts'), SCHEMA_TS)
  const h = await signedInServer({
    eachPublished: true,
    config: {
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      mediaDir: join(root, 'media'),
      ...extra,
    },
  })
  open.push(h)
  const send = (method: string, path: string, body?: unknown, workspace?: string) =>
    h.call(path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(workspace ? { 'crombolo-workspace': workspace } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const folder = async (name: string) => {
    const response = await h.post(`${V1}/media`, {
      mediaType: { id: SYSTEM_MEDIA_TYPE_KEYS.Folder },
      parent: null,
      values: [],
      variants: [{ culture: null, segment: null, name }],
    })
    expect(response.status).toBe(201)
    return response.headers.get('umb-generated-resource') as string
  }
  const opened = async (name: string) => {
    const response = await send('POST', WORKSPACES, { name })
    expect(response.status).toBe(201)
    const { key } = (await response.json()) as { key: string }
    const workspace = await new WorkspaceRepository(h.server.db).byKey(key)
    return { key, id: workspace?.id as number }
  }
  const held = async (workspaceId: number) =>
    (await new WorkspaceFileRepository(h.server.db).held(workspaceId, SETTINGS_MEDIA_ACCESS_FILE))
      ?.text ?? null
  const recorded = async () => {
    const changes = new ChangeRepository(h.server.db)
    const found = []
    for (const change of (await changes.list()).items)
      for (const item of await changes.itemsOf(change.id))
        if (item.path === SETTINGS_MEDIA_ACCESS_FILE) found.push(item)
    return found
  }
  for (const name of ['Staff', 'Editors'])
    expect((await h.post(`${V1}/member-group`, { name })).status).toBe(201)
  const access = new MediaAccessRepository(h.server.db)
  return { h, send, folder, opened, held, recorded, access }
}

describe(`media access settings in a change (${dialectUnderTest})`, () => {
  test('a rule saved in Main is recorded as the person’s edit, its line in the file', async () => {
    const s = await site()
    const folder = await s.folder('Private')
    expect((await s.h.put(`${API}/${folder}`, { rule: RULE })).status).toBe(200)
    expect((await s.access.byNodeKey(folder))?.groups).toEqual(RULE.groups)
    const found = await s.recorded()
    expect(found).toHaveLength(1)
    expect(found[0]?.after).toContain(`"key":"rule:${folder.toLowerCase()}"`)
    expect(found[0]?.after).toContain('"Staff"')
  })

  test('in a workspace a rule lands in its copy of the file; Main’s is unchanged', async () => {
    const s = await site({ workspaces: true })
    const folder = await s.folder('Private')
    expect((await s.h.put(`${API}/${folder}`, { rule: RULE })).status).toBe(200)
    const sale = await s.opened('Spring sale')

    const changed = { ...RULE, groups: [{ name: 'Editors', read: true, write: true }] }
    expect((await s.send('PUT', `${API}/${folder}`, { rule: changed }, sale.key)).status).toBe(200)
    const text = await s.held(sale.id)
    expect(text).toContain(`"key":"rule:${folder.toLowerCase()}"`)
    expect(text).toContain('"Editors"')
    expect((await s.access.byNodeKey(folder))?.groups).toEqual(RULE.groups)

    const there = (await (await s.send('GET', `${API}/${folder}`, undefined, sale.key)).json()) as {
      own: { groups: Array<{ name: string }> } | null
    }
    expect(there.own?.groups.map((g) => g.name)).toEqual(['Editors'])
    const shared = (await (await s.send('GET', `${API}/${folder}`)).json()) as {
      own: { groups: Array<{ name: string }> } | null
    }
    expect(shared.own?.groups.map((g) => g.name)).toEqual(['Staff'])

    expect((await s.send('DELETE', `${API}/${folder}`, undefined, sale.key)).status).toBe(200)
    expect((await s.held(sale.id)) ?? '').not.toContain(`rule:${folder.toLowerCase()}`)
    expect(await s.access.byNodeKey(folder)).toBeDefined()
  })

  test('on a locked site a rule is refused', async () => {
    const s = await site({
      contentEditing: 'locked',
      contentEditedAt: 'https://edit.example.test/crombolo',
    })
    const key = crypto.randomUUID()
    expect((await s.h.put(`${API}/${key}`, { rule: RULE })).status).toBe(409)
    expect((await s.h.del(`${API}/${key}`)).status).toBe(409)
  })

  test('an item’s policies in a workspace land in the file; inherit takes the line away', async () => {
    const s = await site({ workspaces: true })
    const folder = await s.folder('Report')
    const sale = await s.opened('Spring sale')
    const item = { readPolicy: 'none', writePolicy: 'none' }
    expect((await s.send('PUT', `${API}/${folder}`, { item }, sale.key)).status).toBe(200)
    const line = `{"key":"item:${folder.toLowerCase()}","read":"none","write":"none"}`
    expect(await s.held(sale.id)).toContain(line)
    expect((await s.access.itemAccess(folder))?.readPolicy).toBe('inherit')

    const there = (await (await s.send('GET', `${API}/${folder}`, undefined, sale.key)).json()) as {
      item: { readPolicy: string }
    }
    expect(there.item.readPolicy).toBe('none')

    const inherit = { readPolicy: 'inherit', writePolicy: 'inherit' }
    expect((await s.send('PUT', `${API}/${folder}`, { item: inherit }, sale.key)).status).toBe(200)
    expect((await s.held(sale.id)) ?? '').not.toContain(`item:${folder.toLowerCase()}`)
  })

  test('a member upload’s policies are the site’s own, never in the file', async () => {
    const s = await site({ workspaces: true })
    const upload = await s.folder('Upload')
    expect(await s.access.setCreator(upload, MEMBER)).toBe(true)
    const item = { readPolicy: 'creator', writePolicy: 'creator' }

    expect((await s.h.put(`${API}/${upload}`, { item })).status).toBe(200)
    expect((await s.access.itemAccess(upload))?.readPolicy).toBe('creator')
    for (const change of await s.recorded())
      expect(change.after ?? '').not.toContain(`item:${upload.toLowerCase()}`)

    const sale = await s.opened('Spring sale')
    const none = { readPolicy: 'none', writePolicy: 'none' }
    expect((await s.send('PUT', `${API}/${upload}`, { item: none }, sale.key)).status).toBe(200)
    expect((await s.access.itemAccess(upload))?.readPolicy).toBe('none')
    expect((await s.held(sale.id)) ?? '').not.toContain(`item:${upload.toLowerCase()}`)
  })
})
