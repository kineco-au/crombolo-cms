/**
 * Story 894: host names, "Used by" and the names suggested for a wrong path keep to what the person
 * asking may open; what they may not is still counted, so nothing in use looks unused.
 */

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DocumentPermissions as D, ObjectTypes, SYSTEM_MEDIA_TYPE_KEYS } from '@crombolo/core'
import { FolderRepository, UserGroupRepository } from '@crombolo/data'
import type { Ran } from './support/command.ts'
import { CONTENT_SITE } from './support/content-site.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, signInAsGroup, V1 } from './support/harness.ts'
import { type HostedContent, hostedContent, SITE } from './support/hosted-content.ts'
import { keepSignIn, localSite, sessionFor, withSiteDb } from './support/local-site.ts'
import { timesInMain } from './support/main-draft.ts'
import { commandBesideLive } from './support/published.ts'
import { countingQueries } from './support/query-count.ts'
import { writeFiles } from './support/schema-files.ts'

setDefaultTimeout(300_000)

const WITHHELD = 'An item you may not open'
const ok = (ran: Ran) => {
  expect(ran.code, ran.out + ran.err).toBe(0)
  return ran.out
}
const json = ['-o', 'json']
const keyOf = (made: string) => (JSON.parse(made) as { key: string }).key

describe(`used by, and suggestions, on a site (${dialectUnderTest})`, () => {
  let site: HostedContent
  let who: Harness
  let token: string
  let sale: string
  const keys: Record<string, string> = {}

  const send = async (path: string, body: unknown, workspace?: string) => {
    const made = await site.h.call(path, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(workspace ? { 'crombolo-workspace': workspace } : {}),
      },
      body: JSON.stringify(body),
    })
    expect(made.status, `${path}: ${await made.clone().text()}`).toBeLessThan(300)
    return made
  }
  const page = async (path: string, ...sets: string[]) => {
    keys[path] = keyOf(
      (
        await site.ok(
          'content',
          'new',
          path,
          '--type',
          'contentPage',
          ...sets.flatMap((s) => ['--set', s]),
          ...json,
        )
      ).out,
    )
  }
  const media = async (name: string, parent: string | null) => {
    const made = await send(`${V1}/media`, {
      mediaType: { id: SYSTEM_MEDIA_TYPE_KEYS.Folder },
      parent: parent ? { id: parent } : null,
      values: [],
      variants: [{ culture: null, segment: null, name }],
    })
    keys[name] = made.headers.get('umb-generated-resource') as string
  }

  beforeAll(async () => {
    site = await hostedContent({ developerTools: true } as never)
    const folder = async (name: string) => {
      keys[name] = (
        await new FolderRepository(
          site.db,
          ObjectTypes.ElementContainer,
          ObjectTypes.Element,
        ).create({ name, parentKey: null })
      ).key
    }
    await folder('Ours')
    await folder('Theirs')
    await media('Our pictures', null)
    await media('Their pictures', null)
    await media('Hero', keys['Our pictures'] as string)
    await page('/Home')
    await page('/Home/News')
    await page('/Home/News/Story')
    const foot = ['library:/Ours/Foot', '--type', 'menu', '--set', 'alias=foot']
    keys.Foot = keyOf((await site.ok('content', 'new', ...foot, ...json)).out)
    // Each is used by a page in the start folder and by one outside it.
    const uses = `title=${keys['/Home/News/Story']} ${keys.Hero} ${keys.Foot}`
    await page('/Home/News/Offers', uses)
    await page('/Home/Secret', uses)
    await page('/Home/News/Gone')
    await page('/Home/Secret/Pointer', `related=${keys['/Home/News/Gone']}`)
    await page('/Home/News/Branch')
    await page('/Home/News/Branch/Kept')
    await page('/Home/News/Points', `related=${keys['/Home/News/Branch/Kept']}`)
    await site.ok('content', 'delete', '/Home/News/Gone')

    token = await site.person('newsroom', {
      start: {
        document: keys['/Home/News'] as string,
        media: keys['Our pictures'] as string,
        element: keys.Ours as string,
      },
      granular: [
        {
          key: keys['/Home/News/Branch/Kept'] as string,
          permission: D.Update,
          context: 'Document',
        },
      ],
    })
    who = await signInAsGroup(site.h, 'newsroom', 'second@example.com')
    const workspaces = `${BACKOFFICE}/crombolo/api/workspaces`
    sale = ((await (await send(workspaces, { name: 'Sale' })).json()) as { key: string }).key
    await send(`${workspaces}/${sale}/members`, { email: 'second@example.com' })
    await site.ok(
      'content',
      'new',
      '/Home/Secret/Draft',
      '--type',
      'contentPage',
      '--set',
      uses,
      '--workspace',
      'Sale',
    )
  })
  afterAll(() => site.close())

  interface Referenced {
    total: number
    items: Array<{ $type?: string; id: string; name?: string | null }>
  }
  const read = async (as: Harness, path: string, workspace?: string) => {
    const answer = await as.call(`${V1}/${path}`, {
      headers: workspace ? { 'crombolo-workspace': workspace } : {},
    })
    expect(answer.status, `${path}: ${await answer.clone().text()}`).toBe(200)
    return (await answer.json()) as Referenced
  }

  for (const [kind, of] of [
    ['document', '/Home/News/Story'],
    ['media', 'Hero'],
    ['element', 'Foot'],
  ] as const)
    test(`${kind}: used by counts what they may not open, and does not name it`, async () => {
      const path = `${kind}/${keys[of]}/referenced-by`
      for (const workspace of [undefined, sale]) {
        const all = await read(site.h, path, workspace)
        expect(all.items.map((item) => item.name)).toContain('Secret')
        const theirs = await read(who, path, workspace)
        expect(theirs.total).toBe(all.total)
        expect(theirs.items.map((item) => item.name)).toEqual([
          'Offers',
          ...Array.from({ length: all.total - 1 }, () => WITHHELD),
        ])
        expect(new Set(theirs.items.map((item) => item.id)).size).toBe(all.total)
        const kept = [keys['/Home/Secret']]
        expect(theirs.items.filter((item) => kept.includes(item.id))).toEqual([])
        // Its second page goes on where the first stopped.
        const last = await read(who, `${path}?skip=1&take=1`, workspace)
        expect(last).toMatchObject({ total: all.total, items: [{ name: WITHHELD }] })
      }
    })

  test('emptying the bin, and deleting a branch, name nothing they may not open', async () => {
    const bin = 'recycle-bin/document/referenced-by'
    expect((await read(site.h, bin)).items.map((item) => item.name)).toEqual(['Pointer'])
    const theirs = await read(who, bin)
    expect(theirs.total).toBe(1)
    expect(theirs.items.map((item) => item.name)).toEqual([WITHHELD])

    const branch = `document/${keys['/Home/News/Branch']}/referenced-descendants`
    const kept = keys['/Home/News/Branch/Kept']
    expect(await read(site.h, branch)).toEqual({ total: 1, items: [{ id: kept as string }] })
    const below = await read(who, branch)
    expect(below.total).toBe(1)
    expect(below.items.map((item) => item.id)).not.toContain(kept)
    // The client asks what each is called, to list it.
    const named = await who.json<Array<{ variants: Array<{ name: string }> }>>(
      `${V1}/item/document?id=${below.items[0]?.id}`,
    )
    expect(named.map((item) => item.variants[0]?.name)).toEqual(['A page you may not open'])
  })

  test('a wrong path suggests only what they may open', async () => {
    const said = async (...asked: Parameters<HostedContent['ask']>) => {
      const answer = await site.ask(...asked)
      const text = await answer.text()
      expect(answer.status, `${asked[1]}: ${text}`).toBe(404)
      return text
    }
    const at = (path: string) => encodeURIComponent(path)
    const pages = await said('POST', `inspect/${at('/Home/Nope')}`, {}, token)
    expect(pages).toContain('News')
    expect(pages).not.toContain('Secret')
    // One that is there and may not be opened is answered as one that is not.
    expect(await said('POST', `inspect/${at('/Home/Secret')}`, {}, token)).toContain(
      'nothing named \\"Secret\\"',
    )
    for (const path of ['/Nope', '/Their pictures']) {
      const pictures = await said('GET', `media-items/${at(path)}`, undefined, token)
      expect(pictures).toContain('there is \\"Our pictures\\"')
    }
    const touched = await said('GET', 'workspaces/touched/Home/Nope', undefined, token)
    expect(touched).not.toContain('Secret')
    const { key: autumn } = await site.done<{ key: string }>('workspaces', { name: 'Autumn' })
    for (const key of [sale, autumn])
      await site.done(`workspaces/${key}/members`, { email: 'newsroom@example.com' })
    const changes = `workspaces/${sale}/changes`
    const page = '/Home/Nope'
    for (const text of [
      await said('GET', `${changes}/diff?page=${at(page)}`, undefined, token),
      await said('POST', `${changes}/copy`, { page, to: autumn }, token),
      await said('POST', `${changes}/update`, { page }, token),
    ]) {
      expect(text).toContain('there is \\"News\\"')
      expect(text).not.toContain('Secret')
    }
    const undone = await site.runAs(token, 'workspace', 'undo', 'Sale', page)
    expect(undone.err).toContain('there is "News"')
    expect(undone.err).not.toContain('Secret')
    const social = await site.runAs(token, 'seo', 'set', 'notFoundPage', '/Home/Nope')
    expect(social.out + social.err).not.toContain('Secret')
    const access = ['users', 'groups', 'access', 'show', 'newsroom', '/Home/Nope']
    const group = await site.runAs(token, ...access)
    expect(group.out + group.err).not.toContain('Secret')
  })

  test('unscheduling a branch in a workspace names no page below they may not open', async () => {
    const at = new Date(Date.now() + 86_400_000).toISOString()
    await timesInMain(site.db, keys['/Home/News/Branch/Kept'] as string, { at })
    const asked = async (as = site.token) => {
      const mine = as === token ? 'Newsroom later' : 'Later'
      ok(await site.runAs(as, 'workspace', 'open', mine))
      const branch = [keys['/Home/News/Branch'] as string, '--descendants', '--workspace', mine]
      return JSON.parse(ok(await site.runAs(as, 'content', 'unschedule', ...branch, ...json))) as {
        scheduledInMain: Array<{ name: string }>
      }
    }
    expect((await asked()).scheduledInMain.map((one) => one.name)).toEqual(['Kept'])
    expect((await asked(token)).scheduledInMain).toEqual([])
  })

  test('finding and showing pages asks for the Pages section', async () => {
    const like = await new UserGroupRepository(site.db).byAlias('admin')
    const without = await site.person('site-only', {
      sections: (like?.sections ?? []).filter((section) => section !== 'pages'),
    })
    const story = keys['/Home/News/Story'] as string
    for (const args of [
      ['content', 'find'],
      ['content', 'show', story],
    ]) {
      ok(await site.runAs(token, ...args))
      const refused = await site.runAs(without, ...args)
      expect(refused.code, args.join(' ')).not.toBe(0)
      expect(refused.err).toContain(
        "Pages need the Pages section, which your groups don't give you.",
      )
    }
    const api = `${BACKOFFICE}/crombolo/api/content-query`
    const asker = await signInAsGroup(site.h, 'site-only', 'third@example.com')
    expect((await asker.post(api, { entity: 'document' })).status).toBe(403)
    expect((await who.post(api, { entity: 'document' })).status).toBe(200)
  })

  test('an item thousands of pages use is answered, and read a page at a time for who may open them all', async () => {
    const MANY = 5000
    const { db } = site
    const by = async (key: string) =>
      Number(
        (
          await db.q
            .selectFrom('node')
            .select('id')
            .where('unique_id', '=', key)
            .executeTakeFirstOrThrow()
        ).id,
      )
    const offers = await by(keys['/Home/News/Offers'] as string)
    const parents = [
      await by(keys['/Home/News'] as string),
      await by(keys['/Home/Secret'] as string),
    ]
    const rowsOf = async (table: 'node' | 'content' | 'document' | 'property_value') =>
      (await db.q
        .selectFrom(table)
        .selectAll()
        .where((table === 'node' ? 'id' : 'node_id') as never, '=', offers as never)
        .execute()) as Array<Record<string, unknown>>
    const paths = await db.q
      .selectFrom('node')
      .select(['id', 'path'])
      .where('id', 'in', parents)
      .execute()
    const pathOf = new Map(paths.map((row) => [Number(row.id), row.path]))
    const FIRST = 5_000_000
    for (const table of ['node', 'content', 'document', 'property_value'] as const) {
      const like = await rowsOf(table)
      const using =
        table === 'property_value'
          ? like.filter((row) => row.varchar_value || row.text_value).slice(0, 1)
          : like
      const rows = Array.from({ length: MANY }, (_, n) => {
        const id = FIRST + n
        const parent = parents[n % 2] as number
        return using.map(({ id: _, ...row }) =>
          table === 'node'
            ? {
                ...row,
                id,
                parent_id: parent,
                path: `${pathOf.get(parent)},${id}`,
                text: `Many ${String(n).padStart(5, '0')}`,
                unique_id: randomUUID(),
              }
            : {
                ...row,
                node_id: id,
                ...(table === 'property_value' ? { id, text_value: keys.Hero } : {}),
              },
        )
      }).flat()
      for (let at = 0; at < rows.length; at += 100)
        await db.q
          .insertInto(table)
          .values(rows.slice(at, at + 100) as never)
          .execute()
    }

    const editor = await (async () => {
      await site.person('everywhere', {})
      return signInAsGroup(site.h, 'everywhere', 'fourth@example.com')
    })()
    const path = `media/${keys.Hero}/referenced-by`
    /** The answer, and the most values any one statement was sent with. */
    const widest = async (as: Harness, asked: string) => {
      let most = 0
      const { result } = await countingQueries(db, () => read(as, asked), {
        sending: (sql) => {
          most = Math.max(most, sql.match(/\?|\$\d+/g)?.length ?? 0)
        },
      })
      return { ...result, most }
    }
    const every = await widest(site.h, `${path}?skip=0&take=10`)
    expect(every.total).toBeGreaterThan(MANY)
    expect(every.items).toHaveLength(10)
    expect(every.most).toBeLessThan(100)
    const theirs = await widest(editor, `${path}?skip=0&take=10`)
    expect(theirs).toMatchObject({ total: every.total, items: every.items })
    expect(theirs.most).toBeLessThan(100)

    const limited = await widest(who, `${path}?skip=0&take=10`)
    expect(limited.total).toBe(every.total)
    expect(limited.items.map((item) => item.name)).toEqual(
      Array.from({ length: 10 }, (_, n) => `Many ${String(n * 2).padStart(5, '0')}`),
    )
    expect(limited.most).toBeLessThan(1000)
    const end = await widest(who, `${path}?skip=${MANY / 2}&take=10`)
    expect(end.items.map((item) => item.name)).toEqual([
      'Offers',
      ...Array.from({ length: 9 }, () => WITHHELD),
    ])
  })
})

describe('host names from a site folder', () => {
  const site = localSite('host-names')
  const keys: Record<string, string> = {}
  const file = join(site.dir, 'domains.ts')
  const nobody = (...args: string[]) => commandBesideLive(args, { cwd: site.dir, env: site.env() })
  /** Runs as someone signed in to the folder. */
  const as =
    (login: string) =>
    async (...args: string[]) => {
      await keepSignIn(site, await sessionFor(site, login))
      try {
        return await nobody(...args)
      } finally {
        rmSync(site.credentials, { force: true })
      }
    }
  const ada = as('ada@example.com')
  const reader = as('reader@example.com')
  const outside = as('outside@example.com')

  beforeAll(async () => {
    writeFiles(site.dir, CONTENT_SITE)
    writeFileSync(
      join(site.dir, 'crombolo.config.ts'),
      `export default ${JSON.stringify({ workspaces: true, siteName: SITE })}\n`,
    )
    ok(await nobody('types', 'sync'))
    for (const path of ['/Home', '/Home/News', '/Home/Secret', '/Other'])
      keys[path] = keyOf(ok(await nobody('content', 'new', path, '--type', 'contentPage', ...json)))
    await withSiteDb(site, async (db) => {
      const groups = new UserGroupRepository(db)
      const like = await groups.byAlias('admin')
      if (!like) throw new Error('There is no admin group.')
      const { id: _, ...admins } = like
      const start = { ...admins.startNodes, document: { root: false, key: keys['/Home/News'] } }
      const group = (alias: string, over: object) =>
        groups.save({ ...admins, key: randomUUID(), alias, name: alias, ...over } as never)
      expect(await group('newsroom', { startNodes: start })).toBe('saved')
      const permissions = admins.permissions.filter((verb) => verb !== D.CultureAndHostnames)
      expect(await group('readers', { startNodes: start, permissions })).toBe('saved')
      const sections = admins.sections.filter((section) => section !== 'pages')
      expect(await group('outsiders', { sections })).toBe('saved')
    })
    for (const [login, group] of [
      ['ada', 'newsroom'],
      ['reader', 'readers'],
      ['outside', 'outsiders'],
    ] as const)
      ok(await nobody('users', 'new', `${login}@example.com`, '--group', group, '--password'))
    ok(await nobody('domains', 'set', '/Home', '--host', 'home.example'))
    ok(await nobody('domains', 'set', '/Home/Secret', '--host', 'secret.example'))
    ok(await nobody('domains', 'set', '/Home/News', '--host', 'news.example'))
  })
  afterAll(() => rmSync(site.dir, { recursive: true, force: true }))

  test('domains list names only the pages they may open', async () => {
    const said = ok(await ada('domains', 'list'))
    expect(said).toContain('news.example')
    expect(said).not.toMatch(/secret|home\.example/i)
    expect(said).toContain('2 more pages you may not open have host names.')
    const listed = JSON.parse(ok(await ada('domains', 'list', ...json)))
    expect(listed).toMatchObject({
      file: [{ node: '/Home/News', host: 'news.example' }],
      bound: [{ node: 'News', host: 'news.example' }],
      hidden: 2,
    })
    expect(JSON.parse(ok(await nobody('domains', 'list', ...json)))).toMatchObject({ hidden: 0 })
    expect(ok(await nobody('domains', 'list'))).toContain('secret.example')
    expect((await outside('domains', 'list')).err).toContain('Pages')
  })

  test('set and clear refuse a page they may not open, as one that is not there', async () => {
    const before = readFileSync(file, 'utf8')
    for (const place of ['/Home/Secret', keys['/Home/Secret'] as string, '/Home', '/', '/Nope'])
      for (const args of [
        ['domains', 'set', place, '--host', 'taken.example'],
        ['domains', 'clear', place],
      ]) {
        const refused = await ada(...args)
        expect(refused.code, args.join(' ')).not.toBe(0)
        // The name they gave comes back to them, and no other.
        const said = (refused.out + refused.err).replaceAll(place.split('/').pop() || place, '')
        expect(said, args.join(' ')).not.toMatch(/secret|Other/i)
      }
    expect(readFileSync(file, 'utf8')).toBe(before)
  })

  test('a page they may open needs the permission too', async () => {
    const before = readFileSync(file, 'utf8')
    for (const args of [
      ['domains', 'set', '/Home/News', '--host', 'taken.example'],
      ['domains', 'clear', '/Home/News'],
      ['domains', 'undo'],
      ['domains', 'apply'],
    ]) {
      const refused = await reader(...args)
      expect(refused.code, args.join(' ')).not.toBe(0)
      expect(refused.err, args.join(' ')).toContain('Culture and hostnames')
    }
    expect(ok(await reader('domains', 'list'))).toContain('news.example')
    expect(readFileSync(file, 'utf8')).toBe(before)
  })

  test('their own they set, clear and undo, told of no other', async () => {
    const own = /secret|home\.example/i
    expect(ok(await ada('domains', 'set', '/Home/News', '--host', 'new.example'))).not.toMatch(own)
    expect(readFileSync(file, 'utf8')).toMatch(/secret\.example/)
    const undone = ok(await ada('domains', 'undo', ...json))
    expect(JSON.parse(undone)).toMatchObject({ applied: [{ host: 'news.example' }] })
    expect(undone).not.toMatch(own)
    ok(await ada('domains', 'clear', '/Home/News'))
    expect(ok(await nobody('domains', 'list'))).not.toContain('news.example')
  })

  test('undo is refused where it would change a page they may not', async () => {
    ok(await nobody('domains', 'set', '/Home/Secret', '--host', 'other.example'))
    const before = readFileSync(file, 'utf8')
    const refused = await ada('domains', 'undo')
    expect(refused.code).not.toBe(0)
    expect(refused.out + refused.err).not.toMatch(/secret/i)
    expect(readFileSync(file, 'utf8')).toBe(before)
    expect(existsSync(`${file}.bak`)).toBe(true)
    ok(await nobody('domains', 'undo'))
  })
})
