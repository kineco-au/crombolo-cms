/**
 * Story 967: several workspaces published together refuse, or ask about, what publishing them one
 * after the other in that order would: every pair of these is tried both ways.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { dialectUnderTest } from './support/db.ts'
import { V1 } from './support/harness.ts'
import { inMain } from './support/in-main.ts'
import { timeHeldInWorkspace } from './support/page-times.ts'
import {
  type ContentKind,
  type OperationsSite,
  operationsSite,
  WORKSPACES,
} from './support/workspace-operations.ts'

const ACCEPT = ['page-deleted', 'dictionary-item-removed']

let s: OperationsSite
beforeAll(async () => {
  s = await operationsSite()
})
afterAll(() => s.close())

interface Item {
  key: string
  /** What it is in, and what is beside it there. */
  home: string | null
  beside: string
  /** Where each of the two moves it. */
  places: [string, string]
}
type Act = (item: Item, workspace: string, which: 0 | 1) => Promise<unknown>

const inHours = (n: number) => new Date(Date.now() + n * 3_600_000).toISOString()

const acts = (kind: ContentKind): Record<string, Act> => ({
  edit: ({ key }, ws, n) => s.change(kind, key, `Edited ${n}`, ws),
  bin: ({ key }, ws) => s.ok('PUT', `/${kind}/${key}/move-to-recycle-bin`, undefined, ws),
  delete: ({ key }, ws) => s.ok('DELETE', `/${kind}/${key}`, undefined, ws),
  move: ({ key, places }, ws, n) =>
    s.ok('PUT', `/${kind}/${key}/move`, { target: { id: places[n] } }, ws),
  ...(kind === 'element'
    ? {}
    : {
        order: ({ key, home, beside }: Item, ws: string, n: 0 | 1) =>
          s.ok(
            'PUT',
            `/${kind}/sort`,
            {
              parent: home ? { id: home } : null,
              sorting: (n === 0 ? [beside, key] : [key, beside]).map((id, sortOrder) => ({
                id,
                sortOrder,
              })),
            },
            ws,
          ),
      }),
  ...(kind === 'media'
    ? {}
    : {
        'take down': ({ key }: Item, ws: string) =>
          s.ok('PUT', `/${kind}/${key}/unpublish`, { cultures: null }, ws),
      }),
  ...(kind === 'document'
    ? {
        // Kept from before a workspace went live whole, or brought by another site's.
        time: ({ key }: Item, ws: string, n: 0 | 1) =>
          timeHeldInWorkspace(s.db, ws, key, inHours(5 + n), null, 'unpublish'),
      }
    : {}),
})

/** What stands in the way of a publish; none where it can go. */
async function blockersOf(answer: Response): Promise<string[]> {
  const body = (await answer.json()) as { blockers?: string[] }
  expect([200, 409], JSON.stringify(body)).toContain(answer.status)
  if (answer.status === 200) return []
  expect(body.blockers?.length, JSON.stringify(body)).toBeGreaterThan(0)
  return body.blockers as string[]
}
const together = async (workspaces: string[], rehearse: boolean, accept: string[] = ACCEPT) =>
  blockersOf(await s.send('POST', `${WORKSPACES}/publish`, { workspaces, rehearse, accept }))
const alone = async (workspace: string, rehearse: boolean, accept: string[] = ACCEPT) =>
  blockersOf(await s.send('POST', `${WORKSPACES}/${workspace}/publish`, { rehearse, accept }))

/** Two workspaces, tried together and then one after the other: what each way said. */
async function bothWays(
  first: (ws: string) => Promise<unknown>,
  second: (ws: string) => Promise<unknown>,
  main: () => Promise<unknown>,
) {
  const names = [s.fresh('First'), s.fresh('Second')] as const
  const [a, b] = [await s.opened(names[0]), await s.opened(names[1])]
  await first(a)
  await second(b)
  const before = await main()
  const preview = await together([a, b], true)
  expect(await main()).toEqual(before)
  if (preview.length > 0) {
    expect(await together([a, b], false)).toEqual(preview)
    expect(await main()).toEqual(before)
    for (const says of preview) for (const name of names) expect(says).toContain(`"${name}"`)
  }
  expect(await alone(a, false)).toEqual([])
  return { preview, after: await alone(b, true) }
}

async function itemOf(kind: ContentKind): Promise<Item> {
  const folder = async (name: string) => {
    if (kind !== 'element') return s.item(kind, 'untouched', '', null, name)
    const id = crypto.randomUUID()
    await s.ok('POST', '/element/folder', { id, name, parent: null })
    return id
  }
  return inMain(s.h, async () => {
    const home = kind === 'element' ? null : await folder(s.fresh('Home'))
    return {
      home,
      key: await s.item(kind, 'untouched', '', home),
      beside: await s.item(kind, 'untouched', '', home),
      places: [await folder(s.fresh('Place')), await folder(s.fresh('Place'))],
    }
  })
}

const ANY = [
  'edit, then edit',
  'edit, then bin',
  'edit, then delete',
  'bin, then edit',
  'bin, then move',
]
/**
 * Those one after the other refuses or asks about; what it lets through, so does together: what
 * Main has binned since can be deleted (1021) and is left out of an order (1141), so "bin, then
 * delete" and "bin, then order" are not among them.
 */
const REFUSED: Record<string, string[]> = {
  document: [
    ...ANY,
    'delete, then edit',
    'delete, then move',
    'delete, then take down',
    'move, then move',
    'time, then time',
  ],
  media: [...ANY, 'delete, then edit', 'delete, then move', 'move, then move'],
  element: [
    ...ANY,
    'delete, then edit',
    'delete, then move',
    'delete, then take down',
    'move, then move',
  ],
}

/** Refused together, where one after the other drops the time with its page and says nothing. */
const MORE = ['document delete, then time']

for (const kind of ['document', 'media', 'element'] as const)
  describe(`${kind} (${dialectUnderTest}, story 967)`, () => {
    const names = Object.keys(acts(kind))
    const refused: string[] = []
    for (const one of names)
      for (const two of names)
        test(`${one}, then ${two}`, async () => {
          const item = await itemOf(kind)
          const { preview, after } = await bothWays(
            (ws) => (acts(kind)[one] as Act)(item, ws, 0),
            (ws) => (acts(kind)[two] as Act)(item, ws, 1),
            async () => [await s.seen(kind), await s.standing()],
          )
          if (after.length > 0) refused.push(`${one}, then ${two}`)
          const expected = after.length > 0 || MORE.includes(`${kind} ${one}, then ${two}`)
          expect(preview.length > 0, [...preview, '|', ...after].join('\n')).toBe(expected)
        })
    test('which of them are refused', () => {
      expect(refused).toEqual(REFUSED[kind] as string[])
    })
  })

describe(`what is in what the first takes away (${dialectUnderTest}, story 967)`, () => {
  for (const kind of ['document', 'media'] as const)
    for (const one of ['bin', 'delete'])
      for (const [two, does] of Object.entries<Act>({
        'an edit below it': ({ key }, ws) => s.change(kind, key, 'Edited', ws),
        'one made below it': ({ home }, ws) => s.make(kind, s.fresh('Made'), home, ws),
        'one moved below it': ({ home, places }, ws) =>
          s.ok('PUT', `/${kind}/${places[0]}/move`, { target: { id: home } }, ws),
      }))
        test(`${kind} ${one}, then ${two}`, async () => {
          const item = await itemOf(kind)
          const { preview, after } = await bothWays(
            (ws) => (acts(kind)[one] as Act)({ ...item, key: item.home as string }, ws, 0),
            (ws) => does(item, ws, 1),
            async () => [await s.seen(kind), await s.standing()],
          )
          expect(after).not.toEqual([])
          expect(preview).not.toEqual([])
        })
})

describe(`the dictionary (${dialectUnderTest}, story 967)`, () => {
  const words = (name: string, text: string) => ({
    name,
    parent: null,
    translations: [{ isoCode: 'en-US', translation: text }],
  })
  const does: Record<
    string,
    (key: string, name: string, ws: string, n: 0 | 1) => Promise<unknown>
  > = {
    edit: (key, name, ws, n) => s.ok('PUT', `/dictionary/${key}`, words(name, `Said ${n}`), ws),
    rename: (key, name, ws, n) =>
      s.ok('PUT', `/dictionary/${key}`, words(`${name} ${n}`, 'Said'), ws),
    delete: (key, _name, ws) => s.ok('DELETE', `/dictionary/${key}`, undefined, ws),
  }
  for (const one of Object.keys(does))
    for (const two of Object.keys(does))
      test(`${one}, then ${two}`, async () => {
        const key = crypto.randomUUID()
        const name = s.fresh('Greeting').replace(' ', '')
        await s.ok('POST', '/dictionary', { id: key, ...words(name, 'Said') })
        const act = (which: string, n: 0 | 1) => (ws: string) =>
          (does[which] as (typeof does)[string])(key, name, ws, n)
        const { preview, after } = await bothWays(act(one, 0), act(two, 1), async () => {
          const answer = await s.send('GET', `${V1}/dictionary/${key}`)
          return [answer.status, await answer.text()]
        })
        expect(preview.length > 0, [...preview, '|', ...after].join('\n')).toBe(after.length > 0)
      })
})

describe(`what is accepted (${dialectUnderTest}, story 967)`, () => {
  test('changed times, and changes to a page the one before deletes, go ahead once accepted', async () => {
    for (const [one, two, accept] of [
      ['time', 'time', 'schedule-changed'],
      ['delete', 'edit', 'gone'],
    ] as const) {
      const item = await itemOf('document')
      const keys = [await s.opened(), await s.opened()]
      await (acts('document')[one] as Act)(item, keys[0] as string, 0)
      await (acts('document')[two] as Act)(item, keys[1] as string, 1)
      expect(await together(keys, false)).not.toEqual([])
      expect(await together(keys, false, [...ACCEPT, accept])).toEqual([])
    }
  })
})
