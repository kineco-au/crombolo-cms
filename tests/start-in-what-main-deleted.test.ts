/**
 * Story 1247: a start folder or page, and a page's own permissions, once what a workspace moved an
 * item into is deleted in Main: nobody reaches more than before, and a start at the item still does.
 */
import { describe, expect, test } from 'bun:test'
import type { Actor } from '@crombolo/content'
import { DocumentPermissions as D } from '@crombolo/core'
import { parseContentQuery, queryDocuments, WorkspaceRepository } from '@crombolo/data'
import { listMedia } from '../packages/server/src/media-library.ts'
import { dialectUnderTest } from './support/db.ts'
import { type Harness, V1 } from './support/harness.ts'
import { closeSites, WORKSPACES, workspaceSite } from './support/workspace-site.ts'

closeSites()

const KINDS = ['document', 'media', 'element'] as const
type Kind = (typeof KINDS)[number]
type Site = Awaited<ReturnType<typeof site>>
const WORDS = ['Below', 'Deep', 'Own words']

/** Below, with Deep in it, in Site/Home in Main; in Site/Shop/Target in a workspace, which renamed Deep. */
async function site(kind: Kind) {
  const s = await workspaceSite()
  const library = kind === 'element'
  const at = library ? 'element/folder' : kind
  const place = async (name: string, parent: string | null) => {
    if (!library) return s.make(kind, name, parent)
    const made = await s.h.post(`${V1}/element/folder`, {
      name,
      parent: parent ? { id: parent } : null,
    })
    expect(made.status, await made.clone().text()).toBe(201)
    return made.headers.get('umb-generated-resource') as string
  }
  const top = await place('Site', null)
  const home = await place('Home', top)
  const shop = await place('Shop', top)
  const target = await place('Target', shop)
  const other = await place('Other', null)
  const below = await s.make(kind, 'Below', home)
  const deep = library ? below : await s.make(kind, 'Deep', below)
  const own = await s.workspace('Own')
  const ok = async (method: string, path: string, body?: unknown, workspace?: string) => {
    const answer = await s.send(s.h, method, path, body, workspace)
    expect(answer.status, `${method} ${path}: ${await answer.clone().text()}`).toBeLessThan(300)
  }
  await ok('PUT', `${V1}/${kind}/${below}/move`, { target: { id: target } }, own)
  const words = { ...s.body(kind, 'Own words', null), parent: undefined }
  await ok('PUT', `${V1}/${kind}/${deep}`, words, own)
  const drop = async (forGood: boolean) => {
    await ok('PUT', `${V1}/${at}/${target}/move-to-recycle-bin`, {})
    if (forGood) await ok('DELETE', `${V1}/recycle-bin/${at}/${target}`)
  }
  const back = () =>
    ok('PUT', `${V1}/recycle-bin/${at}/${target}/restore`, { target: { id: shop } })
  return { ...s, kind, top, home, shop, target, other, below, deep, own, ok, drop, back }
}

/** One person for each place somebody may start at. */
async function people(s: Site) {
  const starts = {
    site: s.top,
    home: s.home,
    shop: s.shop,
    target: s.target,
    other: s.other,
    ...(s.kind === 'element' ? {} : { below: s.below, deep: s.deep }),
  }
  const out: Record<string, { who: Harness; start: string }> = {}
  for (const [name, start] of Object.entries(starts))
    out[name] = { who: await s.person(name, [s.own], s.startingAt(s.kind, start)), start }
  return out
}

/** Every read in the workspace that has an item in it for somebody, and which words of it. */
async function meets(s: Site, { who, start }: { who: Harness; start?: string }, key: string) {
  const { kind, own } = s
  const db = s.h.server.db
  const out: string[] = []
  const read = (as: string, text: string) => {
    if (text.includes(key)) out.push(`${as}: ${WORDS.filter((word) => text.includes(word))}`)
  }
  const ask = async (as: string, path: string) => {
    const answer = await s.send(who, 'GET', path, undefined, own)
    if (answer.status === 200) read(as, await answer.text())
  }
  await ask('open', `${V1}/${kind}/${key}`)
  await ask('by id', `${V1}/item/${kind}?id=${key}`)
  await ask('ancestors', `${V1}/item/${kind}/ancestors?id=${key}`)
  for (const word of WORDS)
    await ask(
      `search ${word}`,
      `${V1}/item/${kind}/search?query=${encodeURIComponent(word)}&skip=0&take=100`,
    )
  if (kind === 'document')
    await ask('preview', `${V1}/document/${key}/preview-url?providerAlias=umbDocumentUrlProvider`)
  await ask('changes', `${WORKSPACES}/${own}/changes`)
  const workspace = (await new WorkspaceRepository(db).byKey(own))?.id
  if (start && kind === 'media') {
    const actor = {
      kind: 'user',
      principal: { startNodes: { media: { root: false, keys: [start] } } },
    }
    const found = await listMedia(db, actor as unknown as Actor, { take: 100 }, workspace)
    read('list', JSON.stringify(found.items.map(({ key, name }) => ({ key, name }))))
  } else if (start)
    for (const name of [undefined, 'Own words']) {
      const asked = parseContentQuery({
        entity: 'document',
        take: 100,
        ...(name ? { name: { op: 'equals', value: name } } : {}),
      })
      if (!asked.ok) throw new Error(asked.problems.join())
      const scope = { start: { root: false, keys: [start] }, readsProperty: () => true }
      const library = kind === 'element'
      const found = await queryDocuments(db, asked.query, scope, { library, workspace })
      read(`query ${name ?? 'all'}`, JSON.stringify(found))
    }
  const left = [`${V1}/tree/${kind}/root?skip=0&take=100`]
  for (let path = left.pop(); path; path = left.pop()) {
    const answer = await s.send(who, 'GET', path, undefined, own)
    if (answer.status !== 200) continue
    const { items } = (await answer.json()) as { items: Array<{ id: string; noAccess: boolean }> }
    for (const item of items) {
      if (item.id === key) read(item.noAccess ? 'tree, closed' : 'tree', JSON.stringify(item))
      left.push(`${V1}/tree/${kind}/children?parentId=${item.id}&skip=0&take=100`)
    }
  }
  return out
}

const both = async (s: Site, person: { who: Harness; start?: string }) =>
  [
    ...(await meets(s, person, s.below)).map((each) => `Below ${each}`),
    ...(s.deep === s.below ? [] : (await meets(s, person, s.deep)).map((each) => `Deep ${each}`)),
  ].sort()

const opens = (met: readonly string[]) =>
  met.some((each) => /^\w+ (open|preview|query|list)/.test(each))

/** What each write to one of these in the workspace answers somebody. */
async function writes(s: Site, who: Harness, key: string): Promise<number[]> {
  const { kind, own } = s
  const at = `${V1}/${kind}/${key}`
  const change = { ...s.body(kind, 'Theirs', null), parent: undefined }
  return [
    await s.status(who, 'PUT', at, change, own),
    ...(kind === 'element'
      ? []
      : [await s.status(who, 'POST', `${V1}/${kind}`, s.body(kind, 'New', key), own)]),
    await s.status(who, 'PUT', `${at}/move`, { target: { id: s.other } }, own),
    await s.status(who, 'PUT', `${at}/move-to-recycle-bin`, {}, own),
    await s.status(who, 'DELETE', at, undefined, own),
  ]
}

for (const kind of KINDS)
  for (const forGood of [false, true])
    describe(`${kind} moved into what Main ${forGood ? 'deletes for good' : 'bins'} (${dialectUnderTest})`, () => {
      test('nobody meets more of it than before, and a start at it still opens it', async () => {
        const s = await site(kind)
        const all = await people(s)
        const before: Record<string, string[]> = {}
        for (const [name, person] of Object.entries(all)) before[name] = await both(s, person)
        await s.drop(forGood)
        const after: Record<string, string[]> = {}
        for (const [name, person] of Object.entries(all)) after[name] = await both(s, person)
        for (const name of Object.keys(all))
          expect(
            after[name]?.filter((each) => !before[name]?.includes(each)),
            name,
          ).toEqual([])
        const opened = Object.keys(all).filter((name) => opens(after[name] ?? []))
        const inside = kind === 'element' ? [] : ['below', 'deep']
        expect(opened).toEqual(forGood ? inside : ['site', ...inside])
        expect(after.home).toEqual(before.home as string[])
        if (kind !== 'element') expect(after.below).toEqual(before.below as string[])
        if (forGood) return
        await s.back()
        for (const [name, person] of Object.entries(all))
          expect(await both(s, person), name).toEqual(before[name] as string[])
      }, 120_000)

      test('only a start that holds it changes it', async () => {
        const s = await site(kind)
        const all = await people(s)
        await s.drop(forGood)
        for (const name of ['home', 'shop', 'target', 'other'])
          for (const key of new Set([s.below, s.deep]))
            expect(
              (await writes(s, all[name]?.who as Harness, key)).filter((status) => status !== 403),
              name,
            ).toEqual([])
        const who = (kind === 'element' ? all.site : all.below)?.who as Harness
        const bin = `${V1}/${kind}/${s.deep}/move-to-recycle-bin`
        expect(await s.status(who, 'PUT', bin, {}, s.own)).toBe(
          kind === 'element' && forGood ? 403 : 200,
        )
      }, 120_000)
    })

describe(`a page’s own permissions in what Main bins (${dialectUnderTest})`, () => {
  const verbs = Object.values(D)
  const setOn = (id: string, held: string[]) => ({
    permissions: [{ $type: 'DocumentPermissionPresentationModel', document: { id }, verbs: held }],
  })

  for (const on of ['target', 'shop'] as const)
    test(`those of ${on} still hold what was moved below it`, async () => {
      const s = await site('document')
      const closed = { who: await s.person('closed', [s.own], setOn(s[on], [])) }
      const before = await both(s, closed)
      expect(opens(before)).toBe(false)
      await s.drop(false)
      expect(await both(s, closed)).toEqual(before)
      expect(new Set(await writes(s, closed.who, s.deep))).toEqual(new Set([403]))
    }, 60_000)

  test('those of what it is in in Main give nothing in the workspace', async () => {
    const s = await site('document')
    const group = { ...setOn(s.home, verbs), fallbackPermissions: [] }
    const given = { who: await s.person('given', [s.own], group) }
    const before = await both(s, given)
    await s.drop(false)
    expect(await both(s, given)).toEqual(before)
    expect(opens(before)).toBe(false)
  }, 60_000)

  test('a copy of what it is in in Main gives none of it to a start there', async () => {
    const s = await site('document')
    const who = await s.person('home', [s.own], s.startingAt('document', s.home))
    await s.drop(false)
    const asked = { target: { id: s.home }, relateToOriginal: false, includeDescendants: true }
    await s.send(who, 'POST', `${V1}/document/${s.home}/copy`, asked, s.own)
    const path = `${V1}/item/document/search?query=Own%20words&skip=0&take=100`
    const { items } = (await (await s.send(who, 'GET', path, undefined, s.own)).json()) as {
      items: Array<{ id: string }>
    }
    for (const { id } of items)
      expect(await s.status(who, 'GET', `${V1}/document/${id}`, undefined, s.own)).toBe(403)
  }, 60_000)
})
