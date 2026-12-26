/** Story 888: a language a workspace removes is gone from Main once the workspace is published. */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  ChangeSourceRepository,
  ContentTypeRepository,
  LanguageRepository,
  UserGroupRepository,
  WorkspaceFileRepository,
  WorkspaceRepository,
} from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import { V1 } from './support/harness.ts'
import { make, releaseCall } from './support/releases.ts'
import { writeFiles } from './support/schema-files.ts'
import { API, closeSites, site, WORKSPACES } from './support/waiting-workspaces.ts'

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
  const guideKey = await guide('Guide')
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
  return {
    ...s,
    repo,
    file,
    guideKey,
    guide,
    opened,
    remove,
    removing,
    planOf,
    post,
    listed,
    inFile,
  }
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
    await s.admin.json<{ variants: Array<{ culture: string }> }>(`${V1}/document/${s.guideKey}`)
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

describe(`what publishing a workspace that removes a language takes (${dialectUnderTest}, story 888)`, () => {
  const word = async (s: Languages, name: string, iso: string) =>
    s.ok(
      await s.call(s.admin, 'POST', `${V1}/dictionary`, {
        name,
        parent: null,
        translations: [{ isoCode: iso, translation: name }],
      }),
      201,
    )

  for (const filed of [true, false])
    test(`one Main has gained since stays, ${filed ? 'with' : 'without'} a languages file`, async () => {
      const s = await languages(filed)
      const key = await s.removing('da-DK')
      if (filed)
        await s.ok(
          await s.call(s.admin, 'POST', `${V1}/language`, {
            isoCode: 'nl-NL',
            name: 'Dutch',
            isDefault: false,
            isMandatory: false,
            fallbackIsoCode: null,
          }),
          201,
        )
      else
        await s.repo.save({
          isoCode: 'nl-NL',
          cultureName: 'Dutch',
          isDefault: false,
          isMandatory: false,
          fallbackIsoCode: null,
        })
      await s.ok(await s.post(key, 'publish', { accept: [DANISH] }))
      expect(await s.listed()).toEqual(['en-US', 'fr-FR', 'nl-NL'])
      expect(s.inFile()).toContain('nl-NL')
    })

  test('one the file already lacks, changed by hand, is left as it is', async () => {
    const s = await languages(true)
    writeFileSync(s.file, LANGUAGES.replace(/export const daDK.*\n/, ''))
    const key = await s.removing('fr-FR')
    expect((await s.planOf(key)).files.items.map((i) => i.id)).toEqual(['language-removed:fr-FR'])
    await s.ok(await s.post(key, 'publish'))
    expect(await s.listed()).toEqual(['da-DK', 'en-US'])
    expect(await guideIn(s)).toEqual(['da-DK', 'en-US'])
  })

  test('one with no page and a dictionary word in it is asked, by its counts', async () => {
    const s = await languages(true)
    await word(s, 'Bonjour', 'fr-FR')
    const key = await s.removing('fr-FR')
    expect((await s.planOf(key)).toAccept).toMatchObject([
      {
        id: 'language-values-dropped:fr-FR',
        loses: 'French is used by 1 dictionary word',
      },
    ])
    await refused(await s.post(key, 'publish'))
    await s.ok(await s.post(key, 'publish', { accept: ['language-values-dropped'] }))
    expect(await s.listed()).toEqual(['da-DK', 'en-US'])
    const texts = await s.db.q.selectFrom('dictionary_text').select('value').execute()
    expect(texts.map((t) => t.value)).not.toContain('Bonjour')
  })

  test('one Main has put to use since is refused, saying so', async () => {
    const s = await languages(true)
    const key = await s.removing('fr-FR')
    await s.guide('Guide français', ['en-US', 'fr-FR'])
    expect(await refused(await s.post(key, 'publish'))).toContain('Its values go with it')
    expect(await s.listed()).toContain('fr-FR')
    expect((await s.viewOf(key, s.admin)).state).toBe('open')
  })

  test('one Main has made the default, or that another falls back to, is refused', async () => {
    const s = await languages(false)
    const save = (isoCode: string, cultureName: string, more: object) =>
      s.repo.save({
        isoCode,
        cultureName,
        isDefault: false,
        isMandatory: false,
        fallbackIsoCode: null,
        ...more,
      })
    const key = await s.removing('fr-FR')
    await s.ok(await s.call(s.admin, 'DELETE', `${V1}/language/da-DK`, undefined, key))
    await save('nl-NL', 'Dutch', { fallbackIsoCode: 'fr-FR' })
    await refused(await s.post(key, 'publish', { accept: [DANISH] }))
    await save('nl-NL', 'Dutch', {})
    await save('fr-FR', 'French', { isDefault: true })
    await refused(await s.post(key, 'publish', { accept: [DANISH] }))
    expect(await s.listed()).toEqual(['da-DK', 'en-US', 'fr-FR', 'nl-NL'])
    expect((await s.viewOf(key, s.admin)).state).toBe('open')
  })

  test('one a workspace sent for approval has changes in is refused', async () => {
    const s = await languages(true)
    const policy = await s.page('policy', 'Terms')
    const other = await s.opened('Waiting')
    await s.ok(await s.edit(policy, 'Terms new', other, s.admin))
    const made = await s.call(
      s.admin,
      'POST',
      `${V1}/document`,
      {
        documentType: { id: (await new ContentTypeRepository(s.db).byAlias('guide'))?.key },
        template: null,
        parent: null,
        values: [],
        variants: [{ culture: 'fr-FR', segment: null, name: 'Nouveau' }],
      },
      other,
    )
    await s.ok(made, 201)
    const key = await s.removing('fr-FR')
    await s.ok(await s.post(other, 'send'), 201)
    expect(
      await refused(await s.post(key, 'publish', { accept: ['language-values-dropped'] })),
    ).toContain('a workspace sent for approval or scheduled has changes in it')
    expect(await s.listed()).toContain('fr-FR')
  })

  test('only an administrator publishes one in use, and nobody limited to languages an empty one', async () => {
    const s = await languages(true)
    const groups = new UserGroupRepository(s.db)
    const editor = (await groups.byAlias('editor')) as NonNullable<
      Awaited<ReturnType<typeof groups.byAlias>>
    >
    const allowed = (more: object) =>
      groups.save({ ...editor, sections: [...editor.sections, 'translation'], ...more })
    await allowed({})
    const removing = async (iso: string) => {
      const made = await s.call(s.people.editor, 'POST', WORKSPACES, { name: `No ${iso}` })
      const { key } = (await (await s.ok(made, 201)).json()) as { key: string }
      await s.ok(await s.call(s.people.editor, 'DELETE', `${V1}/language/${iso}`, undefined, key))
      return key
    }
    const danish = await removing('da-DK')
    expect(
      await refused(await s.merge(s.people.editor, danish, { accept: [DANISH] }), 403),
    ).toContain('Only an administrator may delete a language with what it holds.')
    const french = await removing('fr-FR')
    await allowed({ hasAccessToAllLanguages: false, languages: ['en-US'] })
    expect(await refused(await s.merge(s.people.editor, french), 403)).toContain(
      'You do not work in French.',
    )
    expect(await s.listed()).toEqual(['da-DK', 'en-US', 'fr-FR'])
    // Their group names it, so it is in use.
    await allowed({ hasAccessToAllLanguages: false, languages: ['en-US', 'fr-FR'] })
    expect(await refused(await s.merge(s.people.editor, french), 403)).toContain(
      'Only an administrator',
    )
    await allowed({ hasAccessToAllLanguages: true, languages: [] })
    await s.ok(await s.merge(s.people.editor, french))
    expect(await s.listed()).toEqual(['da-DK', 'en-US'])
  })

  test('a rehearsal deletes nothing', async () => {
    const s = await languages(true)
    const key = await s.removing('da-DK')
    await s.ok(await s.post(key, 'publish', { accept: [DANISH], rehearse: true }))
    expect(await s.listed()).toContain('da-DK')
    expect(s.inFile()).toContain('da-DK')
    expect(await guideIn(s)).toEqual(['da-DK', 'en-US'])
  })

  test('what an import did not bring stays, and is not said to go', async () => {
    const s = await languages(true)
    const key = await s.opened('Import')
    const { id } = (await new WorkspaceRepository(s.db).byKey(key)) as { id: number }
    const brought = LANGUAGES.replace(/export const daDK.*\n/, '')
    await new WorkspaceFileRepository(s.db).write(id, 'schema/languages.ts', brought, 'none')
    await new ChangeSourceRepository(s.db).staged(
      id,
      'import:one',
      JSON.stringify({ staged: { files: { 'schema/languages.ts': brought } } }),
    )
    expect((await s.planOf(key)).files.items).toEqual([])
    await s.ok(await s.post(key, 'publish'))
    expect(await s.listed()).toEqual(['da-DK', 'en-US', 'fr-FR'])
    expect(await guideIn(s)).toEqual(['da-DK', 'en-US'])
  })

  /** Danish in Main and in no file, as an earlier release left it. */
  const leftBehind = async () => {
    const s = await languages(true)
    writeFileSync(s.file, LANGUAGES.replace(/export const daDK.*\n/, ''))
    expect(await s.listed()).toContain('da-DK')
    expect(await s.listed(await s.opened('Lacking'))).toEqual(['en-US', 'fr-FR'])
    return s
  }

  test('one an earlier release left in Main is deleted there', async () => {
    const s = await leftBehind()
    const at = `${API}/languages/da-DK`
    const { seen } = await s.admin.json<{ seen: string }>(`${at}/deletion`)
    await s.ok(await s.call(s.admin, 'DELETE', `${at}?seen=${seen}`))
    expect(await s.listed()).toEqual(['en-US', 'fr-FR'])
  })

  test('or it is added in a workspace, published, and removed in another', async () => {
    const s = await leftBehind()
    const again = await s.opened('Danish again')
    const danish = {
      isoCode: 'da-DK',
      name: 'Danish',
      isDefault: false,
      isMandatory: false,
      fallbackIsoCode: null,
    }
    await s.ok(await s.call(s.admin, 'POST', `${V1}/language`, danish, again), 201)
    await s.ok(await s.post(again, 'publish'))
    expect(await guideIn(s)).toEqual(['da-DK', 'en-US'])
    const key = await s.removing('da-DK')
    await s.ok(await s.post(key, 'publish', { accept: [DANISH] }))
    expect(await s.listed()).toEqual(['en-US', 'fr-FR'])
  })

  test('one missing from a copy kept before this release stays in Main and its file', async () => {
    const s = await languages(false)
    const key = await s.opened('Kept before')
    const { id } = (await new WorkspaceRepository(s.db).byKey(key)) as { id: number }
    const text = LANGUAGES.replace(/export const daDK.*\n/, '')
    await new WorkspaceFileRepository(s.db).rebase(id, 'schema/languages.ts', null, text)
    expect((await s.planOf(key)).files.items.filter((i) => /removed/.test(i.id))).toEqual([])
    await s.ok(await s.post(key, 'publish'))
    expect(await s.listed()).toEqual(['da-DK', 'en-US', 'fr-FR'])
    expect(s.inFile()).toContain('da-DK')
  })

  test('user groups and hostnames in the site’s files go without it, and undoing says what stays gone', async () => {
    const s = await languages(true)
    const group = join(s.root, 'schema/user-groups/nordic.ts')
    const domains = join(s.root, 'domains.ts')
    writeFiles(s.root, {
      'schema/user-groups/nordic.ts': `import { userGroup } from '@crombolo/crombolo/schema'
import { daDK, enUS } from '../languages.ts'

export const nordic = userGroup({ name: 'Nordic', sections: ['site'], languages: [daDK, enUS] })
`,
      'domains.ts': `import { siteDomains } from '@crombolo/crombolo/schema'
import { daDK, enUS } from './schema/languages.ts'

export const domains = siteDomains([
  { node: '/', host: 'example.dk', culture: daDK },
  { node: '/', host: 'example.com', culture: enUS },
])
`,
    })
    const key = await s.removing('da-DK')
    const done = (await (
      await s.ok(await s.post(key, 'publish', { accept: [DANISH] }))
    ).json()) as { changeId: string }
    expect(readFileSync(group, 'utf8')).not.toContain('daDK')
    expect(readFileSync(group, 'utf8')).toContain('enUS')
    expect(readFileSync(domains, 'utf8')).not.toContain('example.dk')
    expect(readFileSync(domains, 'utf8')).toContain('example.com')
    const undo = `${API}/changes/${done.changeId}/revert`
    const back = [{ name: 'Danish', what: 'language' }]
    expect(await s.admin.json<object>(undo)).toMatchObject({ notBack: back })
    expect(await (await s.ok(await s.call(s.admin, 'POST', undo, {}))).json()).toMatchObject({
      notBack: back,
    })
    expect(await s.listed()).toEqual(['da-DK', 'en-US', 'fr-FR'])
    expect(s.inFile()).toContain('da-DK')
    expect(readFileSync(group, 'utf8')).toContain('daDK')
    expect(await guideIn(s)).toEqual(['en-US'])
  })
})

describe(`a language removed where nobody is there to accept (${dialectUnderTest}, story 888)`, () => {
  const title = async (s: Languages, value: string) =>
    s.ok(
      await s.call(s.admin, 'PUT', `${V1}/document/${s.guideKey}`, {
        template: null,
        values: ['en-US', 'da-DK'].map((culture) => ({
          alias: 'title',
          culture,
          segment: null,
          value,
        })),
        variants: ['en-US', 'da-DK'].map((culture) => ({ culture, segment: null, name: 'Guide' })),
      }),
    )
  const removing = async (s: Languages) => {
    const policy = await s.page('policy', 'Terms')
    const key = await s.removing('da-DK')
    await s.ok(await s.edit(policy, 'Terms new', key, s.admin))
    return key
  }
  const decide = (s: Languages, key: string, body: object) =>
    s.remote(s.people.legal, 'POST', `approvals/workspaces/${key}/approve`, body)

  test('on its approval it goes, and what was accepted does not cover a value written since', async () => {
    const s = await languages(true)
    const key = await removing(s)
    await s.ok(await s.post(key, 'send', { accept: [DANISH] }), 201)
    await title(s, 'Written since')
    expect(await refused(await decide(s, key, {}))).toContain('1 still to accept')
    expect(await s.listed()).toContain('da-DK')
    const done = await s.approve(s.people.legal, key, { accept: [DANISH] })
    expect(done.state).toBe('published')
    expect(await s.listed()).toEqual(['en-US', 'fr-FR'])
    expect(await guideIn(s)).toEqual(['en-US'])
  })

  test('at a set time it goes, and does not where a value was written since', async () => {
    const s = await languages(true)
    const key = await s.removing('da-DK')
    const at = new Date(Date.now() + 3 * 3600_000)
    const schedule = () => s.post(key, 'publish', { at: at.toISOString(), accept: [DANISH] })
    const run = () => s.admin.server.runScheduledWorkspaces(new Date(at.getTime() + 1000))
    await s.ok(await schedule())
    await title(s, 'Written since')
    expect((await run()).published).toEqual([])
    expect((await s.viewOf(key, s.admin)).goLive?.state).toBe('not-published')
    expect(await s.listed()).toContain('da-DK')
    await s.ok(await schedule())
    expect((await run()).published).toEqual([key])
    expect(await s.listed()).toEqual(['en-US', 'fr-FR'])
  })

  test('in a release it goes with the others', async () => {
    const s = await languages(true)
    const key = await removing(s)
    await s.ok(await s.post(key, 'send', { hold: true, accept: [DANISH] }), 201)
    await s.ok(await decide(s, key, {}))
    const release = await make(s, s.admin, 'January launch', [key])
    await s.ok(await releaseCall(s, s.admin, 'POST', `${release.key}/publish`, {}))
    expect(await s.listed()).toEqual(['en-US', 'fr-FR'])
    expect(await guideIn(s)).toEqual(['en-US'])
  })
})
