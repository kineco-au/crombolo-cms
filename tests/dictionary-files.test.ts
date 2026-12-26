/**
 * Story 168: the dictionary as a file a person can write. An object is an item, a
 * string a translation and an object inside it a child; items are matched by name,
 * nothing is deleted, and a running server hears of every change. Driven through
 * the data layer on both dialects, and through the commands on SQLite.
 */
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { cacheInstructionsAfter, connect, DictionaryRepository } from '@crombolo/data'
import {
  applyDictionaryEntries,
  dictionaryKey,
  dictionaryToUdt,
  printDictionaryFile,
  readDictionaryFile,
} from '@crombolo/server'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { command } from './support/command.ts'
import { type Harness, signedInServer } from './support/harness.ts'
import { SCHEMA_TS } from './support/schema-files.ts'

/** A dictionary file holding this object literal. */
const dictionaryTs = (body: string) =>
  `import { dictionary } from '@crombolo/crombolo/content'\n\nexport default dictionary(${body})\n`

const FILE = dictionaryTs(`{
  Nav: {
    'en-US': 'Navigation',
    'fr-FR': 'Navigation',
    'Nav.Home': { 'en-US': 'Home', 'fr-FR': 'Accueil' },
    'Nav.About': { 'en-US': 'About "us"' },
  },
  Footer: {},
}`)

const read = (text: string) => readDictionaryFile('dictionary.ts', text)

describe('the file', () => {
  test('a string is a translation, and an object a child', () => {
    const { entries, problems } = read(FILE)
    expect(problems).toEqual([])
    expect(entries.map((e) => e.name)).toEqual(['Nav', 'Footer'])
    const nav = entries[0]
    expect(nav?.translations).toContainEqual({ isoCode: 'fr-FR', translation: 'Navigation' })
    expect(nav?.children.map((c) => c.name)).toEqual(['Nav.Home', 'Nav.About'])
    expect(nav?.children[1]?.translations).toEqual([
      { isoCode: 'en-US', translation: 'About "us"' },
    ])
  })

  test('what is written reads back as the same items', () => {
    const { entries } = read(FILE)
    const written = printDictionaryFile('dictionary.ts', [
      ...entries,
      {
        name: 'with "quotes" and\nlines',
        translations: [{ isoCode: 'en-US', translation: 'Line one\nLine "two" é' }],
        children: [],
      },
    ])
    const again = read(written)
    expect(again.problems).toEqual([])
    expect(printDictionaryFile('dictionary.ts', again.entries)).toBe(written)
    expect(again.entries.find((e) => e.name.startsWith('with'))?.translations[0]?.translation).toBe(
      'Line one\nLine "two" é',
    )
  })

  test('says what is wrong with one', () => {
    const messages = (body: string) => read(dictionaryTs(body)).problems.map((p) => p.message)
    expect(messages('{ Nav: {').length).toBeGreaterThan(0)
    expect(messages("{ stray: 'x' }").join()).toContain('belongs to no item')
    expect(messages("{ Nav: { 'en-US': 1 } }").join()).toContain('neither a translation')
    expect(messages('{ A: { Same: {} }, B: { Same: {} } }').join()).toContain('appears twice')
  })
})

describe('applying one', () => {
  const open: Harness[] = []
  afterEach(async () => {
    while (open.length > 0)
      await open
        .pop()
        ?.db.close()
        .catch(() => {})
  })
  const site = async () => {
    const h = await signedInServer()
    open.push(h)
    const db = h.server.db
    return { db, repo: new DictionaryRepository(db) }
  }
  const entries = (text: string) => read(text).entries
  const en = (name: string, translation: string, children: ReturnType<typeof entries> = []) => ({
    name,
    translations: [{ isoCode: 'en-US', translation }],
    children,
  })

  test('makes the tree, with keys that follow the name, and tells every node', async () => {
    const { db, repo } = await site()
    const before = (await cacheInstructionsAfter(db, 0)).length
    const change = await applyDictionaryEntries(
      db,
      entries(dictionaryTs("{ Nav: { 'en-US': 'N', Home: { 'en-US': 'H' } } }")),
    )
    expect(change).toMatchObject({ ok: true, created: ['Nav', 'Home'] })
    const home = await repo.byName('Home')
    expect(home?.key).toBe(dictionaryKey('Home'))
    expect(home?.parentKey).toBe(dictionaryKey('Nav'))
    const told = (await cacheInstructionsAfter(db, 0)).slice(before)
    expect(told.map((row) => row.payload)).toContainEqual({ dictionary: true })
  })

  test('a second run changes nothing, and tells nobody', async () => {
    const { db } = await site()
    const file = entries(dictionaryTs("{ Nav: { 'en-US': 'N' } }"))
    await applyDictionaryEntries(db, file)
    const before = (await cacheInstructionsAfter(db, 0)).length
    expect(await applyDictionaryEntries(db, file)).toMatchObject({
      created: [],
      updated: [],
      moved: [],
      unchanged: 1,
    })
    expect((await cacheInstructionsAfter(db, 0)).length).toBe(before)
  })

  test('keeps what a file does not name, and deletes nothing', async () => {
    const { db, repo } = await site()
    await applyDictionaryEntries(db, [en('Nav', 'One'), en('Other', 'Kept')])
    await repo.update((await repo.byName('Nav'))?.key as string, {
      name: 'Nav',
      translations: [{ isoCode: 'en-US', translation: 'Two' }],
    })
    expect(await applyDictionaryEntries(db, [en('Nav', 'Three')])).toMatchObject({
      updated: ['Nav'],
    })
    expect((await repo.byName('Nav'))?.translations[0]?.translation).toBe('Three')
    expect(await repo.byName('Other')).toBeDefined()
  })

  test('moves an item the file places elsewhere', async () => {
    const { db, repo } = await site()
    await applyDictionaryEntries(db, [en('A', 'a'), en('B', 'b', [en('Child', 'c')])])
    const change = await applyDictionaryEntries(db, [en('A', 'a', [en('Child', 'c')])])
    expect(change.moved).toEqual(['Child'])
    expect((await repo.byName('Child'))?.parentKey).toBe((await repo.byName('A'))?.key as string)
  })

  test('a dry run reports the same and leaves nothing', async () => {
    const { db, repo } = await site()
    const change = await applyDictionaryEntries(db, [en('Nav', 'N', [en('Home', 'H')])], {
      dryRun: true,
    })
    expect(change.created).toEqual(['Nav', 'Home'])
    expect(await repo.byName('Nav')).toBeUndefined()
  })

  test('a language the site has not got is skipped, and named', async () => {
    const { db, repo } = await site()
    const change = await applyDictionaryEntries(db, [
      {
        name: 'Nav',
        translations: [
          { isoCode: 'en-us', translation: 'N' },
          { isoCode: 'zz-ZZ', translation: 'X' },
        ],
        children: [],
      },
    ])
    expect(change.skipped).toEqual(['zz-ZZ'])
    expect((await repo.byName('Nav'))?.translations.map((t) => t.isoCode)).toEqual(['en-US'])
  })

  test('a site that renamed an item gets a new one, and keeps its own', async () => {
    const { db, repo } = await site()
    await applyDictionaryEntries(db, [en('Nav', 'N')])
    await repo.update(dictionaryKey('Nav'), { name: 'Renamed', translations: [] })
    expect((await applyDictionaryEntries(db, [en('Nav', 'N')])).created).toEqual(['Nav'])
    expect((await repo.byName('Nav'))?.key).not.toBe(dictionaryKey('Nav'))
    expect((await repo.byName('Renamed'))?.key).toBe(dictionaryKey('Nav'))
  })

  test('exports as a file that applies to nothing new', async () => {
    const { db, repo } = await site()
    await applyDictionaryEntries(db, [en('Nav', 'N', [en('Home', 'H')])])
    const text = printDictionaryFile('dictionary.ts', await dictionaryToUdt(repo))
    expect(await applyDictionaryEntries(db, entries(text))).toMatchObject({ unchanged: 2 })
  })
})

describe('the commands', () => {
  let root: string
  const env = () => ({
    ...process.env,
    CROMBOLO_DB: 'sqlite',
    CROMBOLO_SQLITE_FILE: join(root, 'site.sqlite'),
    CROMBOLO_MEDIA_DIR: join(root, 'media'),
    CROMBOLO_SECRET_KEY: 'a-test-secret-key-that-is-long-enough-to-use',
  })
  const cli = (args: string[]) => {
    const proc = command(args, { cwd: root, env: env() })
    const out = proc.out
    const err = proc.err
    return { code: proc.code, out, err, json: <T>() => JSON.parse(out) as T }
  }
  const audited = async (action: string) => {
    const db = await connect({ dialect: 'sqlite', file: join(root, 'site.sqlite') })
    try {
      const rows = await db.query<{ n: number }>(
        "SELECT COUNT(*) AS n FROM audit_entry WHERE action = ? AND entity_type = 'DictionaryItem'",
        [action],
      )
      return Number(rows[0]?.n)
    } finally {
      await db.close()
    }
  }

  beforeAll(() => {
    root = mkdtempSync(join(process.cwd(), 'output', 'dictionary-files-'))
    mkdirSync(join(root, 'schema'), { recursive: true })
    writeFileSync(join(root, 'schema', 'schema.ts'), SCHEMA_TS)
    writeFileSync(join(root, 'dictionary.ts'), FILE)
    expect(cli(['users', 'list', '-o', 'json']).code).toBe(0)
    const added = cli(['languages', 'add', 'fr-FR'])
    expect(added.code, added.err).toBe(0)
  }, 60_000)
  afterAll(() => rmSync(root, { recursive: true, force: true }))

  test('import --dry-run changes nothing, and import does', () => {
    const dry = cli(['dictionary', 'import', 'dictionary.ts', '--dry-run', '-o', 'json'])
    expect(dry.code, dry.err).toBe(0)
    expect(dry.json()).toMatchObject({ imported: 4, changed: false })
    expect(cli(['dictionary', 'list', '-o', 'json']).json<unknown>()).toEqual({ items: [] })
    expect(cli(['dictionary', 'import', 'dictionary.ts', '-o', 'json']).json()).toMatchObject({
      created: ['Nav', 'Nav.Home', 'Nav.About', 'Footer'],
      changed: true,
    })
    expect(cli(['dictionary', 'import', 'dictionary.ts', '-o', 'json']).json()).toMatchObject({
      imported: 0,
      changed: false,
    })
  }, 60_000)

  test('list --missing finds what is not translated', () => {
    const list = cli(['dictionary', 'list', '--missing', 'fr-FR', '-o', 'json']).json<{
      items: { name: string; parent: string | null }[]
    }>()
    expect(list.items.map((i) => i.name).sort()).toEqual(['Footer', 'Nav.About'])
    expect(list.items.find((i) => i.name === 'Nav.About')?.parent).toBe('Nav')
    const wrong = cli(['dictionary', 'list', '--missing', 'zz-ZZ'])
    expect(wrong.code).not.toBe(0)
    expect(wrong.err).toContain('no language zz-ZZ')
  }, 60_000)

  test('set fills one in, is the same the second time, and is audited', async () => {
    const before = await audited('Save')
    const args = ['dictionary', 'set', 'Nav.About', '--culture', 'fr-FR', 'À propos', '-o', 'json']
    const dry = cli([...args, '--dry-run'])
    expect(dry.json()).toMatchObject({ action: 'updated', changed: false })
    expect(await audited('Save')).toBe(before)
    expect(cli(args).json()).toMatchObject({ action: 'updated', changed: true })
    expect(await audited('Save')).toBe(before + 1)
    expect(cli(args).json()).toMatchObject({ action: 'unchanged', changed: false })
    expect(await audited('Save')).toBe(before + 1)
  }, 60_000)

  test('set makes a new item where it is told, and refuses a language or a parent', () => {
    expect(
      cli([
        'dictionary',
        'set',
        'Footer.Top',
        '--culture',
        'en-US',
        'Top',
        '--parent',
        'Footer',
        '-o',
        'json',
      ]).json(),
    ).toMatchObject({ action: 'created' })
    const list = cli(['dictionary', 'list', '-o', 'json']).json<{
      items: { name: string; parent: string | null }[]
    }>()
    expect(list.items.find((i) => i.name === 'Footer.Top')?.parent).toBe('Footer')
    expect(cli(['dictionary', 'set', 'X', '--culture', 'zz-ZZ', 'x']).err).toContain('no language')
    expect(
      cli(['dictionary', 'set', 'X', '--culture', 'en-US', 'x', '--parent', 'None']).err,
    ).toContain('no dictionary item None')
  }, 60_000)

  test('export chooses its format by extension, and takes a name', () => {
    expect(cli(['dictionary', 'export', '--out', 'out.ts', '--key', 'Nav']).code).toBe(0)
    const written = readFileSync(join(root, 'out.ts'), 'utf8')
    expect(read(written).entries[0]?.children.map((c) => c.name)).toEqual(['Nav.About', 'Nav.Home'])
    expect(written).not.toContain('Footer')
    expect(cli(['dictionary', 'export', '--out', 'out.udt']).code).toBe(0)
    expect(readFileSync(join(root, 'out.udt'), 'utf8')).toContain('<DictionaryItem')
    expect(
      cli(['dictionary', 'import', 'out.udt', '--dry-run', '-o', 'json']).json(),
    ).toMatchObject({
      changed: false,
    })
  }, 60_000)

  test('a file with a problem applies nothing', () => {
    writeFileSync(
      join(root, 'bad.ts'),
      dictionaryTs("{ Fine: { 'en-US': 'x' }, Bad: { 'en-US': 1 } }"),
    )
    const bad = cli(['dictionary', 'import', 'bad.ts'])
    expect(bad.code).not.toBe(0)
    expect(cli(['dictionary', 'list', '-o', 'json']).out).not.toContain('Fine')
  }, 60_000)

  test('a file in another format is refused, naming the two it takes', () => {
    writeFileSync(join(root, 'old.toml'), '[Nav]\nen-US = "x"\n')
    const old = cli(['dictionary', 'import', 'old.toml'])
    expect(old.code).not.toBe(0)
    expect(old.err).toContain('neither a .udt nor a .ts file')
  }, 60_000)

  describe('rename, move and remove (story 591)', () => {
    const told = async () => {
      const db = await connect({ dialect: 'sqlite', file: join(root, 'site.sqlite') })
      try {
        return (await cacheInstructionsAfter(db, 0)).filter(
          (row) => (row.payload as { dictionary?: boolean }).dictionary,
        ).length
      } finally {
        await db.close()
      }
    }
    type Item = { name: string; parent: string | null }
    const items = () => cli(['dictionary', 'list', '-o', 'json']).json<{ items: Item[] }>().items
    const parentOf = (name: string) => items().find((i) => i.name === name)?.parent

    test('rename keeps the translations, and refuses a name taken', async () => {
      const [saves, heard] = [await audited('Save'), await told()]
      const dry = cli(['dictionary', 'rename', 'Nav.About', 'Nav.Us', '--dry-run', '-o', 'json'])
      expect(dry.json()).toMatchObject({ name: 'Nav.Us', changed: false })
      expect(parentOf('Nav.About')).toBe('Nav')
      const renamed = cli(['dictionary', 'rename', 'Nav.About', 'Nav.Us', '-o', 'json'])
      expect(renamed.code, renamed.err).toBe(0)
      expect(renamed.json()).toMatchObject({ name: 'Nav.Us', changed: true })
      expect(items().map((i) => i.name)).not.toContain('Nav.About')
      expect(parentOf('Nav.Us')).toBe('Nav')
      expect(await audited('Save')).toBe(saves + 1)
      expect(await told()).toBe(heard + 1)
      const missing = cli(['dictionary', 'list', '--missing', 'fr-FR', '-o', 'json']).json<{
        items: Item[]
      }>()
      expect(missing.items.map((i) => i.name)).not.toContain('Nav.Us')

      const taken = cli(['dictionary', 'rename', 'Nav.Us', 'Nav.Home'])
      expect(taken.code).toBe(ERROR_KINDS.refused.exitCode)
      expect(taken.err).toContain('another item has that name')
      expect(cli(['dictionary', 'rename', 'Nobody', 'X']).code).toBe(ERROR_KINDS.not_found.exitCode)
    }, 60_000)

    test('move goes under another or to the top, never below itself', async () => {
      const moves = await audited('Move')
      const moved = cli(['dictionary', 'move', 'Nav.Us', '--parent', 'Footer', '-o', 'json'])
      expect(moved.code, moved.err).toBe(0)
      expect(moved.json()).toMatchObject({ parent: 'Footer', changed: true })
      expect(parentOf('Nav.Us')).toBe('Footer')
      expect(cli(['dictionary', 'move', 'Nav.Us', '--top', '-o', 'json']).json()).toMatchObject({
        parent: null,
        changed: true,
      })
      expect(parentOf('Nav.Us')).toBeNull()
      expect(cli(['dictionary', 'move', 'Nav.Us', '--top', '-o', 'json']).json()).toMatchObject({
        changed: false,
      })
      expect(await audited('Move')).toBe(moves + 2)

      const below = cli(['dictionary', 'move', 'Nav', '--parent', 'Nav.Home'])
      expect(below.code).toBe(ERROR_KINDS.refused.exitCode)
      expect(below.err).toContain('cannot go below itself')
      expect(cli(['dictionary', 'move', 'Nav', '--parent', 'Nobody']).code).toBe(
        ERROR_KINDS.not_found.exitCode,
      )
      expect(cli(['dictionary', 'move', 'Nav']).code).toBe(ERROR_KINDS.usage.exitCode)
    }, 60_000)

    test('remove takes an item, and its children only when told to', async () => {
      const deletes = await audited('Delete')
      const refused = cli(['dictionary', 'remove', 'Footer'])
      expect(refused.code).toBe(ERROR_KINDS.refused.exitCode)
      expect(refused.err).toContain('1 item(s) are below it')
      const dry = cli(['dictionary', 'remove', 'Footer', '--children', '--dry-run', '-o', 'json'])
      expect(dry.json<unknown>()).toEqual({
        removed: ['Footer', 'Footer.Top'],
        changed: false,
        change: null,
      })
      expect(parentOf('Footer.Top')).toBe('Footer')
      expect(await audited('Delete')).toBe(deletes)

      const gone = cli(['dictionary', 'remove', 'Footer', '--children', '-o', 'json'])
      expect(gone.code, gone.err).toBe(0)
      expect(gone.json<unknown>()).toEqual({
        removed: ['Footer', 'Footer.Top'],
        changed: true,
        change: expect.any(String),
      })
      expect(cli(['dictionary', 'remove', 'Nav.Us', '-o', 'json']).json<unknown>()).toEqual({
        removed: ['Nav.Us'],
        changed: true,
        change: expect.any(String),
      })
      expect(
        items()
          .map((i) => i.name)
          .sort(),
      ).toEqual(['Nav', 'Nav.Home'])
      expect(await audited('Delete')).toBe(deletes + 2)
      expect(cli(['dictionary', 'remove', 'Footer']).code).toBe(ERROR_KINDS.not_found.exitCode)
    }, 60_000)
  })
})
