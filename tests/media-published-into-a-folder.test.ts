/** Media made in a workspace is, once published, for whom its folder says new files are. */
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { join } from 'node:path'
import { SYSTEM_MEDIA_TYPE_KEYS } from '@crombolo/core'
import { MediaAccessRepository, WorkspaceRepository } from '@crombolo/data'
import { REMOTE_API_PATH } from '@crombolo/server'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, giveAdminsInstallCode, ORIGIN, V1 } from './support/harness.ts'
import { CONFIG } from './support/operation-site.ts'
import { type OperationsSite, operationsSite, WORKSPACES } from './support/workspace-operations.ts'

setDefaultTimeout(60_000)

const ACCESS = `${BACKOFFICE}/crombolo/api/media-access`
const RULE = { publicRead: false, groups: [], newRead: 'creator', newWrite: 'none' }
const AS_UPLOADED = { readPolicy: 'creator', writePolicy: 'none' } as const
const INHERITS = { readPolicy: 'inherit', writePolicy: 'inherit' }
const MEMBERS = { readPolicy: 'members', writePolicy: 'inherit' }

let s: OperationsSite

/** A picture made in a folder; where, and in which workspace. */
async function picture(parent: string | null, workspace?: string, site = s) {
  const id = crypto.randomUUID()
  const form = new FormData()
  form.set('Id', id)
  const pixel = await Bun.file(join(import.meta.dir, 'fixtures', 'pixel.png')).bytes()
  form.set('File', new File([pixel], 'picture.png'))
  const sent = await site.h.call(`${V1}/temporary-file`, { method: 'POST', body: form })
  expect(sent.status).toBe(201)
  return site.keyOf(
    await site.ok(
      'POST',
      '/media',
      {
        mediaType: { id: SYSTEM_MEDIA_TYPE_KEYS.Image },
        parent: parent ? { id: parent } : null,
        values: [
          {
            alias: 'umbracoFile',
            culture: null,
            segment: null,
            value: { src: '', temporaryFileId: id, crops: [], focalPoint: null },
          },
        ],
        variants: [{ culture: null, segment: null, name: site.fresh('Picture') }],
      },
      workspace,
    ),
  )
}
const setRule = (folder: string, workspace?: string, site = s, rule: unknown = RULE) =>
  site.ok('PUT', `${ACCESS}/${folder}`, { rule }, workspace)
const setItem = (key: string, item: unknown, workspace: string) =>
  s.ok('PUT', `${ACCESS}/${key}`, { item }, workspace)
async function uploads(site = s) {
  const folder = await site.make('media', site.fresh('Uploads'))
  await setRule(folder, undefined, site)
  return folder
}
const inMain = (key: string, site = s) => new MediaAccessRepository(site.db).itemAccess(key)
const shown = async (key: string, workspace?: string) =>
  (await s.read<{ item: object }>(`${ACCESS}/${key}`, workspace)).item

describe(`media published into a folder with settings for new files (${dialectUnderTest})`, () => {
  beforeAll(async () => {
    s = await operationsSite()
  })
  afterAll(() => s.close())

  test('it is what a file uploaded there is, and is shown so before', async () => {
    const folder = await uploads()
    const uploaded = await picture(folder)
    const workspace = await s.opened()
    const made = await picture(folder, workspace)
    const below = await s.make('media', 'Below', folder, workspace)
    const deeper = await picture(below, workspace)
    const elsewhere = await picture(null, workspace)
    expect(await shown(made, workspace)).toMatchObject(AS_UPLOADED)
    await s.publishing(workspace)
    for (const key of [uploaded, made, deeper])
      expect(await inMain(key)).toEqual({ ...AS_UPLOADED, creatorMemberKey: null })
    for (const key of [below, elsewhere]) expect(await inMain(key)).toMatchObject(INHERITS)
  })

  test('a folder and its settings made with it count, and so does where it is as it is published', async () => {
    const [folder, workspace] = [await uploads(), await s.opened()]
    const own = await s.make('media', 'Own', null, workspace)
    await setRule(own, workspace)
    const made = await picture(own, workspace)
    const movedIn = await picture(null, workspace)
    const movedOut = await picture(folder, workspace)
    await s.ok('PUT', `/media/${movedIn}/move`, { target: { id: folder } }, workspace)
    await s.ok('PUT', `/media/${movedOut}/move`, { target: null }, workspace)
    expect(await shown(made, workspace)).toMatchObject(AS_UPLOADED)
    await s.publishing(workspace)
    for (const key of [made, movedIn]) expect(await inMain(key)).toMatchObject(AS_UPLOADED)
    expect(await inMain(movedOut)).toMatchObject(INHERITS)
  })

  test('what is set for it in the workspace is kept, following its folder too', async () => {
    const [folder, workspace] = [await uploads(), await s.opened()]
    const [members, follows] = [await picture(folder, workspace), await picture(folder, workspace)]
    await setItem(members, MEMBERS, workspace)
    await setItem(follows, INHERITS, workspace)
    expect(await shown(members, workspace)).toMatchObject(MEMBERS)
    expect(await shown(follows, workspace)).toMatchObject(INHERITS)
    await s.publishing(workspace)
    expect(await inMain(members)).toMatchObject(MEMBERS)
    expect(await inMain(follows)).toMatchObject(INHERITS)
  })

  test('a workspace with settings of its own shows what Main has set since beside them', async () => {
    const [folder, other, workspace] = [await uploads(), await uploads(), await s.opened()]
    const made = await picture(folder, workspace)
    await setRule(other, workspace, s, { ...RULE, newRead: 'members' })
    await setRule(folder, undefined, s, { ...RULE, newWrite: 'creator' })
    const [held, above] = [
      { readPolicy: 'creator', writePolicy: 'creator' },
      { ...RULE, newWrite: 'creator' },
    ]
    const ruleIn = async (key: string) =>
      (await s.read<{ own: object }>(`${ACCESS}/${key}`, workspace)).own
    expect(await ruleIn(folder)).toMatchObject(above)
    expect(await ruleIn(other)).toMatchObject({ newRead: 'members' })
    expect(await shown(made, workspace)).toMatchObject(held)
    await s.publishing(workspace)
    expect(await inMain(made)).toMatchObject(held)
  })

  test('its creator is kept, with what is set for it', async () => {
    const [folder, workspace] = [await uploads(), await s.opened()]
    const { id } = (await new WorkspaceRepository(s.db).byKey(workspace)) as { id: number }
    const [made, set] = [await picture(folder, workspace), await picture(folder, workspace)]
    const creatorMemberKey = crypto.randomUUID()
    const access = new MediaAccessRepository(s.db, { workspace: id })
    for (const key of [made, set]) await access.setCreator(key, creatorMemberKey)
    await setItem(set, MEMBERS, workspace)
    await s.publishing(workspace)
    expect(await inMain(made)).toEqual({
      readPolicy: 'creator',
      writePolicy: 'none',
      creatorMemberKey,
    })
    expect(await inMain(set)).toEqual({
      readPolicy: 'members',
      writePolicy: 'inherit',
      creatorMemberKey,
    })
  })

  test('copied to another workspace, it has what was set for it in the first', async () => {
    const [folder, from, to] = [await uploads(), await s.opened(), await s.opened()]
    const [plain, members] = [await picture(folder, from), await picture(folder, from)]
    await setItem(members, MEMBERS, from)
    for (const page of [plain, members])
      await s.ok('POST', `${WORKSPACES}/${from}/changes/copy`, { to, page, confirm: true })
    await s.publishing(to)
    expect(await inMain(plain)).toMatchObject(AS_UPLOADED)
    expect(await inMain(members)).toMatchObject(MEMBERS)
  })

  test('published together, each by the settings the ones before it leave', async () => {
    const [folder, first, second] = [await uploads(), await s.opened(), await s.opened()]
    const one = await picture(folder, first)
    const two = await picture(folder, second)
    await setRule(folder, second, s, { ...RULE, newRead: 'members' })
    await s.ok('POST', `${WORKSPACES}/publish`, { workspaces: [first, second] })
    expect(await inMain(one)).toMatchObject(AS_UPLOADED)
    expect(await inMain(two)).toMatchObject({ readPolicy: 'members', writePolicy: 'none' })
  })

  test('deleted and brought back by an undo, it is as it was, not as a new file', async () => {
    const folder = await s.make('media', s.fresh('Open'))
    const [follows, members] = [await picture(folder), await picture(folder)]
    await s.ok('PUT', `${ACCESS}/${members}`, { item: MEMBERS })
    await setRule(folder)
    const workspace = await s.opened()
    for (const key of [follows, members])
      await s.ok('DELETE', `/media/${key}`, undefined, workspace)
    await s.publishing(workspace)
    const changes = `${BACKOFFICE}/crombolo/api/changes`
    const { items } = await s.read<{ items: Array<{ id: string }> }>(changes)
    const undone = (await (
      await s.ok('POST', `${changes}/${items[0]?.id}/revert`, { inWorkspace: true })
    ).json()) as { undoWorkspace: { key: string } }
    await s.publishing(undone.undoWorkspace.key)
    expect(await inMain(follows)).toMatchObject(INHERITS)
    expect(await inMain(members)).toMatchObject(MEMBERS)
  })
})

test(`staged from another site, it is what a file uploaded where it goes is (${dialectUnderTest})`, async () => {
  const folder = crypto.randomUUID()
  const site = async () => {
    const one = await operationsSite({ config: CONFIG })
    await giveAdminsInstallCode(one.h)
    await one.ok('POST', '/media', { ...one.body('media', 'Uploads'), id: folder })
    await setRule(folder, undefined, one)
    const remote = async (path: string, init: RequestInit = {}) => {
      const answer = await one.h.server.fetch(
        new Request(`${ORIGIN}${REMOTE_API_PATH}/environments/production/${path}`, {
          ...init,
          headers: { cookie: one.h.cookie(), ...(init.headers as Record<string, string>) },
        }),
      )
      expect(answer.status, await answer.clone().text()).toBe(200)
      return answer
    }
    return { one, remote }
  }
  const from = await site()
  const workspace = await from.one.opened()
  const key = await picture(folder, workspace, from.one)
  await from.one.publishing(workspace)
  const { items } = (await (await from.remote('changes')).json()) as {
    items: Array<{ id: string }>
  }
  const taken = await from.remote(`changes/${items[0]?.id}/bundle`)
  const body = await taken.bytes()
  const headers = {
    'crombolo-sha256': taken.headers.get('crombolo-sha256') as string,
    'content-type': 'application/gzip',
  }
  await from.one.close()
  for (const stage of [true, false]) {
    const to = await site()
    const answer = await to.remote(`changes?${stage ? 'stage' : 'publish'}=true`, {
      method: 'PUT',
      body,
      headers,
    })
    const { workspace: into } = (await answer.json()) as { workspace?: string }
    if (stage) await to.one.publishing(into as string)
    expect(await inMain(key, to.one)).toMatchObject(AS_UPLOADED)
    await to.one.close()
  }
})
