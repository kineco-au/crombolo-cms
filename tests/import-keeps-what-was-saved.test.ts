/** Story 1284: what is saved to a site's files while an import runs, or before it is finished, is kept. */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { AsyncLocalStorage } from 'node:async_hooks'
import { existsSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { atStopPoints } from '@crombolo/core'
import {
  ChangeRepository,
  ContentTypeRepository,
  connect,
  LanguageRepository,
  Locks,
  stayedIn,
  WorkspaceFileRepository,
  WorkspaceRepository,
  writeKeyValue,
} from '@crombolo/data'
import {
  finishImports,
  type ImportToFinish,
  importsToFinish,
} from '../packages/server/src/import-finish.ts'
import { beforeFilesRead, type EarlierImport } from '../packages/server/src/import-first.ts'
import { revertImport } from '../packages/server/src/revert-import.ts'
import { syncSchemaDirectory } from '../packages/server/src/schema.ts'
import { type SinceCopied, sinceCopied } from '../packages/server/src/since-copied.ts'
import { keepsImport, staysAfter } from '../packages/server/src/type-used-since.ts'
import { contentSite } from './support/content-site.ts'
import { dialectUnderTest } from './support/db.ts'
import { V1 } from './support/harness.ts'
import { brought, broughtPartway, bundleOfNow } from './support/import-cut-short.ts'
import { closeLock } from './support/lost-lock.ts'
import { schemaTs } from './support/schema-files.ts'
import { meanwhile } from './support/stopped-at.ts'
import { API } from './support/waiting-workspaces.ts'

setDefaultTimeout(60_000)
const closing: Array<() => unknown> = []
afterEach(async () => {
  while (closing.length > 0) await closing.pop()?.()
})

const shown = (by: string) => `export default () => <p>${by}</p>\n`
const BROUGHT = '5b0c9c56-4f0e-4f0d-9a51-0d6a1c7be101'
const TYPE = `import { pageType, textstring } from '@crombolo/crombolo/schema'
export const brought = pageType({ key: '${BROUGHT}', name: 'Brought', allowAtRoot: true, properties: { title: { type: textstring, name: 'Title' } } })
`
const named = (alias: string) =>
  TYPE.replace('brought', alias).replace(`key: '${BROUGHT}', name: 'Brought'`, `name: '${alias}'`)
const MINE = named('mine')
const OURS = {
  'components/parts/same.tsx': shown('Ours'),
  'components/parts/changed.tsx': shown('Ours'),
  'components/parts/deleted.tsx': shown('Ours'),
  'components/parts/here.tsx': shown('Ours'),
}
const THEIRS = {
  'schema/schema.ts': schemaTs('9.0.0'),
  'components/content-types/brought.type.ts': TYPE,
  'components/parts/same.tsx': shown('Theirs'),
  'components/parts/changed.tsx': shown('Theirs'),
  'components/parts/deleted.tsx': shown('Theirs'),
}

const says = (path: string, by: string) =>
  path.endsWith('.tsx')
    ? shown(by)
    : path.endsWith('.ts')
      ? `export const at = '${by}'\n`
      : `/* ${by} */\n`

type Ready = Awaited<ReturnType<typeof ready>>

interface Given {
  whole?: boolean
  raised?: boolean
  /** Files that the site and the package both have, besides the usual ones. */
  both?: string[]
}

async function ready({ whole = false, raised = true, both = [] }: Given = {}) {
  const each = (by: string) => Object.fromEntries(both.map((path) => [path, says(path, by)]))
  const files = { ...OURS, ...each('Ours') }
  const { h, root, close } = await contentSite({ schemaWritable: true }, files)
  closing.push(close)
  const { db, config } = h.server
  const page = crypto.randomUUID()
  const { bundle, gone } = await bundleOfNow(
    db,
    Object.fromEntries(
      Object.entries({ ...THEIRS, ...each('Theirs') }).filter(
        ([path]) => raised || path !== 'schema/schema.ts',
      ),
    ),
    {
      whole,
      page: {
        ...{ key: page, kind: 'document', parent: null, sortOrder: 0, values: [] },
        contentType: { key: BROUGHT, alias: 'brought' },
        variants: [{ culture: null, segment: null, name: 'Brought', published: true }],
      },
    },
  )
  closing.push(gone)
  const text = (path: string) => {
    const at = join(root, path)
    return existsSync(at) ? readFileSync(at, 'utf8') : null
  }
  return {
    db,
    config,
    h,
    page,
    text,
    by: (part: string) => text(`components/parts/${part}.tsx`)?.match(/<p>(.*)<\/p>/)?.[1] ?? null,
    writes: (part: string, by = 'Mine') =>
      writeFileSync(join(root, `components/parts/${part}.tsx`), shown(by)),
    deletes: (part: string) => rmSync(join(root, `components/parts/${part}.tsx`)),
    addsSwedish: async () => {
      const put = await h.post(`${V1}/language`, {
        ...{ isoCode: 'sv-SE', name: 'Swedish', isDefault: false, isMandatory: false },
        fallbackIsoCode: null,
      })
      expect(put.status).toBe(201)
    },
    swedish: async () => ({
      row: (await new LanguageRepository(db).byIso('sv-SE')) !== undefined,
      file: text('schema/languages.ts')?.includes('sv-SE') ?? false,
    }),
    type: (alias: string) =>
      writeFileSync(join(root, `components/content-types/${alias}.type.ts`), named(alias)),
    files: () => readdirSync(join(root, 'components'), { recursive: true }).map(String).sort(),
    stayed: async (run: string) =>
      (await new ChangeRepository(db).itemsOf(run, { pages: true }))
        .flatMap((item) => stayedIn(item) ?? [])
        .map((path) => String(path).replace(/^components\/parts\/(.*)\.tsx$/, '$1'))
        .sort(),
    transfers: join(root, '.crombolo', 'transfer'),
    killed: () => broughtPartway(db, config, bundle),
    /** On Postgres the server may be at it by itself: then this waits until the import is whole. */
    finishes: async () => {
      for (let tries = 0; tries < 200; tries++) {
        await finishImports(db, config)
        if ((await importsToFinish(db)).length === 0) return
        await Bun.sleep(50)
      }
      throw new Error('The import was never finished.')
    },
    types: async () => {
      const files = text('components/content-types/mine.type.ts') ?? ''
      const row = async (alias: string) =>
        (await new ContentTypeRepository(db).byAlias(alias)) !== undefined
      return {
        rows: { brought: await row('brought'), mine: await row('mine') },
        files: {
          brought: text('components/content-types/brought.type.ts') !== null,
          mine: files !== '',
        },
      }
    },
    usesBrought: async () => {
      const used = await new ContentTypeRepository(db).byAlias('brought')
      const made = await h.post(`${V1}/document`, {
        ...{ documentType: { id: used?.key }, parent: null, values: [] },
        variants: [{ culture: null, segment: null, name: 'Since' }],
      })
      expect(made.status).toBe(201)
      return made.headers.get('location')?.split('/').pop()
    },
    savesType: async () => {
      const made = await h.post(`${V1}/document-type`, {
        ...{ alias: 'mine', name: 'Mine', icon: 'icon-document', allowedAsRoot: true },
        ...{ variesByCulture: false, variesBySegment: false, isElement: false },
        ...{ properties: [], containers: [], allowedTemplates: [], allowedDocumentTypes: [] },
        ...{ compositions: [], parent: null, cleanup: { preventCleanup: false } },
      })
      if (made.status !== 201) throw new Error(await made.text())
    },
    publishes: async (path = 'components/content-types/mine.type.ts', says = MINE) => {
      const begun = await h.post(`${API}/workspaces`, { name: 'Mine' })
      const { key } = (await begun.json()) as { key: string }
      const { id } = (await new WorkspaceRepository(db).byKey(key)) as { id: number }
      if (path.startsWith('public/')) {
        const at = encodeURIComponent(path.slice('public/'.length))
        const put = await h.call(`${API}/workspaces/${key}/public-files?path=${at}`, {
          ...{ method: 'PUT', body: new Blob([says]) },
          headers: {
            'content-type': 'application/octet-stream',
            'crombolo-sha256': new Bun.CryptoHasher('sha256').update(says).digest('hex'),
          },
        })
        if (put.status !== 200) throw new Error(await put.text())
      } else {
        const at = path.replace(/^css\//, 'stylesheets/')
        await new WorkspaceFileRepository(db).write(id, at, says, null)
      }
      const done = await h.post(`${API}/workspaces/${key}/publish`, {})
      if (done.status !== 200) throw new Error(await done.text())
    },
    imports: (how: { replace?: 'replace' } = {}) => brought(db, config, bundle, how),
  }
}

type Fate = ReturnType<typeof sinceCopied>

describe('what becomes of a file the site had as an import copied it (story 1284)', () => {
  const CASES: Array<[string, SinceCopied, Fate, Fate]> = [
    ['not changed', { copied: 'a', now: 'a', next: 'b' }, 'import', 'import'],
    [
      'not changed, and not in the bundle',
      { copied: 'a', now: 'a', next: null },
      'import',
      'import',
    ],
    [
      'not there, and the bundle has it',
      { copied: null, now: null, next: 'b' },
      'import',
      'import',
    ],
    ['changed, and the bundle has another', { copied: 'a', now: 'c', next: 'b' }, 'named', 'named'],
    ['changed, and the bundle has none', { copied: 'a', now: 'c', next: 'a' }, 'site', 'named'],
    [
      'changed, and a replace takes it out',
      { copied: 'a', now: 'c', next: null },
      'named',
      'named',
    ],
    ['changed to what the bundle has', { copied: 'a', now: 'b', next: 'b' }, 'site', 'site'],
    ['added', { copied: null, now: 'c', next: null }, 'site', 'named'],
    ['added, and the bundle has another', { copied: null, now: 'c', next: 'b' }, 'named', 'named'],
    [
      'deleted, and the bundle has another',
      { copied: 'a', now: null, next: 'b' },
      'named',
      'named',
    ],
    ['deleted, and the bundle has none', { copied: 'a', now: null, next: 'a' }, 'site', 'named'],
  ]
  for (const [which, file, merge, replace] of CASES)
    test(which, () => {
      expect([sinceCopied(file, false), sinceCopied(file, true)]).toEqual([merge, replace])
    })
})

describe('what is said of a type that something made since uses (story 1284)', () => {
  const END = 'the type "Brought", which came with this import. Delete'
  const AGAIN = 'and try the revert again.'
  const CASES: Array<[string[], string]> = [
    [['A'], `"A" uses ${END} "A" ${AGAIN}`],
    [['A', 'B'], `"A" and "B" use ${END} them ${AGAIN}`],
    [['A', 'B', 'C'], `"A", "B" and "C" use ${END} them ${AGAIN}`],
    [['A', 'B', 'C', 'D', 'E'], `"A", "B", "C" and 2 more use ${END} them ${AGAIN}`],
  ]
  for (const [items, said] of CASES)
    test(`${items.length} of them`, () => {
      expect(keepsImport({ name: 'Brought', items })).toBe(`Can’t be reverted: ${said}`)
    })

  const KEPT: Array<[string[], string]> = [
    [['Edited'], '"Edited" uses it'],
    [['A', 'B', 'C'], '"A", "B" and "C" use it'],
  ]
  for (const [items, used] of KEPT)
    test(`kept for ${items.length} of them`, () => {
      expect(staysAfter({ name: 'Brought', items })).toBe(
        `The type "Brought" was kept, as ${used}, but its file is missing. Import the same package again to put it back.`,
      )
    })
})

describe(`saved while an import runs (${dialectUnderTest}, story 1284)`, () => {
  for (const replace of [false, true]) {
    const of = replace ? 'a whole replace' : 'an import'
    test(`a language and files changed during ${of} stay`, async () => {
      const s = await ready({ whole: replace })
      const run = await meanwhile(
        'import:staged',
        async () => {
          await s.addsSwedish()
          s.writes('added')
          s.writes('changed')
          s.deletes('deleted')
        },
        () => s.imports(replace ? { replace: 'replace' } : {}),
      )
      expect(await s.swedish()).toEqual({ row: true, file: true })
      expect(['added', 'changed', 'deleted', 'same', 'here'].map(s.by)).toEqual([
        ...['Mine', 'Mine', null, 'Theirs'],
        replace ? null : 'Ours',
      ])
      expect(s.text('components/content-types/brought.type.ts')).toBe(TYPE)
      expect(await s.stayed(run)).toEqual(
        replace ? ['added', 'changed', 'deleted', 'schema/languages.ts'] : ['changed', 'deleted'],
      )
    })
  }

  test('files that never stop changing refuse it, with nothing of it left', async () => {
    const s = await ready()
    let times = 0
    const over = atStopPoints((at) => {
      if (at === 'import:settled') s.type(`changing${++times}`)
    })
    const before = s.files()
    await expect(s.imports()).rejects.toThrow(
      'Nothing was imported: the site’s files are being changed right now. Try again in a moment.',
    )
    over()
    expect(times).toBe(5)
    expect(s.files().filter((path) => !path.includes('changing'))).toEqual(before)
    expect(await importsToFinish(s.db)).toEqual([])
    expect(readdirSync(join(s.config.siteDir, '.crombolo/transfer'))).toEqual([])
  })
})

describe('whether the files are read while an import is unfinished (story 1284)', () => {
  const left = {
    ...{ overtaken: false, definitionsOut: true, here: true, swapped: false, elsewhere: false },
  }
  const CASES: Array<[string, Partial<EarlierImport>, ReturnType<typeof beforeFilesRead>]> = [
    ['its folder is here', {}, 'finish'],
    ['it brings no types', { definitionsOut: false }, 'finish'],
    ['its files are in, and not its code', { swapped: true }, 'go'],
    ['another puts in all it would', { overtaken: true }, 'go'],
    ['another process is at it', { elsewhere: true }, 'wait'],
    ['the same, and it brings no types', { elsewhere: true, definitionsOut: false }, 'go'],
    ['its folder is gone', { here: false }, 'refuse'],
    ['the same, and it brings no types', { here: false, definitionsOut: false }, 'go'],
  ]
  for (const [which, of, first] of CASES)
    test(which, () => {
      expect(beforeFilesRead({ ...left, ...of })).toBe(first)
    })
})

describe(`saved before an import that was cut short is finished (${dialectUnderTest}, story 1284)`, () => {
  const DOES = {
    'a type saved': (s: Ready) => s.savesType(),
    'a type published': (s: Ready) => s.publishes(),
    'a sync': async (s: Ready) => {
      s.type('mine')
      const { db, config } = s
      const node = { nodeId: config.nodeId, revision: config.schemaRevision }
      return (await syncSchemaDirectory(db, config, node)).action
    },
  }
  const TYPES = { brought: true, mine: true }

  for (const [which, does] of Object.entries(DOES))
    test(`${which} finishes it first, and both keep their types`, async () => {
      const s = await ready({ raised: false })
      const run = await s.killed()
      s.writes('changed')
      s.writes('added')
      await does(s)
      expect(await s.types()).toEqual({ rows: TYPES, files: TYPES })
      expect(['added', 'changed', 'same'].map(s.by)).toEqual(['Mine', 'Mine', 'Theirs'])
      await s.finishes()
      expect(await s.types()).toEqual({ rows: TYPES, files: TYPES })
      expect(['added', 'changed', 'same'].map(s.by)).toEqual(['Mine', 'Mine', 'Theirs'])
      expect(await s.stayed(run)).toEqual(['changed'])
    })

  test('a template changed meanwhile stays, and undoing the import leaves it', async () => {
    const s = await ready()
    const run = await s.killed()
    s.writes('changed')
    s.deletes('deleted')
    await s.finishes()
    const parts = ['changed', 'deleted', 'same', 'here']
    expect(parts.map(s.by)).toEqual(['Mine', null, 'Theirs', 'Ours'])
    await revertImport(s.db, s.config, run, { nodeId: 'test', force: true })
    expect(parts.map(s.by)).toEqual(['Mine', null, 'Ours', 'Ours'])
    expect((await s.types()).files.brought).toBe(false)
  })

  test('one that made its copies again, and was then killed, is finished with what was saved', async () => {
    const s = await ready()
    const outside = AsyncLocalStorage.snapshot()
    const over = atStopPoints(async (at) => {
      if (at === 'import:committed') throw new Error('killed')
      if (at !== 'import:staged') return
      s.writes('changed')
      await outside(s.addsSwedish)
    })
    await expect(s.imports()).rejects.toThrow('killed')
    over()
    const [{ run }] = (await importsToFinish(s.db)) as [ImportToFinish]
    await s.finishes()
    expect(await s.swedish()).toEqual({ row: true, file: true })
    expect(['changed', 'same'].map(s.by)).toEqual(['Mine', 'Theirs'])
    expect((await s.types()).files.brought).toBe(true)
    expect(await s.stayed(run)).toEqual(['changed'])
  })

  test('one of an earlier release, which noted nothing to compare with, goes in as it was staged', async () => {
    const s = await ready({ raised: false })
    await s.killed()
    const [folder] = readdirSync(s.transfers)
    const file = join(s.transfers, folder as string, 'importing.json')
    const { copied: _, replace: __, ...plan } = JSON.parse(readFileSync(file, 'utf8'))
    writeFileSync(file, JSON.stringify(plan))
    const [{ definitionsOut: ___, ...noted }] = (await importsToFinish(s.db)) as [ImportToFinish]
    await writeKeyValue(s.db, `Crombolo.ImportToFinish:${noted.run}`, JSON.stringify(noted))
    s.writes('changed')
    await s.finishes()
    expect(['changed', 'same', 'here'].map(s.by)).toEqual(['Theirs', 'Theirs', 'Ours'])
  })

  describe('a file published meanwhile stays', () => {
    const KINDS = {
      'a template': 'components/content-types/contentPage.tsx',
      'a component': 'components/parts/both.tsx',
      'a stylesheet': 'css/both.css',
      'a script': 'scripts/both.js',
      'a public file': 'public/both.txt',
    }
    for (const [kind, path] of Object.entries(KINDS))
      for (const folder of ['here', 'on another server'])
        test(`${kind}, with the import’s folder ${folder}`, async () => {
          const s = await ready({ raised: false, both: [path] })
          const run = await s.killed()
          const away = `${s.transfers}-away`
          if (folder !== 'here') renameSync(s.transfers, away)
          await s.publishes(path, says(path, 'Mine'))
          if (folder !== 'here') {
            rmSync(s.transfers, { recursive: true, force: true })
            renameSync(away, s.transfers)
          }
          await s.finishes()
          expect(s.text(path)).toBe(says(path, 'Mine'))
          expect(s.by('same')).toBe('Theirs')
          expect((await s.types()).files.brought).toBe(true)
          if (folder !== 'here') expect(await s.stayed(run)).toHaveLength(1)
        })
  })

  const REFUSED =
    /was cut short, and its files aren’t on this server\. Import the same package again/
  for (const [out, leaves] of [
    ['the package imported again', async (s: Ready) => void (await s.imports())],
    [
      'the import undone',
      async (s: Ready, run: string) =>
        void (await revertImport(s.db, s.config, run, { nodeId: 'test', force: true })),
    ],
  ] as const)
    test(`with its folder gone types are refused until ${out}`, async () => {
      const s = await ready({ raised: false })
      const run = await s.killed()
      rmSync(s.transfers, { recursive: true })
      await expect(s.savesType()).rejects.toThrow(REFUSED)
      await expect(s.publishes()).rejects.toThrow(REFUSED)
      expect((await s.types()).rows).toEqual({ brought: true, mine: false })
      await s.publishes('components/parts/published.tsx', shown('Published'))
      expect(s.by('published')).toBe('Published')
      await leaves(s, run)
      await s.savesType()
      const types = { brought: out !== 'the import undone', mine: true }
      expect(await s.types()).toEqual({ rows: types, files: types })
    })

  describe('with a newer version of the types, on a server that has moved on to it', () => {
    const cut = async (folder: 'here' | 'gone') => {
      const s = await ready()
      const run = await s.killed()
      if (folder === 'gone') rmSync(s.transfers, { recursive: true })
      await s.h.server.poll()
      // With its folder here the save finishes it, and is refused only until the next poll.
      if (folder === 'gone') await expect(s.savesType()).rejects.toThrow('being updated')
      return { s, run }
    }
    const savesNow = async (s: Ready, brought: boolean) => {
      await s.h.server.poll()
      await s.savesType()
      const types = { brought, mine: true }
      expect(await s.types()).toEqual({ rows: types, files: types })
    }

    test('it is finished there', async () => {
      const { s } = await cut('here')
      await s.finishes()
      await savesNow(s, true)
    })

    test('it is imported again with its folder gone', async () => {
      const { s } = await cut('gone')
      await s.imports()
      await savesNow(s, true)
    })

    test('it is undone with its folder gone', async () => {
      const { s, run } = await cut('gone')
      await revertImport(s.db, s.config, run, { nodeId: 'test', force: true })
      await savesNow(s, false)
    })

    test('with its folder gone and a page made since of its type, the undo is refused until that is deleted', async () => {
      const { s, run } = await cut('gone')
      const since = await s.usesBrought()
      const reverts = () => revertImport(s.db, s.config, run, { nodeId: 'test', force: true })
      const refused = await reverts()
      expect(refused.runId).toBeUndefined()
      expect(refused.check.findings.map(({ code, message }) => [code, message])).toContainEqual([
        'type-used-since',
        keepsImport({ name: 'Brought', items: ['Since'] }),
      ])
      expect((await s.types()).rows.brought).toBe(true)
      expect((await s.h.put(`${V1}/document/${since}/move-to-recycle-bin`, {})).status).toBe(200)
      await reverts()
      await savesNow(s, false)
    })

    test('files that differ in more than that are left alone', async () => {
      const { s } = await cut('gone')
      s.type('other')
      // In whose words depends on whether the server has looked at its files since.
      await expect(s.imports()).rejects.toThrow(/being updated|Changed by hand on this server/)
    })
  })

  for (const raised of [false, true])
    test(`a page of it told to stay keeps its type, until it is imported again${raised ? ', on a server that has moved on' : ''}`, async () => {
      const s = await ready({ raised })
      const run = await s.killed()
      rmSync(s.transfers, { recursive: true })
      await s.h.server.poll()
      const edited = await s.h.put(`${V1}/document/${s.page}`, {
        ...{ template: null, values: [] },
        variants: [{ culture: null, segment: null, name: 'Edited' }],
      })
      expect(edited.status).toBe(200)
      const done = await revertImport(s.db, s.config, run, {
        ...{ nodeId: 'test', force: true, resolutions: { [s.page]: 'skip' } },
      })
      expect(done.files?.typesKept).toBe(staysAfter({ name: 'Brought', items: ['Edited'] }))
      expect((await s.types()).rows.brought).toBe(true)
      await s.imports()
      await s.h.server.poll()
      await s.savesType()
      expect(await s.types()).toEqual({ rows: TYPES, files: TYPES })
    })

  test.skipIf(dialectUnderTest !== 'postgres')(
    'an import that lost its lock is finished by the sync of a server that has it, and ends',
    async () => {
      const s = await ready({ raised: false })
      const other = await connect()
      closing.push(() => other.close())
      await meanwhile(
        'import:committed',
        async () => {
          expect(await closeLock(other, Locks.Schema)).toBe(1)
          s.type('mine')
          const { nodeId, schemaRevision: revision } = s.config
          expect((await syncSchemaDirectory(other, s.config, { nodeId, revision })).action).toBe(
            'applied',
          )
        },
        s.imports,
      )
      expect(await s.types()).toEqual({ rows: TYPES, files: TYPES })
      expect(await importsToFinish(s.db)).toEqual([])
    },
  )
})
