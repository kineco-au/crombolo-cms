/**
 * Story 905: relations, a group's pages, form entries, and what refuses a discard, an undo or a move name only what the person asking may open, and count the rest.
 */
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import type { Principal } from '@crombolo/api-management/domain'
import { DocumentPermissions as D, SYSTEM_MEDIA_TYPE_KEYS } from '@crombolo/core'
import {
  ContentTypeRepository,
  FormEntryRepository,
  NodeRepository,
  WorkspaceRepository,
} from '@crombolo/data'
import { DefinitionsRefused } from '../packages/server/src/definition-tree.ts'
import { problemsTold } from '../packages/server/src/openable.ts'
import { someone } from './support/content-site.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, signInAsGroup, V1 } from './support/harness.ts'
import { type HostedContent, hostedContent } from './support/hosted-content.ts'

setDefaultTimeout(300_000)

const ITEM = 'An item you may not open'
const PAGE = 'A page you may not open'
const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`
const FORM = '9c4a7d1e-0905-4b2a-9f31-6d8e2c5a7b40'
const ARTICLE = 'components/content-types/article.type.ts'
const json = ['-o', 'json']

describe(`what someone may not open is counted, not named (${dialectUnderTest})`, () => {
  let site: HostedContent
  let who: Harness
  let everywhere: Harness
  let token: string
  let sale: string
  const keys: Record<string, string> = {}

  const send = (as: Harness, method: string, path: string, body?: unknown, workspace?: string) =>
    as.call(path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(workspace ? { 'crombolo-workspace': workspace } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const done = async (answer: Response) => {
    expect(answer.status, await answer.clone().text()).toBeLessThan(300)
    return answer
  }
  const page = async (path: string, ...sets: string[]) => {
    const made = await site.ok(
      ...['content', 'new', path, '--type', 'contentPage'],
      ...sets.flatMap((set) => ['--set', set]),
      ...json,
    )
    keys[path] = (JSON.parse(made.out) as { key: string }).key
  }
  const media = async (name: string, parent?: string) => {
    const made = await done(
      await send(site.h, 'POST', `${V1}/media`, {
        mediaType: { id: SYSTEM_MEDIA_TYPE_KEYS.Folder },
        parent: parent ? { id: keys[parent] } : null,
        values: [],
        variants: [{ culture: null, segment: null, name }],
      }),
    )
    keys[name] = made.headers.get('umb-generated-resource') as string
  }
  const opened = async (as: Harness, name: string) =>
    (
      (await (await done(await send(as, 'POST', WORKSPACES, { name }))).json()) as {
        key: string
      }
    ).key
  const join = async (as: Harness, workspace: string, email: string) =>
    done(await send(as, 'POST', `${WORKSPACES}/${workspace}/members`, { email }))
  /** A page of a type, made by the administrator in a workspace. */
  const pageIn = async (workspace: string, name: string, parent: string, type: string) =>
    (
      await done(
        await send(
          site.h,
          'POST',
          `${V1}/document`,
          {
            documentType: { id: type },
            template: null,
            parent: { id: keys[parent] },
            values: [],
            variants: [{ culture: null, segment: null, name }],
          },
          workspace,
        ),
      )
    ).headers.get('umb-generated-resource') as string
  /** A page the administrator made in a workspace, which uses the picture. */
  const usingHero = async (workspace: string, name: string, parent: string) => {
    const type = (await new ContentTypeRepository(site.db).byAlias('contentPage'))?.key as string
    const made = await pageIn(workspace, name, parent, type)
    const values = [{ alias: 'title', culture: null, segment: null, value: `see ${keys.Hero}` }]
    const body = { template: null, values, variants: [{ culture: null, segment: null, name }] }
    await done(await send(site.h, 'PUT', `${V1}/document/${made}`, body, workspace))
    return made
  }

  beforeAll(async () => {
    site = await hostedContent({}, { access: 'all' })
    await media('Our pictures')
    await media('Their pictures')
    await media('Inside', 'Their pictures')
    await media('Twice', 'Their pictures')
    await media('Twice', 'Their pictures')
    await media('Hero', 'Our pictures')
    await page('/Home')
    await page('/Home/News')
    await page('/Home/Secret')
    await page('/Home/News/Offers', `related=${keys['/Home/Secret']}`)
    await page('/Home/News/Plain', `related=${keys['/Home/News/Offers']}`)
    await page('/Home/Secret/Pointer', `related=${keys['/Home/News/Offers']}`)
    await page('/Home/Secret/Other', `related=${keys['/Home/Secret']}`)
    await page('/Home/News/Closed')
    await page('/Home/News/Shown')
    const rule = (path: string, permission: string) => ({
      key: keys[path] as string,
      permission,
      context: 'Document' as const,
    })
    const given = {
      start: { document: keys['/Home/News'] as string, media: keys['Our pictures'] as string },
      granular: [
        rule('/Home/News/Closed', D.Update),
        rule('/Home/News/Shown', D.Read),
        rule('/Home/Secret', D.Read),
      ],
    }
    token = await site.person('newsroom', given)
    who = await signInAsGroup(site.h, 'newsroom', 'second@example.com')
    await site.person('everywhere')
    everywhere = await signInAsGroup(site.h, 'everywhere', 'third@example.com')

    sale = await opened(site.h, 'Sale')
    await usingHero(sale, 'Draft', '/Home/News')
  })
  afterAll(() => site.close())

  interface Relation {
    id: string
    parent: { id: string; name: string | null }
    child: { id: string; name: string | null }
  }

  test('relations name each end only where they may open it', async () => {
    const { items } = await site.h.json<{ items: Array<{ id: string; alias: string }> }>(
      `${V1}/relation-type?take=100`,
    )
    const type = items.find((one) => one.alias === 'umbDocument')?.id
    const read = async (as: Harness, query = 'skip=0&take=100') => {
      const answer = await as.json<{ total: number; items: Relation[] }>(
        `${V1}/relation/type/${type}?${query}`,
      )
      return {
        total: answer.total,
        ends: answer.items.map(({ parent, child }) => `${parent.name} > ${child.name}`),
        text: JSON.stringify(answer),
      }
    }
    const all = await read(site.h)
    expect(all.ends.sort()).toEqual([
      'Offers > Secret',
      'Other > Secret',
      'Plain > Offers',
      'Pointer > Offers',
    ])
    expect((await read(everywhere)).ends.sort()).toEqual(all.ends)
    const theirs = await read(who)
    expect(theirs.total).toBe(4)
    expect(theirs.ends[0]).toBe('Plain > Offers')
    expect(theirs.ends.slice(1).sort()).toEqual([
      `${ITEM} > ${ITEM}`,
      `${ITEM} > Offers`,
      `Offers > ${ITEM}`,
    ])
    for (const path of ['/Home/Secret', '/Home/Secret/Pointer', '/Home/Secret/Other'])
      expect(theirs.text).not.toContain(keys[path])
    expect(await read(who, 'skip=0&take=1')).toMatchObject({ total: 4, ends: ['Plain > Offers'] })
  })

  test("a group's pages with permissions of their own", async () => {
    const show = async (as: string, ...more: string[]) => {
      const path = '/Home/News'
      const ran = await site.runAs(
        as,
        'users',
        'groups',
        'access',
        'show',
        'newsroom',
        path,
        ...more,
      )
      expect(ran.code, ran.out + ran.err).toBe(0)
      return ran.out
    }
    const all = JSON.parse(await show(site.token, ...json))
    expect(all.below.map((one: { path: string }) => one.path)).toEqual([
      '/Home/News/Closed',
      '/Home/News/Shown',
    ])
    expect(all.hidden).toBe(0)
    const theirs = JSON.parse(await show(token, ...json))
    expect(theirs.below.map((one: { path: string }) => one.path)).toEqual(['/Home/News/Shown'])
    expect(theirs.hidden).toBe(1)
    const said = await show(token)
    expect(said).toContain('1 page you may not open')
    expect(said).not.toContain('Closed')
  })

  test('form entries name the page they were sent from only where they may open it', async () => {
    const entries = new FormEntryRepository(site.db)
    const from = (pageKey: string | null) =>
      entries.create({
        formKey: FORM,
        formAlias: 'enquiries',
        culture: null,
        pageKey,
        ipHash: null,
        userAgent: null,
        values: [],
      })
    const offers = await from(keys['/Home/News/Offers'] as string)
    const secret = await from(keys['/Home/Secret'] as string)
    const gone = await from(crypto.randomUUID())
    await from(null)
    const api = `${BACKOFFICE}/crombolo/api`
    interface Listed {
      total: number
      pages: Array<{ key: string | null; name: string | null }>
    }
    for (const list of [
      `${api}/inbox?kind=entry&show=everything&form=${FORM}`,
      `${api}/form-entries/entries?show=everything&form=${FORM}`,
    ]) {
      const all = await site.h.json<Listed>(list)
      expect(all.pages.map((one) => one.name)).toEqual(['Offers', 'Secret', null, null])
      const theirs = await who.json<Listed>(list)
      expect(theirs.total).toBe(all.total)
      expect(theirs.pages.map((one) => one.name)).toEqual(['Offers', PAGE, null, null])
      // Its entries can still be asked for.
      const chosen = theirs.pages.find((one) => one.name === PAGE)?.key
      expect((await who.json<Listed>(`${list}&sentFrom=${chosen}`)).total).toBe(1)
    }
    const names = async (id: string) => [
      (await who.json<{ sentFrom: { name: string | null } }>(`${api}/form-entries/entries/${id}`))
        .sentFrom.name,
      (
        JSON.parse((await site.runAs(token, 'entries', 'show', id, ...json)).out) as {
          entry: { sentFrom: { name: string | null } }
        }
      ).entry.sentFrom.name,
    ]
    expect(await names(offers.id)).toEqual(['Offers', 'Offers'])
    expect(await names(secret.id)).toEqual([PAGE, PAGE])
    expect(await names(gone.id)).toEqual([null, null])
    expect((await site.runAs(token, 'entries', 'show', secret.id)).out).toContain(
      'from a page you may not open',
    )
  })

  test('used by names what a workspace made only there, where they may open it', async () => {
    const path = `${V1}/media/${keys.Hero}/referenced-by`
    const inMain = async () => {
      for (const as of [site.h, everywhere, who])
        expect(await as.json(path)).toMatchObject({ total: 0, items: [] })
      const shown = await site.runAs(token, 'media', 'show', '/Our pictures/Hero', '--references')
      expect(shown.out).toContain('Nothing uses it.')
    }
    await inMain()

    const own = await opened(site.h, 'Uses it')
    await join(site.h, own, 'second@example.com')
    await usingHero(own, 'Open to them', '/Home/News')
    const hidden = await usingHero(own, 'Hush', '/Home/Secret')
    const asked = async (as: Harness, workspace: string) =>
      (await (await done(await send(as, 'GET', path, undefined, workspace))).json()) as {
        total: number
        items: Array<{ name: string }>
      }
    const names = (found: { items: Array<{ name: string }> }) => found.items.map((i) => i.name)
    const all = await asked(site.h, own)
    expect(names(all).sort()).toEqual(['Hush', 'Open to them'])
    const theirs = await asked(who, own)
    expect(theirs.total).toBe(2)
    expect(names(theirs)).toEqual(['Open to them', ITEM])
    expect(JSON.stringify(theirs)).not.toContain(hidden)
    // Another workspace's, and one they are not in, tell them nothing of it.
    expect(names(await asked(who, await opened(who, 'Quiet')))).toEqual([])
    expect((await send(who, 'GET', path, undefined, sale)).status).toBeGreaterThanOrEqual(400)
    await inMain()
  })

  test('what refuses an undo, a move or a discard', async () => {
    const own = await opened(who, 'Own')
    await join(who, own, 'admin@crombolo.local')
    const article = crypto.randomUUID()
    await done(
      await send(
        site.h,
        'POST',
        `${V1}/document-type`,
        {
          id: article,
          alias: 'article',
          name: 'Article',
          icon: 'icon-document',
          allowedAsRoot: true,
          variesByCulture: false,
          variesBySegment: false,
          isElement: false,
          properties: [],
          containers: [],
          allowedTemplates: [],
          allowedDocumentTypes: [],
          compositions: [],
          cleanup: { preventCleanup: false },
        },
        own,
      ),
    )
    type Shown = { id: string; allowedDocumentTypes: object[] }
    const inOwn = async (path: string) =>
      (await done(await send(site.h, 'GET', `${V1}${path}`, undefined, own))).json()
    const news = (await inOwn(`/document/${keys['/Home/News']}`)) as { documentType: Shown }
    const holds = (await inOwn(`/document-type/${news.documentType.id}`)) as Shown
    const allows = (allowedDocumentTypes: object[]) =>
      send(
        site.h,
        'PUT',
        `${V1}/document-type/${holds.id}`,
        { ...holds, allowedDocumentTypes },
        own,
      ).then(done)
    const before = holds.allowedDocumentTypes
    await allows([...before, { documentType: { id: article }, sortOrder: before.length }])
    const items = [
      await pageIn(own, 'Ours', '/Home/News', article),
      await pageIn(own, 'Hush', '/Home/Secret', article),
      await pageIn(own, 'Hushed', '/Home/Secret', article),
    ]
    // Its file would name the article's, which refuses the undo first.
    await allows(before)
    const nodes = await new NodeRepository(site.db).byKeys(items)
    const other = await opened(who, 'Elsewhere')
    const refused = async (as: Harness, method: string, path: string, body?: unknown) => {
      const answer = await send(as, method, `${WORKSPACES}/${own}${path}`, body)
      expect(answer.status, await answer.clone().text()).toBe(409)
      return ((await answer.json()) as { message: string }).message
    }
    const undo = ['DELETE', '/changes', { path: ARTICLE }] as const
    const move = ['POST', '/changes/copy', { path: ARTICLE, to: other, move: true }] as const
    expect(await refused(who, ...undo)).toBe(
      "Article is used by Ours and 2 you may not open, so its changes can't be undone.",
    )
    expect(await refused(site.h, ...undo)).toBe(
      "Article is used by Ours, Hush and Hushed, so its changes can't be undone.",
    )
    expect(await refused(who, ...move)).toBe(
      'Article is used by Ours and 2 you may not open, so it can only be copied.',
    )

    // As a site from before workspaces kept their types to themselves may have them.
    const [saleRow] = (await new WorkspaceRepository(site.db).all()).filter((w) => w.key === sale)
    const moveTo = (rows: typeof nodes, workspace: number | null) =>
      site.db.q
        .updateTable('node')
        .set({ workspace_id: workspace })
        .where(
          'id',
          'in',
          rows.map((node) => node.id),
        )
        .execute()
    await moveTo(nodes, null)
    const discard = await refused(who, 'DELETE', '')
    expect(discard).toContain('"Ours" (article) in Main and 2 you may not open.')
    expect(discard).not.toContain('Hush')
    expect(await refused(site.h, 'DELETE', '')).toContain('"Hushed" (article) in Main')
    // One in a workspace they are not in is not named either, wherever it is in the tree.
    await moveTo(
      nodes.filter((node) => node.key === items[0]),
      saleRow?.id as number,
    )
    expect(await refused(who, 'DELETE', '')).toContain('used by 3 items you may not open.')
    expect(await refused(site.h, 'DELETE', '')).toContain(
      '"Ours" (article) in the workspace "Sale"',
    )
  })

  test('definitions refused for a type still in use name the same', async () => {
    const using = await new NodeRepository(site.db).byKeys([
      keys['/Home/News/Offers'] as string,
      keys['/Home/Secret'] as string,
    ])
    const named = ' ("Offers", "Secret")'
    const says = (names: string) =>
      `Page type "x" was removed but 2 pages of it exist${names}; keep it`
    const items = using.map((node) => ({ id: node.id, name: node.text ?? '' }))
    const refused = new DefinitionsRefused([{ file: '', path: '', message: says(named) }], {
      alias: 'x',
      name: 'X',
      items,
      named,
    })
    const told = async (person: Principal) =>
      (await problemsTold(site.db, person, refused)).map((problem) => problem.message)
    const news = { root: false, keys: [keys['/Home/News'] as string] }
    expect(await told(someone())).toEqual([says(named)])
    expect(await told(someone({ start: { document: news } }))).toEqual([
      says(' ("Offers" and 1 you may not open)'),
    ])
  })

  test('a new folder where they may not make one says nothing of what is there', async () => {
    const made = async (path: string) => {
      const ran = await site.runAs(token, 'media', 'folder', 'new', path)
      return {
        code: ran.code,
        said: ran.err.replaceAll(/\/[^"]*? was not made/g, 'X was not made'),
      }
    }
    const missing = await made('/Not there/Below')
    expect(missing.code).not.toBe(0)
    for (const path of ['/Their pictures/Twice/Below', '/Their pictures/New'])
      expect(await made(path), path).toEqual(missing)
    const file = crypto.randomUUID()
    const upload = new FormData()
    upload.set('Id', file)
    upload.set('File', new File(['words'], 'notes.txt', { type: 'text/plain' }))
    await done(await site.h.call(`${V1}/temporary-file`, { method: 'POST', body: upload }))
    await done(
      await send(site.h, 'POST', `${V1}/media`, {
        mediaType: { id: SYSTEM_MEDIA_TYPE_KEYS.File },
        parent: { id: keys['Their pictures'] },
        values: [
          {
            alias: 'umbracoFile',
            culture: null,
            segment: null,
            value: { temporaryFileId: file },
          },
        ],
        variants: [{ culture: null, segment: null, name: 'Notes' }],
      }),
    )
    expect(await made('/Their pictures/Notes/Below')).toEqual(missing)
    expect((await made('/Our pictures/New')).code).toBe(0)
  })
})
