/**
 * Story 1252: what a command puts in a workspace is in the audit log, by whoever ran it. A command
 * that takes a workspace and changes something is tried here, or named with why it isn't.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { rmSync } from 'node:fs'
import type { BaseCommand } from '../packages/cli/src/base.ts'
import { loadCli } from '../packages/cli/src/load.ts'
import { dataTypeKeyFor, typeKeyFor } from '../packages/schema/src/keys.ts'
import { ADMIN } from './support/harness.ts'
import {
  cli,
  keepSignIn,
  type LocalSite,
  localSite,
  sessionFor,
  withSiteDb,
} from './support/local-site.ts'
import { writeFiles } from './support/schema-files.ts'

const PAGE = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  properties: {
    title: { type: textstring, name: 'Title' },
  },
})
`

type Entry = [action: string, entityType: string, entityKey: string, entityName: string]
const view = (action: string, path: string): Entry => [
  action,
  'PartialView',
  path,
  path.split('/').at(-1) as string,
]
const type = (action: string, alias: string, name: string): Entry => [
  action,
  'DocumentType',
  typeKeyFor('document', alias),
  name,
]

/** Each, in this order, and the entries it leaves. */
const TRIED: Array<[id: string, args: string[], entries: Entry[]]> = [
  [
    'types:new',
    ['content-type', 'article', '--at-root'],
    [type('Create', 'article', 'Article'), view('Create', '/content-types/article.tsx')],
  ],
  [
    'types:new',
    ['data-type', 'shade', '--editor', 'textstring'],
    [['Create', 'DataType', dataTypeKeyFor('shade'), 'Shade']],
  ],
  ['types:update', ['article', '--name', 'Story'], [type('Save', 'article', 'Story')]],
  ['types:tab:add', ['article', 'Extra'], [type('Save', 'article', 'Story')]],
  ['types:tab:add', ['article', 'More'], [type('Save', 'article', 'Story')]],
  ['types:tab:rename', ['article', 'Extra', 'Other'], [type('Save', 'article', 'Story')]],
  ['types:tab:move', ['article', 'More', '--before', 'Other'], [type('Save', 'article', 'Story')]],
  ['types:tab:remove', ['article', 'More'], [type('Save', 'article', 'Story')]],
  [
    'types:property:add',
    ['article', 'lead', '--type', 'textstring', '--tab', 'Other'],
    [type('Save', 'article', 'Story')],
  ],
  [
    'types:property:add',
    ['article', 'body', '--type', 'textstring', '--tab', 'Other'],
    [type('Save', 'article', 'Story')],
  ],
  [
    'types:property:update',
    ['article', 'lead', '--name', 'Said'],
    [type('Save', 'article', 'Story')],
  ],
  [
    'types:property:move',
    ['article', 'body', '--before', 'lead'],
    [type('Save', 'article', 'Story')],
  ],
  ['types:property:rename', ['article', 'lead', 'intro'], [type('Save', 'article', 'Story')]],
  ['types:property:remove', ['article', 'body'], [type('Save', 'article', 'Story')]],
  ['types:new', ['content-type', 'teaser', '--element'], [type('Create', 'teaser', 'Teaser')]],
  // A renamed type keeps its key.
  [
    'types:rename',
    ['teaser', 'banner'],
    [type('Delete', 'teaser', 'Teaser'), type('Create', 'teaser', 'Teaser')],
  ],
  ['types:remove', ['banner'], [type('Delete', 'teaser', 'Teaser')]],
  ['components:new', ['shared/card'], [view('Create', '/shared/card.tsx')]],
  ['assets:new', ['stylesheet', 'more.css'], [['Create', 'Stylesheet', '/more.css', 'more.css']]],
  ['types:new', ['form', 'salesAnswers'], [type('Create', 'salesAnswers', 'Sales answers')]],
  ['forms:new', ['sales', '--type', 'salesAnswers'], [view('Create', '/forms/sales.tsx')]],
  ['forms:remove', ['sales'], [view('Delete', '/forms/sales.tsx')]],
]

const ROWS = 'it changes pages, Library items or media, whose writer records each'
const SETTINGS = 'it saves a setting, whose writer or its own `audit` records it'
/** Why each other is not tried here. */
const NAMED: Array<[ids: RegExp, why: string]> = [
  [/^(content|media):/, ROWS],
  [/^commerce:match$/, ROWS],
  [/^(seo|synonyms):|^extension:settings$/, SETTINGS],
  [/^components:middleware:/, 'it turns one on or off and writes no file; its route records it'],
  [/^site:(apply|deploy|import)$/, 'its own `audit` records the import'],
  [/^site:check$/, 'only ever a dry run'],
  [/^start$/, 'it serves the site'],
  [/^workflows:/, 'refused with a workspace'],
]

let site: LocalSite
beforeAll(async () => {
  site = localSite('recorded-in-a-workspace')
  writeFiles(site.dir, { 'components/content-types/contentPage.type.ts': PAGE })
  const ok = (...args: string[]) => {
    const run = cli(site, args)
    expect(run.code, run.out + run.err).toBe(0)
  }
  ok('types', 'sync')
  await keepSignIn(site, await sessionFor(site, ADMIN.username))
  ok('workspace', 'open', 'Shop')
}, 90_000)
afterAll(() => rmSync(site.dir, { recursive: true, force: true }))

const entriesSince = (id: number) =>
  withSiteDb(site, (db) =>
    db.q.selectFrom('audit_entry').selectAll().where('id', '>', id).orderBy('id').execute(),
  )
const last = async () => Number((await entriesSince(0)).at(-1)?.id ?? 0)

async function entriesOf(id: string, args: string[], env: Record<string, string> = {}) {
  const before = await last()
  const run = cli(site, [...id.split(':'), ...args, '--workspace', 'Shop'], env)
  expect(run.code, run.out + run.err).toBe(0)
  return entriesSince(before)
}
const said = (entries: Awaited<ReturnType<typeof entriesSince>>) =>
  entries.map((e) => [e.action, e.entity_type, e.entity_key, e.entity_name]).sort()

describe('what a command puts in a workspace (story 1252)', () => {
  for (const [id, args, entries] of TRIED)
    test(`${id.replaceAll(':', ' ')} ${args.join(' ')} is in the audit log, in the person's name`, async () => {
      const left = await entriesOf(id, args)
      expect(said(left)).toEqual([...entries].sort())
      for (const entry of left)
        expect(entry).toMatchObject({
          user_name: 'Administrator',
          source: 'cli',
          category: 'schema',
          detail: 'In the workspace "Shop"',
        })
    }, 60_000)

  test('a setting is recorded too', async () => {
    const left = await entriesOf('seo:set', ['titleSuffix', ' | Acme'])
    expect(left.map((e) => e.user_name)).toEqual(['Administrator'])
  }, 60_000)

  test('every command that changes something in a workspace is tried above, or named', async () => {
    const { config } = await loadCli()
    const aliases = new Set(config.commands.flatMap((c) => c.aliases))
    const ids: string[] = []
    for (const command of config.commands.filter((c) => !aliases.has(c.id))) {
      const declared = (await command.load()) as unknown as typeof BaseCommand
      if ('workspace' in (declared.flags ?? {}) && declared.spec.effects !== 'read_only')
        ids.push(command.id)
    }
    const tried = new Set(TRIED.map(([id]) => id))
    const named = (id: string) => NAMED.some(([pattern]) => pattern.test(id))
    expect(ids.filter((id) => !tried.has(id) && !named(id))).toEqual([])
    expect([...tried].filter((id) => !ids.includes(id) || named(id))).toEqual([])
    expect(NAMED.filter(([pattern]) => !ids.some((id) => pattern.test(id)))).toEqual([])
  })
})
