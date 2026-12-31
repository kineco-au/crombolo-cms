/** Media in a change has, once published on another site, the setting it has where it came from. */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { join } from 'node:path'
import { SYSTEM_MEDIA_TYPE_KEYS } from '@crombolo/core'
import { MediaAccessRepository } from '@crombolo/data'
import { REMOTE_API_PATH } from '@crombolo/server'
import type { ChangeBundle } from '@crombolo/transfer'
import { exchange, linkAt } from '../packages/cli/src/support/linked-workspaces.ts'
import { jsonOf, type WorkSite } from '../packages/cli/src/support/work-site.ts'
import { packChange } from '../packages/server/src/remote-changes.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, ORIGIN, V1 } from './support/harness.ts'
import { changesOf, closeChanges } from './support/operation-site.ts'
import { untar } from './support/tar.ts'
import { publishedThere, type TwoCopies, twoCopies } from './support/two-copies.ts'
import type { OperationsSite } from './support/workspace-operations.ts'

setDefaultTimeout(60_000)

const ACCESS = `${BACKOFFICE}/crombolo/api/media-access`
const OPEN = { publicRead: true, groups: [], newRead: null, newWrite: null }
const CLOSED = { publicRead: false, groups: [], newRead: 'creator', newWrite: 'none' }
const AS_CLOSED = { readPolicy: 'creator', writePolicy: 'none' }
const FOLLOWS = { readPolicy: 'inherit', writePolicy: 'inherit' }
const MEMBERS = { readPolicy: 'members', writePolicy: 'inherit' }

const open: TwoCopies[] = []
afterEach(async () => {
  while (open.length > 0) await open.pop()?.close()
}, 30_000)

const settings = (s: OperationsSite, key: string, body: unknown, workspace?: string) =>
  s.ok('PUT', `${ACCESS}/${key}`, body, workspace)
const inMain = (s: OperationsSite, key: string) => new MediaAccessRepository(s.db).itemAccess(key)

/** Two copies with a folder in both, each with its own setting for new files. */
async function sites(there: unknown, here: unknown) {
  const both = await twoCopies('pages')
  open.push(both)
  const { first, second } = both
  let folder = ''
  const taken = await both.carried(() =>
    both.published(async (w) => {
      folder = await first.make('media', 'Uploads', null, w)
      await settings(first, folder, { rule: there }, w)
    }),
  )
  expect(taken.flatMap(({ conflicts }) => conflicts)).toEqual([])
  if (here !== there) await settings(second, folder, { rule: here })
  await closeChanges(second)
  return { ...both, folder }
}

/** The first site's last change staged in the second to be worked in, as `rewrite` leaves it. */
async function staged(
  { first, second }: TwoCopies,
  rewrite: (change: ChangeBundle) => void = () => {},
) {
  await closeChanges(first)
  const [last] = await changesOf(first)
  const answer = await reached(first, 'first').call('GET', `changes/${last}/bundle`)
  const files = untar(new Uint8Array(await answer.arrayBuffer()))
  const change = JSON.parse(new TextDecoder().decode(files.get('change.json'))) as ChangeBundle
  rewrite(change)
  const media = new Map(
    [...files].flatMap(([path, bytes]) =>
      path.startsWith('media/') ? [[`/${path}`, bytes] as const] : [],
    ),
  )
  change.media = [...media.keys()]
  const body = packChange(change, media) as Uint8Array<ArrayBuffer>
  const put = await reached(second, 'second').call(
    'PUT',
    'changes?stage=true&editable=true',
    body,
    {
      'crombolo-sha256': new Bun.CryptoHasher('sha256').update(body).digest('hex'),
      'content-type': 'application/gzip',
    },
  )
  const { workspace, conflicts } = (await put.json()) as {
    workspace: string
    conflicts?: unknown[]
  }
  expect([put.status, conflicts ?? []]).toEqual([200, []])
  return workspace
}

async function picture(s: OperationsSite, parent: string | null, workspace?: string) {
  const id = crypto.randomUUID()
  const form = new FormData()
  form.set('Id', id)
  const pixel = await Bun.file(join(import.meta.dir, 'fixtures', 'pixel.png')).bytes()
  form.set('File', new File([pixel], 'picture.png'))
  const sent = await s.h.call(`${V1}/temporary-file`, { method: 'POST', body: form })
  expect(sent.status).toBe(201)
  const value = { src: '', temporaryFileId: id, crops: [], focalPoint: null }
  const body = {
    mediaType: { id: SYSTEM_MEDIA_TYPE_KEYS.Image },
    parent: parent ? { id: parent } : null,
    values: [{ alias: 'umbracoFile', culture: null, segment: null, value }],
    variants: [{ culture: null, segment: null, name: s.fresh('Picture') }],
  }
  return s.keyOf(await s.ok('POST', '/media', body, workspace))
}

/** A site as the command line reaches it. */
const reached = (s: OperationsSite, name: string): WorkSite => {
  const call: WorkSite['call'] = (method, path, body, headers = {}) =>
    s.h.server.fetch(
      new Request(`${ORIGIN}${REMOTE_API_PATH}/environments/production/${path}`, {
        method,
        headers: { cookie: s.h.cookie(), 'content-type': 'application/json', ...headers },
        ...(body === undefined
          ? {}
          : {
              body:
                body instanceof Uint8Array
                  ? (body as Uint8Array<ArrayBuffer>)
                  : JSON.stringify(body),
            }),
      }),
    )
  return {
    kind: 'hosted',
    site: name,
    environment: 'production',
    link: { name, address: `https://${name}`, environment: 'production' },
    where: () => name,
    call,
    json: async (method, path, body) => jsonOf(await call(method, path, body)),
    offers: () => true,
    close: async () => {},
  }
}

describe(`media settings in a change (${dialectUnderTest})`, () => {
  for (const [says, there, here, expected] of [
    ['closed there and open here', CLOSED, OPEN, AS_CLOSED],
    ['open there and closed here', OPEN, CLOSED, FOLLOWS],
  ] as const)
    test(`a new item in a folder ${says} is as it is there, published first or sent open`, async () => {
      const both = await sites(there, here)
      const { first, second, folder } = both
      let [made, set, sent] = ['', '', '']
      const taken = await both.carried(() =>
        both.published(async (w) => {
          made = await picture(first, folder, w)
          set = await picture(first, folder, w)
          await settings(first, set, { item: MEMBERS }, w)
        }),
      )
      taken.push(
        await both.carriedOpen(async (w) => {
          sent = await picture(first, folder, w)
        }),
      )
      expect(taken.flatMap(({ conflicts }) => conflicts)).toEqual([])
      for (const s of [first, second]) {
        expect(await inMain(s, made)).toMatchObject(expected)
        expect(await inMain(s, sent)).toMatchObject(expected)
        expect(await inMain(s, set)).toMatchObject(MEMBERS)
      }
    })

  test('a setting made on it here before the publish is kept', async () => {
    const both = await sites(CLOSED, OPEN)
    const { first, second, folder } = both
    let made = ''
    await both.published(async (w) => {
      made = await picture(first, folder, w)
    })
    const workspace = await staged(both)
    await settings(second, made, { item: MEMBERS }, workspace)
    expect((await publishedThere(second, workspace)).status).toBe(200)
    expect(await inMain(second, made)).toMatchObject(MEMBERS)
  })

  test('a change of 0.117.0 says none, so it is as one uploaded here', async () => {
    const both = await sites(OPEN, CLOSED)
    let made = ''
    await both.published(async (w) => {
      made = await picture(both.first, both.folder, w)
    })
    const workspace = await staged(both, (change) => {
      for (const page of change.pages) delete page.mediaAccess
    })
    expect((await publishedThere(both.second, workspace)).status).toBe(200)
    expect(await inMain(both.second, made)).toMatchObject(AS_CLOSED)
  })

  test('a change has the setting it left, and the next one its own', async () => {
    const both = await sites(CLOSED, OPEN)
    const { first, second, folder } = both
    let made = ''
    await both.published(async (w) => {
      made = await picture(first, folder, w)
    })
    await both.closed()
    await both.published((w) => settings(first, made, { item: MEMBERS }, w))
    await both.closed()
    const at = (await both.again()).findIndex((change) =>
      change.pages.some((page) => page.key === made && page.action === 'create'),
    )
    expect(at).toBeGreaterThan(0)
    expect((await both.take(at)).conflicts).toEqual([])
    expect(await inMain(second, made)).toMatchObject(AS_CLOSED)
    for (let next = at - 1; next >= 0; next--) expect((await both.take(next)).conflicts).toEqual([])
    expect(await inMain(second, made)).toMatchObject(MEMBERS)
  })

  test('the setting of an item here is changed as it was there, and asked about where both changed it', async () => {
    const both = await sites(OPEN, OPEN)
    const { first, second, folder } = both
    let made = ''
    await both.carried(() =>
      both.published(async (w) => {
        made = await picture(first, folder, w)
      }),
    )
    const change = (item: unknown) =>
      both.carried(() => both.published((w) => settings(first, made, { item }, w)))
    expect((await change(MEMBERS)).flatMap(({ conflicts }) => conflicts)).toEqual([])
    expect(await inMain(second, made)).toMatchObject(MEMBERS)
    await settings(second, made, { item: AS_CLOSED })
    await closeChanges(second)
    const asked = await change(FOLLOWS)
    expect(asked.flatMap(({ conflicts }) => conflicts)).not.toEqual([])
    expect(await inMain(second, made)).toMatchObject(AS_CLOSED)
  })

  test('a folder’s group this site doesn’t have is said, and nobody is in it', async () => {
    const both = await sites(OPEN, OPEN)
    const { first, second, folder } = both
    await first.ok('POST', '/member-group', { id: crypto.randomUUID(), name: 'Patrons' })
    const groups = [{ name: 'Patrons', read: true, write: false }]
    const [taken] = await both.carried(() =>
      both.published((w) =>
        settings(first, folder, { rule: { ...OPEN, publicRead: false, groups } }, w),
      ),
    )
    expect(taken?.conflicts).toEqual([])
    expect(taken?.notes.join()).toContain('"Uploads" is for members of "Patrons"')
    const rule = await new MediaAccessRepository(second.db).byNodeKey(folder)
    expect(rule).toMatchObject({ publicRead: false, groups })
  })

  test('in a linked workspace, sent and brought back, each has the setting of where it was made', async () => {
    const { first, second, folder } = await sites(CLOSED, OPEN)
    const [there, here] = [reached(first, 'first'), reached(second, 'second')]
    const key = await first.opened('Shared')
    const made = await picture(first, folder, key)
    const sent = await exchange(
      { site: there, key, name: 'Shared' },
      { site: here },
      { check: false, editable: true },
    )
    expect(sent.body.conflicts ?? []).toEqual([])
    const partner = sent.body.workspace as string
    const own = await picture(second, folder, partner)
    const revision = (await linkAt(here, partner))?.link?.revision
    const back = await exchange(
      { site: here, key: partner, name: 'Shared', ...(revision ? { revision } : {}) },
      { site: there, key },
      { check: false, editable: true },
    )
    expect(back.body.conflicts ?? []).toEqual([])
    for (const [s, workspace] of [
      [second, partner],
      [first, key],
    ] as const) {
      expect((await publishedThere(s, workspace)).status).toBe(200)
      expect(await inMain(s, made)).toMatchObject(AS_CLOSED)
      expect(await inMain(s, own)).toMatchObject(FOLLOWS)
    }
  })

  test('taken with all that was edited since a time, it is as it is there', async () => {
    const both = await sites(CLOSED, OPEN)
    const at = new Date().toISOString()
    await Bun.sleep(1100)
    const made = await picture(both.first, both.folder)
    const taken = await both.takeFrom(`changes/since?at=${encodeURIComponent(at)}`)
    expect(taken.conflicts).toEqual([])
    expect(await inMain(both.second, made)).toMatchObject(AS_CLOSED)
  })
})
