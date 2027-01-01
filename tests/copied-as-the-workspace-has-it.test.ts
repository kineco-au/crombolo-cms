/** Story 1265: a page copied with those below it in a workspace takes what the workspace has below it, whoever copies it. */
import { describe, expect, test } from 'bun:test'
import { dialectUnderTest } from './support/db.ts'
import { type Harness, V1 } from './support/harness.ts'
import { inMain } from './support/in-main.ts'
import { closeSites, WORKSPACES, workspaceSite } from './support/workspace-site.ts'

closeSites()

const SHOWN = `export default ({ model, nav }) => {
  const branch = (page) => (
    <li>
      {page.name}: {page.properties.body}
      <ul>{nav.children(page).map(branch)}</ul>
    </li>
  )
  return <ul>{branch(model)}</ul>
}
`

/** Home/Branch/(One, Two, Below/Deep) in Main; the workspace moved Below to Target and changed Deep. */
async function site() {
  const s = await workspaceSite({ 'components/content-types/contentPage.tsx': SHOWN })
  const make = (name: string, parent: string | null) => s.make('document', name, parent)
  const home = await make('Home', null)
  const branch = await make('Branch', home)
  const one = await make('One', branch)
  const two = await make('Two', branch)
  const below = await make('Below', branch)
  const deep = await make('Deep', below)
  const target = await make('Target', null)
  const own = await s.workspace('Own')
  const ok = async (method: string, path: string, body?: unknown, workspace?: string) => {
    const answer = await s.send(s.h, method, path, body, workspace)
    expect(answer.status, `${method} ${path}: ${await answer.clone().text()}`).toBeLessThan(300)
  }
  const move = (key: string, to: string) =>
    ok('PUT', `${V1}/document/${key}/move`, { target: { id: to } }, own)
  const write = (key: string, name: string) =>
    ok(
      'PUT',
      `${V1}/document/${key}`,
      {
        ...s.body('document', name, null),
        parent: undefined,
        values: [{ alias: 'body', culture: null, segment: null, value: `Text of ${name}` }],
      },
      own,
    )
  await move(below, target)
  await write(deep, 'Unpublished')
  const copy = async (who: Harness, key = branch, workspace: string | undefined = own) => {
    const asked = { target: { id: home }, relateToOriginal: false, includeDescendants: true }
    const answer = await s.send(who, 'POST', `${V1}/document/${key}/copy`, asked, workspace)
    return { status: answer.status, key: answer.headers.get('umb-generated-resource') ?? '' }
  }
  /** What the workspace's site shows somebody at an address. */
  const previewed = async (who: Harness, path: string) => {
    const opening = await s.send(who, 'POST', `${WORKSPACES}/${own}/open`, { path: '/' })
    const { url } = (await opening.json()) as { url: string }
    const get = (at: string, cookie = '') =>
      s.h.server.fetch(new Request(at, { headers: { cookie }, redirect: 'manual' }))
    const letIn = await get(url)
    expect(letIn.status).toBe(303)
    const cookie = letIn.headers.getSetCookie().map((set) => set.split(';')[0])
    const shown = await get(new URL(path, url).href, cookie.join('; '))
    return { status: shown.status, text: await shown.text() }
  }
  type Child = { id: string; variants: Array<{ name: string }> }
  const listed = async (who: Harness, path: string, workspace: string | undefined = own) =>
    ((await (await s.send(who, 'GET', path, undefined, workspace)).json()) as { items: Child[] })
      .items
  /** The names below a page, nested, in order, with each one's text. */
  const tree = async (
    who: Harness,
    key: string,
    workspace: string | undefined = own,
  ): Promise<unknown[]> => {
    const path = `${V1}/tree/document/children?parentId=${key}&skip=0&take=100`
    const out: unknown[] = []
    for (const { id, variants } of await listed(who, path, workspace)) {
      const inside = await tree(who, id, workspace)
      out.push(inside.length > 0 ? [variants[0]?.name, inside] : variants[0]?.name)
    }
    return out
  }
  return {
    ...s,
    home,
    branch,
    one,
    two,
    below,
    deep,
    target,
    own,
    ok,
    move,
    write,
    copy,
    listed,
    tree,
    make,
    previewed,
  }
}
type Site = Awaited<ReturnType<typeof site>>

const closedAt = (id: string) => ({
  permissions: [{ $type: 'DocumentPermissionPresentationModel', document: { id }, verbs: [] }],
})
const binned = (s: Site, key: string) =>
  inMain(
    s.h,
    async (main) => {
      await main.put(`${V1}/document/${key}/move-to-recycle-bin`, {})
    },
    { accept: 'all' },
  )
const PEOPLE: Array<[string, (s: Site) => Record<string, unknown>]> = [
  ['a start at what the branch is in', (s) => s.startingAt('document', s.home)],
  ['a page’s permissions that refuse where it was moved', (s) => closedAt(s.target)],
]

describe(`a branch copied in a workspace (${dialectUnderTest}, story 1265)`, () => {
  for (const [held, group] of PEOPLE)
    test(`holds nothing the workspace moved out of it: ${held}`, async () => {
      const s = await site()
      const who = await s.person('held', [s.own], group(s))
      expect(await s.status(who, 'GET', `${V1}/document/${s.deep}`, undefined, s.own)).toBe(403)
      const made = await s.copy(who)
      expect(made.status).toBe(201)
      expect(await s.tree(who, made.key)).toEqual(['One', 'Two'])
      const theirs = new Set([s.below, s.deep])
      for (const word of ['Below', 'Unpublished']) {
        const path = `${V1}/item/document/search?query=${word}&skip=0&take=100`
        const found = await s.listed(s.h, path)
        expect(found.filter(({ id }) => !theirs.has(id))).toEqual([])
      }
      const changes = (await (
        await s.send(s.h, 'GET', `${WORKSPACES}/${s.own}/changes`, undefined, s.own)
      ).json()) as { items: Array<{ key: string; name: string }> }
      expect(
        changes.items
          .filter(({ key }) => !theirs.has(key))
          .map(({ name }) => name)
          .sort(),
      ).toEqual(['Branch (1)', 'One', 'Two'])
      const shown = await s.previewed(who, '/branch-1/')
      expect(shown.status).toBe(200)
      expect(shown.text).toContain('Two')
      for (const word of ['Below', 'Unpublished']) expect(shown.text).not.toContain(word)
      expect((await s.previewed(who, '/branch-1/below/')).status).toBe(404)
      const all = await s.copy(s.h)
      expect(await s.tree(s.h, all.key)).toEqual(['One', 'Two'])
    }, 60_000)

  test('takes what the workspace moved into it, for whoever may open that', async () => {
    const s = await site()
    await s.move(s.target, s.one)
    const made = await s.copy(s.h)
    expect(made.status).toBe(201)
    expect(await s.tree(s.h, made.key)).toEqual([
      ['One', [['Target', [['Below', ['Unpublished']]]]]],
      'Two',
    ])
    const [one] = await s.listed(
      s.h,
      `${V1}/tree/document/children?parentId=${made.key}&skip=0&take=100`,
    )
    const inside = JSON.stringify(await s.tree(s.h, one?.id as string))
    expect(inside).toContain('Unpublished')
  }, 60_000)

  test('is refused for whoever may not open what was moved into it', async () => {
    const s = await site()
    await s.move(s.below, s.two)
    const who = await s.person('held', [s.own], closedAt(s.below))
    const before = await s.tree(s.h, s.home)
    expect((await s.copy(who)).status).toBe(403)
    expect(await s.tree(s.h, s.home)).toEqual(before)
  }, 60_000)

  test('takes the pages below as the workspace ordered, renamed, binned and made them', async () => {
    const s = await site()
    const three = await s.make('Three', s.branch)
    await s.write(s.two, 'Second')
    const made = await s.send(
      s.h,
      'POST',
      `${V1}/document`,
      s.body('document', 'New', s.branch),
      s.own,
    )
    expect(made.status).toBe(201)
    const sorting = [three, s.two, s.one].map((id, sortOrder) => ({ id, sortOrder }))
    await s.ok('PUT', `${V1}/document/sort`, { parent: { id: s.branch }, sorting }, s.own)
    await s.ok('PUT', `${V1}/document/${s.one}/move-to-recycle-bin`, {}, s.own)
    const copied = await s.copy(s.h)
    expect(copied.status).toBe(201)
    expect(await s.tree(s.h, copied.key)).toEqual(['Three', 'Second', 'New'])
  }, 60_000)

  /** What Main does with the page the workspace moved, and what the workspace then has below it. */
  const inMainSince: Array<[string, (s: Site) => Promise<void>, unknown[]]> = [
    ['binned it', (s) => binned(s, s.below), ['Unpublished']],
    [
      'moved it',
      (s) =>
        inMain(s.h, async (main) => {
          await main.put(`${V1}/document/${s.below}/move`, { target: { id: s.home } })
        }),
      ['Unpublished'],
    ],
    [
      'binned it and restored it elsewhere',
      async (s) => {
        await binned(s, s.below)
        await s.ok('PUT', `${V1}/recycle-bin/document/${s.below}/restore`, {
          target: { id: s.home },
        })
      },
      ['Unpublished'],
    ],
    [
      'moved out what was below it',
      (s) =>
        inMain(s.h, async (main) => {
          await main.put(`${V1}/document/${s.deep}/move`, { target: { id: s.home } })
        }),
      [],
    ],
    ['binned what was below it', (s) => binned(s, s.deep), []],
  ]
  for (const [what, act, below] of inMainSince)
    test(`of a page moved there, once Main has ${what}, takes and asks about what is below it`, async () => {
      const s = await site()
      await act(s)
      const who = await s.person('held', [s.own], closedAt(s.deep))
      expect(await s.status(who, 'GET', `${V1}/document/${s.deep}`, undefined, s.own)).toBe(403)
      expect((await s.copy(who, s.below)).status).toBe(below.length > 0 ? 403 : 201)
      const copied = await s.copy(s.h, s.below)
      expect(copied.status).toBe(201)
      expect(await s.tree(s.h, copied.key)).toEqual(below)
    }, 60_000)

  test('of a page moved there, once Main has deleted it for good, is refused', async () => {
    const s = await site()
    await binned(s, s.below)
    await s.ok('DELETE', `${V1}/recycle-bin/document/${s.below}`)
    const before = await s.tree(s.h, s.home)
    expect((await s.copy(s.h, s.below)).status).toBe(404)
    expect(await s.tree(s.h, s.home)).toEqual(before)
  }, 60_000)

  test('in another workspace is as Main has it', async () => {
    const s = await site()
    const other = await s.workspace('Another')
    const copied = await s.copy(s.h, s.branch, other)
    expect(await s.tree(s.h, copied.key, other)).toEqual(['One', 'Two', ['Below', ['Deep']]])
  }, 60_000)

  test('leaves a page where Main has it once what it was moved into is deleted there', async () => {
    const s = await site()
    await inMain(s.h, (main) => main.del(`${V1}/document/${s.target}`), { accept: 'all' })
    const copied = await s.copy(s.h)
    expect(await s.tree(s.h, copied.key)).toEqual(['One', 'Two', ['Below', ['Unpublished']]])
  }, 60_000)
})
