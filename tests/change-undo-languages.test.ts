/** Story 900: undoing a change that added a language takes the language out of Main again. */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ContentTypeRepository, LanguageRepository, UserGroupRepository } from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import { V1 } from './support/harness.ts'
import { writeFiles } from './support/schema-files.ts'
import { API, closeSites, site, WORKSPACES } from './support/waiting-workspaces.ts'

setDefaultTimeout(60_000)
afterEach(closeSites)

const DUTCH = 'language-values-dropped:nl-NL'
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
`

interface Preview {
  items: Array<{ kind: string; name: string; becomes: string }>
  goes: Array<{ id: string; name: string; says: string; accept: string }>
  says: string[]
  notBack: Array<{ name: string; what: string }>
  emptied: Array<{ name: string }>
}

/** English and Danish, in a languages file or without one, and a guide in both. */
async function languages(filed = true) {
  const s = await site({
    files: {
      'components/content-types/guide.type.ts': GUIDE,
      ...(filed ? { 'schema/languages.ts': LANGUAGES } : {}),
    },
  })
  const file = join(s.root, 'schema/languages.ts')
  const repo = new LanguageRepository(s.db)
  if (!filed)
    await repo.save({
      isoCode: 'da-DK',
      cultureName: 'Danish',
      isDefault: false,
      isMandatory: false,
      fallbackIsoCode: null,
    })
  expect(existsSync(file)).toBe(filed)
  const model = (cultures: string[], name = 'Guide') => ({
    template: null,
    values: cultures.map((culture) => ({ alias: 'title', culture, segment: null, value: name })),
    variants: cultures.map((culture) => ({ culture, segment: null, name })),
  })
  const guide = async (cultures: string[], workspace?: string) => {
    const made = await s.call(
      s.admin,
      'POST',
      `${V1}/document`,
      {
        documentType: { id: (await new ContentTypeRepository(s.db).byAlias('guide'))?.key },
        parent: null,
        ...model(cultures),
      },
      workspace,
    )
    await s.ok(made, 201)
    return made.headers.get('umb-generated-resource') as string
  }
  const guideKey = await guide(['en-US', 'da-DK'])
  const opened = async (name: string) =>
    (
      (await (await s.ok(await s.call(s.admin, 'POST', WORKSPACES, { name }), 201)).json()) as {
        key: string
      }
    ).key
  const add = async (isoCode = 'nl-NL', name = 'Dutch', workspace?: string) =>
    s.ok(
      await s.call(
        s.admin,
        'POST',
        `${V1}/language`,
        { isoCode, name, isDefault: false, isMandatory: false, fallbackIsoCode: null },
        workspace,
      ),
      201,
    )
  const go = async (workspace: string, accept: string[] = []) =>
    (
      (await (await s.ok(await s.merge(s.admin, workspace, { accept }))).json()) as {
        changeId: string
      }
    ).changeId
  /** A workspace that adds Dutch, published; the guide written in it since, where asked. */
  const adding = async (written = false) => {
    const workspace = await opened('Dutch')
    await add('nl-NL', 'Dutch', workspace)
    const change = await go(workspace)
    expect(await listed()).toEqual(['da-DK', 'en-US', 'nl-NL'])
    if (written) {
      const page = `${V1}/document/${guideKey}`
      await s.ok(await s.call(s.admin, 'PUT', page, model(['en-US', 'da-DK', 'nl-NL'])))
      expect(await guideIn()).toContain('nl-NL')
    }
    return change
  }
  const listed = async () => (await repo.all()).map((l) => l.isoCode).sort()
  const undo = (change: string, body: object = {}, who = s.admin) =>
    s.call(who, 'POST', `${API}/changes/${change}/revert`, body)
  const preview = (change: string, who = s.admin) =>
    who.json<Preview>(`${API}/changes/${change}/revert`)
  const guideIn = async () =>
    (
      await s.admin.json<{ variants: Array<{ culture: string }> }>(`${V1}/document/${guideKey}`)
    ).variants
      .map((v) => v.culture)
      .sort()
  return {
    ...s,
    repo,
    file,
    inFile: () => readFileSync(file, 'utf8'),
    guide,
    opened,
    add,
    go,
    adding,
    listed,
    undo,
    preview,
    guideIn,
  }
}

const refused = async (response: Response, status = 409) => {
  const said = await response.text()
  expect(response.status, said).toBe(status)
  return said
}

for (const filed of [true, false])
  describe(`undoing a publish that added a language, ${filed ? 'with' : 'without'} a languages file in Main (${dialectUnderTest}, story 900)`, () => {
    test('one with nothing in it goes, with nothing asked', async () => {
      const s = await languages(filed)
      const change = await s.adding()
      const said = await s.preview(change)
      expect(said.goes).toEqual([])
      expect(said.items).toContainEqual({
        kind: 'language',
        key: 'nl-NL',
        name: 'Dutch',
        becomes: 'removed',
      } as Preview['items'][number])
      await s.ok(await s.undo(change))
      expect(await s.listed()).toEqual(['da-DK', 'en-US'])
      expect(s.inFile()).not.toContain('nl-NL')
      expect(await s.guideIn()).toEqual(['da-DK', 'en-US'])
    })

    test('one written in goes with what is in it, once that is accepted', async () => {
      const s = await languages(filed)
      const change = await s.adding(true)
      const { goes } = await s.preview(change)
      expect(goes).toMatchObject([
        {
          id: DUTCH,
          name: 'Dutch',
          says: expect.stringMatching(/^Dutch is used by 1 page\..* Its values go with it\.$/),
        },
      ])
      expect(await refused(await s.undo(change))).toContain('Dutch is used by 1 page')
      expect(await s.listed()).toContain('nl-NL')
      expect(await s.guideIn()).toContain('nl-NL')
      await s.ok(await s.undo(change, { accept: [goes[0]?.accept] }))
      expect(await s.listed()).toEqual(['da-DK', 'en-US'])
      expect(s.inFile()).not.toContain('nl-NL')
      expect(await s.guideIn()).toEqual(['da-DK', 'en-US'])
    })

    test('undone in a workspace, it goes when that is published, asked there', async () => {
      const s = await languages(filed)
      const change = await s.adding(true)
      const { undoWorkspace } = (await (
        await s.ok(await s.undo(change, { inWorkspace: true }))
      ).json()) as { undoWorkspace: { key: string } }
      expect(await s.listed()).toContain('nl-NL')
      expect(await refused(await s.merge(s.admin, undoWorkspace.key))).toContain(DUTCH)
      await s.go(undoWorkspace.key, [DUTCH])
      expect(await s.listed()).toEqual(['da-DK', 'en-US'])
      expect(s.inFile()).not.toContain('nl-NL')
      expect(await s.guideIn()).toEqual(['da-DK', 'en-US'])
    })
  })

describe(`what undoing it takes, and what it leaves (${dialectUnderTest}, story 900)`, () => {
  test('what is written in it since is said, and one accepted before that is asked again', async () => {
    const s = await languages()
    const change = await s.adding()
    await s.guide(['en-US', 'nl-NL'])
    const before = await s.preview(change)
    await s.guide(['en-US', 'nl-NL'])
    expect(await refused(await s.undo(change, { accept: [before.goes[0]?.accept] }))).toContain(
      'Dutch is used by 2 pages',
    )
    expect(await s.listed()).toContain('nl-NL')
    await s.ok(await s.undo(change, { accept: ['language-values-dropped'] }))
    expect(await s.listed()).toEqual(['da-DK', 'en-US'])
  })

  for (const inWorkspace of [false, true])
    test(`one that was there before, only not in the file, stays in both, ${inWorkspace ? 'in a workspace' : 'in Main'}`, async () => {
      const s = await languages()
      writeFileSync(s.file, LANGUAGES.replace(/export const daDK.*\n/, ''))
      const again = await s.opened('Danish again')
      await s.add('da-DK', 'Danish', again)
      const change = await s.go(again)
      expect(s.inFile()).toContain('da-DK')
      const done = (await (await s.ok(await s.undo(change, { inWorkspace }))).json()) as {
        undoWorkspace?: { key: string }
      }
      if (done.undoWorkspace) await s.go(done.undoWorkspace.key)
      expect(await s.listed()).toEqual(['da-DK', 'en-US'])
      expect(await s.guideIn()).toEqual(['da-DK', 'en-US'])
      expect(s.inFile()).toContain('da-DK')
    })

  test('one a person added in Settings goes the same way', async () => {
    const s = await languages()
    await s.add()
    const { items } = await s.admin.json<{ items: Array<{ id: string }> }>(`${API}/changes`)
    await s.ok(await s.undo(items[0]?.id as string, { accept: ['language-values-dropped'] }))
    expect(await s.listed()).toEqual(['da-DK', 'en-US'])
    expect(s.inFile()).not.toContain('nl-NL')
  })

  test('a dictionary word, a user group and a hostname lose it too', async () => {
    const s = await languages()
    const change = await s.adding()
    await s.ok(
      await s.call(s.admin, 'POST', `${V1}/dictionary`, {
        name: 'Hello',
        parent: null,
        translations: [{ isoCode: 'nl-NL', translation: 'Hallo' }],
      }),
      201,
    )
    const group = join(s.root, 'schema/user-groups/nordic.ts')
    const domains = join(s.root, 'domains.ts')
    const names = s.inFile().match(/export const (\w+) = language\(\{\s*iso: 'nl-NL'/)?.[1]
    writeFiles(s.root, {
      'schema/user-groups/nordic.ts': `import { userGroup } from '@crombolo/crombolo/schema'
import { daDK, ${names} } from '../languages.ts'

export const nordic = userGroup({ name: 'Nordic', sections: ['site'], languages: [daDK, ${names}] })
`,
      'domains.ts': `import { siteDomains } from '@crombolo/crombolo/schema'
import { daDK, ${names} } from './schema/languages.ts'

export const domains = siteDomains([
  { node: '/', host: 'example.nl', culture: ${names} },
  { node: '/', host: 'example.dk', culture: daDK },
])
`,
    })
    expect((await s.preview(change)).goes[0]?.says).toContain('1 dictionary word')
    await s.ok(await s.undo(change, { accept: [DUTCH] }))
    expect(await s.listed()).toEqual(['da-DK', 'en-US'])
    const texts = await s.db.q.selectFrom('dictionary_text').select('value').execute()
    expect(texts.map((t) => t.value)).not.toContain('Hallo')
    expect(readFileSync(group, 'utf8')).not.toContain(names as string)
    expect(readFileSync(group, 'utf8')).toContain('daDK')
    expect(readFileSync(domains, 'utf8')).not.toContain('example.nl')
    expect(readFileSync(domains, 'utf8')).toContain('example.dk')
  })

  test('one a workspace sent for approval has changes in is refused, and nothing is undone', async () => {
    const s = await languages()
    const change = await s.adding()
    const policy = await s.page('policy', 'Terms')
    const waiting = await s.opened('Waiting')
    await s.ok(await s.edit(policy, 'Terms new', waiting, s.admin))
    await s.guide(['nl-NL'], waiting)
    await s.ok(await s.call(s.admin, 'POST', `${WORKSPACES}/${waiting}/send`, {}), 201)
    const words = 'a workspace sent for approval or scheduled has changes in it'
    expect((await s.preview(change)).says.join()).toContain(words)
    expect(await refused(await s.undo(change, { accept: [DUTCH] }))).toContain(words)
    expect(await s.listed()).toContain('nl-NL')
    expect(s.inFile()).toContain('nl-NL')
  })

  test('only an administrator takes one with something in it', async () => {
    const s = await languages()
    const groups = new UserGroupRepository(s.db)
    const editor = (await groups.byAlias('editor')) as NonNullable<
      Awaited<ReturnType<typeof groups.byAlias>>
    >
    await groups.save({ ...editor, sections: [...editor.sections, 'translation'] })
    const change = await s.adding()
    const who = s.people.editor
    const mayUndo = async () =>
      (await who.json<{ mayUndo: boolean }>(`${API}/changes/${change}?undo=true`)).mayUndo
    expect(await mayUndo()).toBe(true)
    await s.guide(['en-US', 'nl-NL'])
    expect(await mayUndo()).toBe(false)
    expect(await refused(await s.undo(change, { accept: [DUTCH] }, who), 403)).toContain(
      'Only an administrator may delete a language with what it holds.',
    )
    await s.ok(await s.undo(change, { accept: [DUTCH] }))
    expect(await s.listed()).toEqual(['da-DK', 'en-US'])
  })

  test('undoing the undo brings it back empty, said in words an older command line prints', async () => {
    const s = await languages()
    const change = await s.adding(true)
    const { revertId } = (await (await s.ok(await s.undo(change, { accept: [DUTCH] }))).json()) as {
      revertId: string
    }
    const said = await s.preview(revertId)
    expect(said.emptied).toEqual([{ name: 'Dutch' }])
    // An older one prints a word it does not know of `becomes` as it is, and of `notBack` as undefined.
    expect(said.items).toContainEqual({
      kind: 'language',
      key: 'nl-NL',
      name: 'Dutch',
      becomes: 'empty',
    } as Preview['items'][number])
    expect(said.notBack.map((n) => n.what)).not.toContain('language')
    const back = (await (await s.ok(await s.undo(revertId))).json()) as {
      revertId: string
      emptied: unknown
    }
    expect(back.emptied).toEqual([{ name: 'Dutch' }])
    expect(await s.listed()).toEqual(['da-DK', 'en-US', 'nl-NL'])
    // And that undone takes it out again.
    await s.ok(await s.undo(back.revertId, { accept: [DUTCH] }))
    expect(await s.listed()).toEqual(['da-DK', 'en-US'])
  })
})
