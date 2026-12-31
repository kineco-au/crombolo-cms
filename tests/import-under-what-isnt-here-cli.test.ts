/**
 * Story 1052 from the command line: `site apply` and `site import` into a workspace refuse to put
 * something under what only another workspace has, in the site's own folder and with `--profile`.
 */
import { afterEach, expect, setDefaultTimeout, test } from 'bun:test'
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { ObjectTypes } from '@crombolo/core'
import { NodeRepository, type NodeRow, WorkspaceRepository } from '@crombolo/data'
import { type CromboloConfig, readBundle, siteDocumentOperations, VERSION } from '@crombolo/server'
import { exportBundle, writeBundle, writeBundlePackage, writeResolutions } from '@crombolo/transfer'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { dialectUnderTest } from './support/db.ts'
import { type Cleanup, folderSite, hostedSite, type Place } from './support/one-language-sites.ts'

setDefaultTimeout(300_000)

const cleanup: Cleanup = []
afterEach(async () => {
  while (cleanup.length > 0) await cleanup.pop()?.()
})

const NOT_HERE = 'What it is imported into isn’t here.'
const { exitCode } = ERROR_KINDS.refused

/** A page only the workspace “Secret plans” has, and packages with a page the site has not. */
async function apart(place: Place, config: CromboloConfig) {
  const root = mkdtempSync(join(process.cwd(), 'output', 'not-here-'))
  cleanup.push(() => rmSync(root, { recursive: true, force: true }))
  const { secret, winter, set } = await place.inDb(async (db) => {
    const docs = (await siteDocumentOperations(db, config)).operations.repository
    const [page] = (await new NodeRepository(db).roots(ObjectTypes.Document, 0, 1)).items
    const like = await docs.byKey((page as NodeRow).key)
    const made = async (repo: typeof docs, name: string) => {
      const key = crypto.randomUUID()
      await repo.create({
        key,
        contentTypeKey: like?.contentTypeKey as string,
        parentKey: null,
        values: [],
        variants: (like?.variants ?? []).map(({ culture }) => ({ culture, segment: null, name })),
      })
      return key
    }
    const theirs = await new WorkspaceRepository(db).open({
      name: 'Secret plans',
      ownerKey: crypto.randomUUID(),
    })
    const secret = await made(docs.inWorkspace(theirs.id), 'Secret')
    const winter = await made(docs, 'Winter')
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
    await docs.delete(winter)
    return { secret, winter, set }
  })
  const plain = join(root, 'plain')
  for (const file of writeBundlePackage(writeBundle(set, undefined, [], { bundleType: 'site' }), {
    name: '@acme/winter',
    version: '1.0.0',
    id: 'acme-winter',
    label: 'Winter',
    peerRange: `^${VERSION}`,
    private: true,
    bundleType: 'site',
  })) {
    const path = join(plain, file.path)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, file.bytes ?? (file.text as string))
  }
  const placed = join(root, 'placed')
  cpSync(plain, placed, { recursive: true })
  writeFileSync(
    join(readBundle(placed, root).payloadDir, 'resolutions.json'),
    writeResolutions({ bundleId: set.manifest.id, under: secret, all: null, byNode: {} } as never),
  )
  /** What the site has of the import: the page, and the workspaces open. */
  const has = () =>
    place.inDb(async (db) => [
      (await new NodeRepository(db).byKey(winter))?.text,
      (await new WorkspaceRepository(db).all()).map((w) => w.name),
    ])
  return { secret, plain, placed, has }
}

const NOTHING = [undefined, ['Secret plans']]
const INTO = ['--workspace', 'Winter', '--new', '--keep-edits']

test(`in the site's folder (${dialectUnderTest})`, async () => {
  const at = await folderSite(cleanup, {}, false)
  const { secret, plain, placed, has } = await apart(at, at.here.config)
  for (const asked of [
    ['site', 'apply', plain, '--under', secret, ...INTO],
    ['site', 'apply', placed, ...INTO],
    ['site', 'import', placed, ...INTO],
  ]) {
    const ran = await at.run('admin', ...asked)
    expect([ran.code, ran.out + ran.err], asked.join(' ')).toEqual([
      exitCode,
      expect.stringContaining(NOT_HERE),
    ])
    expect(ran.out + ran.err).not.toContain('Secret')
    expect(await has()).toEqual(NOTHING)
  }
})

test(`with --profile (${dialectUnderTest})`, async () => {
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
  const { placed, has } = await apart(at, at.site.h.server.config)
  for (const command of ['apply', 'import']) {
    const ran = await at.run('admin', 'site', command, placed, ...INTO)
    expect([ran.code, ran.out + ran.err], command).toEqual([
      exitCode,
      expect.stringContaining(NOT_HERE),
    ])
    expect(ran.out + ran.err).not.toContain('Secret')
    expect(await has()).toEqual(NOTHING)
  }
})
