/** Story 1162 from the command line, in a site's folder and on a hosted one. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { DocumentRepository } from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE } from './support/harness.ts'
import { pagesInMain } from './support/in-main.ts'
import { folder, hosted, type Way } from './support/workspace-ways.ts'

const S = "from '@crombolo/crombolo/schema'"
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
  properties: { title: { type: textstring, name: 'Title', variesByCulture: true } },
})
`,
  'components/content-types/guide.tsx': 'export default () => <main />\n',
}

for (const [where, start] of [
  ['in a site’s folder', folder],
  ['on a hosted site, with --profile', hosted],
] as const)
  describe(`crombolo revert brings a language back, ${where} (${dialectUnderTest}, story 1162)`, () => {
    let way: Way
    beforeAll(async () => {
      way = await start(FILES)
    })
    afterAll(() => way.close())

    test('a page taken down in Danish', async () => {
      const { s } = way
      const [key] = (await pagesInMain(s.h, [
        { type: 'guide', name: { 'en-US': 'Guide', 'da-DK': 'Vejledning' } },
      ])) as [string]
      const work = await s.opened()
      await s.ok('PUT', `/document/${key}/unpublish`, { cultures: ['da-DK'] }, work)
      await s.publishing(work)
      const served = async () => {
        const repo = new DocumentRepository(s.db, { nodeState: s.h.server.schema.nodeState })
        const all = (await repo.eventMarkers(key))?.served ?? []
        return all.flatMap(({ culture, eventId }) => (eventId === null ? [] : [culture])).sort()
      }
      expect(await served()).toEqual(['en-US'])
      const { items } = await s.read<{ items: Array<{ id: string }> }>(
        `${BACKOFFICE}/crombolo/api/changes`,
      )
      const change = items[0]?.id as string
      const would = await way.run(['revert', change])
      expect(would.out + would.err).toContain('live again in Danish')
      const done = await way.run(['revert', change, '--yes'])
      expect(done.code, done.err).toBe(0)
      expect(await served()).toEqual(['da-DK', 'en-US'])
    })
  })
