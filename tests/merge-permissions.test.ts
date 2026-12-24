/**
 * Story 650: a workspace's media is checked at its merge against Media and its start place,
 * its Library items against the Library's own, neither against the pages'; a schedule set
 * there needs Publish, as setting it directly does.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import {
  DocumentPermissions as D,
  ElementPermissions as E,
  MediaPermissions as M,
  SYSTEM_MEDIA_TYPE_KEYS,
  typeTemplateKey,
} from '@crombolo/core'
import { ContentTypeRepository } from '@crombolo/data'
import { encodePng } from '@crombolo/server'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, signedInServer, signInAsGroup, V1 } from './support/harness.ts'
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

const PAGE = `import { pageType } from '@crombolo/crombolo/schema'

export const contentPage = pageType({ name: 'Page', allowAtRoot: true })
`

const PROMO = `import { blockType } from '@crombolo/crombolo/schema'

export const promo = blockType({ name: 'Promo', allowInLibrary: true })
`

const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`

const png = () =>
  encodePng({
    width: 2,
    height: 2,
    data: new Uint8Array(16).fill(255),
  }) as Uint8Array<ArrayBuffer>

async function site() {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'merge-permissions-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts': PAGE,
    'components/content-types/contentPage.tsx': 'export default () => <main />\n',
    'components/content-types/promo.type.ts': PROMO,
  })
  const h = await signedInServer({
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      componentsCacheDir: join(root, '.cache', 'components'),
      mediaDir: join(root, 'media'),
      schemaWritable: true,
      workspaces: true,
    },
  })
  open.push(h)
  const db = h.server.db
  const send = (who: Harness, method: string, path: string, body?: unknown, workspace?: string) =>
    who.call(path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(workspace ? { 'crombolo-workspace': workspace } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const opened = async (name: string) => {
    const response = await send(h, 'POST', WORKSPACES, { name })
    expect(response.status).toBe(201)
    return (await response.json()) as { key: string }
  }
  /** A group of the sections and verbs named, with one person in it, a member of `workspace`. */
  const person = async (
    alias: string,
    sections: string[],
    verbs: string[],
    workspace: string,
    mediaStart: string | null = null,
  ) => {
    const made = await h.post(`${V1}/user-group`, {
      name: alias,
      alias,
      sections,
      languages: [],
      hasAccessToAllLanguages: true,
      documentRootAccess: true,
      documentStartNode: null,
      mediaRootAccess: mediaStart === null,
      mediaStartNode: mediaStart ? { id: mediaStart } : null,
      elementRootAccess: true,
      elementStartNode: null,
      fallbackPermissions: verbs,
      permissions: [],
    })
    expect(made.status, await made.clone().text()).toBe(201)
    const who = await signInAsGroup(h, alias)
    open.push(who)
    const key = (await who.json<{ id: string }>(`${V1}/user/current`)).id
    expect(
      (await send(h, 'POST', `${WORKSPACES}/${workspace}/members`, { userKey: key })).status,
    ).toBe(200)
    return who
  }
  const refusals = async (who: Harness, workspace: string) =>
    (await who.json<{ refusals: string[] }>(`${WORKSPACES}/${workspace}/publish`)).refusals
  const image = async (name: string, workspace?: string) => {
    const id = crypto.randomUUID()
    const form = new FormData()
    form.set('Id', id)
    form.set('File', new File([png()], 'dot.png'))
    expect((await h.call(`${V1}/temporary-file`, { method: 'POST', body: form })).status).toBe(201)
    const response = await send(
      h,
      'POST',
      `${V1}/media`,
      {
        mediaType: { id: SYSTEM_MEDIA_TYPE_KEYS.Image },
        parent: null,
        values: [
          {
            alias: 'umbracoFile',
            culture: null,
            segment: null,
            value: { src: '', temporaryFileId: id, crops: [], focalPoint: null },
          },
        ],
        variants: [{ culture: null, segment: null, name }],
      },
      workspace,
    )
    expect(response.status, await response.clone().text()).toBe(201)
    return response.headers.get('umb-generated-resource') as string
  }
  const typeKey = (await new ContentTypeRepository(db).byAlias('contentPage'))?.key as string
  const page = async (name: string) => {
    const created = await send(h, 'POST', `${V1}/document`, {
      documentType: { id: typeKey },
      template: { id: typeTemplateKey(typeKey) },
      parent: null,
      values: [],
      variants: [{ culture: null, segment: null, name }],
    })
    expect(created.status).toBe(201)
    return created.headers.get('umb-generated-resource') as string
  }
  return { h, send, opened, person, refusals, image, page }
}

const PAGES = ['Umb.Section.Content', 'Crombolo.Section.Pages']
const MEDIA = ['Umb.Section.Content', 'Umb.Section.Media']
const LIBRARY = ['Umb.Section.Content', 'Umb.Section.Library']

describe(`a merge checks each kind as it is checked directly (${dialectUnderTest})`, () => {
  test('media: Media and its start place, not the pages’ permissions', async () => {
    const { send, opened, person, refusals, image } = await site()
    const elsewhere = await image('Elsewhere')
    const sale = await opened('Spring sale')
    await image('Banner', sale.key)
    const pagesOnly = await person('pagesonly', PAGES, Object.values(D), sale.key)
    expect(await refusals(pagesOnly, sale.key)).toEqual([
      'You may not make these changes to the media item "Banner".',
    ])
    expect((await send(pagesOnly, 'POST', `${WORKSPACES}/${sale.key}/publish`, {})).status).toBe(
      403,
    )
    const outside = await person('outside', MEDIA, [M.Read, M.Update], sale.key, elsewhere)
    expect(await refusals(outside, sale.key)).toEqual([
      'You may not make these changes to the media item "Banner".',
    ])
    const media = await person('mediapeople', MEDIA, [M.Read, M.Update], sale.key)
    expect(await refusals(media, sale.key)).toEqual([])
    expect((await send(media, 'POST', `${WORKSPACES}/${sale.key}/publish`, {})).status).toBe(200)
  })

  test('a Library item: the Library and its own permissions', async () => {
    const { h, send, opened, person, refusals } = await site()
    const sale = await opened('Spring sale')
    const types = await h.json<{ items: Array<{ id: string }> }>(
      `${V1}/document-type/allowed-in-library?skip=0&take=10`,
    )
    const made = await send(
      h,
      'POST',
      `${V1}/element`,
      {
        documentType: { id: types.items[0]?.id },
        parent: null,
        values: [],
        variants: [{ culture: null, segment: null, name: 'Promo' }],
      },
      sale.key,
    )
    expect(made.status, await made.clone().text()).toBe(201)
    const pagesOnly = await person('pagesonly', PAGES, Object.values(D), sale.key)
    expect(await refusals(pagesOnly, sale.key)).toEqual([
      'You can’t publish Promo',
      'You may not make these changes to the Library item "Promo".',
    ])
    const reader = await person('libraryreader', LIBRARY, [E.Read], sale.key)
    expect(await refusals(reader, sale.key)).toEqual([
      'You can’t publish Promo',
      'You may not make these changes to the Library item "Promo".',
    ])
    // Story 793: it goes live with the workspace, so making it is not enough.
    const maker = await person('librarymakers', LIBRARY, [E.Read, E.Create], sale.key)
    expect(await refusals(maker, sale.key)).toEqual(['You can’t publish Promo'])
    expect((await send(maker, 'POST', `${WORKSPACES}/${sale.key}/publish`, {})).status).toBe(403)
    const library = await person('librarypeople', LIBRARY, [E.Read, E.Create, E.Publish], sale.key)
    expect(await refusals(library, sale.key)).toEqual([])
    expect((await send(library, 'POST', `${WORKSPACES}/${sale.key}/publish`, {})).status).toBe(200)
  })

  test('a schedule set in a workspace needs Publish, as setting it directly does', async () => {
    const { h, send, opened, person, refusals, page } = await site()
    const home = await page('Home')
    const sale = await opened('Spring sale')
    const next = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString()
    const scheduled = await send(
      h,
      'PUT',
      `${V1}/document/${home}/publish`,
      { publishSchedules: [{ culture: null, schedule: { publishTime: next } }] },
      sale.key,
    )
    expect(scheduled.status, await scheduled.clone().text()).toBe(200)
    const writer = await person('savers', PAGES, [D.Read, D.Update], sale.key)
    expect(await refusals(writer, sale.key)).toContain('You may not schedule the page "Home".')
    const publisher = await person('publishers', PAGES, [D.Read, D.Update, D.Publish], sale.key)
    expect(await refusals(publisher, sale.key)).toEqual([])
  })
})
