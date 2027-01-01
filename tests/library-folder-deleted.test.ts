/** Story 1273: a Library folder is deleted in one step with what is in it, where nothing in it is in use. */

import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { FOLDER_HOLDS_ITEMS, folderInUse, type ItemInUse, systemActor } from '@crombolo/content'
import { DocumentPermissions as D, ElementPermissions as E } from '@crombolo/core'
import { ContentTypeRepository, DocumentRepository } from '@crombolo/data'
import { siteElementOperations } from '@crombolo/server'
import type { ChangeBundle } from '@crombolo/transfer'
import { dialectUnderTest } from './support/db.ts'
import { type Harness, signInAsGroup, V1 } from './support/harness.ts'
import { untar } from './support/tar.ts'
import { API, closeSites, site, sitesUndamaged, WORKSPACES } from './support/waiting-workspaces.ts'

setDefaultTimeout(60_000)
afterEach(async () => {
  await sitesUndamaged()
  await closeSites()
}, 30_000)

const PROMO = `import { blockType, textstring } from '@crombolo/crombolo/schema'

export const promo = blockType({
  name: 'Promo',
  allowInLibrary: true,
  properties: { body: { type: textstring, name: 'Body' } },
})
`
const PHOTO = `import { mediaType, textstring } from '@crombolo/crombolo/schema'

export const photo = mediaType({
  name: 'Photo',
  allowAtRoot: true,
  properties: { body: { type: textstring, name: 'Body' } },
})
`
const COVERS_LIBRARY = `import { workflow } from '@crombolo/crombolo/schema'

export const shelfReview = workflow({
  name: 'Shelf',
  appliesTo: { kinds: ['library'] },
  publishersMaySkip: true,
  stages: [{ alias: 'legal', name: 'Legal stage', approvers: ['legal'], sendBack: 'editor' }],
})
`
const COVERED = { 'components/workflows/shelfReview.ts': COVERS_LIBRARY }
const FOLDER = `${V1}/element/folder`
interface Change {
  id: string
  name: string | null
}

async function library(files: Record<string, string> = {}) {
  const s = await site({ files: { 'components/content-types/promo.type.ts': PROMO, ...files } })
  const types = new ContentTypeRepository(s.db)
  const read = async <T>(path: string, who: Harness = s.admin) =>
    (await (await s.ok(await s.call(who, 'GET', path))).json()) as T
  const madeBy = async (response: Response) =>
    (await s.ok(response, 201)).headers.get('umb-generated-resource') as string
  const folder = async (name: string, parent: string | null = null) =>
    madeBy(await s.call(s.admin, 'POST', FOLDER, { name, parent: parent && { id: parent } }))
  const written = (name: string, body: string) => ({
    template: null,
    values: [{ alias: 'body', culture: null, segment: null, value: body }],
    variants: [{ culture: null, segment: null, name }],
  })
  const item = async (name: string, parent: string | null, { uses = name, live = true } = {}) => {
    const key = await madeBy(
      await s.call(s.admin, 'POST', `${V1}/element`, {
        documentType: { id: (await types.byAlias('promo'))?.key },
        parent: parent && { id: parent },
        ...written(name, uses),
      }),
    )
    if (live)
      await s.ok(
        await s.call(s.admin, 'PUT', `${V1}/element/${key}/publish`, {
          publishSchedules: [{ culture: null }],
        }),
      )
    else
      await s.ok(await s.call(s.admin, 'PUT', `${V1}/element/${key}/unpublish`, { cultures: null }))
    return key
  }
  /** Has an item name another in its text, as one that uses it does. */
  const uses = async (key: string, name: string, used: string) =>
    s.ok(await s.call(s.admin, 'PUT', `${V1}/element/${key}`, written(name, used)))
  const page = async (name: string, used?: string) => {
    const key = await s.page('note', name)
    if (used) await s.ok(await s.edit(key, `${name} ${used}`, undefined, s.admin))
    return key
  }
  /** Where each stands: out or in the bin, in what, and its state. */
  const stands = async (kind: 'element' | 'folder', key: string) => {
    const row = await s.db.q
      .selectFrom('node as n')
      .innerJoin('node as p', 'p.id', 'n.parent_id')
      .leftJoin('document as d', 'd.node_id', 'n.id')
      .select(['n.trashed', 'n.parent_id', 'p.text', 'd.published'])
      .where('n.unique_id', '=', key)
      .executeTakeFirst()
    if (!row) return 'gone'
    const at = `${row.trashed ? 'bin' : 'out'}: ${Number(row.parent_id) > 0 ? row.text : 'the top'}`
    return kind === 'folder' ? at : `${at}, ${row.published ? 'live' : 'down'}`
  }
  const bin = (key: string, who: Harness = s.admin) =>
    s.call(who, 'PUT', `${FOLDER}/${key}/move-to-recycle-bin`, {})
  const refused = async (response: Response, status = 409) => {
    expect(response.status, await response.clone().text()).toBe(status)
    return ((await response.json()) as { detail: string }).detail
  }
  const changes = async () => (await read<{ items: Change[] }>(`${API}/changes`)).items
  const waiting = async (who: Harness = s.admin) =>
    (
      await read<{ items: Array<{ key: string; name: string; state: string }> }>(WORKSPACES, who)
    ).items.filter(({ key, state }) => key !== 'main' && state === 'open')
  /** Shelf / Box / [Inner / Winter], Autumn, Draft. */
  const stocked = async () => {
    const shelf = await folder('Shelf')
    const box = await folder('Box', shelf)
    const inner = await folder('Inner', box)
    const winter = await item('Winter', inner)
    const autumn = await item('Autumn', box)
    const draft = await item('Draft', box, { live: false })
    const all = async () => ({
      Box: await stands('folder', box),
      Inner: await stands('folder', inner),
      Winter: await stands('element', winter),
      Autumn: await stands('element', autumn),
      Draft: await stands('element', draft),
    })
    return { shelf, box, inner, winter, autumn, draft, all }
  }
  /** Someone in a group of their own, with these rights in the Library and to the pages. */
  const person = async (name: string, permissions: string[], over: object = {}) => {
    await s.ok(
      await s.call(s.admin, 'POST', `${V1}/user-group`, {
        name,
        alias: name.toLowerCase(),
        sections: ['Umb.Section.Content', 'Crombolo.Section.Pages', 'Umb.Section.Library'],
        languages: [],
        hasAccessToAllLanguages: true,
        documentRootAccess: true,
        documentStartNode: null,
        mediaRootAccess: false,
        mediaStartNode: null,
        elementRootAccess: true,
        elementStartNode: null,
        fallbackPermissions: permissions,
        permissions: [],
        ...over,
      }),
      201,
    )
    return signInAsGroup(s.admin, name.toLowerCase())
  }
  const revert = (id: string | undefined, who: Harness = s.admin) =>
    s.call(who, 'POST', `${API}/changes/${id}/revert`, {})
  return {
    ...s,
    person,
    revert,
    read,
    folder,
    item,
    uses,
    page,
    stands,
    bin,
    refused,
    changes,
    waiting,
    stocked,
  }
}

const OUT = {
  Box: 'out: Shelf',
  Inner: 'out: Box',
  Winter: 'out: Inner, live',
  Autumn: 'out: Box, live',
  Draft: 'out: Box, down',
}
const BINNED = {
  Box: 'bin: the top',
  Inner: 'bin: Box',
  Winter: 'bin: Inner, down',
  Autumn: 'bin: Box, down',
  Draft: 'bin: Box, down',
}

describe(`a Library folder with items in it, deleted (${dialectUnderTest}, story 1273)`, () => {
  test('goes in one step with all in it, as one change, where nothing in it is in use', async () => {
    const s = await library()
    const { box, winter, autumn, all } = await s.stocked()
    // One in it may use another in it.
    await s.uses(autumn, 'Autumn', winter)
    const before = (await s.changes()).length
    await s.ok(await s.bin(box))
    expect(await all()).toEqual(BINNED)
    const changes = await s.changes()
    expect(changes.length).toBe(before + 1)
    expect(changes[0]?.name).toBe('Delete Box')
    expect(await s.waiting()).toEqual([])
  })

  test('is refused where one in it is in use, naming it and what uses it, and nothing goes', async () => {
    const s = await library()
    const { box, winter, autumn, all } = await s.stocked()
    await s.page('Contact', winter)
    const before = (await s.changes()).length
    expect(await s.refused(await s.bin(box))).toBe(
      'This folder can\'t be deleted, as "Winter" in it is used by "Contact".',
    )
    await s.item('Footer', null, { uses: autumn })
    await s.item('Header', null, { uses: winter })
    expect(await s.refused(await s.bin(box))).toBe(
      'This folder can\'t be deleted, as items in it are in use: "Autumn" by "Footer", "Winter" by "Contact" and 1 more.',
    )
    expect(await all()).toEqual(OUT)
    expect((await s.changes()).length).toBe(before + 2)
    expect(await s.waiting()).toEqual([])
  })
})

describe(`what stands in the way (${dialectUnderTest}, story 1273)`, () => {
  test('what someone may not open is counted, and not named', async () => {
    const s = await library()
    const { box, winter } = await s.stocked()
    const shop = await s.page('Shop')
    await s.page('Contact', winter)
    const who = await s.person('Shelver', Object.values(E), {
      documentRootAccess: false,
      documentStartNode: { id: shop },
    })
    expect(await s.refused(await s.bin(box, who))).toBe(
      'This folder can\'t be deleted, as "Winter" in it is used by an item you may not open.',
    )
    await s.ok(await s.edit(shop, `Shop ${winter}`, undefined, s.admin))
    const reader = await s.person('Reader', [...Object.values(E), D.Read], {
      documentRootAccess: false,
      documentStartNode: { id: shop },
    })
    expect(await s.refused(await s.bin(box, reader))).toBe(
      'This folder can\'t be deleted, as "Winter" in it is used by "Shop" and 1 more.',
    )
  })

  test('someone who may not delete in the Library is refused, and nothing is left of it', async () => {
    const s = await library()
    const { box, all } = await s.stocked()
    const who = await s.person('Looker', [E.Read, E.Update])
    expect((await s.bin(box, who)).status).toBe(403)
    expect(await all()).toEqual(OUT)
    expect(await s.waiting()).toEqual([])
  })

  test('nor does it go for someone who may not delete all in it, or one item moved out of their reach since', async () => {
    const s = await library(COVERED)
    const { shelf, box, inner, autumn, all } = await s.stocked()
    const startsIn = (name: string, id: string) =>
      s.person(name, Object.values(E), { elementRootAccess: false, elementStartNode: { id } })
    const within = await startsIn('Within', inner)
    expect((await s.bin(box, within)).ok).toBe(false)
    expect(await s.waiting()).toEqual([])

    const shelver = await startsIn('Shelver', shelf)
    await s.ok(await s.bin(box, shelver))
    const [change] = await s.waiting()
    const reads = async () =>
      (await s.call(shelver, 'GET', `${WORKSPACES}/${change?.key}/publish`)).status
    expect(await reads()).toBe(200)
    const other = await s.folder('Other')
    await s.ok(
      await s.call(s.admin, 'PUT', `${V1}/element/${autumn}/move`, { target: { id: other } }),
    )
    const sent = await s.call(shelver, 'POST', `${WORKSPACES}/${change?.key}/send`, {
      accept: ['page-deleted'],
    })
    expect([403, 404]).toContain(sent.status)
    expect(await sent.text()).not.toContain('Other')
    expect((await s.waiting())[0]?.state).toBe('open')
    expect(await all()).toEqual({ ...OUT, Autumn: 'out: Other, live' })
  })

  test('a workflow that covers the Library has it wait, and one used since stops its publish', async () => {
    const s = await library(COVERED)
    const { box, winter, all } = await s.stocked()
    const answered = await s.ok(await s.bin(box))
    expect(await answered.json()).toMatchObject({ waits: true, change: { name: 'Delete Box' } })
    expect(await all()).toEqual(OUT)
    const [change, ...more] = await s.waiting()
    expect([change?.name, more]).toEqual(['Delete Box', []])
    const again = '"Box" is deleted by "Delete Box" already: publish that, or discard it first.'
    expect(await s.refused(await s.bin(box))).toBe(again)

    const publish = () =>
      s.call(s.admin, 'POST', `${WORKSPACES}/${change?.key}/without-approval`, {
        reason: 'Tidying',
        accept: ['page-deleted'],
      })
    const contact = await s.page('Contact', winter)
    const stopped = await publish()
    expect(stopped.status).toBe(409)
    expect(await stopped.text()).toContain(
      'This folder can\'t be deleted, as \\"Winter\\" in it is used by \\"Contact\\".',
    )
    expect(await all()).toEqual(OUT)

    await s.ok(await s.edit(contact, 'Contact', undefined, s.admin))
    await s.ok(await publish())
    expect(await all()).toEqual(BINNED)
  })

  test('one that waits is named to another site, and may be opened as a workspace', async () => {
    const s = await library(COVERED)
    const { box, inner, all } = await s.stocked()
    await s.ok(await s.bin(box))
    const [change] = await s.waiting()
    const packed = await s.ok(await s.remote(s.admin, 'GET', `workspaces/${change?.key}/change`))
    const sent = untar(new Uint8Array(await packed.arrayBuffer())).get('change.json')
    const { foldersBinned } = JSON.parse(new TextDecoder().decode(sent)) as ChangeBundle
    expect(foldersBinned?.map(({ key }) => key).sort()).toEqual([box, inner].sort())

    await s.ok(await s.call(s.admin, 'POST', `${WORKSPACES}/${change?.key}/editable`, {}))
    expect(await all()).toEqual(OUT)
    await s.ok(
      await s.call(s.admin, 'POST', `${WORKSPACES}/${change?.key}/without-approval`, {
        reason: 'Tidying',
        accept: ['page-deleted'],
      }),
    )
    expect(await all()).toEqual(BINNED)
  })

  test('from a workspace it is refused, by the API and by a command, and nothing goes', async () => {
    const s = await library()
    const { box, all } = await s.stocked()
    const { key } = (await (
      await s.ok(await s.call(s.admin, 'POST', WORKSPACES, { name: 'Spring' }), 201)
    ).json()) as { key: string }
    const path = `${FOLDER}/${box}/move-to-recycle-bin`
    expect(await s.refused(await s.call(s.admin, 'PUT', path, {}, key))).toBe(
      'The Library’s folders are the site’s, and are changed in Main.',
    )
    const command = await s.remote(s.admin, 'POST', 'content-changes/delete', {
      refs: ['library:/Shelf/Box'],
      workspace: 'Spring',
    })
    expect(command.ok).toBe(false)
    expect(await command.text()).toContain(FOLDER_HOLDS_ITEMS)
    expect(await all()).toEqual(OUT)
  })

  test('moved or renamed since, it goes from where it is, and the answer says so (story 1302)', async () => {
    const s = await library(COVERED)
    const { shelf, box } = await s.stocked()
    const other = await s.folder('Other')
    const toKnow = async () => {
      const [change] = await s.waiting()
      const plan = await s.read<{ notes?: Array<{ says: string }> }>(
        `${WORKSPACES}/${change?.key}/publish`,
      )
      return plan.notes?.map(({ says }) => says)
    }
    const published = async () => {
      const [change] = await s.waiting()
      const path = `${WORKSPACES}/${change?.key}/without-approval`
      const body = { reason: 'Tidying', accept: ['page-deleted'] }
      return (await s.ok(await s.call(s.admin, 'POST', path, body))).text()
    }
    const changed = (key: string, body: object, path = '') =>
      s.call(s.admin, 'PUT', `${FOLDER}/${key}${path}`, body).then((answer) => s.ok(answer))

    await s.ok(await s.bin(box))
    expect(await toKnow()).toBeUndefined()
    await changed(box, { name: 'Crate' })
    await changed(box, { target: { id: other } }, '/move')
    expect(await toKnow()).toEqual([
      'The folder "Box" is now called "Crate", and was moved to Other. It will still be deleted.',
    ])
    expect(await published()).toContain(
      'The folder \\"Box\\" is now called \\"Crate\\", and was moved to Other. It was deleted.',
    )
    expect((await s.stands('folder', box)).split(':')[0]).toBe('bin')

    // One that has something else in it now stays, as it is called now.
    await s.item('Live', shelf)
    await s.ok(await s.bin(shelf))
    await changed(shelf, { name: 'Ledge' })
    expect(await toKnow()).toEqual([
      'The folder "Shelf" is now called "Ledge". It will still be deleted.',
    ])
    await s.item('Late', shelf)
    expect(await toKnow()).toEqual(['The folder "Ledge" stays, as something else is in it.'])
    const kept = await published()
    expect(kept).toContain('The folder \\"Ledge\\" stays, as something else is in it.')
    expect(kept).not.toContain('is now called')
    expect(await s.stands('folder', shelf)).toBe('out: the top')
  })

  test('an item moved out of it since is asked about, and goes from there (story 1302)', async () => {
    const s = await library(COVERED)
    const { box, autumn } = await s.stocked()
    const other = await s.folder('Other')
    await s.ok(await s.bin(box))
    const [change] = await s.waiting()
    const plan = async () =>
      (
        await s.read<{ toAccept: Array<{ title: string; accept: string }> }>(
          `${WORKSPACES}/${change?.key}/publish`,
        )
      ).toAccept
    const before = (await plan()).map(({ accept }) => accept)
    await s.ok(
      await s.call(s.admin, 'PUT', `${V1}/element/${autumn}/move`, { target: { id: other } }),
    )
    expect((await plan()).map(({ title }) => title)).toContain(
      'Autumn was moved to Other. Delete it anyway?',
    )
    const published = (accept: string[]) =>
      s.call(s.admin, 'POST', `${WORKSPACES}/${change?.key}/without-approval`, {
        reason: 'Tidying',
        accept,
      })
    expect((await published(before)).ok).toBe(false)
    expect(await s.stands('element', autumn)).toBe('out: Other, live')
    await s.ok(await published((await plan()).map(({ accept }) => accept)))
    expect((await s.stands('element', autumn)).split(':')[0]).toBe('bin')
    expect((await s.stands('folder', box)).split(':')[0]).toBe('bin')
  })

  test('it is kept, and named, where something was put in it since', async () => {
    const s = await library(COVERED)
    const { box, all } = await s.stocked()
    await s.ok(await s.bin(box))
    const [change] = await s.waiting()
    const late = await s.item('Late', box)
    const done = await s.ok(
      await s.call(s.admin, 'POST', `${WORKSPACES}/${change?.key}/without-approval`, {
        reason: 'Tidying',
        accept: ['page-deleted'],
      }),
    )
    expect(await done.text()).toContain('The folder \\"Box\\" stays, as something else is in it.')
    expect(await s.stands('element', late)).toBe('out: Box, live')
    expect(await all()).toEqual({
      ...BINNED,
      Box: 'out: Shelf',
      Inner: 'bin: the top',
      Autumn: 'bin: the top, down',
      Draft: 'bin: the top, down',
    })
  })
})

describe(`what is in the recycle bin doesn't hold it (${dialectUnderTest}, story 1354)`, () => {
  type Kind = 'document' | 'media' | 'element'
  async function binning(files: Record<string, string> = {}) {
    const s = await library({ 'components/media-types/photo.type.ts': PHOTO, ...files })
    const put = async (path: string, workspace?: string) =>
      s.ok(await s.call(s.admin, 'PUT', `${V1}/${path}`, {}, workspace))
    const binOne = (kind: Kind, key: string, workspace?: string) =>
      put(`${kind}/${key}/move-to-recycle-bin`, workspace)
    const restore = async (kind: Kind, key: string) =>
      s.ok(
        await s.call(s.admin, 'PUT', `${V1}/recycle-bin/${kind}/${key}/restore`, { target: null }),
      )
    const photo = async (name: string, used: string) => {
      const type = await new ContentTypeRepository(s.db, { kind: 'media' }).byAlias('photo')
      const made = await s.call(s.admin, 'POST', `${V1}/media`, {
        mediaType: { id: type?.key },
        parent: null,
        values: [{ alias: 'body', culture: null, segment: null, value: used }],
        variants: [{ culture: null, segment: null, name }],
      })
      return (await s.ok(made, 201)).headers.get('umb-generated-resource') as string
    }
    const usedBy = async (key: string) =>
      (
        await s.read<{ items: Array<{ name: string }> }>(
          `${V1}/element/${key}/referenced-by?skip=0&take=10`,
        )
      ).items.map(({ name }) => name)
    return { ...s, binOne, restore, photo, usedBy }
  }

  test('a page, a media item and a Library item, each of which holds it until it is there', async () => {
    const s = await binning()
    const { box, winter, all } = await s.stocked()
    const users: Array<[Kind, string, () => Promise<string>]> = [
      ['document', 'Contact', () => s.page('Contact', winter)],
      ['media', 'Harbour', () => s.photo('Harbour', winter)],
      ['element', 'Footer', () => s.item('Footer', null, { uses: winter })],
    ]
    for (const [kind, name, make] of users) {
      const key = await make()
      expect(await s.refused(await s.bin(box))).toContain(`used by "${name}"`)
      await s.binOne(kind, key)
    }
    expect(await s.usedBy(winter)).toEqual(['Contact', 'Footer', 'Harbour'])
    await s.ok(await s.bin(box))
    expect(await all()).toEqual(BINNED)
  })

  test('one in the bin is not counted beside a draft out of it, which holds it', async () => {
    const s = await binning()
    const { box, winter, all } = await s.stocked()
    await s.binOne('document', await s.page('Contact', winter))
    const draft = await s.item('Footer', null, { uses: winter, live: false })
    expect(await s.refused(await s.bin(box))).toBe(
      'This folder can\'t be deleted, as "Winter" in it is used by "Footer".',
    )
    expect(await all()).toEqual(OUT)
    await s.binOne('element', draft)
    await s.ok(await s.bin(box))
  })

  test('one restored before the publish stops it, and one binned or deleted by the change doesn’t', async () => {
    const s = await binning(COVERED)
    const { box, winter, autumn, all } = await s.stocked()
    const contact = await s.page('Contact', winter)
    await s.binOne('document', contact)
    await s.ok(await s.bin(box))
    const [change] = await s.waiting()
    const publish = () =>
      s.call(s.admin, 'POST', `${WORKSPACES}/${change?.key}/without-approval`, {
        reason: 'Tidying',
        accept: ['page-deleted'],
      })
    const stops = async (item: string, user: string) => {
      const stopped = await publish()
      expect(stopped.status).toBe(409)
      expect(await stopped.text()).toContain(
        `This folder can't be deleted, as \\"${item}\\" in it is used by \\"${user}\\".`,
      )
      expect(await all()).toEqual(OUT)
    }
    await s.restore('document', contact)
    await stops('Winter', 'Contact')
    await s.binOne('document', contact)

    const footer = await s.item('Footer', null, { uses: autumn })
    await stops('Autumn', 'Footer')
    await s.ok(await s.call(s.admin, 'POST', `${WORKSPACES}/${change?.key}/editable`, {}))
    await s.binOne('element', footer, change?.key)
    await s.ok(await publish())
    expect(await all()).toEqual(BINNED)
  })
})

describe(`its undo (${dialectUnderTest}, story 1273)`, () => {
  test('is a change to publish while the folder is in the bin, and puts all of it back', async () => {
    const s = await library()
    const { box, all } = await s.stocked()
    await s.ok(await s.bin(box))
    const [deleted] = await s.changes()
    await s.ok(await s.revert(deleted?.id, s.people.editor))
    expect(await all()).toEqual(BINNED)
    const [undo] = await s.waiting(s.people.editor)
    expect(undo?.name).toBe('Revert of Delete Box')
    await s.ok(await s.merge(s.people.editor, undo?.key as string))
    expect(await all()).toEqual(OUT)
  })

  test('puts back three folders deep, each in its own', async () => {
    const s = await library()
    const { shelf, all } = await s.stocked()
    await s.ok(await s.bin(shelf))
    expect(await s.stands('folder', shelf)).toBe('bin: the top')
    expect(await all()).toEqual({ ...BINNED, Box: 'bin: Shelf' })
    await s.ok(await s.revert((await s.changes())[0]?.id, s.people.editor))
    const [undo] = await s.waiting(s.people.editor)
    await s.ok(await s.merge(s.people.editor, undo?.key as string))
    expect(await s.stands('folder', shelf)).toMatch(/^out: /)
    expect(await all()).toEqual(OUT)
  })

  test('puts back what was live, and names a newer draft, which is among the versions', async () => {
    type Read = { values: Array<{ alias: string; value: unknown }> }
    const bodyOf = ({ values }: Read) => values.find(({ alias }) => alias === 'body')?.value
    const s = await library()
    const { box, winter, all } = await s.stocked()
    const { db, config } = s.admin.server
    const item = await new DocumentRepository(db, { kind: 'element' }).byKey(winter)
    if (!item) throw new Error('Winter is not there.')
    const values = [{ alias: 'body', culture: null, segment: null, value: 'Snow, half done' }]
    const operations = await siteElementOperations(db, config)
    // What no command leaves in Main any more (story 1120): a draft beside what is live.
    const saved = await operations.save(systemActor('test'), winter, { ...item, values })
    expect(saved).toMatchObject({ ok: true })
    const body = async () => bodyOf(await s.read<Read>(`${V1}/element/${winter}`))
    expect(await body()).toBe('Snow, half done')
    await s.ok(await s.bin(box))
    const undone = await s.ok(await s.revert((await s.changes())[0]?.id))
    expect(await undone.json()).toMatchObject({ notBack: [{ name: 'Winter', what: 'draft' }] })
    const [undo] = await s.waiting()
    await s.ok(await s.merge(s.admin, undo?.key as string))
    expect(await all()).toEqual(OUT)

    expect(await body()).toBe('Winter')
    const { items } = await s.read<{ items: Array<{ id: string }> }>(
      `${V1}/element-version?elementId=${winter}&skip=0&take=100`,
    )
    const bodies = await Promise.all(
      items.map(async ({ id }) => bodyOf(await s.read<Read>(`${V1}/element-version/${id}`))),
    )
    expect(bodies).toContain('Snow, half done')
  })

  test('is undone in turn, which deletes the folder with all in it again, and so on', async () => {
    const s = await library()
    const { box, all } = await s.stocked()
    await s.ok(await s.bin(box))
    await s.ok(await s.revert((await s.changes())[0]?.id))
    const [undo] = await s.waiting(s.admin)
    await s.ok(await s.merge(s.admin, undo?.key as string))
    expect(await all()).toEqual(OUT)
    await s.ok(await s.revert((await s.changes())[0]?.id))
    expect(await all()).toEqual(BINNED)
  })

  test('is done at once by an administrator once it was deleted for good', async () => {
    const s = await library()
    const { box, all } = await s.stocked()
    await s.ok(await s.bin(box))
    const [deleted] = await s.changes()
    await s.ok(await s.call(s.admin, 'DELETE', `${V1}/recycle-bin/element/folder/${box}`))
    expect((await s.revert(deleted?.id, s.people.editor)).status).toBeGreaterThanOrEqual(400)
    await s.ok(await s.revert(deleted?.id))
    expect(await all()).toEqual(OUT)
  })
})

describe('what is said of a folder in use (story 1273)', () => {
  const item = (id: number, name: string, ...by: number[]): ItemInUse => ({
    id,
    name,
    by: by.map((one) => ({ id: one, name: `User ${one}` })),
  })
  const everything = new Set(Array.from({ length: 50 }, (_, n) => n))
  const cases: Array<[string, ItemInUse[], ReadonlySet<number>, string | undefined]> = [
    ['nothing in use', [], everything, undefined],
    ['one, by one', [item(1, 'A', 11)], everything, '"A" in it is used by "User 11"'],
    [
      'one, by some',
      [item(1, 'A', 11, 12, 13)],
      everything,
      '"A" in it is used by "User 11" and 2 more',
    ],
    [
      'by one not theirs',
      [item(1, 'A', 11)],
      new Set([1]),
      '"A" in it is used by an item you may not open',
    ],
    [
      'by two not theirs',
      [item(1, 'A', 11, 12)],
      new Set([1]),
      '"A" in it is used by 2 items you may not open',
    ],
    [
      'by one of theirs, last',
      [item(1, 'A', 11, 12)],
      new Set([1, 12]),
      '"A" in it is used by "User 12" and 1 more',
    ],
    [
      'told to nobody',
      [item(1, 'A', 11)],
      new Set(),
      'an item in it is used by an item you may not open',
    ],
    [
      'four, three named',
      [item(1, 'A', 11), item(2, 'B', 12), item(3, 'C', 13), item(4, 'D', 14)],
      everything,
      'items in it are in use: "A" by "User 11", "B" by "User 12", "C" by "User 13", and 1 more item',
    ],
    [
      'those that can be named first',
      [item(1, 'A', 11), item(2, 'B', 12)],
      new Set([2, 12]),
      'items in it are in use: "B" by "User 12", an item by an item you may not open',
    ],
  ]
  for (const [what, items, opens, says] of cases)
    test(what, () => {
      expect(folderInUse(items, opens)).toBe(says && `This folder can't be deleted, as ${says}.`)
    })
})
