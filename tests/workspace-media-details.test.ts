/**
 * Story 866: a file only a workspace names is served to whoever may open its media item in that
 * workspace, kept by no cache, and is a 404 to everyone else, its crops too.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { join } from 'node:path'
import { SYSTEM_MEDIA_TYPE_KEYS } from '@crombolo/core'
import { SYSTEM_MEMBER_TYPE } from '@crombolo/data'
import { fileSystemMediaStore } from '@crombolo/server'
import { holdStaged } from '../packages/server/src/staged-media.ts'
import { dialectUnderTest } from './support/db.ts'
import { type Harness, signInAsGroup, V1 } from './support/harness.ts'
import {
  DE,
  EN,
  type MediaLanguageSite,
  mediaLanguageSite,
  WORKSPACES,
} from './support/media-languages.ts'

const open: MediaLanguageSite[] = []
afterEach(async () => {
  while (open.length > 0) await open.pop()?.close()
})

const CROP = '?width=4&height=4&rmode=crop'

async function site({ varies = false, languages = false } = {}) {
  const s = await mediaLanguageSite({ type: { varies }, languages })
  open.push(s)
  /** Someone in a group of their own, in the workspaces named. */
  const person = async (
    alias: string,
    workspaces: readonly string[],
    group: { sections?: string[]; startNode?: string; verbs?: string[] } = {},
  ) => {
    await s.done(
      await s.h.post(`${V1}/user-group`, {
        name: alias,
        alias,
        sections: group.sections ?? ['Umb.Section.Content', 'Umb.Section.Media'],
        languages: [],
        hasAccessToAllLanguages: true,
        documentRootAccess: true,
        documentStartNode: null,
        mediaRootAccess: !group.startNode,
        mediaStartNode: group.startNode ? { id: group.startNode } : null,
        elementRootAccess: false,
        elementStartNode: null,
        fallbackPermissions: group.verbs ?? ['Crombolo.Media.Read'],
        permissions: [],
      }),
      201,
    )
    const signedIn = await signInAsGroup(s.h, alias)
    for (const workspace of workspaces)
      await s.done(
        await s.send('POST', `${WORKSPACES}/${workspace}/members`, {
          email: `${alias}@example.com`,
        }),
      )
    return signedIn
  }
  const seen = async (src: string, as?: Harness) => {
    const out: Array<[number, string | null | false]> = []
    for (const path of [src, `${src}${CROP}`]) {
      const response = as
        ? await as.call(path)
        : await s.h.server.fetch(new Request(`http://localhost${path}`))
      out.push([response.status, response.status === 200 && response.headers.get('cache-control')])
    }
    return out
  }
  return { ...s, person, seen }
}

const MISSING: Array<[number, string | false]> = [
  [404, false],
  [404, false],
]
const SHOWN: Array<[number, string | false]> = [
  [200, 'private, no-store'],
  [200, 'private, no-store'],
]

describe(`a picture only in a workspace (${dialectUnderTest})`, () => {
  test('is shown to who may open it there, and to nobody else', async () => {
    const s = await site()
    const workspace = await s.workspace()
    const other = await s.workspace('Other')
    const photos = { type: SYSTEM_MEDIA_TYPE_KEYS.Folder }
    const folder = await s.create('Photos', [], photos)
    const outside = await s.create('Elsewhere', [], photos)
    const key = await s.create('Banner', [await s.file(null, 'banner.png')], {
      workspace,
      parent: folder,
      type: SYSTEM_MEDIA_TYPE_KEYS.Image,
    })
    const src = await s.src(key, null, { workspace })

    expect(await s.seen(src, s.h)).toEqual(SHOWN)
    expect(await s.seen(src, await s.person('inside', [workspace]))).toEqual(SHOWN)
    expect(
      await s.seen(src, await s.person('starter', [workspace], { startNode: folder })),
    ).toEqual(SHOWN)

    expect(await s.seen(src)).toEqual(MISSING)
    const refused: Array<[string, string[], Parameters<typeof s.person>[2]]> = [
      ['stranger', [], {}],
      ['neighbour', [other], {}],
      ['writers', [workspace], { sections: ['Umb.Section.Content'] }],
      ['unseeing', [workspace], { verbs: [] }],
      ['astray', [workspace], { startNode: outside }],
    ]
    for (const [alias, workspaces, group] of refused)
      expect([alias, await s.seen(src, await s.person(alias, workspaces, group))]).toEqual([
        alias,
        MISSING,
      ])
  }, 60_000)

  test('a member of the site is refused as a visitor is', async () => {
    const s = await site()
    const workspace = await s.workspace()
    const key = await s.create('Banner', [await s.file(null, 'banner.png')], { workspace })
    const src = await s.src(key, null, { workspace })
    await s.done(
      await s.h.post(`${V1}/member`, {
        memberType: { id: SYSTEM_MEMBER_TYPE.key },
        email: 'ada@example.test',
        username: 'ada',
        password: 'correct-horse-battery',
        isApproved: true,
        groups: [],
        values: [],
        variants: [{ culture: null, segment: null, name: 'ada' }],
      }),
      201,
    )
    const login = await s.h.server.fetch(
      new Request('http://localhost/umbraco/members/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ username: 'ada', password: 'correct-horse-battery' }),
      }),
    )
    expect(login.status).toBe(200)
    const cookie = (login.headers.getSetCookie()[0] ?? '').split(';')[0] as string
    expect([await s.served(src, { cookie }), await s.served(`${src}${CROP}`, { cookie })]).toEqual([
      404, 404,
    ])
  })

  test('one replaced there is shown beside Main’s, by the addresses lists and pickers are given', async () => {
    const s = await site()
    const key = await s.create('Logo', [await s.file(null, 'logo.png')])
    const main = await s.src(key)
    const workspace = await s.workspace()
    await s.save(key, 'Logo', [await s.file(null, 'newer.png')], { workspace })
    const theirs = await s.src(key, null, { workspace })
    expect(theirs).not.toBe(main)

    const addresses = async (path: string, where = {}) =>
      (
        (await (await s.send('GET', `${V1}/${path}`, undefined, where)).json()) as Array<{
          urlInfos: Array<{ url: string }>
        }>
      )[0]?.urlInfos.map((each) => each.url)
    const thumbnail = `imaging/resize/urls?id=${key}&width=4&height=4&mode=Crop`
    expect(await addresses(`media/urls?id=${key}`, { workspace })).toEqual([theirs])
    const [shown] = (await addresses(thumbnail, { workspace })) ?? []
    expect(shown).toStartWith(`${theirs}?`)
    expect(await addresses(`media/urls?id=${key}`)).toEqual([main])
    expect((await s.h.call(shown as string)).status).toBe(200)
    expect(await s.served(shown as string)).toBe(404)

    expect(await s.seen(theirs, s.h)).toEqual(SHOWN)
    expect(await s.seen(theirs)).toEqual(MISSING)
    expect(await s.served(main)).toBe(200)
  })

  test('the media list there holds what the workspace made, and Main’s and another’s do not', async () => {
    const s = await site()
    await s.create('Logo', [await s.file(null, 'logo.png')])
    const workspace = await s.workspace()
    const other = await s.workspace('Other')
    const folder = await s.create('Photos', [], {
      workspace,
      type: SYSTEM_MEDIA_TYPE_KEYS.Folder,
    })
    await s.create('Banner', [await s.file(null, 'banner.png')], { workspace })
    await s.create('Within', [await s.file(null, 'within.png')], {
      workspace,
      parent: folder,
      type: SYSTEM_MEDIA_TYPE_KEYS.Image,
    })
    const listed = async (query: string, where = {}) => {
      const read = await s.done(
        await s.send('GET', `${V1}/collection/media?take=100${query}`, undefined, where),
      )
      const { total, items } = (await read.json()) as {
        total: number
        items: Array<{ variants: Array<{ name: string }> }>
      }
      expect(total).toBe(items.length)
      return items.map((item) => item.variants[0]?.name).sort()
    }
    expect(await listed('', { workspace })).toEqual(['Banner', 'Logo', 'Photos'])
    expect(await listed('&filter=bann', { workspace })).toEqual(['Banner'])
    expect(await listed(`&id=${folder}`, { workspace })).toEqual(['Within'])
    expect(await listed('')).toEqual(['Logo'])
    expect(await listed('', { workspace: other })).toEqual(['Logo'])
  })

  test('each language’s file is', async () => {
    const s = await site({ varies: true, languages: true })
    const key = await s.create({ [EN]: 'Hours', [DE]: 'Zeiten' }, [
      await s.file(EN, 'en.png'),
      await s.file(DE, 'de.png'),
    ])
    const workspace = await s.workspace()
    await s.save(
      key,
      { [EN]: 'Hours', [DE]: 'Zeiten' },
      [await s.file(EN, 'spring.png'), await s.file(DE, 'fruehling.png')],
      { workspace },
    )
    for (const culture of [EN, DE]) {
      const src = await s.src(key, culture, { workspace })
      expect(await s.seen(src, s.h)).toEqual(SHOWN)
      expect(await s.seen(src)).toEqual(MISSING)
    }
  })

  test('published it is everyone’s, and discarded or replaced again nobody’s', async () => {
    const s = await site()
    const workspace = await s.workspace()
    const inside = await s.person('inside', [workspace])
    const key = await s.create('Banner', [await s.file(null, 'one.png')], { workspace })
    const first = await s.src(key, null, { workspace })
    await s.save(key, 'Banner', [await s.file(null, 'two.png')], { workspace })
    const second = await s.src(key, null, { workspace })
    expect(await s.seen(first, inside)).toEqual(MISSING)
    expect(await s.seen(second, inside)).toEqual(SHOWN)
    await s.done(await s.send('POST', `${WORKSPACES}/${workspace}/publish`, {}))
    expect(await s.served(second)).toBe(200)

    const spare = await s.workspace('Spare')
    const gone = await s.create('Gone', [await s.file(null, 'gone.png')], { workspace: spare })
    const src = await s.src(gone, null, { workspace: spare })
    expect(await s.seen(src, s.h)).toEqual(SHOWN)
    await s.done(await s.send('DELETE', `${WORKSPACES}/${spare}`), 204)
    expect(await s.seen(src, s.h)).toEqual(MISSING)
  })

  test('one a staged change holds apart is', async () => {
    const s = await site()
    const workspace = await s.workspace()
    const key = await s.create('Banner', [await s.file(null, 'banner.png')], { workspace })
    const src = await s.src(key, null, { workspace })
    const store = fileSystemMediaStore(join(s.root, 'media'))
    const at = src.replace(/^\/media\//, '')
    const file = await store.get(at)
    await holdStaged(store, workspace, at, new Uint8Array((await file?.bytes()) as Uint8Array))
    await store.delete(at)
    expect(await s.seen(src, s.h)).toEqual(SHOWN)
    expect(await s.seen(src)).toEqual(MISSING)
  })
})
