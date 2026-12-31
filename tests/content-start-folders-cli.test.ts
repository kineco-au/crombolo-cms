/**
 * Story 863: what reads content from the command line keeps to the start folders and permissions
 * of whoever is signed in, in a site's own folder as on a hosted one; with nobody signed in, the
 * folder's command line reaches everything.
 */

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { randomUUID } from 'node:crypto'
import { existsSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ObjectTypes } from '@crombolo/core'
import { type Db, FolderRepository, UserGroupRepository } from '@crombolo/data'
import { usedByWords } from '@crombolo/server'
import type { Ran } from './support/command.ts'
import { CONTENT_SITE } from './support/content-site.ts'
import { dialectUnderTest } from './support/db.ts'
import { type HostedContent, hostedContent, SITE } from './support/hosted-content.ts'
import { keepSignIn, localSite, sessionFor, withSiteDb } from './support/local-site.ts'
import { commandBesideLive } from './support/published.ts'
import { writeFiles } from './support/schema-files.ts'

setDefaultTimeout(300_000)

type Run = (...args: string[]) => Promise<Ran>
const ok = (ran: Ran) => {
  expect(ran.code, ran.out + ran.err).toBe(0)
  return ran.out
}
const json = ['-o', 'json']

/** News and the Library folder Ours, where the person starts, and what is kept from them. */
async function fill(run: Run, use: <T>(work: (db: Db) => Promise<T>) => Promise<T>) {
  const folder = (name: string) =>
    use(
      async (db) =>
        (
          await new FolderRepository(db, ObjectTypes.ElementContainer, ObjectTypes.Element).create({
            name,
            parentKey: null,
          })
        ).key,
    )
  const keys: Record<string, string> = {
    ours: await folder('Ours'),
    theirs: await folder('Theirs'),
  }
  const make = async (path: string, type = 'contentPage', ...sets: string[]) => {
    const made = ok(
      await run(
        'content',
        'new',
        path,
        '--type',
        type,
        ...sets.flatMap((s) => ['--set', s]),
        ...json,
      ),
    )
    keys[path] = (JSON.parse(made) as { key: string }).key
  }
  await make('/Home')
  await make('/Home/News')
  await make('/Home/News/Story')
  const related = `related=${keys['/Home/News/Story']}`
  await make('/Home/News/Offers', 'contentPage', related)
  await make('/Home/News/Kept', 'contentPage', related)
  await make('/Home/Secret', 'contentPage', related)
  await make('/Home/Secret/Plans')
  await make('library:/Ours/Foot', 'menu', 'alias=foot')
  await make('library:/Theirs/Main', 'menu', 'alias=main')
  for (const menu of ['foot', 'main'])
    ok(await run('content', 'menu', 'add', menu, keys['/Home/News/Story'] as string))
  return keys
}

/** The group a person of the start folders is in; they may not read Kept. */
const newsroom = (keys: Record<string, string>) => ({
  granular: [
    {
      key: keys['/Home/News/Kept'] as string,
      permission: 'Umb.Document.Update',
      context: 'Document',
    },
  ],
})

describe(`content read within start folders (${dialectUnderTest})`, () => {
  let hosted: HostedContent
  let there: { keys: Record<string, string>; run: Run }
  let here: { keys: Record<string, string>; run: Run; nobody: Run; dir: string }
  const cleanup: Array<() => Promise<void> | void> = []

  beforeAll(async () => {
    hosted = await hostedContent()
    cleanup.push(hosted.close)
    const keys = await fill(hosted.run, (work) => work(hosted.db))
    const token = await hosted.person('newsroom', {
      start: { document: keys['/Home/News'] as string, element: keys.ours as string },
      ...newsroom(keys),
    })
    there = { keys, run: (...args) => hosted.runAs(token, ...args) }

    const site = localSite('start-folders')
    cleanup.push(() => rmSync(site.dir, { recursive: true, force: true }))
    writeFiles(site.dir, CONTENT_SITE)
    writeFileSync(
      join(site.dir, 'crombolo.config.ts'),
      `export default ${JSON.stringify({ workspaces: true, siteName: SITE })}\n`,
    )
    const folder: Run = (...args) => commandBesideLive(args, { cwd: site.dir, env: site.env() })
    ok(await folder('types', 'sync'))
    const own = await fill(folder, (work) => withSiteDb(site, work))
    await withSiteDb(site, async (db) => {
      const groups = new UserGroupRepository(db)
      const { id: _, ...admins } = (await groups.byAlias('admin')) as NonNullable<
        Awaited<ReturnType<typeof groups.byAlias>>
      >
      const top = { root: true, key: null }
      const saved = await groups.save({
        ...admins,
        key: randomUUID(),
        alias: 'newsroom',
        name: 'Newsroom',
        startNodes: {
          document: { root: false, key: own['/Home/News'] as string },
          element: { root: false, key: own.ours as string },
          media: top,
          blueprint: top,
        },
        ...newsroom(own),
      })
      expect(saved).toBe('saved')
    })
    ok(await folder('users', 'new', 'ada@example.com', '--group', 'newsroom', '--password'))
    const session = await sessionFor(site, 'ada@example.com')
    here = {
      keys: own,
      dir: site.dir,
      nobody: folder,
      async run(...args) {
        await keepSignIn(site, session)
        try {
          return await folder(...args)
        } finally {
          rmSync(site.credentials, { force: true })
        }
      },
    }
  })
  afterAll(async () => {
    while (cleanup.length > 0) await cleanup.pop()?.()
  })

  interface Found {
    total: number
    items: Array<{ name: string }>
  }
  const names = (ran: Ran) => {
    const { total, items } = JSON.parse(ok(ran)) as Found
    return { total, names: items.map((item) => item.name) }
  }
  const find = ['content', 'find', ...json]

  test('content find leaves out, and does not count, what they may not open', async () => {
    const theirs = { total: 3, names: ['News', 'Offers', 'Story'] }
    for (const { run, keys } of [here, there]) {
      expect(names(await run(...find))).toEqual(theirs)
      expect(names(await run(...find, '--name', 'Plans'))).toEqual({ total: 0, names: [] })
      expect(names(await run(...find, '--under', keys['/Home/News'] as string))).toEqual({
        total: 2,
        names: ['Offers', 'Story'],
      })
      for (const flag of ['--under', '--parent'])
        for (const place of ['/Home/Secret', '/Home', '/Home/News/Kept']) {
          const out = keys[place] as string
          const refused = await run('content', 'find', flag, out)
          const nothing = randomUUID()
          const missing = await run('content', 'find', flag, nothing)
          expect(refused.code, place).not.toBe(0)
          expect(refused, place).toEqual({
            ...missing,
            err: missing.err.replaceAll(nothing, out),
          })
        }
    }
    const named = await here.run('content', 'find', '--under', '/Home/Secret')
    expect(named.err).toContain('nothing named "Secret" — there is "News"')
  })

  test('the Library too, with its folder', async () => {
    const top = ['--under', 'library:/']
    expect(names(await here.run(...find, ...top))).toEqual({ total: 1, names: ['Foot'] })
    for (const flag of ['--under', '--parent']) {
      const refused = await here.run('content', 'find', flag, 'library:/Theirs')
      expect(refused.code).not.toBe(0)
      expect(refused.err).toContain('nothing named "Theirs" — there is "Ours"')
    }
    expect(names(await here.nobody(...find, ...top)).names).toEqual(['Foot', 'Main'])
  })

  test('content show --references counts what they may not open, and names none of it', async () => {
    for (const { run, keys } of [here, there]) {
      const show = ['content', 'show', keys['/Home/News/Story'] as string, '--references']
      const said = ok(await run(...show))
      expect(said).toContain('Used by 1 page, 1 Library item and 3 you may not open.')
      for (const kept of ['Kept', 'Secret', 'Theirs', 'Main']) expect(said).not.toContain(kept)
      const shown = async (...paging: string[]) =>
        (
          JSON.parse(ok(await run(...show, ...paging, ...json))) as {
            references: Found & { hidden: number }
          }
        ).references
      const all = await shown()
      expect(all).toMatchObject({ total: 5, hidden: 3 })
      expect(all.items.map((item) => item.name).sort()).toEqual(['Foot', 'Offers'])
      const pages = [await shown('--take', '1'), await shown('--take', '1', '--skip', '1')]
      expect(pages.flatMap((p) => p.items.map((item) => item.name)).sort()).toEqual([
        'Foot',
        'Offers',
      ])
    }
  })

  test('the rest that names a page: its access, its history and the recycle bin', async () => {
    for (const { run, keys } of [here, there]) {
      const out = keys['/Home/Secret/Plans'] as string
      for (const args of [
        ['content', 'access', 'show', out],
        ['content', 'history', out],
        ['content', 'history', keys['library:/Theirs/Main'] as string],
      ]) {
        const refused = await run(...args)
        expect(refused.code, args.join(' ')).not.toBe(0)
        expect(refused.out + refused.err, args.join(' ')).not.toMatch(/Plans|Main/)
      }
      ok(await run('content', 'history', keys['library:/Ours/Foot'] as string))
      const bin = await run('recycle-bin', 'list', '--content')
      expect(bin.code).not.toBe(0)
      expect(bin.err).toContain('You may not see the content recycle bin here')
      ok(await run('recycle-bin', 'list'))
    }
  })

  test('content export writes what they may open, and all of it only for who may', async () => {
    const wrote = join(here.dir, 'content', 'pages')
    const all = await here.run('content', 'export', '--all')
    expect(all.code).not.toBe(0)
    expect(all.err).toContain('you may not open all of them')
    expect((await here.run('content', 'export', '--root', '/Home/Secret')).code).not.toBe(0)
    expect(existsSync(wrote)).toBe(false)
    const said = ok(await here.run('content', 'export', '--root', '/Home/News'))
    expect(said).toContain('left out 1 page(s) you may not open')
    expect(existsSync(join(wrote, 'news', 'story.ts'))).toBe(true)
    expect(existsSync(join(wrote, 'news', 'kept.ts'))).toBe(false)
  })

  test('with nobody signed in, everything', async () => {
    const { nobody, keys } = here
    expect(names(await nobody(...find)).total).toBe(7)
    const show = ['content', 'show', '/Home/News/Story', '--references']
    expect(ok(await nobody(...show))).toContain('Used by 3 pages and 2 Library items.')
    expect(JSON.parse(ok(await nobody(...show, ...json))).references).toMatchObject({
      total: 5,
      hidden: 0,
    })
    ok(await nobody('content', 'access', 'show', keys['/Home/Secret/Plans'] as string))
    ok(await nobody('recycle-bin', 'list', '--content'))
    ok(await nobody('content', 'export', '--all'))
  })
})

test('what uses something is said with how many of it may not be opened', () => {
  const page = { key: 'k', name: 'A', kind: 'page' as const, path: '/A', type: 'p' }
  expect(usedByWords({ total: 0, hidden: 0, items: [] })).toBe('Nothing uses it.')
  expect(usedByWords({ total: 2, hidden: 2, items: [] })).toBe('Used by 2 items you may not open.')
  expect(usedByWords({ total: 3, hidden: 2, items: [page] })).toBe(
    'Used by 1 page and 2 you may not open.',
  )
  expect(usedByWords({ total: 9, hidden: 2, items: [page] })).toBe(
    'Used by 7 items and 2 you may not open.',
  )
  // A site from before 0.116.0 gives no count.
  expect(usedByWords({ total: 1, items: [page] })).toBe('Used by 1 page.')
})
