/**
 * Story 1337: a field sent in a group or tab that its type doesn't have is refused by name, and
 * what the back office's type screen sends is taken.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { fieldInNoGroup } from '../packages/api-management/src/handlers/type-groups.ts'
import { dialectUnderTest } from './support/db.ts'
import { makeType, PAGE, property, type TypeKind } from './support/workspace-definition-tries.ts'
import { type OperationsSite, operationsSite } from './support/workspace-operations.ts'

const KINDS: Record<string, TypeKind> = {
  page: PAGE,
  'block or Library': { ...PAGE, element: true },
  media: {
    ...PAGE,
    path: 'media-type',
    T: 'MediaType',
    ref: 'mediaType',
    allowed: 'allowedMediaTypes',
  },
  member: { ...PAGE, path: 'member-type', ref: 'memberType', allowed: 'allowedMemberTypes' },
}

interface Group {
  id: string
  parent: { id: string } | null
  name: string
  type: string
  sortOrder: number
}
type Field = Omit<ReturnType<typeof property>, 'container'> & { container: { id: string } | null }
type Type = Record<string, unknown> & { containers: Group[]; properties: Field[] }

const group = (name: string, parent: string | null = null, type = 'Group'): Group => ({
  id: crypto.randomUUID(),
  parent: parent ? { id: parent } : null,
  name,
  type,
  sortOrder: 0,
})
const field = (name: string, container: string | null): Field => ({
  ...property(name.toLowerCase(), name),
  sortOrder: 1,
  container: container ? { id: container } : null,
})

let s: OperationsSite
beforeAll(async () => {
  s = await operationsSite()
})
afterAll(() => s.close())

const PLACES = ['made in a workspace', 'of Main’s, in a workspace', 'in Main'] as const

const TRIED = Object.entries(KINDS).flatMap(([kind, of]) =>
  // No workspace holds member types.
  (kind === 'member' ? (['in Main'] as const) : PLACES).map((where) => ({ kind, of, where })),
)

for (const { kind, of, where } of TRIED)
  describe(`the group of a field of a ${kind} type ${where} (${dialectUnderTest}, story 1337)`, () => {
    const place = async () => (where === 'in Main' ? undefined : await s.opened())
    const made = (here?: string, more?: Record<string, unknown>) =>
      makeType(s, of, where === 'made in a workspace' ? here : undefined, more)
    const readAt = (key: string, here?: string) => s.read<Type>(`/${of.path}/${key}`, here)
    const put = (key: string, type: Type, here?: string) =>
      s.send('PUT', `/${of.path}/${key}`, type, here)
    const taken = async (answer: Response) =>
      expect(answer.status, await answer.clone().text()).toBeLessThan(300)
    /** The name of the group each field is in. */
    const groupsOf = ({ containers, properties }: Type) =>
      Object.fromEntries(
        properties.map((p) => [
          p.name,
          containers.find((c) => c.id === p.container?.id)?.name ?? null,
        ]),
      )
    const refused = async (answer: Response, name: string, id: string) => {
      const text = await answer.text()
      expect(answer.status, text).toBe(400)
      expect(text).toContain(name)
      expect(text).toContain(id)
    }

    test('a group it does not have is refused, naming both, and nothing is saved', async () => {
      const here = await place()
      const key = await made(here)
      const was = await readAt(key, here)
      const gone = crypto.randomUUID()
      const properties = [...was.properties, field('Extra', gone)]
      await refused(await put(key, { ...was, name: 'Changed', properties }, here), 'Extra', gone)
      expect(await readAt(key, here)).toEqual(was)
    })

    test('and so is a new type with one', async () => {
      const here = await place()
      const like = await readAt(await made(here), here)
      const [id, gone] = [crypto.randomUUID(), crypto.randomUUID()]
      const answer = await s.send(
        'POST',
        `/${of.path}`,
        {
          ...like,
          id,
          alias: `new${id.slice(0, 8)}`,
          name: 'New',
          properties: [field('Extra', gone)],
        },
        here,
      )
      await refused(answer, 'Extra', gone)
      const read = await s.send('GET', `/${of.path}/${id}`, undefined, here)
      await read.text()
      expect(read.status).toBe(404)
    })

    test('a tab it had, and a group of that tab, are refused once they are gone', async () => {
      const here = await place()
      const tab = group('Tab', null, 'Tab')
      const inner = group('Inner', tab.id)
      const key = await made(here, { containers: [tab, inner] })
      const had = await readAt(key, here)
      await taken(await put(key, { ...had, containers: [] }, here))
      const was = await readAt(key, here)
      expect([had.containers.length, was.containers.length]).toEqual([2, 0])
      for (const { id, type } of had.containers) {
        const properties = [...was.properties, field(type, id)]
        await refused(await put(key, { ...was, properties }, here), type, id)
      }
      expect(await readAt(key, here)).toEqual(was)
    })

    test('a new tab, its group and a field in each are taken in one save, and one in none', async () => {
      const here = await place()
      const key = await made(here)
      const was = await readAt(key, here)
      const tab = group('Tab', null, 'Tab')
      const inner = group('Inner', tab.id)
      const properties = [...was.properties, field('Above', tab.id), field('Extra', inner.id)]
      await taken(await put(key, { ...was, containers: [tab, inner], properties }, here))
      expect(groupsOf(await readAt(key, here))).toEqual({
        Words: null,
        Above: 'Tab',
        Extra: 'Inner',
      })
    })

    test('a group renamed and moved to another tab keeps its field', async () => {
      const here = await place()
      const [one, two] = [group('One', null, 'Tab'), group('Two', null, 'Tab')]
      const inner = group('Inner', one.id)
      const key = await made(here, {
        containers: [one, two, inner],
        properties: [field('Extra', inner.id)],
      })
      const was = await readAt(key, here)
      const to = was.containers.find((c) => c.name === 'Two') as Group
      const containers = was.containers.map((c) =>
        c.name === 'Inner' ? { ...c, name: 'Moved', parent: { id: to.id } } : c,
      )
      await taken(await put(key, { ...was, containers }, here))
      const now = await readAt(key, here)
      expect(groupsOf(now)).toEqual({ Extra: 'Moved' })
      expect(now.containers.find((c) => c.name === 'Moved')?.parent?.id).toBe(to.id)
    })

    test('a group of its own left out with its field still in it is taken, as before', async () => {
      const here = await place()
      const inner = group('Inner')
      const key = await made(here, {
        containers: [inner],
        properties: [field('Extra', inner.id)],
      })
      await taken(await put(key, { ...(await readAt(key, here)), containers: [] }, here))
      expect(groupsOf(await readAt(key, here))).toEqual({ Extra: null })
    })

    test('a field in a composition’s group is taken with a copy of the group, as the type screen sends it', async () => {
      const here = await place()
      const theirs = group('Shared')
      const part = await made(here, {
        containers: [theirs],
        properties: [field('Lent', theirs.id)],
      })
      const key = await made(here, {
        compositions: [{ [of.ref]: { id: part }, compositionType: 'Composition' }],
      })
      const was = await readAt(key, here)
      const [lent] = (await readAt(part, here)).containers as [Group]
      const own = { ...lent, id: crypto.randomUUID() }
      const withExtra = (id: string) => [...was.properties, field('Extra', id)]
      await taken(
        await put(key, { ...was, containers: [own], properties: withExtra(own.id) }, here),
      )
      expect(groupsOf(await readAt(key, here))).toEqual({ Words: null, Extra: 'Shared' })
      await refused(
        await put(key, { ...was, properties: withExtra(lent.id) }, here),
        'Extra',
        lent.id,
      )
    })
  })

describe('which field is in no group', () => {
  const at = (containerKey: string | null, name = 'Extra') => ({
    alias: 'extra',
    name,
    containerKey,
  })
  const [a, b] = [{ key: 'a' }, { key: 'b' }]
  const cases: Array<
    [string, ReturnType<typeof at>[], Array<{ key: string }>, Array<{ key: string }>, string[]]
  > = [
    ['none sent', [], [], [], []],
    ['in no group', [at(null)], [], [], []],
    ['in one sent', [at('a')], [a], [], []],
    ['in one it has and the save leaves out', [at('a')], [], [a], []],
    ['in neither', [at('a'), at('c')], [a], [b], ['"Extra"', ': c.']],
    ['with no name', [at('c', '')], [a], [], ['"extra"', ': c.']],
  ]
  test.each(cases)('%s', (_, properties, containers, had, says) => {
    const why = fieldInNoGroup({ properties, containers }, had)
    if (says.length === 0) expect(why).toBeUndefined()
    for (const part of says) expect(why).toContain(part)
  })
})
