/**
 * Story 937 from the command line: `site apply`, `site import` and `start --bundle` refuse an
 * import into something in the recycle bin, in the site's own folder and with `--profile`, into
 * Main and into a workspace.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ObjectTypes, SystemNodes } from '@crombolo/core'
import {
  ContentTypeRepository,
  currentSchemaState,
  DocumentRepository,
  FolderRepository,
  NodeRepository,
  type NodeRow,
} from '@crombolo/data'
import { readBundle, VERSION } from '@crombolo/server'
import { exportBundle, writeBundle, writeBundlePackage, writeResolutions } from '@crombolo/transfer'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { commandBeside } from './support/command.ts'
import { dialectUnderTest } from './support/db.ts'
import { type Cleanup, folderSite, hostedSite, type Place } from './support/one-language-sites.ts'

setDefaultTimeout(300_000)

const cleanup: Cleanup = []
afterEach(async () => {
  while (cleanup.length > 0) await cleanup.pop()?.()
})

const IN_BIN = 'What it is imported into is in the recycle bin.'
const NAMED = '"Shelf", which it is imported into, is in the recycle bin.'
const { exitCode } = ERROR_KINDS.refused

/** A Library folder in the bin, inside another, and packages with a folder of one item the site has not. */
async function shelved(place: Place) {
  const root = mkdtempSync(join(process.cwd(), 'output', 'into-the-bin-'))
  cleanup.push(() => rmSync(root, { recursive: true, force: true }))
  const { top, shelf, winter, set } = await place.inDb(async (db) => {
    const folders = new FolderRepository(db, ObjectTypes.ElementContainer, ObjectTypes.Element)
    const made = async (name: string, parentKey: string | null) => {
      const folder = await folders.create({ name, parentKey })
      return folder.key
    }
    const top = await made('Top', null)
    const shelf = await made('Shelf', top)
    const winter = await made('Winter', null)
    const type = await new ContentTypeRepository(db).byAlias('menu')
    const { version, revision } = await currentSchemaState(db)
    const items = new DocumentRepository(db, {
      kind: 'element',
      nodeState: { version, revision },
    })
    const item = await items.create({
      key: crypto.randomUUID(),
      contentTypeKey: type?.key as string,
      parentKey: winter,
      values: [],
      variants: [{ culture: null, segment: null, name: 'Coats' }],
    })
    const { set } = await exportBundle(db, {
      roots: [(await new NodeRepository(db).byKey(winter)) as NodeRow],
      asGiven: [winter],
      descendants: true,
      snapshot: 'drafts',
      blueprints: false,
      withBlobs: false,
      siteName: 'source',
      nodeId: 'source',
    })
    await items.delete(item.key)
    await folders.delete(winter)
    await folders.toRecycleBin(top, SystemNodes.ElementRecycleBin)
    return { top, shelf, winter, set }
  })
  const plain = join(root, 'plain')
  const files = writeBundlePackage(writeBundle(set, undefined, [], { bundleType: 'site' }), {
    name: '@acme/winter',
    version: '1.0.0',
    id: 'acme-winter',
    label: 'Winter',
    peerRange: `^${VERSION}`,
    private: true,
    bundleType: 'site',
  })
  for (const file of files) {
    const path = join(plain, file.path)
    mkdirSync(join(path, '..'), { recursive: true })
    writeFileSync(path, file.bytes ?? (file.text as string))
  }
  // One whose own answers say where it goes, which is all a hosted site is told.
  const placed = join(root, 'placed')
  cpSync(plain, placed, { recursive: true })
  writeFileSync(
    join(readBundle(placed, root).payloadDir, 'resolutions.json'),
    writeResolutions({ bundleId: set.manifest.id, under: shelf, all: null, byNode: {} } as never),
  )
  const landed = () => place.inDb((db) => new NodeRepository(db).byKey(winter))
  return { top, shelf, plain, placed, landed }
}

const REFUSED: Array<[string, string[]]> = [
  ['into Main', []],
  ['every finding answered', ['--resolve-all', 'skip']],
  ['into a workspace', ['--workspace', 'Winter', '--new', '--keep-edits']],
]

test(`in the site's folder (${dialectUnderTest})`, async () => {
  const at = await folderSite(cleanup, {}, false)
  const { shelf, plain, placed, landed } = await shelved(at)
  for (const [how, more] of REFUSED)
    for (const [bundle, ...under] of [
      [plain, '--under', shelf],
      [plain, '--under', '/Top/Shelf'],
      [placed],
    ]) {
      const asked = ['site', 'apply', bundle as string, ...under, ...more]
      const dry = await at.run('admin', ...asked, '--dry-run')
      expect(dry.out, `${how} ${under}: ${dry.err}`).toContain(NAMED)
      expect(dry.out).toContain('1 finding(s) would stop it.')
      const ran = await at.run('admin', ...asked)
      expect([ran.code, ran.out + ran.err], how).toEqual([exitCode, expect.stringContaining(NAMED)])
      expect(await landed()).toBeUndefined()
    }
  const imported = await at.run(
    'admin',
    ...['site', 'import', placed, '--workspace', 'Winter', '--keep-edits'],
  )
  expect([imported.code, imported.out + imported.err]).toEqual([
    exitCode,
    expect.stringContaining(NAMED),
  ])
  const started = await commandBeside(['start', '--bundle', plain, '--under', shelf], {
    cwd: at.here.dir,
    env: at.here.env({ PORT: '0', CROMBOLO_MAIN_WORKSPACE_ONLY: 'true' }),
    own: true,
  })
  expect([started.code, started.out + started.err]).toEqual([
    exitCode,
    expect.stringContaining(NAMED),
  ])
  expect(await landed()).toBeUndefined()
})

test(`with --profile, named to those who may open it (${dialectUnderTest})`, async () => {
  const at = await hostedSite(
    cleanup,
    {
      remote: {
        enabled: true,
        access: 'all',
        environment: 'production',
        protected: false,
        approvals: false,
        maxUploadBytes: 1024 ** 2,
      },
    } as never,
    false,
  )
  const { placed, landed } = await shelved(at)
  const elsewhere = await at.inDb(async (db) => {
    const folders = new FolderRepository(db, ObjectTypes.ElementContainer, ObjectTypes.Element)
    return (await folders.create({ name: 'Theirs', parentKey: null })).key
  })
  const limited = await at.site.person('limited', { start: { element: elsewhere } })
  for (const [how, more] of REFUSED)
    for (const command of how === 'into a workspace' ? ['apply', 'import'] : ['apply']) {
      const asked = ['site', command, placed, ...more]
      const ran = await at.run('admin', ...asked)
      expect([ran.code, ran.out + ran.err], how).toEqual([exitCode, expect.stringContaining(NAMED)])
      const theirs = await at.site.runAs(limited, ...asked)
      expect(theirs.out + theirs.err, how).toContain(IN_BIN)
      expect(theirs.out + theirs.err).not.toContain('Shelf')
      expect(await landed()).toBeUndefined()
    }
})

describe('nothing in the way', () => {
  test(`the same package goes in once the folder is restored (${dialectUnderTest})`, async () => {
    const at = await folderSite(cleanup, {}, false)
    const { top, shelf, plain, landed } = await shelved(at)
    const back = await at.run('admin', 'recycle-bin', 'restore', top)
    expect(back.code, back.err).toBe(0)
    const ran = await at.run('admin', 'site', 'apply', plain, '--under', shelf)
    expect(ran.code, ran.out + ran.err).toBe(0)
    expect((await landed())?.trashed).toBe(false)
  })
})
