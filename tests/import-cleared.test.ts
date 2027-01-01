/** Story 1295: what an import that was cut short left is cleared by a later one that covers it. */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { contentImport } from '@crombolo/cli'
import { atStopPoints } from '@crombolo/core'
import { ContentTypeRepository, DocumentRepository, TransferRunRepository } from '@crombolo/data'
import { configureLogging, exportSite } from '@crombolo/server'
import { cutShort } from '../packages/server/src/cut-short.ts'
import {
  finishImports,
  importCleared,
  importsToFinish,
} from '../packages/server/src/import-finish.ts'
import {
  type NotedImport,
  overtakenBy,
  overtakes,
} from '../packages/server/src/import-overtaken.ts'
import { revertImport } from '../packages/server/src/revert-import.ts'
import { contentSite } from './support/content-site.ts'
import { dialectUnderTest } from './support/db.ts'
import { V1 } from './support/harness.ts'
import { photo } from './support/photo.ts'

setDefaultTimeout(60_000)
const closing: Array<() => unknown> = []
const logged = (logsDir: string) => configureLogging({ logsDir, level: 'info', console: false })
afterEach(async () => {
  logged(join(process.cwd(), 'logs'))
  while (closing.length > 0) await closing.pop()?.()
})
const TEMPLATE = 'components/content-types/contentPage.tsx'
const template = (says: string) => `export default () => <main>${says}</main>\n`
type How = 'merge' | 'replace'

/** A site with a page and an image, exported twice: with its first template, then its second. */
async function ready() {
  const { h, root, close } = await contentSite()
  closing.push(close)
  const { db, config, schema } = h.server
  const file = join(root, TEMPLATE)
  const image = join(config.mediaDir, await photo(h))
  const type = (await new ContentTypeRepository(db).byAlias('contentPage'))?.key
  const saved = (name: string) => ({
    values: [{ alias: 'title', culture: null, segment: null, value: name }],
    variants: [{ culture: null, segment: null, name }],
  })
  const made = await h.post(`${V1}/document`, {
    documentType: { id: type },
    parent: null,
    ...saved('First'),
  })
  const page = made.headers.get('umb-generated-resource') as string
  const named = async (name: string) =>
    h.put(`${V1}/document/${page}/update-and-publish`, {
      ...saved(name),
      culturesToPublish: [null],
    })
  await named('First')
  const folder = mkdtempSync(join(process.cwd(), 'output', 'cleared-'))
  closing.push(() => rmSync(folder, { recursive: true, force: true }))
  const taken = async (name: string) => {
    writeFileSync(file, template(name))
    await named(name)
    const out = join(folder, `${name}.tgz`)
    await exportSite(db, config, { out })
    return out
  }
  const [first, second] = [await taken('First'), await taken('Second')]
  const ours = async () => {
    writeFileSync(file, template('Ours'))
    await named('Ours')
    rmSync(image, { force: true })
  }
  await ours()
  /** A merge is a site's first content: Main takes no other (story 1119). */
  const brings = (bundle: string, how: How = 'replace', replaceFiles = true) =>
    contentImport(config, {
      bundle,
      backupTaken: true,
      server: h.server,
      ...(how === 'replace'
        ? { replace: 'replace' as const }
        : { resolveAll: 'take-bundle' as const, replaceFiles, firstContent: true }),
    })
  /** An import that ends once its content is in; answers its run. */
  const killed = async (bundle: string, how: How = 'replace') => {
    const before = (await importsToFinish(db)).map(({ run }) => run)
    const over = atStopPoints((at) => {
      if (at === 'import:committed') throw new Error('killed')
    })
    try {
      await expect(brings(bundle, how)).rejects.toThrow('killed')
    } finally {
      over()
    }
    const [left] = (await importsToFinish(db)).filter(({ run }) => !before.includes(run))
    if (!left) throw new Error('It left nothing to finish.')
    return left
  }
  const transfers = join(root, '.crombolo', 'transfer')
  return {
    db,
    config,
    first,
    second,
    ours,
    /** As a site whose first content is still to come. */
    empty: () => new DocumentRepository(db, { nodeState: schema.nodeState }).delete(page),
    brings,
    killed,
    transfers,
    folderGone: () => rmSync(transfers, { recursive: true, force: true }),
    waiting: async () => (await importsToFinish(db)).map(({ run }) => run),
    said: () => cutShort(db, config),
    stands: async () => ({
      page: (await h.json<{ variants: Array<{ name: string }> }>(`${V1}/document/${page}`))
        .variants[0]?.name,
      template: readFileSync(file, 'utf8'),
      image: existsSync(image),
    }),
  }
}
const note = (over: Partial<NotedImport> = {}): NotedImport => ({
  ...{ run: 'one', at: '2027-01-01T00:00:00.000Z', bundle: 'a', replace: false },
  ...{ brings: { schema: true, files: true, code: true }, ...over },
})
const after = (over: Partial<NotedImport> = {}) =>
  note({ run: 'two', at: '2027-01-02T00:00:00.000Z', ...over })

describe('which import a later one overtakes (story 1295)', () => {
  const withoutCode = { schema: true, files: true, code: false }
  const CASES: Array<[string, NotedImport, NotedImport, boolean]> = [
    ['the same bundle, later', after(), note(), true],
    ['itself', note(), note(), false],
    ['an earlier one', note(), after(), false],
    ['another bundle', after({ bundle: 'b' }), note(), false],
    [
      'two whose bundles aren’t known',
      after({ bundle: undefined }),
      note({ bundle: undefined }),
      false,
    ],
    ['a replace of another bundle', after({ bundle: 'b', replace: true }), note(), true],
    ['the same without its code', after({ brings: withoutCode }), note(), false],
    [
      'both without their code',
      after({ brings: withoutCode }),
      note({ brings: withoutCode }),
      true,
    ],
    ['one of an earlier release, by one with all', after(), note({ brings: undefined }), true],
    [
      'a replace without the files',
      after({ replace: true, bundle: 'b', brings: { ...withoutCode, files: false } }),
      note(),
      false,
    ],
  ]
  for (const [name, later, earlier, expected] of CASES)
    test(`${name}: ${expected}`, () => expect(overtakes(later, earlier)).toBe(expected))

  test('one waits for a later one that overtakes it, and no other does', () => {
    const noted = [note(), after(), after({ run: 'three', bundle: 'b' })]
    expect(noted.map(({ run }) => overtakenBy(noted, run))).toEqual([true, false, false])
  })
})

const all = (name: string) => ({ page: name, template: template(name), image: true })

describe(`an import that was cut short, and one after it (${dialectUnderTest}, story 1295)`, () => {
  for (const how of ['merge', 'replace'] as const)
    test(`its folder gone, the same bundle again (${how}) puts all in and clears it, naming it`, async () => {
      const s = await ready()
      if (how === 'merge') await s.empty()
      const { run } = await s.killed(s.first, how)
      s.folderGone()
      expect(await s.stands()).toEqual({ ...all('First'), template: template('Ours') })
      expect((await s.said()).join()).toContain(run)
      const again = await s.brings(s.first, how)
      expect(again.problems.join()).toContain(run)
      expect(await s.stands()).toEqual(all('First'))
      expect(await s.waiting()).toEqual([])
      expect(await s.said()).toEqual([])
    })

  test('the log names the import it clears, and the one that cleared it', async () => {
    const s = await ready()
    const { run } = await s.killed(s.first)
    s.folderGone()
    const logs = mkdtempSync(join(process.cwd(), 'output', 'cleared-logs-'))
    closing.push(() => rmSync(logs, { recursive: true, force: true }))
    logged(logs)
    await s.brings(s.first)
    const [last] = await new TransferRunRepository(s.db).recent(1)
    const lines = readdirSync(logs)
      .flatMap((name) => readFileSync(join(logs, name), 'utf8').split('\n'))
      .filter((line) => line.includes(importCleared(run)))
      .map((line) => JSON.parse(line))
    expect(lines).toEqual([expect.objectContaining({ '@l': 'Warning', run, by: last?.id })])
  })

  test('another bundle doesn’t clear it, and a whole replace does', async () => {
    const s = await ready()
    const { run } = await s.killed(s.first)
    s.folderGone()
    const merged = await s.brings(s.second, 'merge')
    expect(merged.runId).toBeString()
    expect(merged.problems.join()).not.toContain(run)
    // What it has of a page that is live waits in a workspace (1121); its files are in.
    expect(await s.stands()).toEqual({ ...all('Second'), page: 'First' })
    expect(await s.waiting()).toEqual([run])
    expect((await s.brings(s.second, 'replace')).problems.join()).toContain(run)
    expect(await s.waiting()).toEqual([])
    expect(await s.stands()).toEqual(all('Second'))
  })

  test('one that is refused, or is cut short itself, clears nothing', async () => {
    const s = await ready()
    const { run } = await s.killed(s.first)
    s.folderGone()
    const refused = await s.brings(s.first, 'merge', false)
    expect([refused.runId, refused.problems.join()]).toEqual([
      undefined,
      expect.stringContaining('would be replaced'),
    ])
    expect(await s.waiting()).toEqual([run])
    const { run: later } = await s.killed(s.first)
    expect(await s.waiting()).toEqual([run, later])
    // Its files put in as a server starts, the one before it goes too.
    expect(await finishImports(s.db, s.config)).toEqual([later])
    expect(await s.waiting()).toEqual([])
    expect(await s.stands()).toEqual(all('First'))
  })

  test('a server that starts with its folder puts none of its files over a later one’s', async () => {
    const s = await ready()
    const { run, dir } = await s.killed(s.first)
    const [there, away] = [join(s.transfers, dir), `${s.transfers}-away`]
    renameSync(there, away)
    closing.push(() => rmSync(away, { recursive: true, force: true }))
    await s.brings(s.second)
    renameSync(away, there)
    expect(await finishImports(s.db, s.config)).toEqual([])
    expect(await s.stands()).toEqual(all('Second'))
    expect(await s.said()).toEqual([])
    expect(existsSync(there)).toBe(false)
    const kept = readdirSync(join(s.transfers, run))
    expect(kept).not.toContain('importing.json')
    expect(kept).not.toContain('next')
    // Nor is it taken for one whose content never went in, the next time.
    expect(await finishImports(s.db, s.config)).toEqual([])
    expect(await s.stands()).toEqual(all('Second'))
  })

  test('one with its folder here waits for the later one, which clears it', async () => {
    const s = await ready()
    const older = await s.killed(s.first)
    const { run: later } = await s.killed(s.second)
    expect(await finishImports(s.db, s.config)).toEqual([later])
    expect(await s.waiting()).toEqual([])
    expect(await s.stands()).toEqual(all('Second'))
    expect(existsSync(join(s.transfers, older.dir))).toBe(false)
    expect(existsSync(join(s.transfers, older.run, 'importing.json'))).toBe(false)
  })

  test('undone after the later one is, it puts its content back and changes no file', async () => {
    const s = await ready()
    const { run } = await s.killed(s.first)
    s.folderGone()
    const { runId } = await s.brings(s.first)
    const undo = (of: string) => revertImport(s.db, s.config, of, { nodeId: 'test', force: true })
    expect((await undo(runId as string)).runId).toBeString()
    const between = await s.stands()
    expect(between.template).toBe(template('Ours'))
    expect((await undo(run)).runId).toBeString()
    expect(await s.stands()).toEqual({ ...between, page: 'Ours' })
    expect(await s.said()).toEqual([])
  })
})
