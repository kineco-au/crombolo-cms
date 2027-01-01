/**
 * Story 923: `crombolo types … --workspace` reads the workspace's own types, so one made only
 * there is found, shown, changed and removed by name.
 */

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { ContentTypeRepository, WorkspaceFileRepository, WorkspaceRepository } from '@crombolo/data'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { dialectUnderTest } from './support/db.ts'
import { type LocalSite, localSite, withSiteDb } from './support/local-site.ts'
import { cliLive } from './support/published.ts'
import { writeFiles } from './support/schema-files.ts'

const PAGE = 'components/content-types/contentPage.type.ts'
const PAGE_TEXT = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  properties: {
    title: { type: textstring, name: 'Title' },
  },
})
`
const file = (alias: string) => `components/content-types/${alias}.type.ts`

describe(`types only a workspace has, from the command line (${dialectUnderTest})`, () => {
  let here: LocalSite
  const run = (...args: string[]) => cliLive(here, args, { CROMBOLO_WORKSPACES: 'true' })
  const ok = (...args: string[]) => {
    const done = run(...args)
    expect(done.code, `${args.join(' ')}\n${done.out}${done.err}`).toBe(0)
    return done.out
  }
  const own = (workspace: string) =>
    withSiteDb(here, async (db) => {
      const id = (await new WorkspaceRepository(db).openNamed(workspace))?.id as number
      return new WorkspaceFileRepository(db).files(id)
    })
  const inMain = (path: string) => existsSync(join(here.dir, path))
  const block = (alias: string, workspace: string, ...more: string[]) =>
    ok('types', 'new', 'content-type', alias, '--element', '--workspace', workspace, ...more)

  beforeAll(() => {
    here = localSite('types-in-workspace')
    writeFiles(here.dir, { [PAGE]: PAGE_TEXT })
    ok('types', 'sync')
    ok('workspace', 'open', 'Cards')
    block('teaser', 'Cards')
  }, 90_000)
  afterAll(() => rmSync(here.dir, { recursive: true, force: true }))

  test('it is shown and listed there, and nowhere else', () => {
    const shown = JSON.parse(ok('types', 'show', 'teaser', '--workspace', 'Cards', '-o', 'json'))
    expect(shown).toMatchObject({ alias: 'teaser', kind: 'element', applied: null })
    const listed = (...more: string[]) =>
      (
        JSON.parse(ok('types', 'list', ...more, '-o', 'json')) as {
          items: Array<{ alias: string }>
        }
      ).items.map((one) => one.alias)
    expect(listed('--workspace', 'Cards')).toContain('teaser')
    expect(listed('--workspace', 'Cards')).toContain('contentPage')
    expect(listed()).not.toContain('teaser')
    expect(run('types', 'show', 'teaser').code).toBe(ERROR_KINDS.not_found.exitCode)
    expect(run('types', 'show', 'nothing', '--workspace', 'Cards').code).toBe(
      ERROR_KINDS.not_found.exitCode,
    )
    // Reading opens no workspace.
    expect(run('types', 'show', 'contentPage', '--workspace', 'Nobody').code).not.toBe(0)
    expect(ok('workspace', 'list')).not.toContain('Nobody')
  }, 120_000)

  test('it is updated, and its fields and tabs are changed', async () => {
    const at = ['--workspace', 'Cards']
    ok('types', 'update', 'teaser', '--name', 'Promo card', ...at)
    ok('types', 'property', 'add', 'teaser', 'strapline', '--type', 'textstring', ...at)
    ok('types', 'property', 'add', 'teaser', 'spare', '--type', 'textstring', ...at)
    ok('types', 'property', 'update', 'teaser', 'strapline', '--name', 'Said', ...at)
    ok('types', 'property', 'rename', 'teaser', 'strapline', 'lead', ...at)
    ok('types', 'property', 'remove', 'teaser', 'spare', ...at)
    ok('types', 'tab', 'add', 'teaser', 'Extra', ...at)
    const text = (await own('Cards')).get(file('teaser')) as string
    for (const said of ['Promo card', 'lead', 'Said', 'Extra']) expect(text).toContain(said)
    for (const gone of ['strapline:', 'spare']) expect(text).not.toContain(gone)
    expect(inMain(file('teaser'))).toBe(false)
    expect(readFileSync(join(here.dir, PAGE), 'utf8')).toBe(PAGE_TEXT)
  }, 240_000)

  test('another type is made of it, in either order, and it stays while used', async () => {
    ok('workspace', 'open', 'Made of')
    const at = ['--workspace', 'Made of']
    block('banner', 'Made of')
    ok('types', 'update', 'contentPage', '--compose', 'banner', ...at)
    block('wide', 'Made of', '--compose', 'banner')
    const files = await own('Made of')
    expect(files.get(PAGE)).toContain('compositions: [banner]')
    expect(files.get(file('wide'))).toContain('compositions: [banner]')
    const used = run('types', 'remove', 'banner', ...at)
    expect(used.code).toBe(ERROR_KINDS.refused.exitCode)
    expect((await own('Made of')).has(file('banner'))).toBe(true)
    // A second change, to what only the workspace's own copy of Main's type has.
    ok('types', 'update', 'contentPage', '--decompose', 'banner', ...at)
    ok('types', 'remove', 'wide', ...at)
    ok('types', 'remove', 'banner', ...at)
    const after = await own('Made of')
    expect([after.has(file('wide')), after.has(file('banner'))]).toEqual([false, false])
    expect(after.get(PAGE)).not.toContain('banner')
  }, 240_000)

  test('a field only the workspace has on a type Main has is changed there', async () => {
    ok('workspace', 'open', 'Fields')
    const at = ['--workspace', 'Fields']
    ok('types', 'property', 'add', 'contentPage', 'lead', '--type', 'textstring', ...at)
    ok('types', 'property', 'update', 'contentPage', 'lead', '--name', 'Said first', ...at)
    expect((await own('Fields')).get(PAGE)).toContain('Said first')
    ok('types', 'property', 'remove', 'contentPage', 'lead', ...at)
    expect((await own('Fields')).get(PAGE)).not.toContain('lead')
  }, 120_000)

  test('its layout stays when Main changed the type and another command changes it (story 998)', async () => {
    ok('workspace', 'open', 'Laid out')
    const at = ['--workspace', 'Laid out']
    ok('types', 'tab', 'add', 'contentPage', 'Later', ...at)
    ok('types', 'property', 'add', 'contentPage', 'intro', '--type', 'textstring', ...at)
    writeFiles(here.dir, {
      [PAGE]: PAGE_TEXT.replace(
        "name: 'Title' },\n",
        "name: 'Title' },\n    fromMain: { type: textstring, name: 'From Main' },\n",
      ),
    })
    ok('types', 'sync')
    ok('types', 'property', 'update', 'contentPage', 'intro', '--name', 'Said first', ...at)
    const text = (await own('Laid out')).get(PAGE) as string
    writeFiles(here.dir, { [PAGE]: PAGE_TEXT })
    ok('types', 'sync')
    for (const said of ["name: 'Later'", 'Said first', 'From Main']) expect(text).toContain(said)
  }, 180_000)

  test('a field added to a tab the type does not have brings the tab (story 1337)', async () => {
    ok('workspace', 'open', 'Tabs')
    const into = ['--type', 'textstring', '--tab', 'Nowhere yet']
    ok('types', 'property', 'add', 'contentPage', 'told', ...into, '--workspace', 'Tabs')
    ok('workspace', 'publish', 'Tabs', '--yes')
    ok('types', 'new', 'member-type', 'reader')
    ok('types', 'property', 'add', 'reader', 'told', ...into)
    const tabs = await withSiteDb(here, async (db) => {
      const all = [new ContentTypeRepository(db), new ContentTypeRepository(db, { kind: 'member' })]
      const [page, reader] = await Promise.all([
        all[0]?.byAlias('contentPage'),
        all[1]?.byAlias('reader'),
      ])
      return [page, reader].map((type) => {
        const at = type?.properties.find((p) => p.alias === 'told')?.containerKey
        return type?.containers.find((c) => c.key === at)?.name
      })
    })
    expect(tabs).toEqual(['Nowhere yet', 'Nowhere yet'])
    ok('types', 'property', 'remove', 'contentPage', 'told')
  }, 180_000)

  test('a data type only it has is used, updated and removed', async () => {
    ok('workspace', 'open', 'Shades')
    const at = ['--workspace', 'Shades']
    ok('types', 'new', 'data-type', 'shade', '--name', 'Shade', '--editor', 'toggle', ...at)
    ok('types', 'update', 'shade', '--name', 'Dark or light', ...at)
    ok('types', 'property', 'add', 'contentPage', 'dark', '--type', 'shade', ...at)
    const files = await own('Shades')
    expect(files.get('components/data-types/shade.type.ts')).toContain('Dark or light')
    expect(files.get(PAGE)).toContain('shade')
    const used = run('types', 'remove', 'shade', ...at)
    expect(used.code).toBe(ERROR_KINDS.refused.exitCode)
    expect(used.err + used.out).toContain('contentPage.dark')
    ok('types', 'property', 'remove', 'contentPage', 'dark', ...at)
    ok('types', 'remove', 'shade', ...at)
    expect((await own('Shades')).has('components/data-types/shade.type.ts')).toBe(false)
  }, 180_000)

  test('it is renamed with its template, given one, and published', async () => {
    ok('workspace', 'open', 'Renamed')
    const at = ['--workspace', 'Renamed']
    block('quote', 'Renamed', '--no-view')
    ok('components', 'new', '--block', 'quote', ...at)
    ok('types', 'rename', 'quote', 'saying', ...at)
    const files = await own('Renamed')
    expect([files.has(file('quote')), files.has(file('saying'))]).toEqual([false, true])
    const template = (alias: string) => `components/content-types/${alias}.tsx`
    expect([files.has(template('quote')), files.has(template('saying'))]).toEqual([false, true])
    const again = run('types', 'new', 'content-type', 'saying', '--element', ...at)
    expect(again.code).toBe(ERROR_KINDS.conflict.exitCode)
    ok('workspace', 'publish', 'Renamed', '--yes')
    expect([inMain(file('saying')), inMain(template('saying'))]).toEqual([true, true])
    expect(ok('types', 'show', 'saying')).toContain('Element type')
  }, 180_000)

  test('a type of Main’s renamed there goes by its new name there alone', async () => {
    ok('types', 'new', 'content-type', 'story', '--at-root')
    ok('workspace', 'open', 'Moved')
    const at = ['--workspace', 'Moved']
    ok('types', 'rename', 'story', 'article', ...at)
    expect(run('types', 'show', 'story', ...at).code).toBe(ERROR_KINDS.not_found.exitCode)
    ok('types', 'update', 'article', '--name', 'News story', ...at)
    ok('types', 'update', 'contentPage', '--allow-child', 'article', ...at)
    // Main's own change since is kept, and the workspace's name for it.
    ok('types', 'property', 'add', 'contentPage', 'since', '--type', 'textstring')
    ok('types', 'property', 'add', 'contentPage', 'later', '--type', 'textstring', ...at)
    const files = await own('Moved')
    expect(files.get(file('article'))).toContain('News story')
    for (const kept of ['article', 'since', 'later']) expect(files.get(PAGE)).toContain(kept)
    expect([inMain(file('story')), inMain(file('article'))]).toEqual([true, false])
  }, 180_000)

  test('trying a change changes nothing', async () => {
    const before = (await own('Cards')).get(file('teaser'))
    ok('types', 'update', 'teaser', '--name', 'Tried', '--dry-run', '--workspace', 'Cards')
    expect((await own('Cards')).get(file('teaser'))).toBe(before as string)
  }, 60_000)
})
