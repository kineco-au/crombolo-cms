/**
 * Story 592 from the command line: `content history --culture`, `content history compare`
 * and `content rollback --culture|--property`, on a page in two languages and a Library item.
 */

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { type LocalSite, localSite } from './support/local-site.ts'
import { cliLive } from './support/published.ts'
import { writeFiles } from './support/schema-files.ts'

type Run = { code: number | null; out: string; err: string }
const json = <T>(run: Run): T => {
  expect(run.code, run.err).toBe(0)
  return JSON.parse(run.out) as T
}

interface History {
  page: { kind: string }
  varies: boolean
  versions: Array<{
    id: string
    kind: string
    draft: boolean
    liveIn: string[]
    changes: Array<{ property: string; name: string; culture: string | null }>
  }>
  removed: unknown[]
  events: unknown[]
}
interface Compared {
  to: string
  rows: Array<{ property: string; culture: string | null; from: unknown; to: unknown }>
}

describe('in a site folder, in two languages', () => {
  let here: LocalSite
  /** The version live before the last three changes. */
  let then: string
  const run = (...args: string[]) => cliLive(here, args)
  const ok = (...args: string[]) => {
    const done = run(...args)
    expect(done.code, done.err).toBe(0)
    return done
  }
  const show = () =>
    json<{ values: Array<{ property: string; culture: string | null; value: unknown }> }>(
      run('content', 'show', '/Home', '-o', 'json'),
    ).values
  const value = (values: ReturnType<typeof show>, property: string, culture: string | null) =>
    values.find((v) => v.property === property && v.culture === culture)?.value

  beforeAll(async () => {
    here = localSite('history-cli')
    writeFiles(here.dir, {
      'schema/languages.ts': `import { language } from '@crombolo/crombolo/schema'

export const enUS = language({ iso: 'en-US', name: 'English', default: true })

export const frFR = language({ iso: 'fr-FR', name: 'French' })
`,
      'components/content-types/localised.type.ts': `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const localised = pageType({
  name: 'Localised',
  allowAtRoot: true,
  variesByCulture: true,
  properties: {
    title: { type: textstring, name: 'Title', variesByCulture: true },
    hero: { type: textstring, name: 'Hero' },
  },
})

`,
      'components/content-types/localised.tsx': 'export default () => <main />\n',
    })
    ok('types', 'sync')
    const steps = [
      ['new', '/Home', '--type', 'localised', '--culture', 'en-US', '--set', 'title=Hello'],
      ['update', '/Home', '--set', 'hero=a.jpg'],
      ['update', '/Home', '--culture', 'fr-FR', '--name', 'Accueil', '--set', 'title=Bonjour'],
      ['publish', '/Home'],
      ['update', '/Home', '--culture', 'fr-FR', '--set', 'title=Salut'],
      ['update', '/Home', '--culture', 'en-US', '--set', 'title=Hi'],
      ['update', '/Home', '--set', 'hero=b.jpg'],
    ]
    for (const step of steps) {
      ok('content', ...step)
      if (step[0] === 'publish')
        then = json<History>(run('content', 'history', '/Home', '-o', 'json')).versions[0]
          ?.id as string
    }
  }, 180_000)
  afterAll(() => rmSync(here.dir, { recursive: true, force: true }))

  test('history follows one language, with each version’s changes', () => {
    const all = json<History>(run('content', 'history', '/Home', '-o', 'json'))
    expect(all.varies).toBe(true)
    expect(all.page.kind).toBe('document')
    const changed = all.versions.filter((v) => v.changes.length > 0)
    expect(changed[0]?.changes).toEqual([{ property: 'hero', name: 'Hero', culture: null }])
    expect(changed[1]?.changes).toEqual([{ property: 'title', name: 'Title', culture: 'en-US' }])
    expect(all.versions.find((v) => v.kind === 'publish')?.liveIn.sort()).toEqual([
      'en-US',
      'fr-FR',
    ])
    const french = json<History>(
      run('content', 'history', '/Home', '--culture', 'fr-FR', '-o', 'json'),
    )
    expect(french.versions.flatMap((v) => v.changes).every((c) => c.culture === 'fr-FR')).toBe(true)
    expect(french.versions.length).toBeLessThan(all.versions.length)
    const text = ok('content', 'history', '/Home').out
    expect(text).toContain('en-US: Title')
    expect(text).toContain('All languages: Hero')
    expect(text).toContain('live in')
  }, 60_000)

  test('compare: a version against the draft in one language, and two versions', () => {
    const compared = json<Compared>(
      run('content', 'history', 'compare', '/Home', then, '--culture', 'fr-FR', '-o', 'json'),
    )
    expect(compared.to).toBe('draft')
    expect(compared.rows.map((r) => [r.property, r.culture, r.from, r.to])).toEqual([
      ['hero', null, 'a.jpg', 'b.jpg'],
      ['title', 'fr-FR', 'Bonjour', 'Salut'],
    ])
    const text = ok('content', 'history', 'compare', '/Home', then).out
    expect(text).toContain('"Bonjour"  →  "Salut"')
    expect(text).toContain('against the current one')
    const differs = ok('content', 'history', 'show', '/Home', then, '--diff').out
    expect(differs).toContain('now "Salut", this version "Bonjour"')
    expect(`${text}${differs}`).not.toContain('draft')
    const history = json<History>(run('content', 'history', '/Home', '-o', 'json'))
    const first = history.versions.at(-1)?.id as string
    const both = json<Compared>(
      run('content', 'history', 'compare', '/Home', first, then, '-o', 'json'),
    )
    expect(both.rows.some((r) => r.culture === 'fr-FR')).toBe(true)
    expect(run('content', 'history', 'compare', '/Home', '99999').code).toBe(
      ERROR_KINDS.not_found.exitCode,
    )
  }, 60_000)

  test('a version says the names it had, and a rename in one language', () => {
    ok('content', 'new', '/Names', '--type', 'localised', '--culture', 'en-US')
    ok('content', 'update', '/Names', '--culture', 'fr-FR', '--name', 'Noms')
    ok('content', 'update', '/Names', '--culture', 'fr-FR', '--name', 'Les noms')
    expect(ok('content', 'history', '/Names').out).toContain('fr-FR: Name')
    const { versions } = json<History>(run('content', 'history', '/Names', '-o', 'json'))
    const before = versions.slice(1).find((v) => v.kind === 'publish')?.id as string
    const shown = run('content', 'history', 'show', '/Names', before, '-o', 'json')
    expect(json<{ names: Record<string, string> }>(shown).names).toEqual({
      'en-US': 'Names',
      'fr-FR': 'Noms',
    })
    expect(ok('content', 'history', 'show', '/Names', before, '--diff').out).toContain(
      '"Names" (en-US), "Noms" (fr-FR)',
    )
    expect(ok('content', 'history', 'compare', '/Names', before).out).toContain(
      '"Noms"  →  "Les noms"',
    )
  }, 60_000)

  test('rollback restores one language, then one shared property, leaving the rest', () => {
    const french = json<{ cultures: string[] }>(
      run('content', 'rollback', '/Home', then, '--culture', 'fr-FR', '-o', 'json'),
    )
    expect(french).toMatchObject({ cultures: ['fr-FR'] })
    let values = show()
    expect([
      value(values, 'title', 'fr-FR'),
      value(values, 'title', 'en-US'),
      value(values, 'hero', null),
    ]).toEqual(['Bonjour', 'Hi', 'b.jpg'])
    ok('content', 'rollback', '/Home', then, '--property', 'hero')
    values = show()
    expect([value(values, 'title', 'en-US'), value(values, 'hero', null)]).toEqual(['Hi', 'a.jpg'])
    const unknown = run('content', 'rollback', '/Home', 'latest-published', '--culture', 'de-DE')
    expect(unknown.code).toBe(ERROR_KINDS.usage.exitCode)
    expect(unknown.err).toContain('no language de-DE')
  }, 60_000)

  test('says what a restore does across a changed type, and --dry-run changes nothing', () => {
    const history = json<History>(run('content', 'history', '/Home', '-o', 'json'))
    const now = history.versions[0]?.id as string
    const file = 'components/content-types/localised.type.ts'
    const before = readFileSync(join(here.dir, file), 'utf8')
    writeFiles(here.dir, {
      [file]: before
        .replace("name: 'Title', variesByCulture: true", "name: 'Title'")
        .replace('hero: {', "summary: { type: textstring, name: 'Summary' },\n    hero: {"),
    })
    ok('types', 'sync')
    expect(value(show(), 'title', null)).toBe('Hi')
    ok('content', 'update', '/Home', '--set', 'title=Main', '--set', 'summary=Since')
    const dry = json<Record<string, unknown>>(
      run('content', 'rollback', '/Home', now, '--dry-run', '-o', 'json'),
    )
    expect(dry).toMatchObject({
      dryRun: true,
      kept: [{ alias: 'summary', name: 'Summary', culture: null }],
      notRestored: [{ alias: 'title', culture: 'fr-FR', reason: 'shared-now' }],
    })
    expect(value(show(), 'title', null)).toBe('Main')
    const done = ok('content', 'rollback', '/Home', now)
    expect(done.out).toContain('kept, as it was added later: Summary')
    expect(done.out).toContain(
      'not brought back, as all languages now share one value: Title (fr-FR)',
    )
    expect([value(show(), 'title', null), value(show(), 'summary', null)]).toEqual(['Hi', 'Since'])
  }, 120_000)

  test('a Library item has a history too, rolled back as a page is', () => {
    ok('content', 'new', 'library:/Main', '--type', 'menu', '--set', 'alias=home')
    ok('content', 'update', 'library:/Main', '--set', 'alias=start')
    const history = json<History>(run('content', 'history', 'library:/Main', '-o', 'json'))
    expect(history.page.kind).toBe('element')
    ok('content', 'rollback', 'library:/Main', history.versions.at(-1)?.id as string)
    const shown = json<{ values: Array<{ property: string; value: unknown }> }>(
      run('content', 'show', 'library:/Main', '-o', 'json'),
    )
    expect(shown.values.find((v) => v.property === 'alias')?.value).toBe('home')
  }, 60_000)
})
