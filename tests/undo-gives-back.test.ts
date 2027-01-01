/** Story 1119: what no workspace holds is put back too, as the undo of what took it is published. */
import { afterAll, afterEach, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { hostsDue, hostsLeftSaid } from '@crombolo/content'
import {
  ChangeRepository,
  DocumentRepository,
  type KeptDomain,
  NodeRepository,
  UserGroupRepository,
  WorkspaceRepository,
} from '@crombolo/data'
import type { Left } from '../packages/server/src/change-undo-below.ts'
import { leftOutOfBin } from '../packages/server/src/undo-bin.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, signInAsGroup, V1 } from './support/harness.ts'
import { publishedAsMade } from './support/in-main.ts'
import { EN } from './support/language-site.ts'
import { groupLike } from './support/publish-requests.ts'
import { closeReplaceSites, replaceSite } from './support/replace-site.ts'
import { publishedAs, undo, undone } from './support/undone.ts'
import { type OperationsSite, operationsSite } from './support/workspace-operations.ts'

setDefaultTimeout(60_000)

const CHANGES = `${BACKOFFICE}/crombolo/api/changes`

describe('the hostnames an undo gives back', () => {
  const key = crypto.randomUUID()
  const domains = [{ name: 'a.example.com', isoCode: EN }]
  test('only to a page its publish made', () => {
    expect(hostsDue([{ key, domains }], new Set([key]))).toEqual([{ key, domains }])
    expect(hostsDue([{ key, domains }], new Set())).toEqual([])
  })

  test('each that can’t be is named under why', () => {
    const of = (name: string | null, why: 'taken' | 'language') =>
      [{ name, isoCode: EN } as KeptDomain, why] as const
    expect(hostsLeftSaid(new Map())).toEqual([])
    expect(
      hostsLeftSaid(new Map([of('a.com', 'taken'), of('b.com', 'language'), of(null, 'language')])),
    ).toEqual([
      'Hostnames another page has now, so not put back: "a.com".',
      'Hostnames whose language is gone, so not put back: "b.com".',
    ])
  })
})

describe(`what an undo gives back as it is published (${dialectUnderTest}, story 1119)`, () => {
  let s: OperationsSite
  beforeAll(async () => {
    s = await operationsSite()
  })
  afterAll(() => s.close())

  const newest = async () =>
    (await s.read<{ items: Array<{ id: string }> }>(CHANGES)).items[0]?.id as string
  const page = (name: string, parent: string | null = null) =>
    s.make('document', s.fresh(name), parent)
  const media = (name: string, parent: string | null = null) =>
    s.make('media', s.fresh(name), parent)
  const hostname = () => `${s.fresh('site').replace(' ', '')}.example.com`
  const host = (domainName: string) => ({ domainName, isoCode: EN })
  const put = (key: string, names: string[], defaultIsoCode: string | null = null) =>
    s.ok('PUT', `/document/${key}/domains`, { defaultIsoCode, domains: names.map(host) })
  const hosts = (key: string) => s.read<unknown>(`/document/${key}/domains`)
  const deleted = async (key: string, kind = 'document') => {
    const here = await s.opened()
    await s.ok('DELETE', `/${kind}/${key}`, undefined, here)
    await s.publishing(here)
    return newest()
  }

  test('hostnames, each page’s own, and nothing until it is published', async () => {
    const top = await page('Top')
    const below = await page('Below', top)
    const [a, b, c] = [hostname(), hostname(), hostname()]
    await put(top, [a, b], EN)
    await put(below, [c])
    const change = await deleted(top)
    const made = await undo(s.h, change)
    expect(made.left).toEqual([])
    const other = await page('Other')
    await put(other, [a])
    await publishedAsMade(s.h, made.change?.key as string)
    expect(await hosts(top)).toEqual({ defaultIsoCode: EN, domains: [host(b)] })
    expect(await hosts(below)).toEqual({ defaultIsoCode: null, domains: [host(c)] })
    expect(await hosts(other)).toMatchObject({ domains: [host(a)] })
  })

  test('one another page has already is said as the undo is made', async () => {
    const top = await page('Top')
    const name = hostname()
    await put(top, [name])
    const change = await deleted(top)
    await put(await page('Other'), [name])
    const says = [`Hostnames another page has now, so not put back: "${name}".`]
    expect(await s.read(`${CHANGES}/${change}/revert`)).toMatchObject({ left: says })
    expect((await undone(s.h, change)).left).toEqual(says)
    expect(await hosts(top)).toMatchObject({ domains: [] })
  })

  test('a page taken out of the undo has none', async () => {
    const top = await page('Top')
    const below = await page('Below', top)
    const [a, b] = [hostname(), hostname()]
    await put(top, [a])
    await put(below, [b])
    const made = await undo(s.h, await deleted(top))
    const workspace = made.change?.key as string
    const { id } = (await new WorkspaceRepository(s.db).byKey(workspace)) as { id: number }
    await new DocumentRepository(s.db, { nodeState: s.h.server.schema.nodeState })
      .inWorkspace(id)
      .delete(below)
    await publishedAsMade(s.h, workspace)
    expect(await publishedAs(s.h, workspace)).toBeString()
    expect(await hosts(top)).toMatchObject({ domains: [host(a)] })
    await put(await page('Other'), [b])
  })
  /** Media and what was below it, deleted from the bin by a change that deleted another too. */
  const fromBin = async () => {
    const [gone, other] = [await media('Gone'), await media('Other')]
    const below = await media('Below', gone)
    const was = await s.read<{ mediaType: { id: string } }>(`/media/${gone}`)
    // Moved there in no change, as media was until 0.118.0: one that did would keep this too.
    await new DocumentRepository(s.db, { kind: 'media' }).moveToRecycleBin(gone)
    const both = await deleted(other, 'media')
    const { items: found } = await s.read<{ items: Array<{ id: string; madeBy: string }> }>(CHANGES)
    const before = new Set(found.map(({ id }) => id))
    const madeBy = found.find((one) => one.madeBy)?.madeBy as string
    await new ChangeRepository(s.db).closeOpen(madeBy)
    await s.ok('DELETE', `/recycle-bin/media/${gone}`)
    const { items } = await s.read<{ items: Array<{ id: string }> }>(CHANGES)
    const alone = items.find(({ id }) => !before.has(id))?.id as string
    // As one person's edits in Main were one change before 0.118.0.
    for (const table of ['content_transfer_change', 'change_item'] as const)
      await s.db.q.updateTable(table).set({ run_id: both }).where('run_id', '=', alone).execute()
    return { gone, below, other, both, type: was.mediaType.id }
  }
  const nodes = () => new NodeRepository(s.db)

  test('media deleted from the bin is back in the bin, with what was below it', async () => {
    const { gone, below, other, both } = await fromBin()
    const asked = await s.read<{ left: string[]; items: Array<{ key: string; becomes: string }> }>(
      `${CHANGES}/${both}/revert`,
    )
    expect(asked.left).toEqual([])
    expect(asked.items.find(({ key }) => key === gone)?.becomes).toBe('bin')
    const made = await undo(s.h, both)
    expect(made.left).toEqual([])
    const workspace = made.change?.key as string
    expect(await nodes().byKey(gone)).toBeUndefined()
    expect((await s.send('GET', `/media/${gone}`, undefined, workspace)).status).toBe(404)
    await publishedAsMade(s.h, workspace)
    expect((await nodes().byKey(other))?.trashed).toBe(false)
    const [top, under] = [await nodes().byKey(gone), await nodes().byKey(below)]
    expect([top?.trashed, under?.trashed, under?.parentId]).toEqual([true, true, top?.id])
    await s.ok('PUT', `/recycle-bin/media/${gone}/restore`, { target: null })
    expect((await nodes().byKey(below))?.trashed).toBe(false)
  })

  test('one that is there again by then is left, and named', async () => {
    const { gone, below, both, type } = await fromBin()
    const made = await undo(s.h, both)
    const here = await s.opened()
    const again = {
      id: gone,
      parent: null,
      mediaType: { id: type },
      values: [],
      variants: [{ culture: null, segment: null, name: 'Again' }],
    }
    await s.ok('POST', '/media', again, here)
    await s.publishing(here)
    const answer = await s.send(
      'POST',
      `${BACKOFFICE}/crombolo/api/workspaces/${made.change?.key}/publish`,
      {},
    )
    expect(await answer.json()).toMatchObject({
      warnings: expect.arrayContaining([
        expect.stringMatching(/^Left as it is, as it has been made again: "Gone/),
      ]),
    })
    expect((await nodes().byKey(gone))?.trashed).toBe(false)
    expect(await nodes().byKey(below)).toBeUndefined()
  })

  describe('who may see a page', () => {
    const closed = (groups: string[], login: string, denied = login) => ({
      memberUserNames: [],
      memberGroupNames: groups,
      loginDocument: { id: login },
      errorDocument: { id: denied },
    })
    /** A page with a rule of its own, deleted; and a person who may publish and not set rules. */
    const ruled = async () => {
      const [login, denied, key] = [await page('Sign in'), await page('Denied'), await page('Kept')]
      const group = s.fresh('Friends')
      await s.ok('POST', '/member-group', { name: group })
      await s.ok('POST', `/document/${key}/public-access`, closed([group], login, denied))
      const rule = await s.read(`/document/${key}/public-access`)
      const alias = s.fresh('house').replace(' ', '').toLowerCase()
      const editors = await new UserGroupRepository(s.db).byAlias('editor')
      await groupLike(s as never, 'editor', alias, {
        permissions: editors?.permissions.filter((verb) => verb !== 'Umb.Document.PublicAccess'),
      })
      const editor = await signInAsGroup(s.h, alias)
      expect(
        (await editor.post(`${V1}/document/${login}/public-access`, closed([group], login))).status,
      ).toBe(403)
      return { key, login, denied, group, rule, editor, change: await deleted(key) }
    }
    const publish = (who: Harness, workspace: string) =>
      who.post(`${BACKOFFICE}/crombolo/api/workspaces/${workspace}/publish`, {})

    test('is put back by whoever may publish the undo', async () => {
      const { key, rule, editor, change } = await ruled()
      const made = await undo(editor, change)
      expect((await publish(editor, made.change?.key as string)).status).toBe(200)
      expect(await s.read(`/document/${key}/public-access`)).toEqual(rule as never)
    })

    for (const what of ['group', 'denied page', 'rule'] as const)
      test(`asks for the right to set it with another ${what}`, async () => {
        const { key, login, denied, group, editor, change } = await ruled()
        const made = await undo(editor, change)
        const workspace = made.change?.key as string
        await s.ok('POST', `${BACKOFFICE}/crombolo/api/workspaces/${workspace}/editable`)
        if (what === 'rule')
          await s.ok('DELETE', `/document/${key}/public-access`, undefined, workspace)
        else {
          const other = s.fresh('Others')
          await s.ok('POST', '/member-group', { name: other })
          const rule =
            what === 'group' ? closed([other], login, denied) : closed([group], login, login)
          await s.ok('PUT', `/document/${key}/public-access`, rule, workspace)
        }
        const answer = await publish(editor, workspace)
        expect([403, 409]).toContain(answer.status)
        expect(await answer.text()).toMatch(/You may not make these changes to the page \\?"Kept/)
        expect((await s.send('GET', `/document/${key}`)).status).toBe(404)
      })
  })

  describe('what stands in the way', () => {
    const word = (id: string, translation: string) => ({
      id,
      name: `Greeting ${id}`,
      parent: null,
      translations: [{ isoCode: EN, translation }],
    })
    const says = async (id: string) =>
      (await s.read<{ translations: Array<{ translation: string }> }>(`/dictionary/${id}`))
        .translations[0]?.translation
    const greeting = async () => {
      const id = crypto.randomUUID()
      await s.ok('POST', '/dictionary', word(id, 'Hello'))
      const set = async (to: string) => {
        const here = await s.opened()
        await s.ok('PUT', `/dictionary/${id}`, word(id, to), here)
        await s.publishing(here)
        return newest()
      }
      return { id, changes: [await set('One'), await set('Two'), await set('Three')] as const }
    }

    test('changes to one file are undone one after the other, last first', async () => {
      const { id, changes } = await greeting()
      for (const [change, now] of [
        [changes[2], 'Two'],
        [changes[1], 'One'],
        [changes[0], 'Hello'],
      ] as const) {
        await undone(s.h, change)
        expect(await says(id)).toBe(now)
      }
    })

    test('one whose undo was changed before it was published still is', async () => {
      const { id, changes } = await greeting()
      const made = await undo(s.h, changes[2])
      const workspace = made.change?.key as string
      await s.ok('POST', `${BACKOFFICE}/crombolo/api/workspaces/${workspace}/editable`)
      await s.ok('PUT', `/dictionary/${id}`, word(id, 'Else'), workspace)
      await publishedAsMade(s.h, workspace)
      expect(await says(id)).toBe('Else')
      const answer = await s.send('POST', `${CHANGES}/${changes[1]}/revert`, {})
      expect(answer.status).toBe(409)
      expect(await says(id)).toBe('Else')
    })
  })
})

describe('what an undo said goes back in the bin', () => {
  const [a, b] = [
    { key: 'a', name: 'A' },
    { key: 'b', name: 'B' },
  ]
  test.each([
    ['all of it', ['a', 'b'], [], [], []],
    ['one there again', ['a'], [], [['b', false]], ['again']],
    ['one in the bin already', ['a'], [], [['b', true]], []],
    ['one whose type is gone', ['a'], [{ ...b, why: 'binType' }], [], ['binType']],
    ['one kept no more', ['a'], [], [], ['deleted']],
    ['one without what it was in', ['a', 'b'], [{ ...b, why: 'binAlone' }], [], ['binAlone']],
  ] as Array<[string, string[], Left[], Array<[string, boolean]>, string[]]>)(
    '%s',
    (_, due, left, standing, whys) =>
      expect(
        leftOutOfBin([a, b], new Set(due), left, new Map(standing)).map(({ why }) => why),
      ).toEqual(whys as never),
  )
})

describe(`a whole site brought over (${dialectUnderTest}, story 1119)`, () => {
  afterEach(closeReplaceSites)
  /** Replaced with the file, as one with the site's code in it too is recorded. */
  const wholeSite = async (s: Awaited<ReturnType<typeof replaceSite>>, file: string) => {
    const run = await s.replace(file)
    await new ChangeRepository(s.db).markReplacing(run)
    return run
  }

  test('undone, a folder of blueprints it deleted is back', async () => {
    const s = await replaceSite()
    const file = await s.file()
    const outer = await s.folder('Plans', null, 'blueprint')
    const inner = await s.folder('Later', outer, 'blueprint')
    const run = await wholeSite(s, file)
    expect(await s.where(outer)).toBeUndefined()
    const preview = await s.h.json<{ atOnce?: string }>(
      `${BACKOFFICE}/crombolo/api/changes/${run}/revert`,
    )
    expect(preview.atOnce).toBe(
      'This replaced the whole site, so only an administrator can revert it.',
    )
    await undone(s.h, run)
    expect([await s.where(outer), await s.where(inner)]).toEqual([null, 'Plans'])
  })

  test('undone, a file or folder is seen by whom it was', async () => {
    const s = await replaceSite()
    const shelf = await s.media('Shelf')
    const access = `${BACKOFFICE}/crombolo/api/media-access/${shelf}`
    const rule = (publicRead: boolean) => ({
      rule: { publicRead, groups: [], members: [], newRead: null, newWrite: null },
    })
    const put = async (open: boolean) =>
      expect((await s.h.put(access, rule(open))).status).toBeLessThan(300)
    const read = () => s.h.json<unknown>(access)
    await put(true)
    const file = await s.file()
    await put(false)
    const before = await read()
    const run = await wholeSite(s, file)
    expect(await read()).not.toEqual(before)
    await undone(s.h, run)
    expect(await read()).toEqual(before)
  })
})
