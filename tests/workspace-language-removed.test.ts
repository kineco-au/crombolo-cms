/** Story 888: a language a workspace removes is gone from Main once the workspace is published. */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ContentTypeRepository, LanguageRepository } from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import { V1 } from './support/harness.ts'
import { closeSites, site, WORKSPACES } from './support/waiting-workspaces.ts'

setDefaultTimeout(60_000)
afterEach(closeSites)

const DANISH = 'language-values-dropped:da-DK'

const GUIDE = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const guide = pageType({
  name: 'Guide',
  allowAtRoot: true,
  variesByCulture: true,
  properties: { title: { type: textstring, name: 'Title', variesByCulture: true } },
})
`

const LANGUAGES = `import { language } from '@crombolo/crombolo/schema'

export const enUS = language({ iso: 'en-US', name: 'English (United States)', default: true })
export const daDK = language({ iso: 'da-DK', name: 'Danish' })
export const frFR = language({ iso: 'fr-FR', name: 'French' })
`

interface Item {
  id: string
  says: string
  loses?: string
}

/** English, Danish with a guide in it and French with nothing, in a languages file or without one. */
async function languages(filed: boolean) {
  const s = await site({
    files: {
      'components/content-types/guide.type.ts': GUIDE,
      ...(filed ? { 'schema/languages.ts': LANGUAGES } : {}),
    },
  })
  const file = join(s.root, 'schema/languages.ts')
  const repo = new LanguageRepository(s.db)
  if (!filed)
    for (const [isoCode, cultureName] of [
      ['da-DK', 'Danish'],
      ['fr-FR', 'French'],
    ] as const)
      await repo.save({
        isoCode,
        cultureName,
        isDefault: false,
        isMandatory: false,
        fallbackIsoCode: null,
      })
  expect(existsSync(file)).toBe(filed)
  const guide = async (name: string, cultures = ['en-US', 'da-DK']) => {
    const made = await s.call(s.admin, 'POST', `${V1}/document`, {
      documentType: { id: (await new ContentTypeRepository(s.db).byAlias('guide'))?.key },
      template: null,
      parent: null,
      values: cultures.map((culture) => ({ alias: 'title', culture, segment: null, value: name })),
      variants: cultures.map((culture) => ({ culture, segment: null, name })),
    })
    await s.ok(made, 201)
    return made.headers.get('umb-generated-resource') as string
  }
  const page = await guide('Guide')
  const opened = async (name: string) => {
    const made = await s.ok(await s.call(s.admin, 'POST', WORKSPACES, { name }), 201)
    return ((await made.json()) as { key: string }).key
  }
  const remove = async (key: string, iso: string) =>
    s.ok(await s.call(s.admin, 'DELETE', `${V1}/language/${iso}`, undefined, key))
  const removing = async (iso: string) => {
    const key = await opened(`Without ${iso}`)
    await remove(key, iso)
    return key
  }
  const planOf = (key: string) =>
    s.admin.json<{ files: { items: Item[] }; toAccept: Item[]; refusals?: string[] }>(
      `${WORKSPACES}/${key}/publish`,
    )
  const post = (key: string, path: string, body: unknown = {}) =>
    s.call(s.admin, 'POST', `${WORKSPACES}/${key}/${path}`, body)
  /** The languages as Main lists them, or a workspace. */
  const listed = async (workspace?: string) =>
    (
      (await (
        await s.ok(await s.call(s.admin, 'GET', `${V1}/language?take=100`, undefined, workspace))
      ).json()) as { items: Array<{ isoCode: string }> }
    ).items
      .map((l) => l.isoCode)
      .sort()
  const inFile = () => readFileSync(file, 'utf8')
  return { ...s, repo, file, page, guide, opened, remove, removing, planOf, post, listed, inFile }
}

type Languages = Awaited<ReturnType<typeof languages>>

const refused = async (response: Response, status = 409) => {
  const said = await response.text()
  expect(response.status, said).toBe(status)
  return said
}

/** The languages the guide has in Main. */
const guideIn = async (s: Languages) =>
  (
    await s.admin.json<{ variants: Array<{ culture: string }> }>(`${V1}/document/${s.page}`)
  ).variants
    .map((v) => v.culture)
    .sort()

for (const filed of [true, false])
  describe(`a language a workspace removes, ${filed ? 'with' : 'without'} a languages file in Main (${dialectUnderTest}, story 888)`, () => {
    test('one with values goes with them, once that is accepted', async () => {
      const s = await languages(filed)
      const key = await s.removing('da-DK')
      expect(await refused(await s.post(key, 'publish'))).toContain(DANISH)
      expect(await s.listed()).toEqual(['da-DK', 'en-US', 'fr-FR'])
      await s.ok(await s.post(key, 'publish', { accept: [DANISH] }))
      expect(await s.listed()).toEqual(['en-US', 'fr-FR'])
      expect(s.inFile()).not.toContain('da-DK')
      expect(await guideIn(s)).toEqual(['en-US'])
      expect(await s.listed(await s.opened('After'))).toEqual(['en-US', 'fr-FR'])
    })

    test('one with nothing in it goes too, with nothing asked', async () => {
      const s = await languages(filed)
      const key = await s.removing('fr-FR')
      expect((await s.planOf(key)).toAccept).toEqual([])
      await s.ok(await s.post(key, 'publish'))
      expect(await s.listed()).toEqual(['da-DK', 'en-US'])
      expect(s.inFile()).not.toContain('fr-FR')
      expect(await guideIn(s)).toEqual(['da-DK', 'en-US'])
    })
  })
