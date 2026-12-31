/**
 * Story 581 from the command line: media in a language listed, found, shown, changed, added,
 * taken away, imported and exported, in a site folder and with --profile, with what is refused.
 */

import { afterAll, afterEach, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { CliTokenPermissions, RemotePermissions } from '@crombolo/core'
import { UserGroupRepository } from '@crombolo/data'
import { bootstrapDatabase } from '@crombolo/server'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { BACKOFFICE, type Harness, signInAsGroup, V1 } from './support/harness.ts'
import {
  keepSignIn,
  type LocalSite,
  localSite,
  serveSite,
  sessionFor,
} from './support/local-site.ts'
import { brochureTs, DE, EN, FR, picture } from './support/media-languages.ts'
import { type MovingSite, movingSite } from './support/media-moves.ts'
import { cliLive, commandBesideLive } from './support/published.ts'
import { writeFiles } from './support/schema-files.ts'

setDefaultTimeout(120_000)

type Run = { code: number | null; out: string; err: string }
const json = <T>(run: Run): T => {
  expect(run.code, run.err).toBe(0)
  return JSON.parse(run.out) as T
}
interface Shown {
  key: string
  name: string
  file: string | null
  alt: string | null
  size: number | null
  culture: string | null
  languages: Array<{ culture: string; name: string; file: string | null }>
}
interface Listed {
  total: number
  items: Array<{ name: string; path: string; size: number | null; languages: string[] }>
}
const { not_found, refused, usage } = ERROR_KINDS

const upload = (name: string, label: string, extensions: string[]) =>
  `import { dataType } from '@crombolo/crombolo/schema'

export const ${name} = dataType({
  name: '${label}',
  editor: 'Umbraco.UploadField',
  editorUi: 'Umb.PropertyEditorUi.UploadField',
  config: { fileExtensions: ${JSON.stringify(extensions)} },
})
`
const guideType = (varies: boolean) => {
  const vary = varies ? ', variesByCulture: true' : ''
  return `import { label, mediaType, textstring } from '@crombolo/crombolo/schema'
import { guideFile } from '../data-types/guideFile.type.ts'

export const guide = mediaType({
  name: 'Guide',
  allowAtRoot: true,
${varies ? '  variesByCulture: true,\n' : ''}  properties: {
    umbracoFile: { type: guideFile, name: 'File'${vary} },
    umbracoExtension: { type: label, name: 'Type'${vary} },
    altText: { type: textstring, name: 'Alternative text'${vary} },
  },
})
`
}
const PLAIN = `import { label, mediaType } from '@crombolo/crombolo/schema'
import { plainFile } from '../data-types/plainFile.type.ts'

export const plain = mediaType({
  name: 'Plain',
  allowAtRoot: true,
  properties: { umbracoFile: { type: plainFile, name: 'File' }, umbracoExtension: { type: label, name: 'Type' } },
})
`
const typeFiles = (dir: string) =>
  writeFiles(dir, {
    'components/data-types/guideFile.type.ts': upload('guideFile', 'Guide file', [
      'guide',
      'guidex',
    ]),
    'components/data-types/plainFile.type.ts': upload('plainFile', 'Plain file', ['plain']),
    'components/media-types/guide.type.ts': guideType(true),
    'components/media-types/plain.type.ts': PLAIN,
    'components/media-types/brochure.type.ts': brochureTs({ varies: true }),
  })
const language = (h: Harness, isoCode: string, name: string) =>
  h.post(`${V1}/language`, {
    isoCode,
    name,
    isDefault: false,
    isMandatory: false,
    fallbackIsoCode: null,
  })

describe('in a site folder', () => {
  let here: LocalSite
  const run = (args: string[], env: Record<string, string> = {}) => cliLive(here, args, env)
  const ok = (...args: string[]) => {
    const done = run(args)
    expect(done.code, `${args.join(' ')}: ${done.err}`).toBe(0)
    return done.out
  }
  const show = (ref: string, ...more: string[]) =>
    json<Shown>(run(['media', 'show', ref, ...more, '-o', 'json']))
  const put = (path: string, text: string) => {
    mkdirSync(join(here.dir, path, '..'), { recursive: true })
    writeFileSync(join(here.dir, path), text)
    return join(here.dir, path)
  }
  const bytesOf = (src: string | null | undefined) =>
    readFileSync(
      join(here.config.mediaDir, ...(src ?? '').replace('/media/', '').split('/')),
      'utf8',
    )

  beforeAll(async () => {
    here = localSite('media-language-cli')
    typeFiles(here.dir)
    await (await bootstrapDatabase(here.config)).db.close()
    const h = await serveSite(here, {}, {}, { eachPublished: true })
    try {
      for (const [iso, name] of [
        [DE, 'German'],
        [FR, 'French'],
      ] as const)
        expect((await language(h, iso, name)).status).toBe(201)
      const groups = new UserGroupRepository(h.server.db)
      const editor = await groups.byAlias('editor')
      if (!editor) throw new Error('no editor group')
      await groups.save({ ...editor, hasAccessToAllLanguages: false, languages: [DE] })
      await signInAsGroup(h, 'editor', 'dora@example.com')
    } finally {
      await h.db.close()
    }
  })
  afterAll(() => rmSync(here.dir, { recursive: true, force: true }))

  test('import: a folder’s files for each language, again unchanged, and one file for a language', () => {
    put('photos/cove.guide', 'cove')
    put('photos/cove.de-DE.guide', 'bucht')
    put('photos/cove.fr-FR.guidex', 'anse')
    put('photos/alone.de-DE.guide', 'alone')
    put('photos/quay.plain', 'quay')
    put('photos/quay.de-DE.plain', 'kai')
    const dry = ok('media', 'import', 'photos', '--dry-run')
    expect(dry).toContain('4 file(s) and 0 folder(s) to create, 0 already here, 2 to update')
    const done = json<{ created: number; updated: number }>(
      run(['media', 'import', 'photos', '-o', 'json']),
    )
    expect(done).toMatchObject({ created: 4, updated: 2 })
    const cove = show('/cove.guide')
    expect(cove.languages.map((l) => [l.culture, l.name, bytesOf(l.file)])).toEqual([
      [EN, 'cove.guide', 'cove'],
      [DE, 'cove.guide', 'bucht'],
      [FR, 'cove.guide', 'anse'],
    ])
    // One with nothing beside it, and one whose type does not vary, are items of their own.
    expect(show('/alone.de-DE.guide').languages.map((l) => l.culture)).toEqual([EN])
    expect(show('/quay.de-DE.plain')).toMatchObject({ culture: null, languages: [] })
    expect(
      json<{ skipped: number; changed: boolean }>(run(['media', 'import', 'photos', '-o', 'json'])),
    ).toMatchObject({ skipped: 6, changed: false })

    const kai = put('hafen.guide', 'hafen')
    const given = ['media', 'import', kai, '--name', 'alone.de-DE.guide', '--culture', 'de-de']
    expect(ok(...given, '--alt', 'Allein')).toContain('updated')
    expect(show('/alone.de-DE.guide', '--culture', DE)).toMatchObject({
      culture: DE,
      alt: 'Allein',
    })
    expect(show('/alone.de-DE.guide')).toMatchObject({ culture: EN, alt: null })
    expect(ok(...given, '--alt', 'Allein')).toContain('1 already here')
    put('hafen.guide', 'anders')
    expect(ok(...given)).toContain('1 differ')
  })

  test('import --culture: refused on a type that does not vary, a language not there, a folder, and a new item without a language it must have', () => {
    const plain = put('one.plain', 'one')
    const guide = put('neu.guide', 'neu')
    for (const [args, kind, says] of [
      [[plain, '--culture', DE], refused, 'which does not vary by language'],
      [[guide, '--culture', 'nl-NL'], not_found, 'The site has no language "nl-NL".'],
      [['photos', '--culture', DE], usage, 'are for one file, not a folder'],
      [[guide, '--culture', DE], refused, 'It needs a name in English'],
    ] as const) {
      const done = run(['media', 'import', ...args])
      expect([done.code, done.err.includes(says)], done.err).toEqual([kind.exitCode, true])
    }
    expect(json<Listed>(run(['media', 'find', '--name', 'neu', '-o', 'json'])).total).toBe(0)
  })

  test('list, find and show: in a language, and which each is in', () => {
    ok('media', 'update', '/cove.guide', '--culture', DE, '--name', 'Bucht')
    const listed = json<Listed>(run(['media', 'list', '--culture', DE, '-o', 'json']))
    const by = (name: string) => listed.items.find((i) => i.name === name)
    expect(by('Bucht')).toMatchObject({ path: '/cove.guide', languages: [EN, DE, FR] })
    expect(by('quay.plain')).toMatchObject({ languages: [] })
    expect(ok('media', 'list')).toContain(`/cove.guide  (${EN}, ${DE}, ${FR})`)
    const find = (...more: string[]) =>
      json<Listed>(run(['media', 'find', ...more, '-o', 'json'])).items.map((i) => i.path)
    expect(find('--name', 'bucht')).toEqual([])
    expect(find('--name', 'bucht', '--culture', DE)).toEqual(['/cove.guide'])
    expect(find('--name', 'cove', '--culture', DE)).toEqual([])
    expect(find('--name', 'quay.p', '--culture', DE)).toEqual(['/quay.plain'])

    const text = ok('media', 'show', '/cove.guide', '--culture', DE)
    expect(text).toContain(`language   ${DE}`)
    expect(text).toContain(`${EN}    cove.guide`)
    // One that is the same in every language is shown whichever is asked for.
    expect(show('/quay.plain', '--culture', DE).culture).toBeNull()
    for (const [args, says] of [
      [['show', '/alone.de-DE.guide', '--culture', FR], `is not in ${FR}. It is in`],
      [['show', '/cove.guide', '--culture', 'nl-NL'], 'The site has no language "nl-NL".'],
      [['list', '--culture', 'nl-NL'], 'The site has no language "nl-NL".'],
      [['find', '--name', 'a', '--culture', 'nl-NL'], 'The site has no language "nl-NL".'],
      [['export', '--out', 'x', '--culture', 'nl-NL'], 'The site has no language "nl-NL".'],
    ] as const) {
      const done = run(['media', ...args])
      expect([done.code, done.err.includes(says)], done.err).toEqual([not_found.exitCode, true])
    }
  })

  test('update --culture: name, words and file, a language added and one taken away', () => {
    const file = put('nouvelle.guide', 'nouvelle')
    const dry = ['media', 'update', '/alone.de-DE.guide', '--culture', FR, '--file', file]
    expect(ok(...dry, '--dry-run')).toContain(`Would add ${FR} to /alone.de-DE.guide: its file.`)
    expect(show('/alone.de-DE.guide').languages).toHaveLength(2)
    const added = json<{ changed: string[]; culture: string }>(
      run([...dry, '--set', 'altText=Seule', '-o', 'json']),
    )
    expect(added).toMatchObject({ culture: FR, changed: ['file', 'values', 'language'] })
    const french = show('/alone.de-DE.guide', '--culture', FR)
    expect([french.alt, bytesOf(french.file)]).toEqual(['Seule', 'nouvelle'])
    const english = show('/alone.de-DE.guide')
    expect([english.alt, bytesOf(english.file)]).toEqual([null, 'alone'])

    const gone = ['media', 'update', '/alone.de-DE.guide', '--culture', FR, '--remove']
    expect(ok(...gone)).toContain(`Took ${FR} away from /alone.de-DE.guide.`)
    expect(show('/alone.de-DE.guide').languages.map((l) => l.culture)).toEqual([EN, DE])
    // Kept for the version that had it (story 846).
    expect(bytesOf(french.file)).toBe('nouvelle')
    for (const [args, kind, says] of [
      [gone.slice(2), not_found, `is not in ${FR}`],
      [['/alone.de-DE.guide', '--remove'], usage, '--culture'],
      [['/alone.de-DE.guide', '--culture', EN, '--remove'], refused, 'It needs a name in English'],
      [['/quay.plain', '--culture', DE, '--name', 'Kai'], refused, 'does not vary by language'],
      [['/cove.guide', '--culture', 'nl-NL', '--name', 'x'], not_found, 'has no language "nl-NL"'],
      [['/cove.guide', '--set', 'nothing=x'], refused, 'has no property "nothing"'],
    ] as const) {
      const done = run(['media', 'update', ...args])
      expect([done.code, done.err.includes(says)], done.err).toEqual([kind.exitCode, true])
    }
  })

  test('export: every language’s file, read back by an import, or one language’s alone', () => {
    const listed = (dir: string) => readdirSync(join(here.dir, dir)).sort()
    expect(json(run(['media', 'export', '--out', 'out', '-o', 'json']))).toMatchObject({
      files: 7,
      missing: [],
    })
    // An item's own name is written as it always was; the language after it, as the site codes it.
    expect(listed('out')).toEqual([
      'alone.de-de.de-DE.guide',
      'alone.de-de.guide',
      'cove.de-DE.guide',
      'cove.fr-FR.guidex',
      'cove.guide',
      'quay.de-de.plain',
      'quay.plain',
    ])
    expect(readFileSync(join(here.dir, 'out/cove.de-DE.guide'), 'utf8')).toBe('bucht')
    ok('media', 'folder', 'new', '/Again')
    expect(json(run(['media', 'import', 'out', '--under', '/Again', '-o', 'json']))).toMatchObject({
      created: 4,
      updated: 3,
    })
    const again = show('/Again/cove.guide').languages.map((l) => [l.culture, bytesOf(l.file)])
    expect(again).toEqual([
      [EN, 'cove'],
      [DE, 'bucht'],
      [FR, 'anse'],
    ])
    ok('media', 'export', '--out', 'german', '--culture', DE)
    expect(listed('german')).toEqual([
      'again',
      'alone.de-de.guide',
      'cove.guide',
      'quay.de-de.plain',
      'quay.plain',
    ])
    expect(readFileSync(join(here.dir, 'german/cove.guide'), 'utf8')).toBe('bucht')
  })

  test('types update: whether an item is left out of a language it is missing from', () => {
    const file = join(here.dir, 'components/media-types/guide.type.ts')
    const update = (...more: string[]) => run(['types', 'update', 'guide', ...more])
    const on = update('--leave-out-where-missing')
    expect(on.code, on.err).toBe(0)
    expect(on.out).toContain('left out of a language an item is missing from')
    expect(readFileSync(file, 'utf8')).toContain('leaveOutWhereMissing: true')
    const off = update('--no-leave-out-where-missing')
    expect(off.out).toContain('shown as in the default language where an item is missing from one')
    expect(readFileSync(file, 'utf8')).not.toContain('leaveOutWhereMissing: true')
  })

  test('someone limited to German changes German, and no English', async () => {
    const env = { CROMBOLO_CLI_ACCESS: 'sign-in' }
    await keepSignIn(here, await sessionFor(here, 'dora@example.com'))
    const file = put('dora.guide', 'dora')
    const german = ['media', 'update', '/cove.guide', '--culture', DE, '--alt', 'Doras']
    expect(run(german, env).code).toBe(0)
    for (const args of [
      ['media', 'update', '/cove.guide', '--alt', 'Hers'],
      ['media', 'update', '/cove.guide', '--culture', FR, '--remove'],
      ['media', 'update', '/cove.guide', '--culture', FR, '--file', file],
      ['media', 'import', file],
    ]) {
      const done = run(args, env)
      expect([done.code, done.err.includes('You may not edit')], done.err).toEqual([
        refused.exitCode,
        true,
      ])
    }
    expect(show('/cove.guide').languages).toHaveLength(3)
  })
})

describe('on a hosted site, with --profile', () => {
  const cleanup: Array<() => Promise<void> | void> = []
  afterEach(async () => {
    while (cleanup.length > 0) await cleanup.pop()?.()
  })
  async function hosted(as: (s: MovingSite) => Promise<Harness> = async (s) => s.h) {
    const s = await movingSite({ varies: true })
    cleanup.push(() => s.close())
    const listening = Bun.serve({ port: 0, fetch: (request) => s.h.server.fetch(request) })
    cleanup.push(() => listening.stop(true))
    const dir = mkdtempSync(join(process.cwd(), 'output', 'media-language-hosted-'))
    cleanup.push(() => rmSync(dir, { recursive: true, force: true }))
    writeFileSync(join(dir, 'profiles'), `[prod]\nurl = "http://localhost:${listening.port}"\n`)
    const person = await as(s)
    const made = await person.post(`${BACKOFFICE}/crombolo/api/cli-tokens`, { name: 'media' })
    expect(made.status, await made.clone().text()).toBeLessThan(300)
    const { token } = (await made.json()) as { token: string }
    const run = (args: string[]): Promise<Run> =>
      commandBesideLive([...args, '--profile', 'prod'], {
        cwd: dir,
        env: {
          ...process.env,
          CROMBOLO_PROFILES_FILE: join(dir, 'profiles'),
          CROMBOLO_TOKEN: token,
        },
      })
    const key = await s.create({ [EN]: 'Hours' }, [
      await s.file(EN, 'en.png'),
      ...s.text('altText', { [EN]: 'Open' }),
    ])
    return { s, run, dir, key, origin: `http://localhost:${listening.port}` }
  }

  test('a language added, shown, listed, changed and taken away, each refusal with its exit code', async () => {
    const { s, run, dir, key } = await hosted()
    const file = join(dir, 'de.png')
    writeFileSync(file, picture(4, 4))
    const german = ['media', 'update', '/Hours', '--culture', DE]
    const added = json<{ changed: string[] }>(
      await run([
        ...german,
        '--name',
        'Zeiten',
        '--set',
        'altText=Offen',
        '--file',
        file,
        '-o',
        'json',
      ]),
    )
    expect(added.changed.sort()).toEqual(['file', 'language', 'name', 'values'])
    expect((await s.held(key)).names).toEqual({ [EN]: 'Hours', [DE]: 'Zeiten' })
    const shown = json<Shown>(await run(['media', 'show', '/Hours', '--culture', DE, '-o', 'json']))
    expect(shown).toMatchObject({ name: 'Zeiten', alt: 'Offen', culture: DE })
    expect(shown.languages.map((l) => l.culture)).toEqual([EN, DE])
    expect(shown.file).toBe(await s.src(key, DE))
    const found = await run(['media', 'find', '--name', 'zeit', '--culture', DE, '-o', 'json'])
    expect(json<Listed>(found).items).toEqual([
      expect.objectContaining({ name: 'Zeiten', languages: [EN, DE] }),
    ])
    expect((await run([...german, '--remove'])).out).toContain(`Took ${DE} away from /Hours.`)
    expect((await s.held(key)).names).toEqual({ [EN]: 'Hours' })
    expect(await s.served(shown.file as string)).toBe(404)
    for (const [args, kind] of [
      [[...german, '--remove'], not_found],
      [['media', 'show', '/Hours', '--culture', DE], not_found],
      [['media', 'list', '--culture', 'nl-NL'], not_found],
      [['media', 'update', '/Hours', '--culture', EN, '--remove'], refused],
    ] as const) {
      const done = await run([...args])
      expect(done.code, done.err).toBe(kind.exitCode)
    }
  })

  test('someone limited to German cannot change English', async () => {
    const { s, run, key } = await hosted(async (site) => {
      const groups = new UserGroupRepository(site.db)
      const editor = await groups.byAlias('editor')
      if (!editor) throw new Error('no editor group')
      await groups.save({
        ...editor,
        hasAccessToAllLanguages: false,
        languages: [DE],
        permissions: [...editor.permissions, CliTokenPermissions.Create, RemotePermissions.Pull],
      })
      return signInAsGroup(site.h, 'editor', 'dora@example.com')
    })
    const done = await run(['media', 'update', '/Hours', '--culture', DE, '--name', 'Zeiten'])
    expect(done.code, done.err).toBe(0)
    for (const more of [
      ['--name', 'x'],
      ['--culture', EN, '--alt', 'x'],
      ['--culture', EN, '--remove'],
    ])
      expect((await run(['media', 'update', '/Hours', ...more])).code).toBe(refused.exitCode)
    expect((await s.held(key)).names).toEqual({ [EN]: 'Hours', [DE]: 'Zeiten' })
  })

  test('a site from before media in languages is told apart, and is not asked', async () => {
    const asked: string[] = []
    const old: ReturnType<typeof Bun.serve> = Bun.serve({
      port: 0,
      fetch: (request) => {
        const { pathname, origin } = new URL(request.url)
        asked.push(`${request.method} ${pathname}`)
        return pathname === '/.well-known/crombolo-remote'
          ? Response.json({
              protocol: 'crombolo-remote',
              versions: ['1'],
              name: 'Old',
              api: `${origin}/crombolo/remote/v1`,
              auth: { clientId: 'crombolo-cli' },
              capabilities: ['media-library'],
              environments: [{ id: 'production', name: 'production', protected: false }],
            })
          : Response.json({})
      },
    })
    cleanup.push(() => old.stop(true))
    const dir = mkdtempSync(join(process.cwd(), 'output', 'media-language-old-'))
    cleanup.push(() => rmSync(dir, { recursive: true, force: true }))
    writeFileSync(join(dir, 'profiles'), `[prod]\nurl = "http://localhost:${old.port}"\n`)
    for (const args of [
      ['media', 'update', '/Hours', '--culture', DE, '--name', 'x'],
      ['media', 'show', '/Hours', '--culture', DE],
      ['media', 'list', '--culture', DE],
    ]) {
      const done = await commandBesideLive([...args, '--profile', 'prod'], {
        cwd: dir,
        env: {
          ...process.env,
          CROMBOLO_PROFILES_FILE: join(dir, 'profiles'),
          CROMBOLO_TOKEN: 'a-token',
        },
      })
      expect([done.code, done.err.includes('needs a newer crombolo')], done.err).toEqual([
        refused.exitCode,
        true,
      ])
    }
    expect(asked.filter((each) => each.includes('media-items'))).toEqual([])
  })
})
