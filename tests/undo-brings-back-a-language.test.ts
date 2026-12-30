/** Story 1162: undoing a change that took a page down in one language sets it live there again. */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { type ContentKind, ContentTypeRepository, DocumentRepository } from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, signInAsGroup, V1 } from './support/harness.ts'
import { inMain } from './support/in-main.ts'
import { type OperationsSite, operationsSite } from './support/workspace-operations.ts'

setDefaultTimeout(60_000)

const CHANGES = `${BACKOFFICE}/crombolo/api/changes`
const S = "from '@crombolo/crombolo/schema'"
const TITLE = "properties: { title: { type: textstring, name: 'Title', variesByCulture: true } }"
const FILES = {
  'schema/languages.ts': `import { language } ${S}

export const enUS = language({ iso: 'en-US', name: 'English', default: true })
export const daDK = language({ iso: 'da-DK', name: 'Danish' })
`,
  'components/content-types/guide.type.ts': `import { pageType, textstring } ${S}

export const guide = pageType({
  name: 'Guide',
  allowAtRoot: true,
  variesByCulture: true,
  ${TITLE},
  get allowChildren() {
    return [guide]
  },
})
`,
  'components/content-types/guide.tsx': 'export default () => <main />\n',
  'components/content-types/saying.type.ts': `import { blockType, textstring } ${S}

export const saying = blockType({
  name: 'Saying',
  allowInLibrary: true,
  variesByCulture: true,
  ${TITLE},
})
`,
}
const [EN, DA] = ['en-US', 'da-DK']
const TYPE = { document: 'guide', element: 'saying' } as const
type Kind = keyof typeof TYPE

let s: OperationsSite
afterEach(() => s.close())

const inBoth = (title: string) => ({
  values: [EN, DA].map((culture) => ({ alias: 'title', culture, segment: null, value: title })),
  variants: [EN, DA].map((culture) => ({ culture, segment: null, name: title })),
})
/** One live in English and Danish. */
async function live(kind: Kind, name = 'Guide', parent: string | null = null) {
  const type = (await new ContentTypeRepository(s.db).byAlias(TYPE[kind]))?.key
  return inMain(s.h, async (main) =>
    s.keyOf(
      await main.post(`${V1}/${kind}`, {
        documentType: { id: type },
        parent: parent ? { id: parent } : null,
        ...inBoth(name),
      }),
    ),
  )
}
const begun = async (kind: Kind = 'document') => {
  s = await operationsSite({ files: FILES })
  return live(kind)
}
const newest = async () =>
  (await s.read<{ items: Array<{ id: string }> }>(`${CHANGES}?skip=0&take=1`)).items[0]
    ?.id as string
/** A change of its own, made in a workspace that is published. */
async function changed(work: (workspace: string) => Promise<unknown>) {
  const workspace = await s.opened()
  await work(workspace)
  await s.publishing(workspace)
  return newest()
}
const takesDown = (key: string, cultures: string[] | null, kind: Kind = 'document') =>
  changed((w) => s.ok('PUT', `/${kind}/${key}/unpublish`, { cultures }, w))
async function undo(id: string, inWorkspace: boolean) {
  const done = await s.ok('POST', `${CHANGES}/${id}/revert`, inWorkspace ? { inWorkspace } : {})
  const { undoWorkspace } = (await done.json()) as { undoWorkspace?: { key: string } }
  if (undoWorkspace) await s.publishing(undoWorkspace.key, ['publishes-shared-draft'])
  return newest()
}
const repo = (kind: ContentKind = 'document') =>
  new DocumentRepository(s.db, { kind, nodeState: s.h.server.schema.nodeState })
/** The languages it is live in. */
const served = async (key: string, kind: Kind = 'document') =>
  ((await repo(kind).eventMarkers(key))?.served ?? [])
    .flatMap(({ eventId, culture }) => (eventId === null || !culture ? [] : [culture]))
    .sort()
/** As its time to unpublish does, which is in no change. */
const timePasses = (key: string, culture: string) => repo().unpublish(key, [culture])
const said = async (id: string) =>
  (await s.read<{ items: Array<{ name: string; live?: string[] }> }>(`${CHANGES}/${id}/revert`))
    .items

describe(`undoing what took a language down (${dialectUnderTest}, story 1162)`, () => {
  for (const inWorkspace of [false, true])
    describe(inWorkspace ? 'in a workspace' : 'in Main', () => {
      for (const kind of ['document', 'element'] as const)
        test(`${kind}: one language of two is live again, and each undo can be undone`, async () => {
          const key = await begun(kind)
          const change = await takesDown(key, [DA], kind)
          expect(await served(key, kind)).toEqual([EN])
          const undone = await undo(change, inWorkspace)
          expect(await served(key, kind)).toEqual([DA, EN])
          const again = await undo(undone, inWorkspace)
          expect(await served(key, kind)).toEqual([EN])
          await undo(again, inWorkspace)
          expect(await served(key, kind)).toEqual([DA, EN])
        })

      test('the last language it was live in', async () => {
        const key = await begun()
        await takesDown(key, [DA])
        await undo(await takesDown(key, [EN]), inWorkspace)
        expect(await served(key)).toEqual([EN])
      })

      test('both at once', async () => {
        const key = await begun()
        await undo(await takesDown(key, null), inWorkspace)
        expect(await served(key)).toEqual([DA, EN])
      })

      test('one it moved too', async () => {
        const key = await begun()
        const other = await live('document', 'Other')
        const change = await changed(async (w) => {
          await s.ok('PUT', `/document/${key}/unpublish`, { cultures: [DA] }, w)
          await s.ok('PUT', `/document/${key}/move`, { target: { id: other } }, w)
        })
        await undo(change, inWorkspace)
        expect(await served(key)).toEqual([DA, EN])
      })

      test('a language whose time has passed since stays down', async () => {
        const key = await begun()
        const change = await takesDown(key, [DA])
        await timePasses(key, EN)
        await undo(change, inWorkspace)
        expect(await served(key)).toEqual([DA])
      })

      test('a page it only moved, whose time has passed in one language since', async () => {
        const key = await begun()
        const other = await live('document', 'Other')
        const change = await changed((w) =>
          s.ok('PUT', `/document/${key}/move`, { target: { id: other } }, w),
        )
        await timePasses(key, DA)
        await undo(change, inWorkspace)
        expect(await served(key)).toEqual([EN])
      })

      test('a page it edited and moved, whose time has passed in one language since', async () => {
        const key = await begun()
        const other = await live('document', 'Other')
        const change = await changed(async (w) => {
          await s.ok('PUT', `/document/${key}`, { template: null, ...inBoth('Newer') }, w)
          await s.ok('PUT', `/document/${key}/move`, { target: { id: other } }, w)
        })
        await timePasses(key, DA)
        await undo(change, inWorkspace)
        expect(await served(key)).toEqual([EN])
      })
    })

  test('it is said before, by the name of the language, and only where it is so', async () => {
    const key = await begun()
    const down = await takesDown(key, [DA])
    expect(await said(down)).toMatchObject([{ name: 'Guide', becomes: 'back', live: ['Danish'] }])
    const undone = await undo(down, false)
    expect((await said(undone))[0]?.live).toBeUndefined()
  })

  test('it takes the right to publish', async () => {
    const key = await begun()
    const down = await takesDown(key, [DA])
    const writer = await signInAsGroup(s.h, 'writer')
    const answer = await writer.call(`${CHANGES}/${down}/revert`)
    expect(answer.status).toBe(403)
    expect(await answer.text()).toContain('publish')
  })
})
