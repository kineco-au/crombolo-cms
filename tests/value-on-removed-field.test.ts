/**
 * Story 909: a value typed in a workspace for a field Main has removed since is asked about at
 * its publish, whatever else the workspace did in between, and comes back with the field.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { dialectUnderTest } from './support/db.ts'
import {
  makeData,
  makeType,
  PAGE,
  property,
  type TypeKind,
} from './support/workspace-definition-tries.ts'
import { type OperationsSite, operationsSite, WORKSPACES } from './support/workspace-operations.ts'

const ELEMENT: TypeKind = { ...PAGE, element: true }
const MEDIA: TypeKind = {
  ...PAGE,
  path: 'media-type',
  T: 'MediaType',
  ref: 'mediaType',
  allowed: 'allowedMediaTypes',
}
const REMOVED = 'value-on-removed-property'
const TYPED = 'Typed in the workspace'
const DANISH = 'da-DK'

let s: OperationsSite
let english: string
beforeAll(async () => {
  s = await operationsSite()
  const { items } = await s.read<{ items: Array<{ isoCode: string }> }>('/language?skip=0&take=9')
  english = items[0]?.isoCode as string
  await s.ok('POST', '/language', {
    isoCode: DANISH,
    name: 'Danish',
    isDefault: false,
    isMandatory: false,
    fallbackIsoCode: null,
  })
})
afterAll(() => s.close())

type Type = Record<string, unknown> & {
  name: string
  properties: Array<{ alias: string }>
  compositions: unknown[]
}
interface Value {
  alias: string
  culture: string | null
  value: unknown
}
const typeAt = (of: TypeKind, key: string, workspace?: string) =>
  s.read<Type>(`/${of.path}/${key}`, workspace)
const without = (type: Type, alias: string): Type => ({
  ...type,
  properties: type.properties.filter((p) => p.alias !== alias),
})
const accepting = async (workspace: string, ...accept: string[]) => {
  const answer = await s.send('POST', `${WORKSPACES}/${workspace}/publish`, {
    accept: ['property-retired', ...accept],
  })
  return `${answer.status} ${await answer.text()}`
}

/** A type whose items have `words` and `extra`, and how Main has `extra` taken from it and given back. */
interface Setting {
  of: TypeKind
  item: 'document' | 'media' | 'element'
  type: string
  culture: string | null
  /** In a workspace of its own, published. */
  remove(): Promise<void>
  restore(): Promise<void>
}
const FIELDS = () => [property('words', 'Words'), { ...property('extra', 'Extra'), sortOrder: 1 }]
async function setting(
  of: TypeKind,
  item: Setting['item'],
  more: Record<string, unknown> = {},
  culture: string | null = null,
): Promise<Setting> {
  const type = await makeType(s, of, undefined, { properties: FIELDS(), ...more })
  const whole = await typeAt(of, type)
  return {
    of,
    item,
    type,
    culture,
    async remove() {
      const other = await s.opened()
      await s.ok('PUT', `/${of.path}/${type}`, without(whole, 'extra'), other)
      await s.publish(other)
    },
    restore: async () => void (await s.ok('PUT', `/${of.path}/${type}`, whole)),
  }
}
/** `extra` is a composition's; `takes` says what Main does to be rid of it. */
async function composed(takes: 'the composition off' | 'the field from it'): Promise<Setting> {
  const part = await makeType(s, PAGE, undefined, {
    properties: [property('extra', 'Extra')],
    allowedAsRoot: false,
  })
  const type = await makeType(s, PAGE, undefined, {
    compositions: [{ documentType: { id: part }, compositionType: 'Composition' }],
  })
  const off = takes === 'the composition off'
  const [key, whole] = off ? [type, await typeAt(PAGE, type)] : [part, await typeAt(PAGE, part)]
  return {
    of: PAGE,
    item: 'document',
    type,
    culture: null,
    async remove() {
      const other = await s.opened()
      const next = off ? { ...whole, compositions: [] } : without(whole, 'extra')
      await s.ok('PUT', `/document-type/${key}`, next, other)
      await s.publish(other)
    },
    restore: async () => void (await s.ok('PUT', `/document-type/${key}`, whole)),
  }
}
const SETTINGS: Record<string, () => Promise<Setting>> = {
  'a page': () => setting(PAGE, 'document'),
  'a media item': () => setting(MEDIA, 'media'),
  'a Library item': () => setting(ELEMENT, 'element'),
  'a page in one language': () =>
    setting(
      PAGE,
      'document',
      {
        variesByCulture: true,
        properties: FIELDS().map((p) => ({ ...p, variesByCulture: true })),
      },
      DANISH,
    ),
  'a page, its composition taken off': () => composed('the composition off'),
  'a page, the field taken from its composition': () => composed('the field from it'),
}

const body = (at: Setting, extra: string) => {
  const cultures = at.culture ? [english, at.culture] : [null]
  const said = (alias: string, value: string, culture: string | null) => ({
    alias,
    culture,
    segment: null,
    value,
  })
  return {
    [at.of.ref]: { id: at.type },
    parent: null,
    values: [
      ...cultures.map((c) => said('words', 'Kept', c)),
      ...cultures.map((c) => said('extra', c === at.culture ? extra : 'As in Main', c)),
    ],
    variants: cultures.map((culture) => ({ culture, segment: null, name: s.fresh('Item') })),
  }
}
const extraOf = async (at: Setting, key: string, workspace?: string) =>
  (await s.read<{ values: Value[] }>(`/${at.item}/${key}`, workspace)).values.find(
    (v) => v.alias === 'extra' && v.culture === at.culture,
  )?.value
/** An item with a value typed for `extra` in the workspace: Main's, or one made there. */
async function typed(at: Setting, workspace: string, made: boolean): Promise<string> {
  if (made) return s.keyOf(await s.ok('POST', `/${at.item}`, body(at, TYPED), workspace))
  const key = s.keyOf(await s.ok('POST', `/${at.item}`, body(at, 'As in Main')))
  const now = await s.read<object>(`/${at.item}/${key}`, workspace)
  const { values, variants } = body(at, TYPED)
  await s.ok('PUT', `/${at.item}/${key}`, { ...now, values, variants }, workspace)
  return key
}

const defined = (workspace: string) => makeData(s, workspace)
const described = async (workspace: string, at: Setting) => {
  const own = await typeAt(at.of, at.type, workspace)
  await s.ok('PUT', `/${at.of.path}/${at.type}`, { ...own, description: 'Told apart' }, workspace)
}
/** What the workspace does before the field goes from Main, and after. */
const ORDERS: Record<
  string,
  {
    before?(workspace: string, at: Setting): Promise<unknown>
    after?(workspace: string): Promise<unknown>
  }
> = {
  'with no definition saved': {},
  'with one saved before': { before: defined },
  'its type changed before': { before: described },
  'its type changed before, and one saved after': { before: described, after: defined },
  'with one saved after': { after: defined },
  'with one saved before and after': { before: defined, after: defined },
  'updated from Main after': {
    after: (here) => s.ok('POST', `${WORKSPACES}/${here}/update`, {}),
  },
  'with one saved before, and updated from Main after': {
    before: defined,
    after: (here) => s.ok('POST', `${WORKSPACES}/${here}/update`, {}),
  },
  'a file both changed settled after': {
    async before(here) {
      const shared = await makeType(s, PAGE)
      const main = await typeAt(PAGE, shared)
      settling.set(here, main.alias as string)
      await s.ok(
        'PUT',
        `/document-type/${shared}`,
        { ...(await typeAt(PAGE, shared, here)), name: s.fresh('Theirs') },
        here,
      )
      await s.ok('PUT', `/document-type/${shared}`, { ...main, name: s.fresh('Ours') })
    },
    after: (here) =>
      s.ok('POST', `${WORKSPACES}/${here}/files/resolve`, {
        path: `components/content-types/${settling.get(here)}.type.ts`,
        side: 'mine',
      }),
  },
}
const EITHER = [
  'with no definition saved',
  'with one saved after',
  'its type changed before',
  'its type changed before, and one saved after',
]
const settling = new Map<string, string>()

/** Asked for by name and shown until then; accepted, kept with the field and back with it. */
async function askedAndKept(at: Setting, here: string, key: string): Promise<void> {
  const diff = await s.read(`${WORKSPACES}/${here}/changes/diff?page=${key}`)
  expect(JSON.stringify(diff)).toContain(TYPED)
  expect(await accepting(here)).toMatch(/^409 .*extra was removed from its type/s)
  expect(await accepting(here, REMOVED)).toMatch(/^200 /)
  expect(await extraOf(at, key)).toBeUndefined()
  await at.restore()
  expect(await extraOf(at, key)).toBe(TYPED)
}

describe(`a value for a field Main removed (${dialectUnderTest})`, () => {
  for (const [what, from] of Object.entries(SETTINGS))
    for (const made of [false, true])
      for (const [order, { before, after }] of Object.entries(ORDERS)) {
        // Each order is tried on a page; the rest on the two that differ.
        if (what !== 'a page' && !EITHER.includes(order)) continue
        test(`${what} ${made ? 'made' : 'changed'} there, ${order}`, async () => {
          const at = await from()
          const here = await s.opened()
          await before?.(here, at)
          const key = await typed(at, here, made)
          await at.remove()
          await after?.(here)
          await askedAndKept(at, here, key)
        })
      }
})

describe(`a value for a field Main has not removed is not asked about (${dialectUnderTest})`, () => {
  for (const main of ['Main has it still', 'Main removed it after'])
    test(`the workspace removed it itself, and ${main}`, async () => {
      const at = await setting(PAGE, 'document')
      const here = await s.opened()
      const key = await typed(at, here, false)
      const own = await typeAt(PAGE, at.type, here)
      await s.ok('PUT', `/document-type/${at.type}`, without(own, 'extra'), here)
      if (main === 'Main removed it after') {
        await at.remove()
        await defined(here)
      }
      expect(await accepting(here)).toMatch(/^200 /)
      expect(await extraOf(at, key)).toBeUndefined()
    })

  test('the workspace added it, to the type or with a composition', async () => {
    const at = await setting(PAGE, 'document')
    const part = await makeType(s, PAGE, undefined, { properties: [property('lent', 'Lent')] })
    const here = await s.opened()
    const own = await typeAt(PAGE, at.type, here)
    const next = {
      ...own,
      properties: [...own.properties, { ...property('added', 'Added'), sortOrder: 2 }],
      compositions: [{ documentType: { id: part }, compositionType: 'Composition' }],
    }
    await s.ok('PUT', `/document-type/${at.type}`, next, here)
    const sent = body(at, TYPED)
    const more = ['added', 'lent'].map((alias) => ({
      alias,
      culture: null,
      segment: null,
      value: alias,
    }))
    const key = s.keyOf(
      await s.ok('POST', '/document', { ...sent, values: [...sent.values, ...more] }, here),
    )
    expect(await accepting(here)).toMatch(/^200 /)
    const { values } = await s.read<{ values: Value[] }>(`/document/${key}`)
    expect(values.map((v) => v.alias).sort()).toEqual(['added', 'extra', 'lent', 'words'])
  })

  test('the workspace took its composition off', async () => {
    const at = await composed('the composition off')
    const here = await s.opened()
    const key = await typed(at, here, false)
    const own = await typeAt(PAGE, at.type, here)
    await s.ok('PUT', `/document-type/${at.type}`, { ...own, compositions: [] }, here)
    expect(await accepting(here)).toMatch(/^200 /)
    expect(await extraOf(at, key)).toBeUndefined()
    await at.restore()
    expect(await extraOf(at, key)).toBe(TYPED)
  })

  test('the workspace added it, and removed it', async () => {
    const at = await setting(PAGE, 'document')
    const here = await s.opened()
    const own = await typeAt(PAGE, at.type, here)
    const added = [...own.properties, { ...property('added', 'Added'), sortOrder: 2 }]
    await s.ok('PUT', `/document-type/${at.type}`, { ...own, properties: added }, here)
    const sent = body(at, TYPED)
    const more = { alias: 'added', culture: null, segment: null, value: 'Added' }
    const key = s.keyOf(
      await s.ok('POST', '/document', { ...sent, values: [...sent.values, more] }, here),
    )
    await s.ok('PUT', `/document-type/${at.type}`, own, here)
    expect(await accepting(here)).toMatch(/^200 /)
    expect(await extraOf(at, key)).toBe(TYPED)
  })

  test('Main removed it, and the workspace gave it back', async () => {
    const at = await setting(PAGE, 'document')
    const was = await typeAt(PAGE, at.type)
    const here = await s.opened()
    const key = await typed(at, here, false)
    await at.remove()
    await defined(here)
    const own = await typeAt(PAGE, at.type, here)
    const properties = [...own.properties, ...was.properties.filter((p) => p.alias === 'extra')]
    await s.ok('PUT', `/document-type/${at.type}`, { ...own, properties }, here)
    expect(await accepting(here)).toMatch(/^200 /)
    expect(await extraOf(at, key)).toBe(TYPED)
  })

  test('a value nobody typed there', async () => {
    const at = await setting(PAGE, 'document')
    const here = await s.opened()
    const key = s.keyOf(await s.ok('POST', '/document', body(at, 'As in Main')))
    const now = await s.read<{ values: Value[] }>(`/document/${key}`, here)
    const values = now.values.map((v) => (v.alias === 'words' ? { ...v, value: 'New' } : v))
    await s.ok('PUT', `/document/${key}`, { ...now, values }, here)
    await at.remove()
    await defined(here)
    expect(await accepting(here)).toMatch(/^200 /)
    await at.restore()
    expect(await extraOf(at, key)).toBe('As in Main')
  })
})
