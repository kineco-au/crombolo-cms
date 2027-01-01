/** Story 1274: what a picker is told of something picked outside a person's start folders. */
import { describe, expect, setDefaultTimeout, test } from 'bun:test'
import { DocumentPermissions as D } from '@crombolo/core'
import { kindsNamed, kindsPicked } from '../packages/api-management/src/named-items.ts'
import { dialectUnderTest } from './support/db.ts'
import { type Harness, V1 } from './support/harness.ts'
import { closeSites, type Kind, workspaceSite } from './support/workspace-site.ts'

setDefaultTimeout(120_000)
closeSites()

const PICKED = [
  ['document', 'A page you may not open', 'documentType'],
  ['media', 'An item you may not open', 'mediaType'],
  ['element', 'An item you may not open', 'documentType'],
] as const
/** What tells of an item beside its name: where it is, and what it is under. */
const BESIDE: Record<string, readonly string[]> = {
  document: [
    'document/urls?id',
    'item/document/ancestors?id',
    'tree/document/ancestors?descendantId',
  ],
  media: [
    'media/urls?id',
    'imaging/resize/urls?id',
    'item/media/ancestors?id',
    'tree/media/ancestors?descendantId',
  ],
  element: ['item/element/ancestors?id', 'tree/element/ancestors?descendantId'],
}
interface Told {
  id: string
  variants: Array<{ name: string }>
  documentType?: { icon: string }
  mediaType?: { icon: string }
}
type Site = Awaited<ReturnType<typeof workspaceSite>>

const picker = async (
  s: Site,
  editorAlias: string,
  more: Array<{ alias: string; value: unknown }> = [],
) => {
  const made = await s.h.post(`${V1}/data-type`, {
    name: `Any ${editorAlias}`,
    editorAlias,
    editorUiAlias: editorAlias,
    values: [{ alias: 'ignoreUserStartNodes', value: true }, ...more],
    parent: null,
  })
  expect(made.status, await made.clone().text()).toBe(201)
}

async function site(kind: Kind) {
  const s = await workspaceSite()
  const [home, away] = [await s.folder(kind, 'Home'), await s.folder(kind, 'Away')]
  const mine = await s.make(kind, 'Mine', home)
  const theirs = await s.make(kind, 'Theirs', away)
  const own = await s.workspace('Own')
  const starts = await s.person('starts', [own], s.startingAt(kind, home))
  const all = await s.person('all', [own])
  const told = async (who: Harness, ids: readonly string[], workspace?: string) => {
    const query = ids.map((id) => `id=${id}`).join('&')
    const answer = await s.send(who, 'GET', `${V1}/item/${kind}?${query}`, undefined, workspace)
    expect(answer.status).toBe(200)
    const items = (await answer.json()) as Told[]
    return ids.map((id) => items.find((item) => item.id === id))
  }
  const names = async (...asked: Parameters<typeof told>) =>
    (await told(...asked)).map((item) => item?.variants[0]?.name)
  return { ...s, home, away, mine, theirs, own, starts, all, told, names }
}

for (const [kind, words, type] of PICKED)
  describe(`${kind}: picked outside the start folders (${dialectUnderTest}, story 1274)`, () => {
    test('is said to be one they may not open, with a lock, as one that is gone is', async () => {
      const s = await site(kind)
      const gone = crypto.randomUUID()
      for (const place of [undefined, s.own]) {
        const [mine, theirs, none] = await s.told(s.starts, [s.mine, s.theirs, gone], place)
        expect(mine?.variants[0]?.name).toBe('Mine')
        expect([theirs?.variants[0]?.name, theirs?.[type]?.icon]).toEqual([words, 'icon-lock'])
        const plainly = (item: unknown, id: string) => JSON.stringify(item).replaceAll(id, 'ID')
        expect(plainly(theirs, s.theirs)).toBe(plainly(none, gone))
        expect(await s.names(s.all, [s.mine, s.theirs, gone], place)).toEqual([
          'Mine',
          'Theirs',
          undefined,
        ])
      }
    })

    test('nor is its address told, or what it is under', async () => {
      const s = await site(kind)
      const gone = crypto.randomUUID()
      for (const path of BESIDE[kind] ?? [])
        for (const place of [undefined, s.own]) {
          const ask = async (id: string) =>
            (
              await (await s.send(s.starts, 'GET', `${V1}/${path}=${id}`, undefined, place)).text()
            ).replaceAll(id, 'ID')
          expect([path, await ask(s.theirs)]).toEqual([path, await ask(gone)])
          expect([path, await ask(s.mine)]).not.toEqual([path, await ask(gone)])
        }
    })

    test('is asked of where the workspace has it', async () => {
      const s = await site(kind)
      const to = { target: { id: s.home } }
      const moved = await s.send(s.h, 'PUT', `${V1}/${kind}/${s.theirs}/move`, to, s.own)
      expect(moved.status, await moved.text()).toBe(200)
      expect(await s.names(s.starts, [s.theirs], s.own)).toEqual(['Theirs'])
      expect(await s.names(s.starts, [s.theirs])).toEqual([words])
    })

    test('is named where a picker of its kind ignores start folders, and of no other', async () => {
      const s = await site(kind)
      const editors = {
        document: 'Umbraco.ContentPicker',
        media: 'Umbraco.MediaPicker3',
        element: 'Umbraco.ElementPicker',
      }
      for (const [other, editor] of Object.entries(editors))
        if (other !== kind) await picker(s, editor)
      expect(await s.names(s.starts, [s.theirs])).toEqual([words])
      await picker(s, editors[kind])
      expect(await s.names(s.starts, [s.theirs, crypto.randomUUID()])).toEqual([
        'Theirs',
        undefined,
      ])
    })
  })

test(`a Library folder outside them isn’t named either (${dialectUnderTest}, story 1274)`, async () => {
  const s = await site('element')
  const folders = await s.starts.json<Array<{ id: string; name: string }>>(
    `${V1}/item/element/folder?id=${s.home}&id=${s.away}`,
  )
  expect(new Map(folders.map(({ id, name }) => [id, name]))).toEqual(
    new Map([
      [s.home, 'Home'],
      [s.away, 'An item you may not open'],
    ]),
  )
})

test(`a page inside them with Read refused is named, as its tree names it (${dialectUnderTest}, story 1274)`, async () => {
  const s = await site('document')
  const closed = await s.person('closed', [], {
    ...s.startingAt('document', s.home),
    permissions: [
      {
        $type: 'DocumentPermissionPresentationModel',
        document: { id: s.mine },
        verbs: [D.Permissions],
      },
    ],
  })
  expect(await s.names(closed, [s.mine, s.theirs])).toEqual(['Mine', 'A page you may not open'])
})

describe('the kinds a picker names whatever the start folders', () => {
  const on = { alias: 'ignoreUserStartNodes', value: true }
  for (const [editorAlias, startNode, kinds] of [
    ['Umbraco.ContentPicker', undefined, ['document']],
    ['Umbraco.DocumentPicker.Multiple', undefined, ['document']],
    ['Umbraco.ElementPicker', undefined, ['element']],
    ['Umbraco.MediaPicker3', undefined, ['media']],
    ['Umbraco.MediaPicker.Single', undefined, ['media']],
    ['Umbraco.MultiUrlPicker', undefined, ['document', 'media']],
    ['Umbraco.UrlPicker.Single', undefined, ['document', 'media']],
    ['Umbraco.RichText', undefined, ['document', 'media']],
    ['Umbraco.MultiNodeTreePicker', undefined, ['document']],
    ['Umbraco.MultiNodeTreePicker', { type: 'content' }, ['document']],
    ['Umbraco.MultiNodeTreePicker', { type: 'media' }, ['media']],
    ['Umbraco.MultiNodeTreePicker', { type: 'member' }, []],
    ['Umbraco.TextBox', undefined, []],
  ] as const)
    test(`${editorAlias}${startNode ? `, ${startNode.type}` : ''}: ${kinds.join(' and ') || 'none'}`, () => {
      const values = startNode ? [{ alias: 'startNode', value: startNode }] : []
      expect(kindsPicked({ editorAlias, values })).toEqual([...kinds])
      expect([...kindsNamed([{ editorAlias, values }])]).toEqual([])
      expect([...kindsNamed([{ editorAlias, values: [...values, on] }])]).toEqual([...kinds])
    })
})
