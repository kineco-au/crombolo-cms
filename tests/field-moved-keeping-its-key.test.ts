/**
 * Story 928: a field moved from one type to another with the key it has is moved, with what was
 * written in it, in Main and in a workspace; one that two types claim is refused by name.
 */

import { afterAll, beforeEach, describe, expect, test } from 'bun:test'
import { aboutMain } from './support/about-main.ts'
import { dialectUnderTest } from './support/db.ts'
import { makeType, PAGE, property, type TypeKind } from './support/workspace-definition-tries.ts'
import { type OperationsSite, operationsSite, WORKSPACES } from './support/workspace-operations.ts'

const ELEMENT: TypeKind = { ...PAGE, element: true }
const MEDIA: TypeKind = {
  ...PAGE,
  path: 'media-type',
  T: 'MediaType',
  ref: 'mediaType',
  allowed: 'allowedMediaTypes',
}
const MEMBER: TypeKind = {
  ...PAGE,
  path: 'member-type',
  ref: 'memberType',
  allowed: 'allowedMemberTypes',
}
const REMOVED = 'value-on-removed-property'
const WRITTEN = 'As in Main'
const TYPED = 'Typed in the workspace'
const NUMERIC = '2e6d3631-066e-44b8-aec4-96f09099b2b5'

let s: OperationsSite
let tried = 0
/** A site of its own for every ten: a workspace builds all the types made before it. */
beforeEach(async () => {
  if (tried++ % 10 > 0) return
  await s?.close()
  s = await operationsSite()
})
afterAll(() => s.close())

type Property = ReturnType<typeof property>
type Type = Record<string, unknown> & { name: string; properties: Property[] }
interface Value {
  alias: string
  value: unknown
}

const EXTRA = () => ({ ...property('extra', 'Extra'), sortOrder: 1 })
const typeAt = (of: TypeKind, key: string, workspace?: string) =>
  s.read<Type>(`/${of.path}/${key}`, workspace)
const itemKind = (of: TypeKind) =>
  of.element ? 'element' : of.path === 'media-type' ? 'media' : 'document'

/** Two types, `extra` on the first, and an item of the type whose items have it. */
interface Setting {
  of: TypeKind
  from: string
  into: string
  /** The type items are made of, where the move is within it; else the first. */
  item: string
  /** Its items have the field before and after. */
  shared: boolean
}
async function between(of: TypeKind, how: 'two types' | 'to composition' | 'to type') {
  const words = property('words', 'Words')
  const lent = property('lent', 'Lent')
  if (how === 'two types') {
    const from = await makeType(s, of, undefined, { properties: [words, EXTRA()] })
    return { of, from, into: await makeType(s, of), item: from, shared: false }
  }
  const up = how === 'to type'
  const part = await makeType(s, of, undefined, { properties: up ? [lent, EXTRA()] : [lent] })
  const type = await makeType(s, of, undefined, {
    properties: up ? [words] : [words, EXTRA()],
    compositions: [{ [of.ref]: { id: part }, compositionType: 'Composition' }],
  })
  return up
    ? { of, from: part, into: type, item: type, shared: true }
    : { of, from: type, into: part, item: type, shared: true }
}
const SETTINGS: Record<string, () => Promise<Setting>> = {
  'a page type to another': () => between(PAGE, 'two types'),
  'a page type to its composition': () => between(PAGE, 'to composition'),
  'a composition to its page type': () => between(PAGE, 'to type'),
  'a block type to another': () => between(ELEMENT, 'two types'),
  'a media type to another': () => between(MEDIA, 'two types'),
  'a media type to its composition': () => between(MEDIA, 'to composition'),
  'a composition to its media type': () => between(MEDIA, 'to type'),
  'a member type to another': () => between(MEMBER, 'two types'),
  'a member type to its composition': () => between(MEMBER, 'to composition'),
}

const remove = async (at: Setting, workspace?: string, type = at.from) => {
  const now = await typeAt(at.of, type, workspace)
  const properties = now.properties.filter((p) => p.alias !== 'extra')
  await s.ok('PUT', `/${at.of.path}/${type}`, { ...now, properties }, workspace)
}
const extraFrom = async (at: Setting, workspace?: string) =>
  (await typeAt(at.of, at.from, workspace)).properties.find((p) => p.alias === 'extra') as Property
const added = async (at: Setting, field: Property, workspace?: string, type = at.into) => {
  const now = await typeAt(at.of, type, workspace)
  return { ...now, properties: [...now.properties, { ...field, container: null, sortOrder: 5 }] }
}
const add = async (at: Setting, field: Property, workspace?: string, type = at.into) =>
  void (await s.ok(
    'PUT',
    `/${at.of.path}/${type}`,
    await added(at, field, workspace, type),
    workspace,
  ))
const move = async (at: Setting, workspace?: string) => {
  const field = await extraFrom(at, workspace)
  await remove(at, workspace)
  await add(at, field, workspace)
  return field
}
/** It is on the second type with the key it had, and not on the first. */
const isMoved = async (at: Setting, field: Property, workspace?: string) => {
  const [from, into] = [
    await typeAt(at.of, at.from, workspace),
    await typeAt(at.of, at.into, workspace),
  ]
  expect(from.properties.map((p) => p.alias)).not.toContain('extra')
  expect(into.properties.filter((p) => p.alias === 'extra').map((p) => p.id)).toEqual([field.id])
}

const body = (at: Setting, extra: string) => ({
  [at.of.ref]: { id: at.item },
  parent: null,
  values: [
    { alias: 'words', culture: null, segment: null, value: 'Kept' },
    { alias: 'extra', culture: null, segment: null, value: extra },
  ],
  variants: [{ culture: null, segment: null, name: s.fresh('Item') }],
})
const made = async (at: Setting, workspace?: string, extra = WRITTEN) =>
  s.keyOf(await s.ok('POST', `/${itemKind(at.of)}`, body(at, extra), workspace))
const change = async (
  at: Setting,
  key: string,
  alias: string,
  value: string,
  workspace?: string,
) => {
  const now = await s.read<{ values: Value[] }>(`/${itemKind(at.of)}/${key}`, workspace)
  const rest = now.values.filter((v) => v.alias !== alias)
  const values = [...rest, { alias, culture: null, segment: null, value }]
  await s.ok('PUT', `/${itemKind(at.of)}/${key}`, { ...now, values }, workspace)
}
const writtenIn = async (at: Setting, key: string, workspace?: string) =>
  (await s.read<{ values: Value[] }>(`/${itemKind(at.of)}/${key}`, workspace)).values.find(
    (v) => v.alias === 'extra',
  )?.value
const accepting = async (workspace: string, ...accept: string[]) => {
  const answer = await s.send('POST', `${WORKSPACES}/${workspace}/publish`, {
    accept: ['property-retired', ...accept],
  })
  return `${answer.status} ${await answer.text()}`
}

describe(`a field moved with its key (${dialectUnderTest})`, () => {
  for (const [what, setting] of Object.entries(SETTINGS)) {
    const places = what.includes('member') ? ['Main'] : ['Main', 'a workspace']
    for (const place of places) {
      test(`from ${what}, in ${place}: removed, then added`, async () => {
        const at = await setting()
        const key = at.of === MEMBER ? undefined : await made(at)
        const here = place === 'Main' ? undefined : await s.opened()
        const field = await move(at, here)
        await isMoved(at, field, here)
        if (here) {
          if (key) expect(await writtenIn(at, key, here)).toBe(at.shared ? WRITTEN : undefined)
          await s.publish(here)
          await isMoved(at, field)
        }
        if (!key) return
        // Its items have it still where they are composed of both; else it is kept, unseen.
        expect(await writtenIn(at, key)).toBe(at.shared ? WRITTEN : undefined)
        if (at.shared) return
        await change(at, key, 'words', 'Changed')
        const back = { ...at, from: at.into, into: at.from }
        await move(back)
        await isMoved(back, field)
        expect(await writtenIn(at, key)).toBe(WRITTEN)
      })
      test(`from ${what}, in ${place}: added while the first has it`, async () => {
        const at = await setting()
        const here = place === 'Main' ? undefined : await s.opened()
        const field = await extraFrom(at, here)
        const both = await Promise.all([at.from, at.into].map((t) => typeAt(at.of, t, here)))
        const next = await added(at, field, here)
        const path = `/${at.of.path}/${at.into}`
        const says = `"Extra" is on "${both[0]?.name}". Take it off there first.`
        await s.refused(JSON.stringify(says).slice(1, -1), 'PUT', path, next, here)
        expect(await Promise.all([at.from, at.into].map((t) => typeAt(at.of, t, here)))).toEqual(
          both,
        )
        await remove(at, here)
        await s.ok('PUT', path, next, here)
        await isMoved(at, field, here)
        if (!here) return
        await s.publish(here)
        await isMoved(at, field)
      })
    }
  }

  test('a new type that claims another’s field is refused, and is not made', async () => {
    const at = await between(PAGE, 'two types')
    const field = await extraFrom(at)
    const id = crypto.randomUUID()
    const type = await typeAt(PAGE, at.into)
    const next = { ...type, id, alias: `${type.alias}New`, name: 'New', properties: [field] }
    await s.refused('Take it off there first.', 'POST', '/document-type', next)
    expect(await s.status(`/document-type/${id}`)).toBe(404)
    await remove(at)
    await s.ok('POST', '/document-type', next)
    await isMoved({ ...at, into: id }, field)
  })

  test('from a type that was deleted', async () => {
    const at = await between(PAGE, 'two types')
    const field = await extraFrom(at)
    await s.ok('DELETE', `/document-type/${at.from}`)
    await add(at, field)
    const into = await typeAt(PAGE, at.into)
    expect(into.properties.map((p) => p.id)).toContain(field.id)
  })

  for (const place of ['Main', 'a workspace']) {
    test(`in ${place}, to a type that had one of its name, whose values are kept`, async () => {
      const at = await between(PAGE, 'two types')
      const own = EXTRA()
      const here = place === 'Main' ? undefined : await s.opened()
      await add(at, own)
      const there = { ...at, item: at.into }
      const key = await made(there, undefined, 'Its own')
      await remove(at, undefined, at.into)
      if (here) await s.ok('POST', `${WORKSPACES}/${here}/update`, {})
      const field = await move(at, here)
      await isMoved(at, field, here)
      if (here) await s.publish(here)
      await isMoved(at, field)
      expect(await writtenIn(there, key)).toBeUndefined()
      await remove(at, undefined, at.into)
      await add(at, own)
      expect((await typeAt(PAGE, at.into)).properties.map((p) => p.id)).toContain(own.id)
      expect(await writtenIn(there, key)).toBe('Its own')
    })
    test(`in ${place}, in the place of one of its name`, async () => {
      aboutMain('1119')
      const at = await between(PAGE, 'two types')
      await add(at, EXTRA())
      const here = place === 'Main' ? undefined : await s.opened()
      const field = await extraFrom(at, here)
      await remove(at, here)
      const now = await typeAt(PAGE, at.into, here)
      const properties = [...now.properties.filter((p) => p.alias !== 'extra'), field]
      await s.ok('PUT', `/document-type/${at.into}`, { ...now, properties }, here)
      await isMoved(at, field, here)
      if (here) await s.publish(here)
      await isMoved(at, field)
    })
    test(`in ${place}, with the group it is in, which the first still has`, async () => {
      aboutMain('1119')
      const group = {
        id: crypto.randomUUID(),
        parent: null,
        name: 'Details',
        type: 'Group',
        sortOrder: 0,
      }
      const held = { container: { id: group.id } }
      const from = await makeType(s, PAGE, undefined, {
        containers: [group],
        properties: [
          { ...property('words', 'Words'), ...held },
          { ...EXTRA(), ...held },
        ],
      })
      const at = { of: PAGE, from, into: await makeType(s, PAGE), item: from, shared: false }
      const here = place === 'Main' ? undefined : await s.opened()
      const field = await extraFrom(at, here)
      await remove(at, here)
      const now = await typeAt(PAGE, at.into, here)
      for (const _ of [1, 2])
        await s.ok(
          'PUT',
          `/document-type/${at.into}`,
          { ...now, containers: [group], properties: [...now.properties, field] },
          here,
        )
      const grouped = async (workspace?: string) => {
        for (const [type, alias] of [[at.from, 'words'] as const, [at.into, 'extra'] as const]) {
          const { containers, properties } = await s.read<{
            containers: Array<{ id: string; name: string }>
            properties: Array<{ alias: string; container: { id: string } | null }>
          }>(`/document-type/${type}`, workspace)
          expect(containers.map((c) => c.name)).toEqual(['Details'])
          expect(properties.find((p) => p.alias === alias)?.container?.id).toBe(
            containers[0]?.id as string,
          )
        }
      }
      await grouped(here)
      if (here) await s.publish(here)
      await grouped()
    })
  }

  test('where the site keeps it as it moves and becomes another data type', async () => {
    const at = await between(PAGE, 'to composition')
    const field = await extraFrom(at)
    await remove(at)
    await add(at, { ...field, dataType: { id: NUMERIC } })
    await isMoved(at, field)
    expect((await typeAt(PAGE, at.into)).properties.at(-1)?.dataType.id).toBe(NUMERIC)
  })
})

describe(`a workspace open as a field is moved (${dialectUnderTest})`, () => {
  const HOWS = {
    'with no definition saved': undefined,
    'with one saved after': 'after',
    'its type changed before': 'before',
  } as const
  const described = async (at: Setting, here: string) => {
    const own = await typeAt(at.of, at.item, here)
    await s.ok('PUT', `/${at.of.path}/${at.item}`, { ...own, description: 'Told apart' }, here)
  }
  const other = (here: string) => makeType(s, PAGE, here)
  const MOVES = Object.entries(SETTINGS).filter(([what]) => !what.includes('member'))
  for (const [what, setting] of MOVES)
    for (const [how, when] of Object.entries(HOWS)) {
      if (when && what.includes('media')) continue
      test(`from ${what}, ${how}: what was typed is there, or asked about`, async () => {
        const at = await setting()
        const key = await made(at)
        const here = await s.opened()
        if (when === 'before') await described(at, here)
        await change(at, key, 'extra', TYPED, here)
        const first = await s.opened()
        const field = await move(at, first)
        await s.publish(first)
        if (when === 'after') await other(here)
        if (at.shared) {
          expect(await accepting(here)).toMatch(/^200 /)
          expect(await writtenIn(at, key)).toBe(TYPED)
          return isMoved(at, field)
        }
        const diff = await s.read(`${WORKSPACES}/${here}/changes/diff?page=${key}`)
        expect(JSON.stringify(diff)).toContain(TYPED)
        expect(await accepting(here)).toMatch(/^409 .*extra was removed from its type/s)
        expect(await accepting(here, REMOVED)).toMatch(/^200 /)
        await isMoved(at, field)
        expect(await writtenIn(at, key)).toBeUndefined()
        await move({ ...at, from: at.into, into: at.from })
        expect(await writtenIn(at, key)).toBe(TYPED)
      })
    }

  for (const what of ['a page type to another', 'a page type to its composition'])
    test(`from ${what}: the workspace moves it itself, and is not asked`, async () => {
      const at = await (SETTINGS[what] as () => Promise<Setting>)()
      const key = await made(at)
      const here = await s.opened()
      await change(at, key, 'extra', TYPED, here)
      await move(at, here)
      expect(await writtenIn(at, key, here)).toBe(at.shared ? TYPED : undefined)
      expect(await accepting(here)).toMatch(/^200 /)
      if (!at.shared) await move({ ...at, from: at.into, into: at.from })
      expect(await writtenIn(at, key)).toBe(TYPED)
    })

  for (const what of ['a page type to another', 'a page type to its composition'])
    test(`from ${what}: published together with one that typed in it`, async () => {
      const at = await (SETTINGS[what] as () => Promise<Setting>)()
      const key = await made(at)
      const [first, here] = [await s.opened(), await s.opened()]
      await change(at, key, 'extra', TYPED, here)
      const field = await move(at, first)
      const together = async (...accept: string[]) => {
        const answer = await s.send('POST', `${WORKSPACES}/publish`, {
          workspaces: [first, here],
          accept: ['property-retired', ...accept],
        })
        return `${answer.status} ${await answer.text()}`
      }
      if (!at.shared) expect(await together()).toMatch(/^409 .*extra was removed/s)
      expect(await together(...(at.shared ? [] : [REMOVED]))).toMatch(/^200 /)
      await isMoved(at, field)
      if (!at.shared) await move({ ...at, from: at.into, into: at.from })
      expect(await writtenIn(at, key)).toBe(TYPED)
    })

  test('two workspaces move it to different types: the second is refused by name', async () => {
    const at = await between(PAGE, 'two types')
    const third = await makeType(s, PAGE)
    const [first, second] = [await s.opened(), await s.opened()]
    const field = await move(at, first)
    await move({ ...at, into: third }, second)
    await s.publish(first)
    const said = await accepting(second)
    expect(said).toMatch(/^409 /)
    expect(said).toContain('.extra')
    await isMoved(at, field)
    expect((await typeAt(PAGE, third)).properties.map((p) => p.alias)).toEqual(['words'])
  })

  test('one made again where the workspace has it is moved there, with its value', async () => {
    const at = await between(PAGE, 'to composition')
    const key = await made(at)
    await remove(at)
    const here = await s.opened()
    await add(at, EXTRA(), here, at.from)
    expect(await writtenIn(at, key, here)).toBe(WRITTEN)
    await move(at, here)
    expect(await writtenIn(at, key, here)).toBe(WRITTEN)
    await s.publish(here)
    expect(await writtenIn(at, key)).toBe(WRITTEN)
    const [from, into] = [await typeAt(PAGE, at.from), await typeAt(PAGE, at.into)]
    expect(from.properties.map((p) => p.alias)).toEqual(['words'])
    expect(into.properties.map((p) => p.alias)).toEqual(['lent', 'extra'])
  })
})
