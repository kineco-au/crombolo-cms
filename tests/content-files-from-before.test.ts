/** Story 1038: a content file from before 0.117.0, applied, takes no language of a block away unsaid. */
import { afterAll, afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { pageHistory, pageShown, pageVersion } from '@crombolo/server'
import { sayValues } from '../packages/cli/src/support/pages.ts'
import { dropBesides } from './support/beside.ts'
import {
  blocksOf,
  type ContentFilesSite,
  cards,
  closeSites,
  contentFilesSite,
  EN,
  FR,
} from './support/content-files-site.ts'
import { dialectUnderTest } from './support/db.ts'

setDefaultTimeout(60_000)
afterEach(closeSites)
afterAll(dropBesides, 120_000)

const FILE = 'pages/page-en-us.ts'
/** A file as an earlier release wrote it: a block's text in one language, which it doesn't say. */
const asBefore = (file: string): string => {
  const was = file
    .replace(/languages: \{\s*'en-US': \{ heading: 'Hello' \},\s*/, 'languages: { ')
    .replace(/values: \{\s*colour: 'red',?\s*\}/, "values: { colour: 'red' }")
    .replace(
      /values: \{([^{}]*)\},\s*languages: \{\s*'[a-zA-Z-]+': \{([^{}]*)\},?\s*\}/g,
      (_, shared, own) => `values: {${[shared, own].filter((v) => v.trim()).join(', ')}}`,
    )
  expect(was).not.toContain('languages')
  return was
}

const TEXT = ['colour||=red', 'heading|en-US|=Hello', 'heading|fr-FR|=Bonjour']
const first = async (s: ContentFilesSite, key: string) => blocksOf(await s.values(key)).content[0]

async function siteWithCards(workspaceOnly = false) {
  const s = await contentFilesSite({ workspaceOnly })
  const key = await s.page([
    { alias: 'title', culture: EN, value: 'Title' },
    { alias: 'cards', value: cards(await s.typeKey('card')) },
  ])
  await s.writeOut()
  return { s, key }
}

describe(`a content file of an earlier release (story 1038, ${dialectUnderTest})`, () => {
  for (const [way, workspaceOnly] of [
    ['straight to Main', false],
    ['staged', true],
  ] as const) {
    test(`${way}: asks before it takes a block’s languages away`, async () => {
      const { s, key } = await siteWithCards(workspaceOnly)
      // This site's own files are applied first, so the older ones read as the newer.
      await s.applying()
      s.write(FILE, asBefore(s.read(FILE)))
      const before = await s.values(key)
      const asked = await s.applying({ publish: true })
      expect([asked.runId, asked.staged]).toEqual([undefined, undefined])
      expect(asked.check.outstanding).toHaveLength(1)
      const [question] = asked.check.outstanding
      expect(question).toMatchObject({
        kind: 'person',
        code: 'local-edit',
        subjectKey: key,
        propertyAlias: 'cards',
        culture: null,
      })
      expect(question?.message).toContain('Card')
      expect(question?.message).toContain(EN)
      expect(question?.message).not.toContain(FR)
      expect(await s.values(key)).toEqual(before)

      const kept = await s.applying({ resolutions: { [key]: { cards: 'keep-local' } } })
      expect(kept.check.outstanding).toEqual([])
      expect((await first(s, key))?.[1]).toEqual(TEXT)

      const taken = await s.applying({ resolutions: { [key]: { cards: 'take-bundle' } } })
      expect(taken.check.outstanding).toEqual([])
      expect((await first(s, key))?.[1]).toEqual(['colour||=red', 'heading||=Bonjour'])
    })
  }

  test('a replace asks too', async () => {
    const { s, key } = await siteWithCards()
    s.write(FILE, asBefore(s.read(FILE)))
    const asked = await s.applying({ replace: 'replace' })
    expect(asked.check.outstanding.map((f) => f.propertyAlias)).toEqual(['cards'])
    expect((await first(s, key))?.[1]).toEqual(TEXT)
    const taken = await s.applying({
      replace: 'replace',
      resolutions: { [key]: { cards: 'take-bundle' } },
    })
    expect(taken.runId).toBeTruthy()
  })

  test('a file that says its languages asks nothing, one language or none', async () => {
    const { s, key } = await siteWithCards()
    await s.apply()
    // English is taken away where the file was made, which it says.
    s.write(FILE, s.read(FILE).replace(/'en-US': \{ heading: 'Hello' \},\s*/, ''))
    await s.apply()
    expect((await first(s, key))?.[1]).toEqual(['colour||=red', 'heading|fr-FR|=Bonjour'])
  })

  test('a block with text in one language here loses none', async () => {
    const { s } = await siteWithCards()
    await s.apply()
    s.write(FILE, s.read(FILE).replace(/'en-US': \{ heading: 'Hello' \},\s*/, ''))
    await s.apply()
    s.write(FILE, asBefore(s.read(FILE)))
    await s.apply()
  })
})

describe(`content show and its diff (story 1038, ${dialectUnderTest})`, () => {
  test('say a segment’s value, and the environment of each', async () => {
    const s = await contentFilesSite()
    const key = await s.page([
      { alias: 'title', culture: EN, value: 'Title' },
      { alias: 'title', culture: EN, segment: 'vip', value: 'For some' },
      { alias: 'address', value: 'shared.example' },
      { alias: 'address', environment: 'production', value: 'live.example' },
    ])
    const said = [
      { property: 'title', culture: EN, value: 'Title' },
      { property: 'title', culture: EN, segment: 'vip', value: 'For some' },
      { property: 'address', culture: null, value: 'shared.example' },
      { property: 'address', culture: null, environment: 'production', value: 'live.example' },
    ]
    const sorted = (values: ReadonlyArray<{ value: unknown }> | undefined) =>
      [...(values ?? [])].sort((a, b) => String(a.value).localeCompare(String(b.value)))
    expect(sorted((await pageShown(s.db, key))?.values)).toEqual(sorted(said))
    const lines: string[] = []
    sayValues({ say: (line: string) => lines.push(line.trim()) } as never, said)
    expect(lines.map((line) => line.replace(/ {2,}/, ' '))).toEqual([
      'title (en-US) Title',
      'title (en-US, vip) For some',
      'address shared.example',
      'address (production) live.example',
    ])

    const first = (await pageHistory(s.db, key))?.versions[0]?.id as string
    const values = await s.values(key)
    await s.save(
      key,
      values.map((v) =>
        v.segment === 'vip' || v.environment === 'production' ? { ...v, value: 'New' } : v,
      ),
    )
    const diff = (await pageVersion(s.db, first, { diff: true }))?.diff
    expect(diff).toHaveLength(2)
    expect(diff).toContainEqual({
      property: 'title',
      culture: EN,
      segment: 'vip',
      change: 'changed',
      draft: 'New',
      version: 'For some',
    })
    expect(diff).toContainEqual({
      property: 'address',
      culture: null,
      environment: 'production',
      change: 'changed',
      draft: 'New',
      version: 'live.example',
    })
  })
})
