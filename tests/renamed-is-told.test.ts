/** What a workspace renames in files that state no keys is told as renamed (story 1242). */
import { afterEach, describe, expect, test } from 'bun:test'
import { ContentTypeRepository, DataTypeRepository } from '@crombolo/data'
import { cameFrom } from '../packages/server/src/definition-identity.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE } from './support/harness.ts'
import { writeFiles } from './support/schema-files.ts'
import { closeTypeSites, KINDS, madeKey, PAGE, typeSite } from './support/type-site.ts'

afterEach(closeTypeSites)

const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`
const FROM = "from '@crombolo/crombolo/schema'"
const FIELDS = `  properties: {
    note: { type: textstring, name: 'Note' },
    more: { type: textstring, name: 'More' },
  },`
const defined = (make: string, alias: string) => `import { ${make}, textstring } ${FROM}

export const ${alias} = ${make}({
  name: 'Kept',
${FIELDS}
})
`
const FILES = {
  'components/content-types/article.type.ts': defined('pageType', 'article'),
  'components/content-types/quote.type.ts': defined('blockType', 'quote'),
  'components/content-types/enquiry.type.ts': defined('formType', 'enquiry'),
  'components/media-types/photo.type.ts': defined('mediaType', 'photo'),
  'components/data-types/words.type.ts': `import { dataType } ${FROM}

export const words = dataType({
  name: 'Words',
  editor: 'Umbraco.TextBox',
  editorUi: 'Umb.PropertyEditorUi.TextBox',
})
`,
}
const MEDIA = KINDS.find(({ what }) => what === 'media') ?? PAGE
const TYPES = [
  ['page', PAGE, 'article'],
  ['block', PAGE, 'quote'],
  ['form', PAGE, 'enquiry'],
  ['media', MEDIA, 'photo'],
] as const

interface Property {
  id: string
  alias: string
  name: string
}
type Model = Record<string, unknown> & { properties: Property[] }

async function site() {
  const s = await typeSite((root) => {
    writeFiles(root, FILES)
    return {}
  })
  const said = async <T>(response: Response, status = 200) => {
    const text = await response.text()
    expect(response.status, text).toBe(status)
    return (text ? JSON.parse(text) : undefined) as T
  }
  const { key: w } = await said<{ key: string }>(
    await s.send('POST', WORKSPACES, { name: 'One' }),
    201,
  )
  /** What the publish would do to the files, by the ids it is accepted by. */
  const told = async () => {
    const { files } = await said<{ files: { items: Array<{ id: string }> } }>(
      await s.send('GET', `${WORKSPACES}/${w}/publish`),
    )
    return files.items.map(({ id }) => id).sort()
  }
  const publish = async () => said(await s.send('POST', `${WORKSPACES}/${w}/publish`, {}))
  const change = async (path: string, to: (model: Model) => object) => {
    const model = await said<Model>(await s.send('GET', path, undefined, w))
    await said(await s.send('PUT', path, { ...model, ...to(model) }, w))
  }
  return { ...s, w, said, told, publish, change }
}

describe('which file a definition came from', () => {
  const at = (files: Record<string, string>) =>
    new Map(Object.entries(files).map(([path, id]) => [id, { path, alias: path }]))
  const cases: ReadonlyArray<
    [string, Record<string, string>, Record<string, string>, string | null, boolean]
  > = [
    ['its own', { a: 'type:1' }, { a: 'type:1' }, 'a', false],
    ['another name', { b: 'type:1' }, { a: 'type:1' }, 'b', false],
    ['a data type under another name', { b: 'data:1' }, { a: 'data:1' }, 'b', false],
    ['a new one', {}, { a: 'type:1' }, 'a', false],
    ['one given another key', { a: 'type:1' }, { a: 'type:2' }, 'a', false],
    ['a new one under a name left', { a: 'type:1' }, { a: 'type:2', b: 'type:1' }, null, false],
    ['the name of another that is gone', { a: 'type:1', b: 'type:2' }, { a: 'type:2' }, 'b', true],
    ['names changed over', { a: 'type:1', b: 'type:2' }, { a: 'type:2', b: 'type:1' }, 'b', false],
  ]
  test.each(cases)('%s', (_, before, after, from, replaced) => {
    expect(cameFrom(at(before), at(after))('a')).toEqual({ from, replaced })
  })
})

describe(`renamed where the files state no key (${dialectUnderTest})`, () => {
  for (const [what, kind, alias] of TYPES) {
    test(`a ${what} type's field, and one removed beside a new one`, async () => {
      const s = await site()
      const types = new ContentTypeRepository(s.db, { kind: kind.store })
      const was = await types.byAlias(alias)
      const [note, more] = was?.properties ?? []
      await s.change(`${kind.path}/${was?.key}`, ({ properties }) => ({
        properties: properties.map((p) =>
          p.alias === 'note'
            ? { ...p, alias: 'message' }
            : { ...p, id: crypto.randomUUID(), alias: 'fresh' },
        ),
      }))
      expect(await s.told()).toEqual([
        `property-added:${alias}.fresh`,
        `property-renamed:${alias}.note`,
        `property-retired:${alias}.more`,
      ])
      await s.publish()
      const now = (await types.byAlias(alias))?.properties ?? []
      expect(now.find((p) => p.alias === 'message')?.key).toBe(note?.key as string)
      expect(now.map((p) => p.key)).not.toContain(more?.key as string)
    })

    test(`a ${what} type, alone and with another taking its name`, async () => {
      const s = await site()
      const types = new ContentTypeRepository(s.db, { kind: kind.store })
      const was = await types.byAlias(alias)
      await s.change(`${kind.path}/${was?.key}`, () => ({ alias: 'later' }))
      expect(await s.told()).toEqual([`type-renamed:${alias}`])
      const another = madeKey(await s.make(kind, alias, {}, s.w))
      expect(await s.told()).toEqual([`type-added:${alias}`, `type-renamed:${alias}`])
      await s.publish()
      expect((await types.byKey(was?.key as string))?.alias).toBe('later')
      expect((await types.byAlias(alias))?.key).toBe(another)
    })
  }

  test('a type renamed to the name of one deleted there', async () => {
    const s = await site()
    const types = new ContentTypeRepository(s.db)
    const [article, quote] = [await types.byAlias('article'), await types.byAlias('quote')]
    const gone = await s.send('DELETE', `${PAGE.path}/${article?.key}`, undefined, s.w)
    expect(gone.status, await gone.clone().text()).toBe(200)
    await s.change(`${PAGE.path}/${quote?.key}`, () => ({ alias: 'article' }))
    expect(await s.told()).toEqual(['type-renamed:quote', 'type-retired:article'])
    await s.publish()
    expect((await types.byAlias('article'))?.key).toBe(quote?.key as string)
    expect(await types.byKey(article?.key as string)).toBeUndefined()
  })

  test('a data type, alone and with another of its name made', async () => {
    const s = await site()
    const types = new DataTypeRepository(s.db)
    const was = await types.byAlias('words')
    await s.change(`data-type/${was?.key}`, () => ({ name: 'Later' }))
    const alone = await s.told()
    expect(alone.filter((id) => !id.startsWith('data-type-changed'))).toEqual([])
    const made = await s.send(
      'POST',
      'data-type',
      {
        name: 'Words',
        parent: null,
        editorAlias: 'Umbraco.TextBox',
        editorUiAlias: 'Umb.PropertyEditorUi.TextBox',
        values: [],
      },
      s.w,
    )
    expect(made.status, await made.clone().text()).toBe(201)
    expect(await s.told()).toEqual([...alone, 'data-type-added:words2'].sort())
    await s.publish()
    expect((await types.byKey(was?.key as string))?.name).toBe('Later')
  })
})
