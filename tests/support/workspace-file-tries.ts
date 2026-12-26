/**
 * Story 892: what a workspace offers on templates, partial views, scripts, stylesheets, forms,
 * types' own files, languages, the dictionary and settings, each tried on one of each origin.
 */
import { expect } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { typeTemplateKey } from '@crombolo/core'
import { BACKOFFICE } from './harness.ts'
import { makeType, PAGE } from './workspace-definition-tries.ts'
import { type OperationsSite, type Origin, type Try, WORKSPACES } from './workspace-operations.ts'

const API = `${BACKOFFICE}/crombolo/api`

interface Area {
  path: 'partial-view' | 'script' | 'stylesheet'
  Area: 'PartialView' | 'Script' | 'Stylesheet'
  extension: string
  text(says: string): string
  /** A folder of Main's, as its tree has it. */
  folder: string
}
const AREAS: Record<string, Area> = {
  'partial views': {
    path: 'partial-view',
    Area: 'PartialView',
    extension: '.tsx',
    text: (says) => `export default () => <p>${says}</p>\n`,
    folder: '/shared/parts',
  },
  scripts: {
    path: 'script',
    Area: 'Script',
    extension: '.js',
    text: (says) => `console.log('${says}')\n`,
    folder: '/parts',
  },
  stylesheets: {
    path: 'stylesheet',
    Area: 'Stylesheet',
    extension: '.css',
    text: (says) => `/* ${says} */\n`,
    folder: '/parts',
  },
}

type Entry = { path: string; name: string; isFolder: boolean; hasChildren: boolean }

/** Every file of an area, by its path, with its text, as a place's tree has them. */
const filesOf = (s: OperationsSite, area: Area) => async (workspace?: string) => {
  const out: Record<string, string> = {}
  const walk = async (parent: string | null) => {
    const at = parent ? `children?parentPath=${encodeURIComponent(parent)}&` : 'root?'
    const { items } = await s.read<{ items: Entry[] }>(
      `/tree/${area.path}/${at}skip=0&take=500`,
      workspace,
    )
    for (const { path, isFolder } of items)
      if (isFolder) await walk(path)
      else
        out[path] = (
          await s.read<{ content: string }>(`/${area.path}/${encodeURIComponent(path)}`, workspace)
        ).content
  }
  await walk(null)
  return out
}

async function two(s: OperationsSite, look: (workspace?: string) => Promise<unknown>) {
  const here = await s.opened()
  const other = await s.opened()
  return {
    here,
    other,
    quiet: <R>(act: () => Promise<R>) => s.quiet(look, other, act),
    changes: async () =>
      (
        await s.read<{ changes: Array<{ path: string }> }>(`${WORKSPACES}/${here}/files`)
      ).changes.map((c) => c.path),
    /** Publishes, and Main is then as the workspace was. */
    async live() {
      const was = await look(here)
      await s.publish(here)
      expect(await look()).toEqual(was)
    },
  }
}

/** `two`, with one of an origin: Main's is there before they open, as each takes a copy then. */
async function from<T>(
  s: OperationsSite,
  origin: Origin,
  look: (workspace?: string) => Promise<unknown>,
  make: (workspace?: string) => Promise<T>,
  change: (one: T, workspace: string) => Promise<unknown>,
) {
  const mains = origin === 'made' ? undefined : await make()
  const t = await two(s, look)
  const one = mains ?? (await make(t.here))
  if (origin === 'changed') await change(one, t.here)
  return { t, one }
}

function files(area: Area): Try[] {
  const { path: base, Area: A, extension, text, folder: FOLDER } = area
  const at = (path: string) => `/${base}/${encodeURIComponent(path)}`
  const make = async (s: OperationsSite, name: string, workspace?: string) =>
    s.keyOf(
      await s.ok(
        'POST',
        `/${base}`,
        { name: `${name}${extension}`, parent: { path: FOLDER }, content: text(name) },
        workspace,
      ),
    )
  const look = (s: OperationsSite) => filesOf(s, area)
  const file = async (s: OperationsSite, origin: Origin) => {
    if (await folderIn(s)) await make(s, 'first')
    const { t, one } = await from(
      s,
      origin,
      look(s),
      (workspace) => make(s, s.fresh('file').replace(' ', ''), workspace),
      (path, workspace) => s.ok('PUT', at(path), { content: text('changed') }, workspace),
    )
    return { t, path: one }
  }
  /** Makes Main's folder where it isn't yet, as a workspace makes none; whether it did. */
  const folderIn = async (s: OperationsSite) => {
    if ((await s.status(`/${base}/folder/${encodeURIComponent(FOLDER)}`)) === 200) return false
    // The partial views’ tree starts in a folder of Main’s, which it makes.
    await s.ok('POST', `/${base}/folder`, { name: 'parts', parent: null })
    return true
  }
  return [
    {
      operations: [
        `Get${A}ByPath`,
        `Get${A}FolderByPath`,
        `GetItem${A}`,
        `GetTree${A}Root`,
        `GetTree${A}Children`,
        `GetTree${A}Ancestors`,
        `GetTree${A}Siblings`,
      ],
      says: 'is read, looked up and placed in the tree',
      async run(s, origin) {
        const { t, path } = await file(s, origin)
        const seen = await look(s)(t.here)
        const name = path.split('/').pop() as string
        expect(seen[path]).toBe(
          text(origin === 'changed' ? 'changed' : name.slice(0, -extension.length)),
        )
        expect((await look(s)(t.other))[path]).toBe(
          origin === 'made' ? undefined : text(name.slice(0, -extension.length)),
        )
        const query = encodeURIComponent(path)
        const items = await s.read<Array<{ path: string }>>(`/item/${base}?path=${query}`, t.here)
        expect(items.map((i) => i.path)).toEqual([path])
        expect(
          await s.read<unknown>(`/${base}/folder/${encodeURIComponent(FOLDER)}`, t.here),
        ).toEqual({
          name: 'parts',
          path: FOLDER,
          parent: null,
        })
        const above = await s.read<Entry[]>(
          `/tree/${base}/ancestors?descendantPath=${query}`,
          t.here,
        )
        expect(above.map((i) => i.path)).toEqual([FOLDER, path])
        const { items: beside } = await s.read<{ items: Entry[] }>(
          `/tree/${base}/siblings?path=${query}&before=500&after=500`,
          t.here,
        )
        expect(beside.map((i) => i.path).sort()).toEqual(
          Object.keys(seen)
            .filter((p) => p.startsWith(`${FOLDER}/`))
            .sort(),
        )
      },
    },
    {
      operations: [`Post${A}`, `Put${A}ByPath`],
      says: 'is changed, beside one made there',
      async run(s, origin) {
        const { t, path } = await file(s, origin)
        const beside = await t.quiet(async () => {
          await s.ok('PUT', at(path), { content: text('again') }, t.here)
          return make(s, s.fresh('beside').replace(' ', ''), t.here)
        })
        const seen = await look(s)(t.here)
        expect(seen[path]).toBe(text('again'))
        expect(seen[beside]).toBeDefined()
        await t.live()
      },
    },
    {
      operations: [`Put${A}ByPathRename`],
      says: 'is renamed',
      async run(s, origin) {
        const { t, path } = await file(s, origin)
        const was = (await look(s)(t.here))[path]
        const name = `${s.fresh('named').replace(' ', '')}${extension}`
        await t.quiet(() => s.ok('PUT', `${at(path)}/rename`, { name }, t.here))
        const seen = await look(s)(t.here)
        expect(seen[path]).toBeUndefined()
        expect(seen[`${FOLDER}/${name}`]).toBe(was as string)
        await t.live()
      },
    },
    {
      operations: [`Put${A}ByPathRename`],
      says: 'is kept when it is given the name it has',
      async run(s, origin) {
        const { t, path } = await file(s, origin)
        const was = await look(s)(t.here)
        const name = path.split('/').pop()
        await t.quiet(() => s.send('PUT', `${at(path)}/rename`, { name }, t.here))
        expect(await look(s)(t.here)).toEqual(was)
        await t.live()
      },
    },
    {
      operations: [`Delete${A}ByPath`],
      says: 'is deleted, and made again under its name',
      async run(s, origin) {
        const { t, path } = await file(s, origin)
        await t.quiet(() => s.ok('DELETE', at(path), undefined, t.here))
        expect((await look(s)(t.here))[path]).toBeUndefined()
        expect(await s.status(at(path), t.here)).toBe(404)
        if (origin === 'made') expect(await t.changes()).toEqual([])
        await t.live()
        const { t: next, path: again } = await file(s, origin === 'made' ? 'made' : 'untouched')
        await s.ok('DELETE', at(again), undefined, next.here)
        const name = again.split('/').pop() as string
        await next.quiet(() =>
          s.ok(
            'POST',
            `/${base}`,
            { name, parent: { path: FOLDER }, content: text('new') },
            next.here,
          ),
        )
        expect((await look(s)(next.here))[again]).toBe(text('new'))
        await next.live()
      },
    },
  ]
}

/** A page type of an origin, with its template. */
async function templated(
  s: OperationsSite,
  origin: Origin,
  look: (workspace?: string) => Promise<unknown> = templatesAt(s),
) {
  const { t, one } = await from(
    s,
    origin,
    look,
    (workspace) => makeTemplated(s, workspace),
    ({ key, name, alias }, workspace) =>
      s.ok('PUT', `/template/${key}`, { name, alias, content: view('changed') }, workspace),
  )
  return { t, ...one }
}
async function makeTemplated(s: OperationsSite, workspace?: string) {
  const type = await makeType(s, PAGE, workspace)
  const { alias, name } = await s.read<{ alias: string; name: string }>(
    `/document-type/${type}`,
    workspace,
  )
  const key = s.keyOf(
    await s.ok('POST', '/template', { name, alias, content: view(alias) }, workspace),
  )
  expect(key).toBe(typeTemplateKey(type))
  return { type, key, alias, name }
}
const view = (says: string) =>
  `export default ({ model }) => <main title="${says}">{model.name}</main>\n`

const templatesAt = (s: OperationsSite) => async (workspace?: string) => {
  const { items } = await s.read<{ items: Array<{ id: string }> }>(
    '/tree/template/root?skip=0&take=500',
    workspace,
  )
  const out: Record<string, unknown> = {}
  for (const { id } of items) {
    const { alias, content } = await s.read<{ alias: string; content: string }>(
      `/template/${id}`,
      workspace,
    )
    out[id] = { alias, content }
  }
  return out
}

const TEMPLATES: Try[] = [
  {
    operations: ['PostDocumentTypeByIdTemplate'],
    says: 'is given to a type that has none',
    async run(s, origin) {
      const look = templatesAt(s)
      const mains = origin === 'made' ? undefined : await makeType(s, PAGE)
      const t = await two(s, look)
      const type = mains ?? (await makeType(s, PAGE, t.here))
      const at = `/document-type/${type}`
      const model = await s.read<{ alias: string; name: string }>(at, t.here)
      if (origin === 'changed')
        await s.ok('PUT', at, { ...model, name: `${model.name} changed` }, t.here)
      const key = s.keyOf(
        await t.quiet(() => s.ok('POST', `${at}/template`, { ...model, isDefault: true }, t.here)),
      )
      expect(key).toBe(typeTemplateKey(type))
      expect((await look(t.here))[key]).toMatchObject({ alias: model.alias })
      await t.live()
    },
  },
  {
    operations: ['PostTemplate', 'GetTemplateById', 'GetTreeTemplateRoot'],
    says: 'is made, read and listed',
    async run(s, origin) {
      const look = templatesAt(s)
      const { t, key, alias } = await templated(s, origin)
      if (origin !== 'made') await makeTemplated(s, t.here)
      const says = origin === 'changed' ? 'changed' : alias
      expect((await look(t.here))[key]).toMatchObject({ alias })
      expect(JSON.stringify((await look(t.here))[key])).toContain(says)
      if (origin === 'made') expect(await s.status(`/template/${key}`)).toBe(404)
      else expect(JSON.stringify((await look())[key])).toContain(alias)
      await t.live()
    },
  },
  {
    operations: ['PutTemplateById', 'DeleteTemplateById'],
    says: 'is changed, and deleted',
    async run(s, origin) {
      const look = templatesAt(s)
      const { t, key, alias, name } = await templated(s, origin)
      const content = view('again')
      await t.quiet(() => s.ok('PUT', `/template/${key}`, { name, alias, content }, t.here))
      expect(JSON.stringify((await look(t.here))[key])).toContain('again')
      await t.quiet(() => s.ok('DELETE', `/template/${key}`, undefined, t.here))
      expect(await s.status(`/template/${key}`, t.here)).toBe(404)
      await t.live()
      expect(await s.status(`/template/${key}`)).toBe(404)
    },
  },
]

const TYPES = `${API}/types`

/** Our own routes on a type's files, which the header's operation is not named by. */
const TYPE_FILES: Try[] = [
  {
    operations: ['CromboloTypeFiles'],
    says: 'has its files read, its template saved and its source left to Main',
    async run(s, origin) {
      const { t, type, alias } = await templated(s, origin)
      type Files = {
        alias: string
        template?: string
        source?: { content: string }
        editable: Record<string, boolean>
      }
      const read = (workspace?: string) => s.read<Files>(`${TYPES}/${type}/files`, workspace)
      const now = await read(t.here)
      expect(now).toMatchObject({ alias, editable: { template: true, type: true, source: false } })
      expect(now.template).toContain(origin === 'changed' ? 'changed' : alias)
      expect(now.source?.content).toContain(`export const ${alias} = pageType(`)
      const content = view('from the type')
      await t.quiet(async () => {
        await s.ok('POST', `${TYPES}/${type}/template/check`, { content }, t.here)
        await s.ok('PUT', `${TYPES}/${type}/template`, { content }, t.here)
        const source = await s.send('PUT', `${TYPES}/${type}/source`, { content: '' }, t.here)
        expect(source.status).toBe(403)
      })
      expect((await read(t.here)).template).toBe(content)
      await t.live()
      expect((await read()).template).toBe(content)
    },
  },
  {
    operations: ['CromboloTypeFiles'],
    says: 'is given a template',
    async run(s, origin) {
      const { t, one: type } = await from(
        s,
        origin,
        templatesAt(s),
        (workspace) => makeType(s, PAGE, workspace),
        async (type, workspace) => {
          const now = await s.read(`/document-type/${type}`, workspace)
          await s.ok('PUT', `/document-type/${type}`, { ...now, name: 'Renamed' }, workspace)
        },
      )
      const at = (workspace?: string) =>
        s.read<{ alias: string; template?: string }>(`${TYPES}/${type}/files`, workspace)
      // One that has a template already has it taken away first.
      await s.send('DELETE', `/template/${typeTemplateKey(type)}`, undefined, t.here)
      await t.quiet(() => s.ok('POST', `${TYPES}/${type}/template/new`, {}, t.here))
      expect((await at(t.here)).template).toContain('export default')
      await t.live()
      expect((await at()).template).toContain('export default')
    },
  },
  {
    operations: ['CromboloTypeFiles'],
    says: 'is moved into a folder, which is renamed, and back',
    async run(s, origin) {
      type Listed = {
        kinds: { pages: { items: Array<{ alias: string; folder?: string }>; folders: string[] } }
      }
      const look = async (workspace?: string) =>
        (await s.read<Listed>(TYPES, workspace)).kinds.pages
      const { t, alias } = await templated(s, origin, look)
      const folderOf = async (workspace?: string) =>
        (await look(workspace)).items.find((i) => i.alias === alias)?.folder ?? ''
      const [first, second] = [s.fresh('one'), s.fresh('two')].map((f) => f.replace(' ', ''))
      await t.quiet(() => s.ok('POST', `${TYPES}/tree-move`, { alias, folder: first }, t.here))
      expect(await folderOf(t.here)).toBe(first as string)
      await t.quiet(() =>
        s.ok('PUT', `${TYPES}/tree-folders`, { kind: 'pages', from: first, to: second }, t.here),
      )
      expect(await folderOf(t.here)).toBe(second as string)
      await s.publish(t.here)
      expect(await folderOf()).toBe(second as string)
      const next = await s.opened()
      await s.ok('POST', `${TYPES}/tree-move`, { alias, folder: '' }, next)
      expect(await folderOf(next)).toBe('')
      expect(await folderOf()).toBe(second as string)
      await s.publish(next)
      expect(await folderOf()).toBe('')
      const file = join(s.root, 'components', 'content-types', `${alias}.type.ts`)
      expect(readFileSync(file, 'utf8')).toContain(alias)
    },
  },
]

const FORMS = `${API}/forms`
const FORM_FILE = `${API}/site-forms/file`

const FORM_TRIES: Try[] = [
  {
    operations: ['CromboloFormDesigner'],
    says: 'is listed, opened, changed and deleted',
    async run(s, origin) {
      type Listed = { items: Array<{ alias: string; path: string }> }
      const look = async (workspace?: string) =>
        (await s.read<Listed>(FORMS, workspace)).items.map((i) => i.alias).sort()
      const alias = s.fresh('form').replace(' ', '')
      const made = (workspace?: string) =>
        s.ok(
          'POST',
          `${API}/site-forms/new`,
          { alias, name: alias, type: 'contactUsAnswers' },
          workspace,
        )
      if (origin !== 'made') await made()
      const t = await two(s, look)
      if (origin === 'made') await t.quiet(() => made(t.here))
      const file = `/forms/${alias}.tsx`
      const view = `/partial-view/${encodeURIComponent(file)}`
      const change = async (says: string) => {
        const { content } = await s.read<{ content: string }>(view, t.here)
        await s.ok('PUT', view, { content: `${content}// ${says}\n` }, t.here)
      }
      if (origin === 'changed') await change('once')
      expect(await look(t.here)).toContain(alias)
      if (origin === 'made') expect(await look()).not.toContain(alias)
      await t.quiet(() => change('twice'))
      const opened = await s.read<{ content: string }>(
        `${FORM_FILE}?path=${encodeURIComponent(`forms/${alias}.tsx`)}`,
        t.here,
      )
      expect(opened.content).toContain('// twice')
      expect(opened.content.includes('// once')).toBe(origin === 'changed')
      await t.live()
      const next = await s.opened()
      await s.quiet(look, t.other, () => s.ok('DELETE', view, undefined, next))
      expect(await look(next)).not.toContain(alias)
      await s.publish(next)
      expect(await look()).not.toContain(alias)
    },
  },
  {
    operations: ['CromboloFormDesigner', 'DeletePartialViewByPath'],
    says: 'is deleted, leaving nothing of it',
    origins: ['made'],
    async run(s) {
      const look = async (workspace?: string) =>
        (await s.read<{ items: unknown[] }>(FORMS, workspace)).items
      const t = await two(s, look)
      const alias = s.fresh('form').replace(' ', '')
      await s.ok(
        'POST',
        `${API}/site-forms/new`,
        { alias, name: alias, type: 'contactUsAnswers' },
        t.here,
      )
      await s.ok(
        'DELETE',
        `/partial-view/${encodeURIComponent(`/forms/${alias}.tsx`)}`,
        undefined,
        t.here,
      )
      expect(await look(t.here)).toEqual(await look())
      expect(await t.changes()).toEqual([])
    },
  },
]

type Language = {
  isoCode: string
  name: string
  isDefault: boolean
  isMandatory: boolean
  fallbackIsoCode: string | null
}
/** One a try, as each stays in Main. */
const ISO = [
  'da-DK',
  'fr-FR',
  'de-DE',
  'es-ES',
  'it-IT',
  'nl-NL',
  'sv-SE',
  'pl-PL',
  'pt-PT',
  'fi-FI',
]
const isoOf = new Map<OperationsSite, number>()

async function languages(s: OperationsSite, origin: Origin) {
  const look = async (workspace?: string) =>
    (await s.read<{ items: Language[] }>('/language?skip=0&take=100', workspace)).items
  const t = await two(s, look)
  const next = isoOf.get(s) ?? 0
  isoOf.set(s, next + 1)
  const isoCode = ISO[next] as string
  const language: Language = {
    isoCode,
    name: `Language ${next}`,
    isDefault: false,
    isMandatory: false,
    fallbackIsoCode: null,
  }
  await s.ok('POST', '/language', language, origin === 'made' ? t.here : undefined)
  const change = (more: Partial<Language>) =>
    s.ok('PUT', `/language/${isoCode}`, { ...language, ...more }, t.here)
  if (origin === 'changed') await change({ name: 'Changed' })
  return { t, look, isoCode, language, change }
}

const LANGUAGES: Try[] = [
  {
    operations: [
      'GetLanguage',
      'GetLanguageByIsoCode',
      'GetItemLanguage',
      'GetItemLanguageDefault',
      'PostLanguage',
      'PutLanguageByIsoCode',
    ],
    says: 'is read, changed and published',
    async run(s, origin) {
      const { t, look, isoCode, change } = await languages(s, origin)
      if (origin !== 'made') {
        const more = await languages(s, 'made')
        expect((await more.look()).map((l) => l.isoCode)).not.toContain(more.isoCode)
        await s.ok(
          'POST',
          '/language',
          { ...more.language, isoCode: 'cy-GB', name: 'Beside' },
          t.other,
        )
      }
      const name = async (workspace?: string) =>
        (await s.read<Language>(`/language/${isoCode}`, workspace)).name
      expect((await name(t.here)) === 'Changed').toBe(origin === 'changed')
      const items = await s.read<Array<{ name: string }>>(
        `/item/language?isoCode=${isoCode}`,
        t.here,
      )
      expect(items.map((i) => i.name)).toEqual([await name(t.here)])
      expect((await s.read<Language>('/item/language/default', t.here)).isoCode).toBe('en-US')
      if (origin === 'made')
        for (const elsewhere of [undefined, t.other])
          expect(await s.status(`/language/${isoCode}`, elsewhere)).toBe(404)
      await t.quiet(() => change({ name: 'Again', isMandatory: true, fallbackIsoCode: 'en-US' }))
      expect(await s.read(`/language/${isoCode}`, t.here)).toMatchObject({
        name: 'Again',
        isMandatory: true,
        fallbackIsoCode: 'en-US',
      })
      const by = (a: Language, b: Language) => a.isoCode.localeCompare(b.isoCode)
      const was = (await look(t.here)).sort(by)
      await s.publish(t.here)
      expect((await look()).sort(by)).toEqual(was)
    },
  },
  {
    operations: ['DeleteLanguageByIsoCode'],
    says: 'is deleted, and not in Main once published',
    async run(s, origin) {
      const { t, look, isoCode } = await languages(s, origin)
      const codes = async (workspace?: string) => (await look(workspace)).map((l) => l.isoCode)
      await t.quiet(() => s.ok('DELETE', `/language/${isoCode}`, undefined, t.here))
      expect(await codes(t.here)).not.toContain(isoCode)
      await s.publish(t.here)
      expect(await codes()).not.toContain(isoCode)
    },
  },
]

type Word = { id: string; name: string; parent: string | null; words: unknown }
const wordsAt = (s: OperationsSite) => async (workspace?: string) => {
  const out: Word[] = []
  const walk = async (parent: string | null) => {
    const at = parent ? `children?parentId=${parent}&` : 'root?'
    const { items } = await s.read<{ items: Array<{ id: string; hasChildren: boolean }> }>(
      `/tree/dictionary/${at}skip=0&take=500`,
      workspace,
    )
    for (const { id, hasChildren } of items) {
      const one = await s.read<{ name: string; translations: unknown }>(
        `/dictionary/${id}`,
        workspace,
      )
      out.push({ id, name: one.name, parent, words: one.translations })
      if (hasChildren) await walk(id)
    }
  }
  await walk(null)
  return out.sort((a, b) => a.id.localeCompare(b.id))
}
const said = (translation: string) => [{ isoCode: 'en-US', translation }]
const makeWord = async (
  s: OperationsSite,
  name: string,
  parent: string | null,
  workspace?: string,
) =>
  s.keyOf(
    await s.ok(
      'POST',
      '/dictionary',
      { name, parent: parent ? { id: parent } : null, translations: said(name) },
      workspace,
    ),
  )
const word = async (
  s: OperationsSite,
  origin: Origin,
  workspace: string,
  parent: string | null = null,
) => {
  const name = s.fresh('Word')
  const key = await makeWord(s, name, parent, origin === 'made' ? workspace : undefined)
  if (origin === 'changed')
    await s.ok('PUT', `/dictionary/${key}`, { name, translations: said('changed') }, workspace)
  return key
}

const DICTIONARY: Try[] = [
  {
    operations: [
      'GetDictionary',
      'GetDictionaryById',
      'GetItemDictionary',
      'GetTreeDictionaryRoot',
      'GetTreeDictionaryChildren',
      'GetTreeDictionaryAncestors',
      'PostDictionary',
    ],
    says: 'is read, listed and has one made under it',
    async run(s, origin) {
      const look = wordsAt(s)
      const t = await two(s, look)
      const key = await word(s, origin, t.here)
      const child = await t.quiet(() => word(s, 'made', t.here, key))
      const seen = (await look(t.here)).filter((w) => w.id === key || w.id === child)
      expect(seen.find((w) => w.id === child)?.parent).toBe(key)
      expect(JSON.stringify(seen).includes('changed')).toBe(origin === 'changed')
      const name = seen.find((w) => w.id === key)?.name as string
      const list = await s.read<{ items: Array<{ id: string }> }>(
        `/dictionary?skip=0&take=50&filter=${encodeURIComponent(name)}`,
        t.here,
      )
      expect(list.items.map((i) => i.id)).toContain(key)
      const items = await s.read<Array<{ name: string }>>(`/item/dictionary?id=${key}`, t.here)
      expect(items.map((i) => i.name)).toEqual([name])
      const above = await s.read<Array<{ id: string }>>(
        `/tree/dictionary/ancestors?descendantId=${child}`,
        t.here,
      )
      expect(above.map((i) => i.id)).toEqual([key, child])
      if (origin === 'made') expect(await s.status(`/dictionary/${key}`, t.other)).toBe(404)
      await t.live()
    },
  },
  {
    operations: ['PutDictionaryById'],
    says: 'is changed, and its old name given to another',
    async run(s, origin) {
      const look = wordsAt(s)
      const t = await two(s, look)
      const key = await word(s, origin, t.here)
      const { name } = await s.read<{ name: string }>(`/dictionary/${key}`, t.here)
      await t.quiet(async () => {
        const next = { name: `${name} renamed`, translations: said('Renamed') }
        await s.ok('PUT', `/dictionary/${key}`, next, t.here)
        await makeWord(s, name, null, t.here)
      })
      expect((await look(t.here)).find((w) => w.id === key)?.name).toBe(`${name} renamed`)
      await t.live()
    },
  },
  {
    operations: ['PutDictionaryById'],
    says: 'trades names with another of Main’s',
    async run(s, origin) {
      const look = wordsAt(s)
      const t = await two(s, look)
      const other = await word(s, 'untouched', t.here)
      const key = await word(s, origin, t.here)
      const nameOf = async (id: string) =>
        (await s.read<{ name: string }>(`/dictionary/${id}`, t.here)).name
      const [mine, theirs] = [await nameOf(key), await nameOf(other)]
      const called = (id: string, name: string) =>
        s.ok('PUT', `/dictionary/${id}`, { name, translations: said(name) }, t.here)
      await t.quiet(async () => {
        await called(key, `${mine} for now`)
        await called(other, mine)
        await called(key, theirs)
      })
      await t.live()
      expect((await look()).find((w) => w.id === key)?.name).toBe(theirs)
    },
  },
  {
    operations: ['PutDictionaryByIdMove'],
    says: 'is moved under one of each origin, and to the top',
    async run(s, origin) {
      const look = wordsAt(s)
      const t = await two(s, look)
      // Main’s are made before the first change there, from when it keeps its own.
      const [first, second] = [
        await word(s, 'untouched', t.here),
        await makeWord(s, s.fresh('Word'), null),
      ]
      const key = await word(s, origin, t.here)
      await word(s, 'made', t.here, key)
      const { name } = await s.read<{ name: string }>(`/dictionary/${second}`, t.here)
      await s.ok('PUT', `/dictionary/${second}`, { name, translations: said('changed') }, t.here)
      const third = await word(s, 'made', t.here)
      const to = (id: string | null) =>
        s.ok('PUT', `/dictionary/${key}/move`, { target: id ? { id } : null }, t.here)
      const parentOf = async () => (await look(t.here)).find((w) => w.id === key)?.parent
      for (const parent of [first, second, third]) {
        await t.quiet(() => to(parent))
        expect(await parentOf()).toBe(parent)
      }
      await t.quiet(() => to(null))
      expect(await parentOf()).toBeNull()
      const last = await word(s, 'made', t.here)
      await to(last)
      await t.live()
    },
  },
  {
    operations: ['PutDictionaryByIdMove'],
    says: 'is not moved under one there isn’t',
    async run(s, origin) {
      const look = wordsAt(s)
      const t = await two(s, look)
      const key = await word(s, origin, t.here)
      const was = await look(t.here)
      const target = { id: crypto.randomUUID() }
      const answer = await s.send('PUT', `/dictionary/${key}/move`, { target }, t.here)
      expect(answer.status).toBe(404)
      expect(await look(t.here)).toEqual(was)
      const mains = await word(s, 'untouched', t.other)
      expect((await s.send('PUT', `/dictionary/${mains}/move`, { target })).status).toBe(404)
    },
  },
  {
    operations: ['DeleteDictionaryById'],
    says: 'is deleted with what is under it, and its name given to another',
    async run(s, origin) {
      const look = wordsAt(s)
      const t = await two(s, look)
      const key = await word(s, origin, t.here)
      const child = await word(s, 'made', t.here, key)
      const { name } = await s.read<{ name: string }>(`/dictionary/${key}`, t.here)
      await t.quiet(() => s.ok('DELETE', `/dictionary/${key}`, undefined, t.here))
      const left = (await look(t.here)).map((w) => w.id)
      expect(left).not.toContain(key)
      expect(left).not.toContain(child)
      if (origin === 'made') expect(await t.changes()).toEqual([])
      const again = await makeWord(s, name, null, t.here)
      await t.live()
      expect((await look()).map((w) => w.id)).toContain(again)
    },
  },
]

const SETTINGS: Try[] = [
  {
    operations: ['CromboloSettings'],
    says: 'has its search and sharing settings changed',
    origins: ['untouched', 'changed'],
    async run(s, origin) {
      const at = `${API}/seo/settings`
      const look = async (workspace?: string) => JSON.stringify(await s.read(at, workspace))
      const t = await two(s, look)
      if (origin === 'changed') await s.ok('PUT', at, { siteName: 'Once' }, t.here)
      await t.quiet(() => s.ok('PUT', at, { siteName: `Harbour ${origin}` }, t.here))
      expect(await look(t.here)).toContain(`Harbour ${origin}`)
      expect(await look()).not.toContain(`Harbour ${origin}`)
      await s.publish(t.here)
      expect(await look()).toContain(`Harbour ${origin}`)
    },
  },
  {
    operations: ['CromboloSettings'],
    says: 'has who may see it set, on a media folder',
    async run(s, origin) {
      const t = await two(s, async (workspace) =>
        (await s.seen('media', workspace)).map((m) => m.key),
      )
      const key = await s.item('media', origin, t.here)
      const at = `${API}/media-access/${key}`
      const group = s.fresh('Staff')
      await s.ok('POST', '/member-group', { name: group })
      const rule = { publicRead: false, groups: [{ name: group, read: true, write: false }] }
      const says = async (workspace?: string) =>
        JSON.stringify((await s.read<{ own: unknown }>(at, workspace)).own).includes(group)
      expect(await says(t.here)).toBe(false)
      await t.quiet(() => s.ok('PUT', at, { rule }, t.here))
      expect(await says(t.here)).toBe(true)
      if (origin !== 'made') expect(await says()).toBe(false)
      await s.publish(t.here)
      expect(await says()).toBe(true)
      const next = await s.opened()
      await s.ok('DELETE', at, undefined, next)
      expect(await says(next)).toBe(false)
      expect(await says()).toBe(true)
      await s.publish(next)
      expect(await says()).toBe(false)
    },
  },
]

export const FILE_TRIES = {
  ...Object.fromEntries(Object.entries(AREAS).map(([what, area]) => [what, files(area)])),
  templates: TEMPLATES,
  'a type’s own files': TYPE_FILES,
  forms: FORM_TRIES,
  languages: LANGUAGES,
  'the dictionary': DICTIONARY,
  settings: SETTINGS,
} as Record<string, Try[]>
