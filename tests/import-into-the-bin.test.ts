/**
 * Story 937: an import told to go into something in the recycle bin is refused by its check, for
 * pages, media and the Library, by key and by path, whatever the findings are answered, and
 * before anything is staged; and a Library folder is made in none that is in the bin.
 */
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { randomUUID } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ObjectTypes } from '@crombolo/core'
import { ContentTypeRepository, FolderRepository, NodeRepository } from '@crombolo/data'
import {
  checkBundleContent,
  handleTransferAction,
  installBundleContent,
  readBundle,
  type TransferInput,
  VERSION,
} from '@crombolo/server'
import {
  checkBundle,
  exportBundle,
  importBundle,
  resolutionsFor,
  writeBundle,
  writeBundlePackage,
  writeResolutions,
} from '@crombolo/transfer'
import { contentSite } from './support/content-site.ts'
import { dialectUnderTest } from './support/db.ts'
import { type Harness, V1 } from './support/harness.ts'

setDefaultTimeout(60_000)

const IN_BIN =
  'What it is imported into is in the recycle bin. Restore it, or choose another place.'
const named = (name: string) =>
  `"${name}", which it is imported into, is in the recycle bin. Restore it, or choose another place.`
const FOLDER = 'f38bd2d7-65d0-48e6-95dc-87ce06ec2d3d'

const KINDS = {
  document: { binned: 'document', what: 'pages' },
  media: { binned: 'media', what: 'media' },
  element: { binned: 'element/folder', what: 'the Library' },
} as const
type Kind = keyof typeof KINDS

describe(`an import into something in the recycle bin (${dialectUnderTest}, story 937)`, () => {
  let h: Harness
  let root: string
  let close: () => Promise<void>
  let nodes: NodeRepository
  let pageType: string
  const dirs: string[] = []
  let made = 0

  beforeAll(async () => {
    const site = await contentSite()
    ;({ h, root, close } = site)
    nodes = new NodeRepository(h.server.db)
    pageType = (await new ContentTypeRepository(h.server.db).byAlias('contentPage'))?.key as string
  })
  afterAll(async () => {
    await close()
    for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
  })

  const make = async (kind: Kind, name: string, parent: string | null = null) => {
    const at = { parent: parent ? { id: parent } : null }
    const answer =
      kind === 'element'
        ? await h.post(`${V1}/element/folder`, { name, ...at })
        : await h.post(`${V1}/${kind}`, {
            [kind === 'media' ? 'mediaType' : 'documentType']: {
              id: kind === 'media' ? FOLDER : pageType,
            },
            values: [],
            variants: [{ culture: null, segment: null, name }],
            ...at,
          })
    expect(answer.status, await answer.clone().text()).toBe(201)
    return answer.headers.get('umb-generated-resource') as string
  }
  const bin = async (kind: Kind, key: string) => {
    const answer = await h.put(`${V1}/${KINDS[kind].binned}/${key}/move-to-recycle-bin`, {})
    expect(answer.status, await answer.clone().text()).toBe(200)
  }
  /** A package holding one item of a kind the site has none of, and its key. */
  const packageOf = async (kind: Kind, under?: string) => {
    const key = await make(kind, 'Winter')
    const { set } = await exportBundle(h.server.db, {
      roots: [(await nodes.byKey(key)) as never],
      asGiven: [key],
      descendants: true,
      snapshot: 'drafts',
      blueprints: false,
      withBlobs: false,
      siteName: 'source',
      nodeId: 'source',
    })
    await bin(kind, key)
    await h.del(`${V1}/recycle-bin/${KINDS[kind].binned}/${key}`)
    expect(await nodes.byKey(key)).toBeUndefined()
    const dir = mkdtempSync(join(root, 'package-'))
    const files = writeBundlePackage(writeBundle(set, undefined, []), {
      name: `@acme/winter-${++made}`,
      version: '1.0.0',
      id: 'acme-winter',
      label: 'Winter',
      peerRange: `^${VERSION}`,
      bundleType: 'extension',
    })
    for (const file of files) {
      const path = join(dir, file.path)
      mkdirSync(join(path, '..'), { recursive: true })
      writeFileSync(path, file.bytes ?? (file.text as string))
    }
    if (under)
      writeFileSync(
        join(readBundle(dir, root).payloadDir, 'resolutions.json'),
        writeResolutions({ bundleId: set.manifest.id, under, all: 'skip', byNode: {} } as never),
      )
    return { dir, key, set }
  }
  const check = (input: TransferInput) => checkBundleContent(h.server.db, h.server.config, input)
  const install = (input: Parameters<typeof installBundleContent>[2]) =>
    installBundleContent(h.server.db, h.server.config, {
      backupTaken: true,
      firstContent: true,
      ...input,
    })
  const said = (result: { check: { outstanding: Array<{ code: string; message: string }> } }) =>
    result.check.outstanding.map((f) => [f.code, f.message])

  /** `Shelf` in the bin: by itself, or in something that is. */
  const places = async (kind: Kind, whole: boolean) => {
    const name = `Top ${++made}`
    const top = await make(kind, name)
    const shelf = await make(kind, 'Shelf', top)
    await bin(kind, whole ? top : shelf)
    return { top, shelf, path: `/${name}/Shelf` }
  }

  for (const kind of Object.keys(KINDS) as Kind[])
    for (const whole of [false, true])
      test(`${KINDS[kind].what}: ${whole ? 'inside something in the bin' : 'in the bin by itself'}, by key and by path`, async () => {
        const { top, shelf, path } = await places(kind, whole)
        const { dir, key } = await packageOf(kind)
        for (const under of [shelf, path, path.toUpperCase()]) {
          expect(said(await check({ bundle: dir, under }))).toEqual([['place-in-bin', IN_BIN]])
          for (const answer of [
            {},
            { resolveAll: 'skip' },
            { resolutions: { [key]: { '*': 'skip' } } },
          ] as const) {
            const result = await install({ bundle: dir, under, ...answer })
            expect([result.runId, said(result)]).toEqual([undefined, [['place-in-bin', IN_BIN]]])
          }
        }
        expect(await nodes.byKey(key)).toBeUndefined()

        const back = await h.put(
          `${V1}/recycle-bin/${KINDS[kind].binned}/${whole ? top : shelf}/restore`,
          {
            target: null,
          },
        )
        expect(back.status, await back.clone().text()).toBe(200)
        expect((await install({ bundle: dir, under: shelf })).runId).toBeDefined()
        const landed = await nodes.byKey(key)
        expect([landed?.trashed, landed?.parentId]).toEqual([
          false,
          (await nodes.byKey(shelf))?.id as number,
        ])
      })

  test('a path that names nothing, in the bin or out of it, is not found', async () => {
    const { path } = await places('document', false)
    const { dir } = await packageOf('document')
    const other = `Other ${++made}`
    await make('document', other)
    for (const under of [`${path}/Nothing`, `/${other}/Shelf`])
      await expect(check({ bundle: dir, under })).rejects.toThrow('nothing named')
  })

  test('one of the same name that is not in the bin is what a path names', async () => {
    const { top, path } = await places('document', false)
    const live = await make('document', 'Shelf', top)
    const { dir, key } = await packageOf('document')
    expect((await install({ bundle: dir, under: path })).runId).toBeDefined()
    expect((await nodes.byKey(key))?.parentId).toBe((await nodes.byKey(live))?.id as number)
    // Library folders may share a name.
    const library = await places('element', false)
    for (let i = 0; i < 2; i++) await make('element', 'Shelf', library.top)
    await expect(check({ bundle: dir, under: library.path })).rejects.toThrow('more than one')
  })

  test('it is named only to someone who may open it', async () => {
    const { shelf } = await places('element', true)
    const { dir } = await packageOf('element')
    const asked: string[] = []
    const mayOpen = (answer: boolean) => async (_: unknown, key: string) => {
      asked.push(key)
      return answer
    }
    for (const ask of [check, install]) {
      const seen = await ask({ bundle: dir, under: shelf, mayOpen: mayOpen(true) })
      expect(said(seen)).toEqual([['place-in-bin', named('Shelf')]])
      const unseen = await ask({ bundle: dir, under: shelf, mayOpen: mayOpen(false) })
      expect(said(unseen)).toEqual([['place-in-bin', IN_BIN]])
    }
    expect(new Set(asked)).toEqual(new Set([shelf]))
    // What the back office lists of it is for everyone there.
    const report = await h.server.db.q.selectFrom('change_report').selectAll().execute()
    expect(JSON.stringify(report)).toContain(IN_BIN)
    expect(JSON.stringify(report)).not.toContain('Shelf')
  })

  test('nor is it staged into a workspace', async () => {
    const { shelf } = await places('document', true)
    const { dir } = await packageOf('document')
    let staged = 0
    const stage = async () => {
      staged++
      return undefined as never
    }
    const input = { bundle: dir, under: shelf, stage, keepEdits: true }
    for (const result of [await check(input), await install(input)])
      expect(said(result)).toEqual([['place-in-bin', IN_BIN]])
    const mainOnly = { ...h.server.config, mainWorkspaceOnly: true }
    const result = await installBundleContent(h.server.db, mainOnly, {
      bundle: dir,
      under: shelf,
      stage,
      backupTaken: true,
    })
    expect([said(result), result.staged]).toEqual([[['place-in-bin', IN_BIN]], undefined])
    expect(staged).toBe(0)
  })

  test('nor where the package itself says it, as an extension being installed may', async () => {
    const { shelf } = await places('media', false)
    const { dir, key } = await packageOf('media', shelf)
    expect(said(await install({ bundle: dir }))).toEqual([['place-in-bin', IN_BIN]])
    expect(await nodes.byKey(key)).toBeUndefined()
  })

  test('from the back office, once its place has gone to the bin since it was checked', async () => {
    const shelf = await make('element', 'Shelf')
    const { dir, key, set } = await packageOf('element')
    expect(said(await check({ bundle: dir, under: shelf }))).toEqual([])
    await bin('element', shelf)
    const ask = async (verb: string) => {
      const answer = (await handleTransferAction(
        new Request('http://x/', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ backupTaken: true }),
        }),
        `${set.manifest.id}/${verb}`,
        {
          db: h.server.db,
          config: h.server.config,
          user: 'someone@example.com',
          onApplied: () => {},
        },
      )) as Response
      return [answer.status, await answer.json()] as const
    }
    expect(await ask('check')).toMatchObject([200, { blocking: 1 }])
    expect(await ask('import')).toMatchObject([409, { ok: false, outstanding: 1 }])
    expect(await nodes.byKey(key)).toBeUndefined()
  })

  test('nor by an import given the place as it was before it went to the bin', async () => {
    const shelf = await make('element', 'Shelf')
    const under = (await nodes.byKey(shelf)) as NonNullable<Awaited<ReturnType<typeof nodes.byKey>>>
    const { set, key } = await packageOf('element')
    await bin('element', shelf)
    for (const place of [{ under }, { pagesUnder: under }]) {
      expect((await checkBundle(h.server.db, set, place)).outstanding).toMatchObject([
        { code: 'place-in-bin', kind: 'blocking' },
      ])
      expect((await importBundle(h.server.db, set, place)).runId).toBeUndefined()
    }
    expect(await nodes.byKey(key)).toBeUndefined()
  })

  test('its check says what to do', () => {
    expect(resolutionsFor('place-in-bin').join(' ')).toContain('--under')
  })

  test('no Library folder is made in one in the bin', async () => {
    const { top, shelf } = await places('element', true)
    const folders = new FolderRepository(
      h.server.db,
      ObjectTypes.ElementContainer,
      ObjectTypes.Element,
    )
    for (const parentKey of [top, shelf]) {
      const key = randomUUID()
      await expect(folders.create({ key, name: 'New', parentKey })).rejects.toThrow(
        'The parent is in the recycle bin.',
      )
      const answer = await h.post(`${V1}/element/folder`, {
        id: key,
        name: 'New',
        parent: { id: parentKey },
      })
      expect([answer.status, await answer.text()]).toEqual([
        400,
        expect.stringContaining('The parent is in the recycle bin.'),
      ])
      expect(await nodes.byKey(key)).toBeUndefined()
    }
  })
})
