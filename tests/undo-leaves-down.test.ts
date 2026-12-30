/** Story 1161: undoing an earlier edit leaves a page down where it has come down since. */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { type ContentKind, ContentTypeRepository, DocumentRepository } from '@crombolo/data'
import { aboutMain } from './support/about-main.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, V1 } from './support/harness.ts'
import { inMain } from './support/in-main.ts'
import { type OperationsSite, operationsSite } from './support/workspace-operations.ts'

setDefaultTimeout(60_000)

const CHANGES = `${BACKOFFICE}/crombolo/api/changes`
const FILES = {
  'schema/languages.ts': `import { language } from '@crombolo/crombolo/schema'

export const enUS = language({ iso: 'en-US', name: 'English', default: true })
export const daDK = language({ iso: 'da-DK', name: 'Danish' })
`,
  'components/content-types/guide.type.ts': `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const guide = pageType({
  name: 'Guide',
  allowAtRoot: true,
  variesByCulture: true,
  get allowChildren() {
    return [guide]
  },
  properties: { title: { type: textstring, name: 'Title', variesByCulture: true } },
})
`,
  'components/content-types/guide.tsx': 'export default () => <main />\n',
}
const [EN, DA] = ['en-US', 'da-DK']

let s: OperationsSite
afterEach(() => s.close())

const newest = async () =>
  (await s.read<{ items: Array<{ id: string }> }>(`${CHANGES}?skip=0&take=1`)).items[0]
    ?.id as string
/** Undoes a change in Main, or in a workspace that is then published. */
async function undo(id: string, inWorkspace = false) {
  const done = await s.send('POST', `${CHANGES}/${id}/revert`, inWorkspace ? { inWorkspace } : {})
  const text = await done.text()
  expect(`${done.status} ${text}`).toMatch(/^200/)
  const { revertId, undoWorkspace } = JSON.parse(text) as {
    revertId: string
    undoWorkspace?: { key: string }
  }
  if (undoWorkspace) await s.publishing(undoWorkspace.key, ['publishes-shared-draft'])
  return undoWorkspace ? await newest() : revertId
}
/** What each language serves, and what its draft says; one that is down is left out of the first. */
async function stands(key: string, kind: ContentKind = 'document') {
  const repo = new DocumentRepository(s.db, { kind, nodeState: s.h.server.schema.nodeState })
  const titles = (doc: Awaited<ReturnType<typeof repo.byKey>>) =>
    new Map((doc?.values ?? []).map((v) => [v.culture ?? '', v.value]))
  const [live, draft] = [titles(await repo.byKeyPublished(key)), titles(await repo.byKey(key))]
  const served = (await repo.eventMarkers(key))?.served.filter((one) => one.eventId !== null)
  return {
    live: Object.fromEntries(
      (served ?? []).map(({ culture }) => [culture ?? '', live.get(culture ?? '')]),
    ),
    draft: Object.fromEntries(draft),
  }
}
/** Below in Item, both live. */
const branch = () =>
  inMain(s.h, async (main) => {
    const make = async (name: string, parent: string | null) =>
      s.keyOf(await main.post(`${V1}/document`, s.body('document', name, parent)))
    const item = await make('Item', null)
    return { item, below: await make('Below', item) }
  })
const inBoth = (title: string) => ({
  values: [EN, DA].map((culture) => ({ alias: 'title', culture, segment: null, value: title })),
  variants: [EN, DA].map((culture) => ({ culture, segment: null, name: title })),
})
/** The same, each live in English and Danish. */
async function branchInBoth() {
  const type = (await new ContentTypeRepository(s.db).byAlias('guide'))?.key
  return inMain(s.h, async (main) => {
    const make = async (name: string, parent: string | null) =>
      s.keyOf(
        await main.post(`${V1}/document`, {
          documentType: { id: type },
          parent: parent ? { id: parent } : null,
          template: null,
          ...inBoth(name),
        }),
      )
    const item = await make('Item', null)
    return { item, below: await make('Below', item) }
  })
}
/** A change of its own, made in a workspace that is published. */
async function changed(work: (workspace: string) => Promise<unknown>) {
  const workspace = await s.opened()
  await work(workspace)
  await s.publishing(workspace)
  return newest()
}
const written = (key: string, title: string) =>
  changed((workspace) =>
    s.ok('PUT', `/document/${key}`, { template: null, ...inBoth(title) }, workspace),
  )
const binnedAndBack = async (key: string) => {
  await s.ok('PUT', `/document/${key}/move-to-recycle-bin`)
  await s.ok('PUT', `/recycle-bin/document/${key}/restore`, { target: null })
}
const site = async (files?: Record<string, string>) => {
  s = await operationsSite({ ...(files ? { files } : {}) })
}

describe(`an undo leaves down what came down since (${dialectUnderTest}, story 1161)`, () => {
  for (const inWorkspace of [false, true])
    describe(inWorkspace ? 'in a workspace' : 'in Main', () => {
      test('a page changed, then binned with what it is in and restored', async () => {
        await site()
        const { item, below } = await branch()
        const change = await changed((w) => s.change('document', below, 'Newer', w))
        expect(await stands(below)).toEqual({ live: { '': 'Newer' }, draft: { '': 'Newer' } })
        await binnedAndBack(item)
        const down = { live: {}, draft: { '': 'Below' } }
        const undone = await undo(change, inWorkspace)
        expect(await stands(below)).toEqual(down)
        await undo(undone, inWorkspace)
        expect(await stands(below)).toEqual({ live: {}, draft: { '': 'Newer' } })
      })

      test('a draft of it saved in Main', async () => {
        aboutMain('1119')
        await site()
        const { item, below } = await branch()
        await s.change('document', below, 'Newer')
        const change = await newest()
        await s.db.exec('UPDATE content_transfer_run SET closed_at = started_at')
        await binnedAndBack(item)
        await undo(change, inWorkspace)
        expect(await stands(below)).toEqual({ live: {}, draft: { '': 'Below' } })
      })

      test('each language of it', async () => {
        await site(FILES)
        const { item, below } = await branchInBoth()
        const change = await written(below, 'Newer')
        await binnedAndBack(item)
        await undo(change, inWorkspace)
        expect(await stands(below)).toEqual({ live: {}, draft: { [EN]: 'Below', [DA]: 'Below' } })
      })

      test('one language of two, taken down by its time', async () => {
        aboutMain('1117')
        await site(FILES)
        const { below } = await branchInBoth()
        const at = new Date(Date.now() + 60 * 60_000)
        await new DocumentRepository(s.db, { nodeState: s.h.server.schema.nodeState }).setSchedule(
          below,
          [{ culture: DA, publishTime: null, unpublishTime: at }],
        )
        const change = await written(below, 'Newer')
        await s.h.server.jobs.runScheduledPublishing(new Date(at.getTime() + 1000))
        expect((await stands(below)).live).toEqual({ [EN]: 'Newer' })
        await undo(change, inWorkspace)
        expect(await stands(below)).toEqual({
          live: { [EN]: 'Below' },
          draft: { [EN]: 'Below', [DA]: 'Below' },
        })
      })

      test('what the change published comes down, and what it took down is live again', async () => {
        await site()
        const { item, below } = await branch()
        const down = await changed((w) =>
          s.ok('PUT', `/document/${below}/unpublish`, { cultures: null }, w),
        )
        expect((await stands(below)).live).toEqual({})
        const up = await undo(down, inWorkspace)
        expect((await stands(below)).live).toEqual({ '': 'Below' })
        const again = await undo(up, inWorkspace)
        expect((await stands(below)).live).toEqual({})
        await binnedAndBack(item)
        await undo(again, inWorkspace)
        expect((await stands(below)).live).toEqual({ '': 'Below' })
      })

      test('a language it took down is live again, and the one it left is not', async () => {
        await site(FILES)
        const { item, below } = await branchInBoth()
        const change = await changed(async (w) => {
          await s.ok('PUT', `/document/${below}`, { template: null, ...inBoth('Newer') }, w)
          await s.ok('PUT', `/document/${below}/unpublish`, { cultures: [DA] }, w)
        })
        expect((await stands(below)).live).toEqual({ [EN]: 'Newer' })
        await binnedAndBack(item)
        await undo(change, inWorkspace)
        expect((await stands(below)).live).toEqual({ [DA]: 'Below' })
      })

      test('what the change itself put in the bin is live again', async () => {
        await site()
        const { item, below } = await branch()
        const change = await changed(async (w) => {
          await s.change('document', below, 'Newer', w)
          await s.ok('PUT', `/document/${item}/move-to-recycle-bin`, undefined, w)
        })
        await undo(change, inWorkspace)
        expect((await stands(below)).live).toEqual({ '': 'Below' })
      })

      test('a Library item taken down by its time', async () => {
        await site()
        const key = await inMain(s.h, async (main) =>
          s.keyOf(await main.post(`${V1}/element`, s.body('element', 'Saying'))),
        )
        const change = await changed((w) => s.change('element', key, 'Newer', w))
        const items = new DocumentRepository(s.db, {
          kind: 'element',
          nodeState: s.h.server.schema.nodeState,
        })
        // As its time does, which is in no change.
        await items.unpublish(key, null)
        await undo(change, inWorkspace)
        expect(await stands(key, 'element')).toEqual({ live: {}, draft: { '': 'Saying' } })
      })
    })
})
