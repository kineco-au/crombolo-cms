/**
 * Story 1119: a deploy's check stops on what stopped an import straight to Main. One that gets past
 * the check is not published: its change waits, and the answer says why. docs/content-transfer.md, "A deploy that is not all there".
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { NodeRepository, WorkspaceRepository } from '@crombolo/data'
import type { BundleNode, ContentSet } from '@crombolo/transfer'
import {
  HELD_WORDS,
  heldFor,
  languagesFirst,
  languagesLacked,
} from '../packages/server/src/import-held.ts'
import { dialectUnderTest } from './support/db.ts'
import {
  type Applied,
  type DeployingSite,
  deployingSite,
  deployment,
} from './support/deploying-site.ts'
import { V1 } from './support/harness.ts'
import { inMain, inWorkspace } from './support/in-main.ts'

setDefaultTimeout(60_000)

const from = "from '@crombolo/crombolo/schema'"
const TYPES = {
  'components/content-types/card.type.ts': `import { blockType, textstring } ${from}

export const card = blockType({
  name: 'Card',
  properties: { heading: { type: textstring, name: 'Heading', mandatory: true, mandatoryMessage: 'A card needs a heading' } },
})
`,
  'components/data-types/cards.type.ts': `import { dataType } ${from}
import { card } from '../content-types/card.type.ts'

export const cards = dataType({
  name: 'Cards',
  editor: 'Umbraco.BlockList',
  blocks: [{ element: card }],
})
`,
  'components/content-types/contentPage.type.ts': `import { pageType, textstring } ${from}
import { cards } from '../data-types/cards.type.ts'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  variesByCulture: true,
  properties: { title: { type: textstring, name: 'Title' }, cards: { type: cards, name: 'Cards' } },
})
`,
}

const GONE = '5b0c6e7a-3f0e-4c51-9d2a-0a8d5a1f7c11'
const PICTURE = '5b0c6e7a-3f0e-4c51-9d2a-0a8d5a1f7c12'
const BLOCK = '5b0c6e7a-3f0e-4c51-9d2a-0a8d5a1f7c13'

describe('what holds an import back', () => {
  const finding = (code: string, kind: 'auto' | 'person' | 'blocking' = 'person') => ({
    code,
    kind,
    message: `${code} ${kind}`,
  })
  test('is what nobody has answered, once each', () => {
    for (const [findings, types, held] of [
      [[], false, []],
      [[finding('local-kept', 'auto'), finding('missing-template')], false, []],
      [[finding('missing-blob')], true, ['missing-blob person']],
      [[finding('missing-blob'), finding('missing-blob')], true, ['missing-blob person']],
      [[finding('unresolved-reference', 'auto')], false, []],
      [[finding('missing-dependency', 'blocking')], true, ['missing-dependency blocking']],
      [[finding('local-trashed', 'blocking')], true, ['local-trashed blocking']],
      [[finding('invalid-blocks', 'blocking')], false, ['invalid-blocks blocking']],
      // Its own types may be what they fit: they are checked in its workspace.
      [[finding('invalid-blocks', 'blocking')], true, []],
    ] as const)
      expect(heldFor(findings, { types })).toEqual([...held])
  })

  test('a language is lacked by what is brought, and not by what is left out', () => {
    const node = (key: string, ...cultures: Array<string | null>) =>
      ({ key, variants: cultures.map((culture) => ({ culture, name: key })) }) as BundleNode
    const lacked = (nodes: BundleNode[], skip?: string) =>
      languagesLacked(
        { nodes },
        ['en-US'],
        skip ? [{ key: skip, action: 'skip' } as never] : undefined,
      )
    expect(lacked([node('a', null), node('b', 'en-us')])).toEqual([])
    expect(lacked([node('a', 'fr-FR', 'en-US'), node('b', 'da-DK', 'FR-fr')])).toEqual([
      'da-DK',
      'FR-fr',
    ])
    expect(lacked([node('a', 'fr-FR')], 'a')).toEqual([])
  })

  test('the languages to add first are named with their commands', () => {
    expect(languagesFirst(['da-DK'])).toBe(
      'This has content in da-DK, a language this site does not have. Add it first, in Settings → Languages or with `crombolo languages add da-DK`, then import again.',
    )
    expect(languagesFirst(['da-DK', 'fr-FR'])).toBe(
      'This has content in da-DK and fr-FR, languages this site does not have. Add them first, in Settings → Languages or with `crombolo languages add da-DK` and `crombolo languages add fr-FR`, then import again.',
    )
  })
})

const open: DeployingSite[] = []
afterEach(async () => {
  for (const one of open.splice(0)) await one.close()
})

type Answer = Applied & {
  publishedToMain?: { changeId: string } | null
  findings?: Array<{ code: string; message: string }>
  outstanding?: number
  runId?: string | null
}

/** A site with a page, and what is deployed to it: that page changed, and `change` made to the rest. */
async function site() {
  const made = await deployingSite({ files: TYPES })
  open.push(made)
  const { h } = made
  const page = async (name: string) =>
    inMain(h, async (main) => {
      const types = await main.json<{ items: Array<{ id: string; name: string }> }>(
        `${V1}/tree/document-type/root?take=50`,
      )
      const created = await main.post(`${V1}/document`, {
        documentType: { id: types.items.find((t) => t.name === 'Page')?.id },
        template: null,
        parent: null,
        values: [{ alias: 'title', culture: null, segment: null, value: name }],
        variants: [{ culture: 'en-US', segment: null, name }],
      })
      expect(created.status, await created.clone().text()).toBe(201)
      return created.headers.get('umb-generated-resource') as string
    })
  const home = await page('Home')
  const packed = (change: (set: ContentSet, home: BundleNode) => void = () => {}) =>
    deployment(h, (_files, set) => {
      const node = set.nodes.find((n) => n.key === home) as BundleNode
      for (const value of node.values) if (value.property === 'title') value.value = 'Deployed'
      change(set, node)
    })
  const deploy = async (bytes: Uint8Array, more: Record<string, unknown> = {}) => {
    const { status, body } = await made.apply(bytes, {
      workspace: undefined,
      new: undefined,
      deploys: true,
      publish: true,
      aside: true,
      ...more,
    })
    return { status, body: body as Answer }
  }
  const title = async () => {
    const doc = await h.json<{ values: Array<{ alias: string; value: unknown }> }>(
      `${V1}/document/${home}`,
    )
    return doc.values.find((v) => v.alias === 'title')?.value
  }
  return { ...made, home, page, packed, deploy, title }
}
type Site = Awaited<ReturnType<typeof site>>

/** The check stops it; past the check nothing is live, the change waits and the answer says why. */
async function held(s: Site, bytes: Uint8Array, says: string) {
  const checked = await s.deploy(bytes, { dryRun: true })
  expect(checked.status, JSON.stringify(checked.body)).toBe(200)
  expect(checked.body.outstanding, JSON.stringify(checked.body.findings)).toBeGreaterThan(0)
  const { status, body } = await s.deploy(bytes)
  expect(status, JSON.stringify(body)).toBe(200)
  expect(body.publishedToMain ?? null).toBeNull()
  expect(body.notSent?.items.join('\n')).toContain(says)
  expect(await s.title()).toBe('Home')
  const waiting = await new WorkspaceRepository(s.h.server.db).byKey(body.workspace?.key as string)
  expect(waiting?.state).toBe('open')
  return { checked: checked.body, body }
}

describe(`a deploy that is not all here (${dialectUnderTest})`, () => {
  test('one with nothing to settle is published', async () => {
    const s = await site()
    const bytes = await s.packed()
    expect((await s.deploy(bytes, { dryRun: true })).body.outstanding).toBe(0)
    const { status, body } = await s.deploy(bytes)
    expect(status, JSON.stringify(body)).toBe(200)
    expect(body.publishedToMain).toBeTruthy()
    expect(await s.title()).toBe('Deployed')
  })

  test('a value that refers to what is nowhere, unless it is answered', async () => {
    const s = await site()
    const bytes = await s.packed((set, home) => {
      const value = home.values.find((v) => v.property === 'title')
      if (value) value.references = [GONE]
      set.manifest.dependencies.expected.push({
        key: GONE,
        objectType: 'document',
        name: 'Gone',
        why: 'referred to by Home',
      })
    })
    const { checked, body } = await held(s, bytes, `refers to ${GONE}`)
    expect(checked.findings?.map((f) => f.message).join('\n')).toContain(`refers to ${GONE}`)
    expect(body.notSent?.message).toBe(HELD_WORDS)
    const answered = await s.deploy(bytes, { resolutions: { [s.home]: { '*': 'take-bundle' } } })
    expect(answered.body.publishedToMain, JSON.stringify(answered.body)).toBeTruthy()
    expect(await s.title()).toBe('Deployed')
  })

  test('something it needs that is not here', async () => {
    const s = await site()
    const bytes = await s.packed((set) => {
      set.manifest.dependencies.expected.push({
        key: GONE,
        objectType: 'document',
        name: 'Gone',
        why: 'login page of Home',
      })
    })
    await held(s, bytes, `nothing here with the key ${GONE}`)
  })

  test('a media item without its file', async () => {
    const s = await site()
    const types = await s.h.json<{ items: Array<{ id: string; name: string }> }>(
      `${V1}/tree/media-type/root?take=50`,
    )
    const bytes = await s.packed((set) => {
      const key = 'gone/none.pdf'
      set.nodes.push({
        key: PICTURE,
        kind: 'media',
        contentType: {
          key: types.items.find((t) => t.name === 'File')?.id as string,
          alias: 'File',
        },
        parent: null,
        sortOrder: 9,
        variants: [{ culture: null, segment: null, name: 'Price list' }] as never,
        values: [
          {
            property: 'umbracoFile',
            culture: null,
            segment: null,
            editor: 'Umbraco.UploadField',
            value: `/media/${key}`,
          },
        ] as never,
      })
      set.manifest.blobs.push({ key, node: PICTURE, etag: null, size: 1, included: false } as never)
    })
    await held(s, bytes, 'the file "gone/none.pdf" for "Price list"')
  })

  test('a page that is in the recycle bin here', async () => {
    const s = await site()
    const below = await s.page('Below')
    const bytes = await s.packed((set) => {
      for (const node of set.nodes) if (node.key === below) node.sortOrder += 1
    })
    await inMain(s.h, (main) => main.put(`${V1}/document/${below}/move-to-recycle-bin`, {}), {
      accept: ['page-deleted'],
    })
    await held(s, bytes, '"Below" is in the recycle bin here')
    expect((await new NodeRepository(s.h.server.db).byKey(below))?.trashed).toBe(true)
  })

  test('blocks that a save would refuse', async () => {
    const s = await site()
    const types = await s.h.json<{ items: Array<{ id: string; name: string }> }>(
      `${V1}/tree/document-type/root?take=50`,
    )
    const bytes = await s.packed((_set, home) => {
      home.values.push({
        property: 'cards',
        culture: null,
        segment: null,
        editor: 'Umbraco.BlockList',
        value: {
          layout: { 'Umbraco.BlockList': [{ contentKey: BLOCK }] },
          contentData: [
            {
              key: BLOCK,
              contentTypeKey: types.items.find((t) => t.name === 'Card')?.id,
              values: [],
            },
          ],
          settingsData: [],
          expose: [{ contentKey: BLOCK, culture: null, segment: null }],
        },
      } as never)
    })
    const { status, body } = await s.deploy(bytes)
    expect(status, JSON.stringify(body)).toBe(200)
    expect(body.publishedToMain ?? null).toBeNull()
    expect(body.notSent?.message).toBeTruthy()
    expect(JSON.stringify(body)).toContain('A card needs a heading')
    expect(await s.title()).toBe('Home')
  })

  test('a language with content in it waits with the way round, and is taken once it is added', async () => {
    const s = await site()
    const inDanish = (set: ContentSet, home: BundleNode) => {
      home.variants.push({ culture: 'da-DK', segment: null, name: 'Hjem' } as never)
      set.manifest.dependencies.schema.languages.push('da-DK')
    }
    const bytes = await s.packed(inDanish)
    const checked = await s.deploy(bytes, { dryRun: true })
    expect(checked.body.outstanding).toBeGreaterThan(0)
    expect(checked.body.findings?.map((f) => f.message)).toContain(languagesFirst(['da-DK']))
    const waits = await s.deploy(bytes)
    expect(waits.status).toBe(200)
    expect(waits.body.publishedToMain ?? null).toBeNull()
    expect(waits.body.notSent?.message).toBe(languagesFirst(['da-DK']))
    expect(await s.title()).toBe('Home')

    const added = await s.h.post(`${V1}/language`, {
      name: 'Danish',
      isoCode: 'da-DK',
      isDefault: false,
      isMandatory: false,
      fallbackIsoCode: null,
    })
    expect(added.status, await added.clone().text()).toBe(201)
    const done = await s.deploy(await s.packed(inDanish))
    expect(done.body.publishedToMain, JSON.stringify(done.body)).toBeTruthy()
    expect(await s.title()).toBe('Deployed')
  })

  test('a new page in a new language waits, with the way round, on a site with nothing in it too', async () => {
    const source = await site()
    const bytes = await source.packed((_set, home) => {
      home.variants.push({ culture: 'da-DK', segment: null, name: 'Hjem' } as never)
    })
    // On Postgres it takes the place of the one before.
    const there = await deployingSite({ files: TYPES })
    open.push(there)
    const { status, body } = await there.apply(bytes, {
      workspace: undefined,
      new: undefined,
      deploys: true,
      publish: true,
      aside: true,
    })
    expect(status, JSON.stringify(body)).toBe(200)
    expect((body as Answer).publishedToMain ?? null).toBeNull()
    expect(body.notSent?.message).toBe(languagesFirst(['da-DK']))
    expect(await new NodeRepository(there.h.server.db).byKey(source.home)).toBeUndefined()
  })

  test('the change held back is published as any other is', async () => {
    const s = await site()
    const bytes = await s.packed((set) => {
      set.manifest.dependencies.expected.push({
        key: GONE,
        objectType: 'document',
        name: 'Gone',
        why: 'login page of Home',
      })
    })
    const { body } = await held(s, bytes, GONE)
    const key = body.workspace?.key as string
    const published = await inWorkspace(s.h, key).post(`${s.workspaces}/${key}/publish`, {})
    expect(published.status, await published.clone().text()).toBe(200)
    expect(await s.title()).toBe('Deployed')
  })
})
