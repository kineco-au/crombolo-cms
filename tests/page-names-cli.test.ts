/**
 * Story 739 from the command line: a page made, renamed, moved, restored or rolled back beside
 * one of its name takes a free one and the command says so, and `upgrade check` lists the pages
 * a site already has beside another of the same name, changing none.
 */

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { connect } from '@crombolo/data'
import { type LocalSite, localSite } from './support/local-site.ts'
import { cliLive } from './support/published.ts'
import { writeFiles } from './support/schema-files.ts'

let site: LocalSite
const ok = (...args: string[]) => {
  const run = cliLive(site, args)
  expect(run.code, `${args.join(' ')}\n${run.out}${run.err}`).toBe(0)
  return run.out
}
const json = <T>(...args: string[]) => JSON.parse(ok(...args, '-o', 'json')) as T
const make = (path: string, ...more: string[]) =>
  json<{ key: string; name: string; path: string }>(
    'content',
    'new',
    path,
    '--type',
    'contentPage',
    ...more,
  )
const said = (asked: string, name: string) =>
  `There is already a page called "${asked}" there, so this one is called "${name}".`

beforeAll(() => {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  site = localSite('page-names')
  writeFiles(site.dir, {
    'components/content-types/contentPage.type.ts': `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  get allowChildren() {
    return [contentPage]
  },
  properties: { title: { type: textstring, name: 'Title' } },
})
`,
    'components/content-types/contentPage.tsx': 'export default () => <main />\n',
  })
  ok('types', 'sync')
}, 120_000)
afterAll(() => rmSync(site.dir, { recursive: true, force: true }))

describe('a page beside one of its name, from the command line', () => {
  test('new, update, move, restore and rollback take a free name and say so', () => {
    make('/Home')
    make('/Home/Team')
    expect(make('/Home/Team')).toMatchObject({ name: 'Team (1)', path: '/Home/Team (1)' })
    expect(ok('content', 'new', '/Home/Team', '--type', 'contentPage')).toContain(
      said('Team', 'Team (2)'),
    )

    const news = make('/Home/News')
    expect(ok('content', 'update', news.key, '--name', 'Team')).toContain(said('Team', 'Team (3)'))
    expect(json<{ name: string }>('content', 'update', news.key, '--name', 'Team').name).toBe(
      'Team (3)',
    )

    const top = make('/Team')
    const moved = json<{ items: Array<{ name: string }> }>(
      ...['content', 'move', top.key, '--to', '/Home'],
    )
    expect(moved.items.map((i) => i.name)).toEqual(['Team (4)'])

    ok('content', 'update', news.key, '--name', 'News')
    ok('content', 'delete', news.key)
    make('/Home/News')
    expect(ok('recycle-bin', 'restore', news.key)).toContain(said('News', 'News (1)'))

    const page = make('/Home/Offers')
    ok('content', 'update', page.key, '--name', 'Sale')
    make('/Home/Offers')
    const { versions } = json<{ versions: Array<{ id: string }> }>('content', 'history', page.key)
    const offers = versions.at(-1)?.id as string
    const back = json<{ page: { name: string } }>('content', 'rollback', page.key, offers)
    expect(back.page.name).toBe('Offers (1)')
  }, 180_000)

  test('a merge names each page that takes one', () => {
    ok('workspace', 'open', 'Spring')
    make('/Contact', '--workspace', 'Spring')
    make('/Contact')
    expect(ok('workspace', 'publish', 'Spring', '--dry-run')).toContain(
      said('Contact', 'Contact (1)'),
    )
    const merged = json<{ warnings: string[] }>('workspace', 'publish', 'Spring', '--yes')
    expect(merged.warnings).toEqual([said('Contact', 'Contact (1)')])
  }, 120_000)

  test('upgrade check lists the pages of one name by where they are, and changes none', async () => {
    const check = () =>
      json<{ sameNames: Array<{ name: string; place: string; pages: string[] }> }>(
        'upgrade',
        'check',
      ).sameNames
    expect(check()).toEqual([])
    const one = make('/Home/Staff')
    const two = make('/Home/People')
    const db = await connect({ dialect: 'sqlite', file: join(site.dir, 'site.sqlite') })
    await db.q.updateTable('node').set({ text: 'Staff' }).where('unique_id', '=', two.key).execute()
    await db.close()
    expect(check()).toEqual([
      { name: 'Staff', culture: null, place: '/Home', pages: [one.key, two.key] } as never,
    ])
    expect(ok('upgrade', 'check')).toContain(
      `2 pages under /Home are called "Staff": rename one of them (${one.key}, ${two.key})`,
    )
    ok('content', 'update', two.key, '--name', 'Folk')
    expect(check()).toEqual([])
  }, 120_000)

  test('upgrade check names the files left of a workspace that is gone', async () => {
    const left = () => json<{ filesLeft: number[] }>('upgrade', 'check').filesLeft
    expect(left()).toEqual([])
    const db = await connect({ dialect: 'sqlite', file: join(site.dir, 'site.sqlite') })
    await db.q
      .insertInto('workspace_file')
      .values({ workspace_id: 999999, path: 'a.ts', base_hash: 'x', hash: 'x', class: null })
      .execute()
    await db.close()
    expect(left()).toEqual([999999])
    expect(ok('upgrade', 'check')).toContain('a workspace that is gone (number 999999)')
  }, 120_000)
})
