/**
 * Story 994: what Settings shows and packages is what the person could open anyway: the search
 * indexes, and an extension made in Created.
 */

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { everyKey, SYSTEM_MEMBER_TYPE, UserGroupRepository } from '@crombolo/data'
import { aboutMain } from './support/about-main.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, signInAsGroup, V1 } from './support/harness.ts'
import { type HostedContent, hostedContent } from './support/hosted-content.ts'
import { type Items, itemsCalled } from './support/items-by-id.ts'
import { untar } from './support/tar.ts'

setDefaultTimeout(600_000)

type Who = { who: Harness; token: string }
type Found = { total: number; documents: Array<{ id: string; name: string }> }

describe(`what Settings shows of what somebody may not open (${dialectUnderTest})`, () => {
  let site: HostedContent
  let theirs: Items
  let ours: Items
  let ada: string
  let draft: string
  const people = {} as Record<'settings' | 'elsewhere' | 'noRead' | 'all' | 'noCode', Who>

  const person = async (
    name: keyof typeof people,
    over: Parameters<HostedContent['person']>[1],
  ) => {
    const token = await site.person(name, over)
    people[name] = { token, who: await signInAsGroup(site.h, name, `${name}-2@example.com`) }
  }

  beforeAll(async () => {
    site = await hostedContent()
    const { h, db } = site
    theirs = await itemsCalled(site, 'Pelican')
    ours = await itemsCalled(site, 'Curlew')
    const member = await h.post(`${V1}/member`, {
      memberType: { id: SYSTEM_MEMBER_TYPE.key },
      email: 'ada@example.test',
      username: 'ada',
      password: 'correct-horse-battery',
      isApproved: true,
      values: [],
      variants: [{ culture: null, segment: null, name: 'Ada Pelican' }],
    })
    expect(member.status, await member.clone().text()).toBe(201)
    ada = member.headers.get('umb-generated-resource') as string
    const held = (await (await h.call(`${V1}/document/${theirs.page}`)).json()) as {
      documentType: { id: string }
    }
    aboutMain('1123')
    const made = await h.post(`${V1}/document`, {
      documentType: { id: held.documentType.id },
      parent: { id: theirs.page },
      template: null,
      values: [{ alias: 'title', culture: null, segment: null, value: 'Not yet said' }],
      variants: [{ culture: null, segment: null, name: 'Pelican draft' }],
    })
    expect(made.status, await made.clone().text()).toBe(201)
    draft = made.headers.get('umb-generated-resource') as string
    await h.server.jobs.runSearchIndexing()

    const content = ['settings', 'site', 'pages', 'media', 'library']
    await person('settings', { sections: ['settings'] })
    await person('elsewhere', {
      sections: content,
      start: { document: ours.page, media: ours.media, element: ours.shelf },
    })
    const admins = await new UserGroupRepository(db).byAlias('admin')
    await person('noRead', {
      sections: content,
      permissions: (admins?.permissions ?? []).filter((p) => !p.endsWith('.Read')),
    })
    await person('noCode', { sections: content })
    await person('all', { sections: [...content, 'members', 'code', 'users'] })
  })
  afterAll(() => site.close())

  const search = async (who: Harness, indexAlias: string, take = 10, skip = 0) => {
    const answer = await who.call(`${V1}/search/search?skip=${skip}&take=${take}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ indexAlias, query: 'pelican' }),
    })
    expect(answer.status, await answer.clone().text()).toBe(200)
    return (await answer.json()) as Found
  }
  const stored = async (who: Harness, index: string, key: string) =>
    (await who.call(`${V1}/search/indexes/${index}/document/${key}`)).status
  const counts = async (who: Harness) => {
    const { items } = await who.json<{
      items: Array<{ indexAlias: string; documentCount: number }>
    }>(`${V1}/search/indexes?skip=0&take=10`)
    return Object.fromEntries(items.map((i) => [i.indexAlias, i.documentCount]))
  }

  test('a member is found, counted and shown only to somebody with Members', async () => {
    for (const name of ['settings', 'elsewhere', 'noRead', 'noCode'] as const) {
      const { who } = people[name]
      expect({ name, found: await search(who, 'MembersIndex') }).toEqual({
        name,
        found: { total: 0, documents: [] },
      })
      expect({ name, status: await stored(who, 'MembersIndex', ada) }).toEqual({
        name,
        status: 404,
      })
      expect((await counts(who)).MembersIndex).toBe(0)
    }
    const { who } = people.all
    expect(await search(who, 'MembersIndex')).toMatchObject({
      total: 1,
      documents: [{ id: ada, name: 'Ada Pelican' }],
    })
    expect(await stored(who, 'MembersIndex', ada)).toBe(200)
    expect((await counts(who)).MembersIndex).toBe(1)
  })

  test('a page, media item or Library item only to somebody who may open it', async () => {
    const everyone = await counts(site.h)
    for (const name of ['settings', 'elsewhere', 'noRead'] as const) {
      const { who } = people[name]
      for (const index of ['InternalIndex', 'SiteSearchIndex'])
        expect({ name, index, found: await search(who, index) }).toEqual({
          name,
          index,
          found: { total: 0, documents: [] },
        })
      for (const key of [theirs.page, theirs.media, draft])
        expect({ name, status: await stored(who, 'InternalIndex', key) }).toEqual({
          name,
          status: 404,
        })
      expect(await stored(who, 'SiteSearchIndex', theirs.page)).toBe(404)
      const own = await counts(who)
      expect(own).toEqual({
        MembersIndex: 0,
        // Its own start folder and page alone.
        InternalIndex: name === 'elsewhere' ? 2 : 0,
        SiteSearchIndex: name === 'elsewhere' ? 1 : 0,
      })
    }
    expect(await counts(people.all.who)).toEqual(everyone)
    const all = await search(people.all.who, 'InternalIndex')
    expect(all.total).toBe(3)
    const second = await search(people.all.who, 'InternalIndex', 1, 1)
    expect([second.total, second.documents.map((d) => d.id)]).toEqual([
      3,
      [all.documents[1]?.id as string],
    ])
  })

  test('the command line’s list counts the same, and either is filled again with Settings alone', async () => {
    const asked = await site.ask('GET', 'search-indexes', undefined, people.settings.token)
    const state = (await asked.json()) as {
      items: Array<{ name: string; documents: number }>
      siteSearch: { pages: number }
    }
    expect(state.items.map((i) => i.documents)).toEqual([0, 0])
    expect(state.siteSearch.pages).toBe(0)
    const { who } = people.settings
    expect((await who.put(`${V1}/search/rebuild?indexAlias=MembersIndex`, undefined)).status).toBe(
      200,
    )
    expect(
      (await site.ask('POST', 'search-indexes/rebuild', undefined, people.settings.token)).status,
    ).toBe(200)
    await site.h.server.jobs.runSearchIndexing()
  })

  const definition = async (name: string, over: Record<string, unknown>) => {
    const made = await site.h.post(`${V1}/package/created`, {
      name,
      contentNodeId: null,
      contentLoadChildNodes: false,
      mediaIds: [],
      mediaLoadChildNodes: false,
      elementIds: [],
      documentTypes: [],
      mediaTypes: [],
      dataTypes: [],
      templates: [],
      partialViews: [],
      stylesheets: [],
      scripts: [],
      languages: [],
      dictionaryItems: [],
      ...over,
    })
    expect(made.status, await made.clone().text()).toBe(201)
    return made.headers.get('umb-generated-resource') as string
  }
  /** Both ways to download one, as each answers. */
  const downloads = (who: Harness, id: string) =>
    Promise.all(
      [
        `${V1}/package/created/${id}/download`,
        `${BACKOFFICE}/crombolo/api/extensions/created/${id}/download`,
      ].map((path) => who.call(path)),
    )

  test('an extension with something in it they may not open is not built, saying how many', async () => {
    const page = await definition('Pages kit', {
      contentNodeId: { id: theirs.page },
      contentLoadChildNodes: true,
    })
    const mixed = await definition('Mixed kit', {
      mediaIds: [theirs.media, ours.media],
      elementIds: [theirs.element],
    })
    for (const [name, id, said] of [
      ['settings', page, '2 items you may not open'],
      ['elsewhere', page, '2 items you may not open'],
      ['settings', mixed, 'items you may not open'],
      ['elsewhere', mixed, 'items you may not open'],
      ['noRead', mixed, 'items you may not open'],
    ] as const)
      for (const answer of await downloads(people[name].who, id)) {
        const text = await answer.text()
        expect({ name, status: answer.status }).toEqual({ name, status: 403 })
        expect(text).toContain(said)
        expect(text).not.toContain('Pelican')
      }
    for (const answer of [
      ...(await downloads(people.noCode.who, mixed)),
      ...(await downloads(site.h, mixed)),
    ])
      expect(answer.status, await answer.clone().text()).toBe(200)
  })

  test('templates, scripts and workflows in it need Code, and user groups Users', async () => {
    const styled = await definition('Styled kit', { stylesheets: ['/site.css'] })
    const templates = await definition('Template kit', { partialViews: ['/header.tsx'] })
    const flows = await definition('Workflow kit', {})
    const groups = await definition('Groups kit', {})
    const picks = { forms: [], workflows: [], userGroups: [], excluded: [] }
    for (const [id, over] of [
      [flows, { workflows: ['review'] }],
      [groups, { userGroups: ['editors'] }],
    ] as const) {
      const set = await site.h.put(`${BACKOFFICE}/crombolo/api/extensions/created/${id}/schema`, {
        ...picks,
        ...over,
      })
      expect(set.status, await set.clone().text()).toBe(200)
    }
    for (const [id, needs] of [
      [styled, 'Code'],
      [templates, 'Code'],
      [flows, 'Code'],
      [groups, 'Users'],
    ] as const) {
      for (const answer of await downloads(people.noCode.who, id)) {
        expect(answer.status).toBe(403)
        expect(await answer.text()).toContain(needs)
      }
      for (const answer of await downloads(people.all.who, id))
        expect(answer.status, await answer.clone().text()).toBe(200)
    }
  })

  test('a page never published goes with those who may open it, said to be a draft', async () => {
    const id = await definition('Drafts kit', {
      contentNodeId: { id: theirs.page },
      contentLoadChildNodes: true,
    })
    for (const answer of await downloads(people.noCode.who, id)) {
      expect(answer.status, await answer.clone().text()).toBe(200)
      expect(answer.headers.get('crombolo-drafts')).toBe('1')
      const files = untar(new Uint8Array(await answer.arrayBuffer()))
      const text = [...files].find(([path]) => path.includes(draft))?.[1]
      expect(JSON.parse(new TextDecoder().decode(text)).variants).toMatchObject([
        { name: 'Pelican draft', published: false },
      ])
    }
  })

  test('who may see a page names its members only to somebody with Members, and says so', async () => {
    const put = await site.h.post(`${V1}/document/${theirs.page}/public-access`, {
      loginDocument: { id: ours.page },
      errorDocument: { id: ours.page },
      memberUserNames: ['ada'],
      memberGroupNames: [],
    })
    expect(put.status, await put.clone().text()).toBe(201)
    const id = await definition('Members kit', {
      contentNodeId: { id: theirs.page },
      contentLoadChildNodes: true,
    })
    const given = async (answer: Response) => {
      expect(answer.status, await answer.clone().text()).toBe(200)
      const files = untar(new Uint8Array(await answer.clone().arrayBuffer()))
      const texts = [...files].map(([path, bytes]) => [path, new TextDecoder().decode(bytes)])
      const page = texts.find(
        ([path, text]) => path?.includes(theirs.page) && text?.includes('loginNode'),
      )
      return {
        said: answer.headers.get('crombolo-members-left-out'),
        access: (JSON.parse(page?.[1] ?? '{}') as { access?: object }).access,
        named: texts.some(([, text]) => /"ada"/.test(text ?? '')),
      }
    }
    const rule = { loginNode: ours.page, errorNode: ours.page, memberGroups: [] }
    for (const answer of await downloads(people.noCode.who, id))
      expect(await given(answer)).toEqual({ said: '1', access: rule, named: false })
    for (const who of [people.all.who, site.h])
      for (const answer of await downloads(who, id))
        expect(await given(answer)).toEqual({
          said: '0',
          access: { ...rule, memberUserNames: ['ada'] },
          named: true,
        })
  })
})

test('every page of a provider’s answer is read, and one that ends early ends it', async () => {
  const held = Array.from({ length: 230 }, (_, n) => ({ key: `k${n}` }))
  const asked: number[] = []
  const query = (total: number) => async (paging: { skip: number; take: number }) => {
    asked.push(paging.skip)
    return { total, items: held.slice(paging.skip, paging.skip + paging.take) }
  }
  expect(await everyKey(query(230))).toEqual(held.map((item) => item.key))
  expect(asked.splice(0)).toEqual([0, 100, 200])
  expect(await everyKey(query(1000))).toHaveLength(230)
  expect(asked).toEqual([0, 100, 200, 300])
})
