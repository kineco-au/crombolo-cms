/**
 * Story 892: what a workspace offers on page types, element types, media types and data types,
 * each tried on a definition of each origin; member types, which are Main's.
 */
import { expect } from 'bun:test'
import { BACKOFFICE } from './harness.ts'
import {
  type OperationsSite,
  ORIGINS,
  type Origin,
  type Try,
  WORKSPACES,
} from './workspace-operations.ts'

const TYPES = `${BACKOFFICE}/crombolo/api/types`
const TEXTSTRING = '0cc0eba1-9960-42c9-bf9b-60e150b429ae'

type Model = Record<string, unknown> & { id: string; alias: string; name: string }
type Property = { alias: string; name: string }

export interface TypeKind {
  /** Its address: `document-type`, `media-type`. */
  path: 'document-type' | 'media-type' | 'member-type'
  /** Its name in an operation. */
  T: 'DocumentType' | 'MediaType'
  ref: 'documentType' | 'mediaType' | 'memberType'
  allowed: 'allowedDocumentTypes' | 'allowedMediaTypes' | 'allowedMemberTypes'
  element: boolean
}

export const PAGE: TypeKind = {
  path: 'document-type',
  T: 'DocumentType',
  ref: 'documentType',
  allowed: 'allowedDocumentTypes',
  element: false,
}
const ELEMENT: TypeKind = { ...PAGE, element: true }
const MEDIA: TypeKind = {
  path: 'media-type',
  T: 'MediaType',
  ref: 'mediaType',
  allowed: 'allowedMediaTypes',
  element: false,
}

export const property = (alias: string, name: string, dataType = TEXTSTRING) => ({
  id: crypto.randomUUID(),
  container: null,
  sortOrder: 0,
  alias,
  name,
  description: null,
  dataType: { id: dataType },
  variesByCulture: false,
  variesBySegment: false,
  validation: { mandatory: false, mandatoryMessage: null, regEx: null, regExMessage: null },
  appearance: { labelOnTop: false },
})

/** Two workspaces, and every definition as each place lists it. */
async function two(s: OperationsSite) {
  const here = await s.opened()
  const other = await s.opened()
  const look = (workspace?: string) => s.read(TYPES, workspace)
  return {
    here,
    other,
    look,
    quiet: <R>(act: () => Promise<R>) => s.quiet(look, other, act),
    changes: async () =>
      (
        await s.read<{ changes: Array<{ path: string }> }>(`${WORKSPACES}/${here}/files`)
      ).changes.map((c) => c.path),
  }
}

export async function makeType(
  s: OperationsSite,
  of: TypeKind,
  workspace?: string,
  more: Record<string, unknown> = {},
): Promise<string> {
  const name = s.fresh('Kind')
  const alias = `kind${name.split(' ')[1]}`
  const body = {
    id: crypto.randomUUID(),
    alias,
    name,
    description: null,
    icon: 'icon-document',
    allowedAsRoot: !of.element,
    variesByCulture: false,
    variesBySegment: false,
    isElement: of.element,
    allowedInLibrary: of.element,
    properties: [property('words', 'Words')],
    containers: [],
    compositions: [],
    [of.allowed]: [],
    parent: null,
    ...more,
  }
  return s.keyOf(await s.ok('POST', `/${of.path}`, body, workspace))
}

const typeAt = (s: OperationsSite, of: TypeKind, key: string, workspace?: string) =>
  s.read<Model & { properties: Property[] }>(`/${of.path}/${key}`, workspace)

const withField = (type: Model & { properties: Property[] }, name: string) => ({
  ...type,
  name,
  properties: [...type.properties, { ...property('more', 'More'), sortOrder: 1 }],
})

async function typeOf(
  s: OperationsSite,
  of: TypeKind,
  origin: Origin,
  workspace: string,
  more: Record<string, unknown> = {},
) {
  const key = await makeType(s, of, origin === 'made' ? workspace : undefined, more)
  if (origin === 'changed') {
    const now = await typeAt(s, of, key, workspace)
    await s.ok('PUT', `/${of.path}/${key}`, withField(now, `${now.name} changed`), workspace)
  }
  return key
}

/** Main holds the definition as the workspace had it. */
async function live(
  s: OperationsSite,
  path: string,
  here: string,
  keys: readonly string[],
): Promise<void> {
  const at = async (workspace?: string) =>
    Promise.all(keys.map((key) => s.read(`/${path}/${key}`, workspace)))
  const was = await at(here)
  await s.publish(here)
  expect(await at()).toEqual(was)
}

/** Makes an item of a type, and answers its address. */
async function itemOf(s: OperationsSite, of: TypeKind, type: string, workspace: string) {
  const kind = of.element ? 'element' : of.path === 'media-type' ? 'media' : 'document'
  const made = await s.ok(
    'POST',
    `/${kind}`,
    {
      [of.ref]: { id: type },
      parent: null,
      values: [{ alias: 'words', culture: null, segment: null, value: 'Kept' }],
      variants: [{ culture: null, segment: null, name: s.fresh('Of it') }],
    },
    workspace,
  )
  return `/${kind}/${s.keyOf(made)}`
}

const ids = (items: ReadonlyArray<{ id: string }>) => items.map((i) => i.id)

function types(of: TypeKind): Try[] {
  const { path, T, ref } = of
  const at = (key: string) => `/${path}/${key}`
  const both = (key: string) => ({ [ref]: { id: key }, compositionType: 'Composition' })
  const rows: Try[] = [
    {
      operations: [
        `Post${T}`,
        `Get${T}ById`,
        `Get${T}Batch`,
        `Get${T}ByIdSchema`,
        `Get${T}ByIdExport`,
      ],
      says: 'is read, alone and with others, and exported',
      async run(s, origin) {
        const t = await two(s)
        const key = await t.quiet(async () => {
          if (origin === 'made') return makeType(s, of, t.here)
          return undefined
        })
        const one = key ?? (await typeOf(s, of, origin, t.here))
        // An operation the row names is asked for on each origin.
        if (origin !== 'made') await makeType(s, of, t.here)
        const type = await typeAt(s, of, one, t.here)
        expect(type.name.endsWith(' changed')).toBe(origin === 'changed')
        const batch = await s.read<{ items: Model[] }>(`/${path}/batch?id=${one}`, t.here)
        expect(batch.items).toEqual([type])
        const schema = JSON.stringify(await s.read(`${at(one)}/schema`, t.here))
        expect(schema).toContain('words')
        expect(schema.includes('"more"')).toBe(origin === 'changed')
        const file = await (await s.ok('GET', `${at(one)}/export`, undefined, t.here)).text()
        expect(file).toContain(type.name)
        for (const elsewhere of [undefined, t.other])
          if (origin === 'made') expect(await s.status(at(one), elsewhere)).toBe(404)
          else expect((await typeAt(s, of, one, elsewhere)).name).not.toEndWith('changed')
        await live(s, path, t.here, [one])
      },
    },
    {
      operations: [`Put${T}ById`],
      says: 'is changed, renamed and published',
      async run(s, origin) {
        const t = await two(s)
        const key = await typeOf(s, of, origin, t.here)
        const now = await typeAt(s, of, key, t.here)
        const alias = `${now.alias}Renamed`
        // Its own: types of one name come in any order.
        const name = s.fresh('Renamed')
        await t.quiet(() =>
          s.ok('PUT', at(key), { ...now, alias, name, description: 'Why' }, t.here),
        )
        expect(await typeAt(s, of, key, t.here)).toMatchObject({
          alias,
          name,
          description: 'Why',
        })
        await live(s, path, t.here, [key])
      },
    },
    {
      operations: [`Delete${T}ById`],
      says: 'is deleted, and gone from Main once published',
      async run(s, origin) {
        const t = await two(s)
        const key = await typeOf(s, of, origin, t.here)
        const { alias } = await typeAt(s, of, key, t.here)
        await t.quiet(() => s.ok('DELETE', at(key), undefined, t.here))
        expect(await s.status(at(key), t.here)).toBe(404)
        if (origin === 'made') expect(await t.changes()).toEqual([])
        await s.publish(t.here)
        // Main keeps the type it had, retired and in no list, as a sync does.
        expect(JSON.stringify(await t.look())).not.toContain(key)
        expect(JSON.stringify(await t.look())).not.toContain(alias)
        if (origin === 'made') expect(await s.status(at(key))).toBe(404)
      },
    },
    {
      operations: [`Delete${T}ById`],
      says: 'is not deleted while something there is made of it',
      async run(s, origin) {
        const t = await two(s)
        const key = await typeOf(s, of, origin, t.here)
        const item = await itemOf(s, of, key, t.here)
        await t.quiet(() => s.refused('in use', 'DELETE', at(key), undefined, t.here))
        expect((await s.read<{ values: unknown[] }>(`${item}`, t.here)).values).toHaveLength(1)
      },
    },
    {
      operations: [`Post${T}AvailableCompositions`, `Get${T}ByIdCompositionReferences`],
      says: 'is offered to compose another with, and says what does',
      async run(s, origin) {
        const t = await two(s)
        const part = await typeOf(s, of, origin, t.here, {
          ...(of.path === 'document-type'
            ? {
                isElement: false,
                allowedInLibrary: false,
                allowedAsRoot: false,
                crombolo: { kind: 'composition' },
              }
            : {}),
        })
        const offered = await (
          await s.ok(
            'POST',
            `/${path}/available-compositions`,
            {
              id: null,
              isElement: false,
              currentPropertyAliases: [],
              currentCompositeIds: [],
            },
            t.here,
          )
        ).json()
        const named = (offered as Array<{ id: string; name: string }>).find((o) => o.id === part)
        expect(named?.name).toBe((await typeAt(s, of, part, t.here)).name)
        const whole = await t.quiet(() =>
          makeType(s, of, t.here, { compositions: [both(part)], properties: [] }),
        )
        const references = await s.read<Array<{ id: string }>>(
          `${at(part)}/composition-references`,
          t.here,
        )
        expect(ids(references)).toEqual([whole])
        await live(s, path, t.here, [part, whole])
      },
    },
  ]
  rows.push(
    {
      operations: [`Post${T}ByIdCopy`],
      says: 'is copied, its fields with it',
      async run(s, origin) {
        const t = await two(s)
        const key = await typeOf(s, of, origin, t.here)
        const copy = s.keyOf(
          await t.quiet(() => s.ok('POST', `${at(key)}/copy`, { target: null }, t.here)),
        )
        const source = await typeAt(s, of, key, t.here)
        const copied = await typeAt(s, of, copy, t.here)
        expect(copied.name).toStartWith(source.name)
        expect(copied.alias).not.toBe(source.alias)
        expect(copied.properties.map((p) => p.alias)).toEqual(source.properties.map((p) => p.alias))
        await live(s, path, t.here, [copy])
      },
    },
    {
      operations: [`Post${T}Import`, `Put${T}ByIdImport`],
      says: 'is imported again, over itself and as another',
      async run(s, origin) {
        const t = await two(s)
        const key = await typeOf(s, of, origin, t.here)
        const { alias, name } = await typeAt(s, of, key, t.here)
        const file = await (await s.ok('GET', `${at(key)}/export`, undefined, t.here)).text()
        const over = await s.uploaded(file.replaceAll(name, `${name} again`))
        await t.quiet(() => s.ok('PUT', `${at(key)}/import`, { file: { id: over } }, t.here))
        expect((await typeAt(s, of, key, t.here)).name).toBe(`${name} again`)
        const beside = await s.uploaded(file.replaceAll(alias, `${alias}Beside`))
        const another = s.keyOf(
          await t.quiet(() => s.ok('POST', `/${path}/import`, { file: { id: beside } }, t.here)),
        )
        expect(await typeAt(s, of, another, t.here)).toMatchObject({
          alias: `${alias}Beside`,
          name,
        })
        await live(s, path, t.here, [key, another])
      },
    },
  )
  if (!of.element)
    rows.push(
      {
        operations: [`Get${T}AllowedAtRoot`],
        says: 'is offered at the top, as it is allowed there',
        async run(s, origin) {
          const t = await two(s)
          const key = await typeOf(s, of, origin, t.here)
          const offered = async (workspace?: string) =>
            ids(
              (
                await s.read<{ items: Array<{ id: string }> }>(
                  `/${path}/allowed-at-root?skip=0&take=500`,
                  workspace,
                )
              ).items,
            )
          expect(await offered(t.here)).toContain(key)
          expect((await offered(t.other)).includes(key)).toBe(origin !== 'made')
          const now = await typeAt(s, of, key, t.here)
          await t.quiet(() => s.ok('PUT', at(key), { ...now, allowedAsRoot: false }, t.here))
          expect(await offered(t.here)).not.toContain(key)
          expect((await offered()).includes(key)).toBe(origin !== 'made')
          await s.publish(t.here)
          expect(await offered()).not.toContain(key)
        },
      },
      {
        operations: [`Get${T}ByIdAllowedChildren`, `Get${T}ByIdAllowedParents`],
        says: 'allows one of each origin under it',
        async run(s, origin) {
          const t = await two(s)
          const parent = await typeOf(s, of, origin, t.here)
          const children: string[] = []
          for (const one of ORIGINS) children.push(await typeOf(s, of, one, t.here))
          const now = await typeAt(s, of, parent, t.here)
          await t.quiet(() =>
            s.ok(
              'PUT',
              at(parent),
              {
                ...now,
                [of.allowed]: children.map((id, sortOrder) => ({ [ref]: { id }, sortOrder })),
              },
              t.here,
            ),
          )
          const offered = async (workspace?: string) =>
            ids(
              (
                await s.read<{ items: Array<{ id: string }> }>(
                  `${at(parent)}/allowed-children?skip=0&take=500`,
                  workspace,
                )
              ).items,
            ).filter((id) => children.includes(id))
          expect(await offered(t.here)).toEqual(children)
          for (const child of children) {
            const { allowedParentIds } = await s.read<{ allowedParentIds: Array<{ id: string }> }>(
              `${at(child)}/allowed-parents`,
              t.here,
            )
            expect(ids(allowedParentIds)).toEqual([parent])
          }
          await live(s, path, t.here, [parent, ...children])
          expect(await offered()).toEqual(children)
        },
      },
    )
  return rows
}

/** An item made of a type there: a page, a Library item or a media item. */
const items = (of: TypeKind, kind: 'document' | 'element' | 'media', Post: string): Try => ({
  operations: [Post],
  says: 'has an item made of it, both published',
  async run(s, origin) {
    const t = await two(s)
    const type = await typeOf(s, of, origin, t.here)
    const name = s.fresh('Of it')
    const values = [
      { alias: 'words', culture: null, segment: null, value: name },
      ...(origin === 'changed'
        ? [{ alias: 'more', culture: null, segment: null, value: 'More' }]
        : []),
    ]
    const key = await t.quiet(async () =>
      s.keyOf(
        await s.ok(
          'POST',
          `/${kind}`,
          {
            [of.ref]: { id: type },
            parent: null,
            values,
            variants: [{ culture: null, segment: null, name }],
          },
          t.here,
        ),
      ),
    )
    const held = async (workspace?: string) =>
      (
        await s.read<{ values: Array<{ alias: string; value: unknown }> }>(
          `/${kind}/${key}`,
          workspace,
        )
      ).values.map(({ alias, value }) => ({ alias, value }))
    const sent = values.map(({ alias, value }) => ({ alias, value }))
    expect(await held(t.here)).toEqual(sent)
    await s.publish(t.here)
    expect(await held()).toEqual(sent)
  },
})

const library: Try = {
  operations: ['GetDocumentTypeAllowedInLibrary'],
  says: 'is offered in the Library, as it is allowed there',
  async run(s, origin) {
    const t = await two(s)
    const key = await typeOf(s, ELEMENT, origin, t.here)
    const offered = async (workspace?: string) =>
      (
        await s.read<{ items: Array<{ id: string; name: string }> }>(
          '/document-type/allowed-in-library?skip=0&take=500',
          workspace,
        )
      ).items.find((i) => i.id === key)?.name
    expect(await offered(t.here)).toBe((await typeAt(s, ELEMENT, key, t.here)).name)
    if (origin === 'made') expect(await offered()).toBeUndefined()
    await s.publish(t.here)
    expect(await offered()).toBeDefined()
  },
}

export async function makeData(s: OperationsSite, workspace?: string, name = s.fresh('Data')) {
  return s.keyOf(
    await s.ok(
      'POST',
      '/data-type',
      {
        id: crypto.randomUUID(),
        name,
        editorAlias: 'Umbraco.TextBox',
        editorUiAlias: 'Umb.PropertyEditorUi.TextBox',
        values: [{ alias: 'maxChars', value: 40 }],
        parent: null,
      },
      workspace,
    ),
  )
}
const changeData = async (s: OperationsSite, key: string, name: string, workspace?: string) => {
  const now = await s.read(`/data-type/${key}`, workspace)
  await s.ok(
    'PUT',
    `/data-type/${key}`,
    { ...now, name, values: [{ alias: 'maxChars', value: 50 }] },
    workspace,
  )
}
async function dataOf(s: OperationsSite, origin: Origin, workspace: string) {
  const name = s.fresh('Data')
  const key = await makeData(s, origin === 'made' ? workspace : undefined, name)
  if (origin === 'changed') await changeData(s, key, `${name} changed`, workspace)
  return key
}

const DATA: Try[] = [
  {
    operations: [
      'GetDataTypeById',
      'GetDataTypeBatch',
      'GetFilterDataType',
      'GetDataTypeByIdSchema',
      'GetDataTypeSchemasBatch',
    ],
    says: 'is read, alone and with others, and found by its name',
    async run(s, origin) {
      const t = await two(s)
      const key = await dataOf(s, origin, t.here)
      const model = await s.read<{ name: string }>(`/data-type/${key}`, t.here)
      expect(model.name.endsWith(' changed')).toBe(origin === 'changed')
      const batch = await s.read<{ items: unknown[] }>(`/data-type/batch?id=${key}`, t.here)
      expect(batch.items).toEqual([model])
      const found = async (workspace?: string) =>
        (
          await s.read<{ items: Array<{ id: string }> }>(
            `/filter/data-type?skip=0&take=50&name=${encodeURIComponent(model.name)}`,
            workspace,
          )
        ).items.map((i) => i.id)
      expect(await found(t.here)).toContain(key)
      expect(await found()).toEqual(origin === 'untouched' ? [key] : [])
      const alone = await s.read(`/data-type/${key}/schema`, t.here)
      const { items } = await s.read<{ items: Array<Record<string, unknown>> }>(
        `/data-type/schemas/batch?id=${key}`,
        t.here,
      )
      expect(items).toEqual([{ id: key, ...alone, error: null }])
      if (origin === 'made') expect(await s.status(`/data-type/${key}`, t.other)).toBe(404)
      await live(s, 'data-type', t.here, [key])
    },
  },
  {
    operations: ['PostDataType', 'PutDataTypeById'],
    says: 'is changed, beside one made there',
    async run(s, origin) {
      const t = await two(s)
      const key = await dataOf(s, origin, t.here)
      const beside = await t.quiet(async () => {
        await changeData(s, key, 'Changed again', t.here)
        return makeData(s, t.here)
      })
      expect(await s.read(`/data-type/${key}`, t.here)).toMatchObject({
        name: 'Changed again',
        values: [{ alias: 'maxChars', value: 50 }],
      })
      await live(s, 'data-type', t.here, [key, beside])
    },
  },
  {
    operations: ['PostDataTypeByIdCopy'],
    says: 'is copied, its settings with it',
    async run(s, origin) {
      const t = await two(s)
      const key = await dataOf(s, origin, t.here)
      const copy = s.keyOf(
        await t.quiet(() => s.ok('POST', `/data-type/${key}/copy`, { target: null }, t.here)),
      )
      const { values } = await s.read<{ values: unknown }>(`/data-type/${key}`, t.here)
      expect(await s.read(`/data-type/${copy}`, t.here)).toMatchObject({ values })
      await live(s, 'data-type', t.here, [copy])
    },
  },
  {
    operations: ['DeleteDataTypeById'],
    says: 'is deleted, and gone from Main once published',
    async run(s, origin) {
      const t = await two(s)
      const key = await dataOf(s, origin, t.here)
      const name =
        origin === 'made' ? '' : (await s.read<{ name: string }>(`/data-type/${key}`)).name
      await t.quiet(() => s.ok('DELETE', `/data-type/${key}`, undefined, t.here))
      expect(await s.status(`/data-type/${key}`, t.here)).toBe(404)
      if (origin === 'made') expect(await t.changes()).toEqual([])
      await s.publish(t.here, [`data-type-removed:${name.toLowerCase().replaceAll(' ', '')}`])
      // Main keeps it retired, in no list, as a sync does.
      const { items } = await s.read<{ items: Array<{ id: string }> }>(
        '/filter/data-type?skip=0&take=500',
      )
      expect(items.map((i) => i.id)).not.toContain(key)
    },
  },
  {
    operations: ['GetDataTypeByIdIsUsed', 'GetDataTypeByIdReferencedBy', 'GetPropertyTypeIsUsed'],
    says: 'says what uses it, and is not deleted while something does',
    async run(s, origin) {
      const t = await two(s)
      const key = await dataOf(s, origin, t.here)
      const used = (workspace?: string) => s.read<unknown>(`/data-type/${key}/is-used`, workspace)
      expect(await used(t.here)).toBe(false)
      const type = await t.quiet(() =>
        makeType(s, PAGE, t.here, { properties: [property('words', 'Words', key)] }),
      )
      const field = () =>
        s.read<unknown>(`/property-type/is-used?contentTypeId=${type}&propertyAlias=words`, t.here)
      expect(await used(t.here)).toBe(false)
      expect(await field()).toBe(false)
      await t.quiet(() => itemOf(s, PAGE, type, t.here))
      expect(await used(t.here)).toBe(true)
      expect(await field()).toBe(true)
      const { items } = await s.read<{ items: Array<{ documentType: { id: string } }> }>(
        `/data-type/${key}/referenced-by?skip=0&take=50`,
        t.here,
      )
      expect(items.map((i) => i.documentType.id)).toEqual([type])
      if (origin !== 'made') {
        expect(await used()).toBe(false)
        const main = await s.read<{ items: unknown[] }>(
          `/data-type/${key}/referenced-by?skip=0&take=50`,
        )
        expect(main.items).toEqual([])
      }
      await s.refused('in use', 'DELETE', `/data-type/${key}`, undefined, t.here)
      await live(s, 'data-type', t.here, [key])
      expect(await used()).toBe(true)
    },
  },
]

const MEMBER_READS = [
  'GetMemberTypeById',
  'GetMemberTypeByIdCompositionReferences',
  'GetMemberTypeAllowedAtRoot',
  'PostMemberTypeAvailableCompositions',
  'GetMemberTypeBatch',
  'GetMemberTypeByIdSchema',
  'GetMemberTypeByIdExport',
]

/** Member types are Main's (story 540): read there, and changed there alone. */
const MEMBER: Try[] = [
  {
    operations: [...MEMBER_READS, 'PostMemberType', 'PutMemberTypeById', 'DeleteMemberTypeById'],
    says: 'is read as Main has it, and refused a change',
    origins: ['untouched'],
    async run(s) {
      const t = await two(s)
      const name = s.fresh('Member')
      const body = {
        id: crypto.randomUUID(),
        alias: `member${name.split(' ')[1]}`,
        name,
        description: null,
        icon: 'icon-user',
        allowedAsRoot: false,
        variesByCulture: false,
        variesBySegment: false,
        isElement: false,
        properties: [],
        containers: [],
        compositions: [],
        parent: null,
      }
      const key = s.keyOf(await s.ok('POST', '/member-type', body))
      for (const read of [
        `/member-type/${key}`,
        `/member-type/${key}/composition-references`,
        '/member-type/allowed-at-root?skip=0&take=50',
        `/member-type/batch?id=${key}`,
        `/member-type/${key}/schema`,
      ])
        expect(await s.read<unknown>(read, t.here)).toEqual(await s.read<unknown>(read))
      expect((await s.ok('GET', `/member-type/${key}/export`, undefined, t.here)).status).toBe(200)
      const offered = async (workspace?: string) =>
        (
          await s.ok(
            'POST',
            '/member-type/available-compositions',
            { id: null, currentPropertyAliases: [], currentCompositeIds: [] },
            workspace,
          )
        ).json()
      expect(await offered(t.here)).toEqual(await offered())
      const said = 'Main'
      await t.quiet(async () => {
        await s.refused(
          said,
          'POST',
          '/member-type',
          { ...body, id: crypto.randomUUID(), alias: `${body.alias}b` },
          t.here,
        )
        await s.refused(said, 'PUT', `/member-type/${key}`, { ...body, name: 'No' }, t.here)
        await s.refused(said, 'DELETE', `/member-type/${key}`, undefined, t.here)
      })
    },
  },
]

export const DEFINITION_TRIES = {
  'page types': [...types(PAGE), items(PAGE, 'document', 'PostDocument')],
  'element types': [...types(ELEMENT), library, items(ELEMENT, 'element', 'PostElement')],
  'media types': [...types(MEDIA), items(MEDIA, 'media', 'PostMedia')],
  'data types': DATA,
  'member types': MEMBER,
} satisfies Record<string, Try[]>
