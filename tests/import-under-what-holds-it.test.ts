/** Story 1024: an import told where to go puts nothing in something that can't hold it. */
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { ContentTypeRepository, NodeRepository, type NodeRow } from '@crombolo/data'
import { checkBundle, exportBundle, importBundle } from '@crombolo/transfer'
import { contentSite } from './support/content-site.ts'
import { dialectUnderTest } from './support/db.ts'
import { type Harness, V1 } from './support/harness.ts'

setDefaultTimeout(60_000)

const FOLDER = 'f38bd2d7-65d0-48e6-95dc-87ce06ec2d3d'
type BundleSet = Awaited<ReturnType<typeof exportBundle>>['set']
type Kind = 'document' | 'media' | 'element' | 'element/folder'

describe(`an import under what can hold it (${dialectUnderTest}, story 1024)`, () => {
  let h: Harness
  let close: () => Promise<void>
  let nodes: NodeRepository
  let types: Record<Kind, object>

  beforeAll(async () => {
    const site = await contentSite()
    ;({ h, close } = site)
    nodes = new NodeRepository(h.server.db)
    const all = new ContentTypeRepository(h.server.db)
    const id = async (alias: string) => ({ id: (await all.byAlias(alias))?.key })
    types = {
      document: { documentType: await id('contentPage') },
      media: { mediaType: { id: FOLDER } },
      element: { documentType: await id('highlight') },
      'element/folder': {},
    }
  })
  afterAll(() => close())

  const make = async (kind: Kind, name: string, parent: string | null = null) => {
    const answer = await h.post(`${V1}/${kind}`, {
      ...types[kind],
      ...(kind === 'element/folder'
        ? { name }
        : { values: [], variants: [{ culture: null, segment: null, name }] }),
      parent: parent ? { id: parent } : null,
    })
    expect(answer.status, await answer.clone().text()).toBe(201)
    return answer.headers.get('umb-generated-resource') as string
  }
  const row = async (key: string) => (await nodes.byKey(key)) as NodeRow
  const parentOf = async (key: string) => (await nodes.byId((await row(key)).parentId))?.key
  /** What these items are as a bundle, once they are gone from here. */
  const taken = async (...items: Array<[Kind, string]>) => {
    const { set } = await exportBundle(h.server.db, {
      roots: await Promise.all(items.map(([, key]) => row(key))),
      asGiven: items.map(([, key]) => key),
      descendants: true,
      snapshot: 'drafts',
      blueprints: false,
      withBlobs: false,
      siteName: 'source',
      nodeId: 'source',
    })
    for (const [kind, key] of items) {
      await h.put(`${V1}/${kind}/${key}/move-to-recycle-bin`, {})
      await h.del(`${V1}/recycle-bin/${kind}/${key}`)
      expect(await nodes.byKey(key)).toBeUndefined()
    }
    return set
  }
  const refusedUnder = async (set: BundleSet, under: string) => {
    const options = { under: await row(under) }
    const said = (await checkBundle(h.server.db, set, options)).outstanding
    expect((await importBundle(h.server.db, set, options)).runId).toBeUndefined()
    return said.map((f) => [f.code, f.message])
  }

  const REFUSED: Array<[Kind, Kind, string]> = [
    ['media', 'document', '"Place" is a page, and holds no media. Choose a media folder.'],
    [
      'element',
      'document',
      '"Place" is a page, and holds no Library items. Choose a Library folder.',
    ],
    ['document', 'media', '"Place" is a media item, and holds no pages. Choose a page.'],
    [
      'element',
      'media',
      '"Place" is a media item, and holds no Library items. Choose a Library folder.',
    ],
    [
      'element',
      'element',
      '"Place" is a Library item, and holds no Library items. Choose a Library folder.',
    ],
    [
      'media',
      'element/folder',
      '"Place" is a Library folder, and holds no media. Choose a media folder.',
    ],
  ]
  for (const [kind, place, message] of REFUSED)
    test(`${kind} is not put in ${place}`, async () => {
      const key = await make(kind, 'Winter')
      const set = await taken([kind, key])
      const under = await make(place, 'Place')
      const named = message.replace('Place', (await row(under)).text as string)
      expect(await refusedUnder(set, under)).toEqual([['place-holds-none', named]])
      expect(await nodes.byKey(key)).toBeUndefined()
    })

  test('pages go in the page, and media with them where the file has it', async () => {
    const [album, page] = [await make('media', 'Album'), await make('document', 'Autumn')]
    const picture = await make('media', 'Leaves', album)
    const set = await taken(['document', page], ['media', picture])
    const under = await make('document', 'Campaigns')
    const options = { under: await row(under) }
    const check = await checkBundle(h.server.db, set, options)
    expect(check.outstanding).toEqual([])
    expect(check.findings.filter((f) => f.code === 'not-under').map((f) => f.message)).toEqual([
      '"Leaves" goes where the file has it, as "Campaigns" is a page and holds no media.',
    ])
    expect((await importBundle(h.server.db, set, options)).runId).toBeDefined()
    expect([await parentOf(page), await parentOf(picture)]).toEqual([under, album])
  })

  test('each goes in what can hold it', async () => {
    for (const [kind, place] of [
      ['document', 'document'],
      ['media', 'media'],
      ['element', 'element/folder'],
    ] as Array<[Kind, Kind]>) {
      const key = await make(kind, 'Spring')
      const set = await taken([kind, key])
      const under = await make(place, 'Place')
      await importBundle(h.server.db, set, { under: await row(under) })
      expect(await parentOf(key), kind).toBe(under)
    }
  })
})
