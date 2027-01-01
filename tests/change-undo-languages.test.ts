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
  const made = async (change: string, who = s.admin) =>
    (await (await s.ok(await undo(change, {}, who))).json()) as {
      change: { key: string }
      emptied: unknown
    }
  /** The key of the change an undo makes, not published. */
  const held = async (change: string, who = s.admin) => (await made(change, who)).change.key
  /** Undone, and the change that makes published. */
  const undone = async (change: string, accept: string[] = []) => {
    const undoing = await made(change)
    return { ...undoing, revertId: await go(undoing.change.key, accept) }
  }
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
    held,
    undone,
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
      await s.undone(change)
      expect(await s.listed()).toEqual(['da-DK', 'en-US'])
      expect(s.inFile()).not.toContain('nl-NL')
      expect(await s.guideIn()).toEqual(['da-DK', 'en-US'])
    })

    test('one written in goes with what is in it when the undo is published, asked there', async () => {
      const s = await languages(filed)
      const change = await s.adding(true)
      expect((await s.preview(change)).goes).toEqual([])
      const made = await s.held(change)
      expect(await s.listed()).toContain('nl-NL')
      expect(await s.guideIn()).toContain('nl-NL')
      const asked = await refused(await s.merge(s.admin, made))
      expect(asked).toContain(DUTCH)
      expect(asked).toContain('1 page loses Dutch')
      expect(await s.listed()).toContain('nl-NL')
      await s.go(made, [DUTCH])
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
    const undoing = await s.held(change)
    const { toAccept } = await s.admin.json<{
      toAccept: Array<{ id: string; accept: string }>
    }>(`${WORKSPACES}/${undoing}/publish`)
    const before = toAccept.find(({ id }) => id === DUTCH)?.accept as string
    expect(before).toStartWith(`${DUTCH}@`)
    await s.guide(['en-US', 'nl-NL'])
    expect(await refused(await s.merge(s.admin, undoing, { accept: [before] }))).toContain(
      '2 pages lose Dutch',
    )
    expect(await s.listed()).toContain('nl-NL')
    await s.go(undoing, ['language-values-dropped'])
    expect(await s.listed()).toEqual(['da-DK', 'en-US'])
  })

  test('one that was there before, only not in the file, stays in both, so nothing is left to revert', async () => {
    const s = await languages()
    writeFileSync(s.file, LANGUAGES.replace(/export const daDK.*\n/, ''))
    const again = await s.opened('Danish again')
    await s.add('da-DK', 'Danish', again)
    const change = await s.go(again)
    expect(s.inFile()).toContain('da-DK')
    expect(await refused(await s.undo(change))).toContain('Nothing it changed is left to revert.')
    expect(await s.listed()).toEqual(['da-DK', 'en-US'])
    expect(await s.guideIn()).toEqual(['da-DK', 'en-US'])
    expect(s.inFile()).toContain('da-DK')
  })

  test('one a person added in Settings goes the same way', async () => {
    const s = await languages()
    await s.add()
    const { items } = await s.admin.json<{ items: Array<{ id: string }> }>(`${API}/changes`)
    await s.undone(items[0]?.id as string, ['language-values-dropped'])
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
    const undoing = await s.held(change)
    expect(await refused(await s.merge(s.admin, undoing))).toContain('1 dictionary word')
    await s.go(undoing, [DUTCH])
    expect(await s.listed()).toEqual(['da-DK', 'en-US'])
    const texts = await s.db.q.selectFrom('dictionary_text').select('value').execute()
    expect(texts.map((t) => t.value)).not.toContain('Hallo')
    expect(readFileSync(group, 'utf8')).not.toContain(names as string)
    expect(readFileSync(group, 'utf8')).toContain('daDK')
    expect(readFileSync(domains, 'utf8')).not.toContain('example.nl')
    expect(readFileSync(domains, 'utf8')).toContain('example.dk')
  })

  test('one a workspace sent for approval has changes in is not published, and nothing is undone', async () => {
    const s = await languages()
    const change = await s.adding()
    const policy = await s.page('policy', 'Terms')
    const waiting = await s.opened('Waiting')
    await s.ok(await s.edit(policy, 'Terms new', waiting, s.admin))
    await s.guide(['nl-NL'], waiting)
    await s.ok(await s.call(s.admin, 'POST', `${WORKSPACES}/${waiting}/send`, {}), 201)
    const words = 'a workspace sent for approval or scheduled has changes in it'
    const undoing = await s.held(change)
    expect(await refused(await s.merge(s.admin, undoing, { accept: [DUTCH] }))).toContain(words)
    expect(await s.listed()).toContain('nl-NL')
    expect(s.inFile()).toContain('nl-NL')
  })

  test('only an administrator publishes the undo of one with something in it', async () => {
    const s = await languages()
    const groups = new UserGroupRepository(s.db)
    const editor = (await groups.byAlias('editor')) as NonNullable<
      Awaited<ReturnType<typeof groups.byAlias>>
    >
    await groups.save({ ...editor, sections: [...editor.sections, 'translation'] })
    const change = await s.adding()
    const who = s.people.editor
    await s.guide(['en-US', 'nl-NL'])
    const { mayUndo } = await who.json<{ mayUndo: boolean }>(`${API}/changes/${change}?undo=true`)
    expect(mayUndo).toBe(true)
    const undoing = await s.held(change, who)
    expect(await refused(await s.merge(who, undoing, { accept: [DUTCH] }), 403)).toContain(
      'Only an administrator may delete a language with what it holds.',
    )
    expect(await s.listed()).toContain('nl-NL')
    await s.go(undoing, [DUTCH])
    expect(await s.listed()).toEqual(['da-DK', 'en-US'])
  })

  test('undoing the undo brings it back empty, said in words an older command line prints', async () => {
    const s = await languages()
    const change = await s.adding(true)
    const { revertId } = await s.undone(change, [DUTCH])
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
    const back = await s.undone(revertId)
    expect(back.emptied).toEqual([{ name: 'Dutch' }])
    expect(await s.listed()).toEqual(['da-DK', 'en-US', 'nl-NL'])
    // And that undone takes it out again.
    await s.undone(back.revertId, [DUTCH])
    expect(await s.listed()).toEqual(['da-DK', 'en-US'])
  })
})
