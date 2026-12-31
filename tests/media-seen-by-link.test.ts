/** On a workspace's site, a link's holder is served the media a visitor will be once it is published. */
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { join } from 'node:path'
import { SYSTEM_MEDIA_TYPE_KEYS } from '@crombolo/core'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, ORIGIN, V1 } from './support/harness.ts'
import { type OperationsSite, operationsSite, WORKSPACES } from './support/workspace-operations.ts'

setDefaultTimeout(60_000)

const ACCESS = `${BACKOFFICE}/crombolo/api/media-access`
const OPEN = { publicRead: true, groups: [], newRead: null, newWrite: null }
const CLOSED = { publicRead: false, groups: [], newRead: 'creator', newWrite: 'none' }

let s: OperationsSite

async function file() {
  const id = crypto.randomUUID()
  const form = new FormData()
  form.set('Id', id)
  const pixel = await Bun.file(join(import.meta.dir, 'fixtures', 'pixel.png')).bytes()
  form.set('File', new File([pixel], 'picture.png'))
  const sent = await s.h.call(`${V1}/temporary-file`, { method: 'POST', body: form })
  expect(sent.status).toBe(201)
  const value = { src: '', temporaryFileId: id, crops: [], focalPoint: null }
  return [{ alias: 'umbracoFile', culture: null, segment: null, value }]
}
const named = () => [{ culture: null, segment: null, name: s.fresh('Picture') }]
const srcOf = async (key: string, workspace?: string) => {
  const { values } = await s.read<{ values: Array<{ alias: string; value: { src: string } }> }>(
    `/media/${key}`,
    workspace,
  )
  return values.find((v) => v.alias === 'umbracoFile')?.value.src as string
}
async function picture(parent: string | null, workspace?: string) {
  const body = {
    mediaType: { id: SYSTEM_MEDIA_TYPE_KEYS.Image },
    parent: parent ? { id: parent } : null,
    values: await file(),
    variants: named(),
  }
  const key = s.keyOf(await s.ok('POST', '/media', body, workspace))
  return { key, src: await srcOf(key, workspace) }
}
const settings = (key: string, body: unknown, workspace?: string) =>
  s.ok('PUT', `${ACCESS}/${key}`, body, workspace)
async function folder(rule?: unknown, workspace?: string) {
  const key = await s.make('media', s.fresh('Folder'), null, workspace)
  if (rule) await settings(key, { rule }, workspace)
  return key
}
/** A workspace, and what it answers a holder of its link, signed in too or not. */
async function shared() {
  const workspace = await s.opened()
  const { url } = (await (
    await s.ok('POST', `${WORKSPACES}/${workspace}/links`, { days: 1 })
  ).json()) as { url: string }
  const link = new URL(url).searchParams.get('crombolo-workspace-link') as string
  const get = async (src: string, headers: Record<string, string> = {}) => {
    const answer = await s.h.server.fetch(new Request(`${ORIGIN}${src}`, { headers }))
    return answer.status
  }
  return {
    workspace,
    byLink: (src: string) => get(src, { 'crombolo-workspace-link': link }),
    signedIn: (src: string) => get(src, { 'crombolo-workspace-link': link, cookie: s.h.cookie() }),
  }
}

describe(`media on a workspace's site (${dialectUnderTest})`, () => {
  beforeAll(async () => {
    s = await operationsSite({ config: { links: { maxDays: 30 } } })
  })
  afterAll(() => s.close())

  test('a new file is served by the setting it will have, and to someone who may open it', async () => {
    const [open, closed] = [await folder(OPEN), await folder(CLOSED)]
    const { workspace, byLink, signedIn } = await shared()
    const shown = [await picture(open, workspace), await picture(null, workspace)]
    const kept = await picture(closed, workspace)
    const below = await s.make('media', 'Below', closed, workspace)
    const deeper = await picture(below, workspace)
    for (const { src } of shown)
      expect([await byLink(src), await signedIn(src)]).toEqual([200, 200])
    for (const { src } of [kept, deeper])
      expect([await byLink(src), await signedIn(src)]).toEqual([404, 200])
    expect(await byLink(`${kept.src}?width=10`)).toBe(404)
  })

  test('what the workspace says of the file, its folder and its place counts', async () => {
    const [open, closed] = [await folder(OPEN), await folder(CLOSED)]
    const { workspace, byLink } = await shared()
    const own = await folder(CLOSED, workspace)
    const inOwn = await picture(own, workspace)
    const [set, movedIn, movedOut] = [
      await picture(open, workspace),
      await picture(open, workspace),
      await picture(closed, workspace),
    ]
    const members = { readPolicy: 'members', writePolicy: 'inherit' }
    await settings(set.key, { item: members }, workspace)
    const move = (key: string, id: string) =>
      s.ok('PUT', `/media/${key}/move`, { target: { id } }, workspace)
    await move(movedIn.key, closed)
    await move(movedOut.key, open)
    for (const { src } of [inOwn, set, movedIn]) expect(await byLink(src)).toBe(404)
    expect(await byLink(movedOut.src)).toBe(200)
  })

  test('a new file of an item in Main is served by the item’s setting, where it will be', async () => {
    const [open, closed] = [await folder(OPEN), await folder(CLOSED)]
    const [shown, kept, going] = [await picture(open), await picture(closed), await picture(open)]
    const { workspace, byLink, signedIn } = await shared()
    const replaced = async (key: string) => {
      const now = await s.read(`/media/${key}`, workspace)
      await s.ok('PUT', `/media/${key}`, { ...now, values: await file() }, workspace)
      return srcOf(key, workspace)
    }
    expect(await byLink(await replaced(shown.key))).toBe(200)
    const src = await replaced(kept.key)
    expect([await byLink(src), await signedIn(src)]).toEqual([404, 200])
    const moved = await replaced(going.key)
    expect(await byLink(moved)).toBe(200)
    await s.ok('PUT', `/media/${going.key}/move`, { target: { id: closed } }, workspace)
    expect(await byLink(moved)).toBe(404)
  })

  test('a folder Main closed since the workspace set another counts too', async () => {
    const [later, other] = [await folder(OPEN), await folder(OPEN)]
    const { workspace, byLink } = await shared()
    await settings(other, { rule: { ...OPEN, newRead: 'members' } }, workspace)
    const [kept, open] = [await picture(later, workspace), await picture(null, workspace)]
    const members = await picture(other, workspace)
    expect(await byLink(kept.src)).toBe(200)
    await settings(later, { rule: CLOSED })
    expect([await byLink(kept.src), await byLink(members.src)]).toEqual([404, 404])
    expect(await byLink(open.src)).toBe(200)
  })

  test('a published file is served by the setting it has', async () => {
    const [open, closed] = [await folder(OPEN), await folder(CLOSED)]
    const [shown, kept] = [await picture(open), await picture(closed)]
    const { byLink, signedIn } = await shared()
    expect(await byLink(shown.src)).toBe(200)
    expect([await byLink(kept.src), await signedIn(kept.src)]).toEqual([404, 200])
  })
})
