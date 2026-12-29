/** Story 1052: an import told to go under what only another workspace has is refused, and changes nothing. */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { NodeRepository, WorkspaceRepository } from '@crombolo/data'
import { checkBundleContent, handleTransferAction, VERSION } from '@crombolo/server'
import { exportBundle, resolutionsFor, writeBundle, writeBundlePackage } from '@crombolo/transfer'
import { someone } from './support/content-site.ts'
import { dialectUnderTest } from './support/db.ts'
import { type SequenceSite, sequenceSite } from './support/operation-site.ts'

setDefaultTimeout(60_000)

const NOT_HERE = 'What it is imported into isn’t here. Choose another place.'
const TREES = { pages: 'document', media: 'media', library: 'element' } as const

describe(`an import under what isn’t here (${dialectUnderTest}, story 1052)`, () => {
  let s: SequenceSite
  afterEach(() => s?.close())

  for (const [tree, of] of Object.entries(TREES) as Array<
    [keyof typeof TREES, (typeof TREES)[keyof typeof TREES]]
  >)
    test(`${tree}: under what another workspace made, it is refused and nothing is opened or written`, async () => {
      s = await sequenceSite(tree)
      const theirs = await s.opened('Secret plans')
      const made = await s.make(of, 'Secret', s.keys.below as string, theirs)
      const workspaces = new WorkspaceRepository(s.db)
      const open = async () => (await workspaces.all()).map((w) => w.name).sort()
      const before = await open()
      const kind = of === 'element' ? 'folder' : of
      const { answer } = await s.importInto(kind, made, 'one of its own')
      const said = ((await answer.json()) as { message: string }).message
      expect([answer.status, said]).toEqual([409, NOT_HERE])
      expect(await open()).toEqual(before)
      const brought = s.brings(kind).map((b) => b.key)
      expect(await new NodeRepository(s.db).byKeys(brought)).toEqual([])
    })

  test('its check says so first, and the back office is told the same', async () => {
    s = await sequenceSite('pages')
    const { spare, below } = s.keys as Record<'spare' | 'below', string>
    const { set } = await exportBundle(s.db, {
      roots: [(await new NodeRepository(s.db).byKey(spare)) as never],
      asGiven: [spare],
      descendants: true,
      snapshot: 'drafts',
      blueprints: false,
      withBlobs: false,
      siteName: 'source',
      nodeId: 'source',
    })
    await s.ok('DELETE', `/document/${spare}`)
    const bundle = mkdtempSync(join(s.root, 'package-'))
    for (const file of writeBundlePackage(writeBundle(set, undefined, []), {
      name: '@acme/spare',
      version: '1.0.0',
      id: 'acme-spare',
      label: 'Spare',
      peerRange: `^${VERSION}`,
      bundleType: 'extension',
    })) {
      const path = join(bundle, file.path)
      mkdirSync(dirname(path), { recursive: true })
      writeFileSync(path, file.bytes ?? (file.text as string))
    }
    const made = await s.make('document', 'Secret', below, await s.opened('Secret plans'))
    const { db } = s
    const config = { ...s.h.server.config, mainWorkspaceOnly: true }
    const { check } = await checkBundleContent(db, config, { bundle, under: made })
    expect(check.outstanding.map((f) => [f.code, f.message])).toEqual([
      ['place-not-here', NOT_HERE],
    ])
    expect(JSON.stringify(check)).not.toContain('Secret')

    const { id } = await s.read<{ id: string }>('/user/current')
    const person = { ...someone({ id }), isAdmin: true }
    const asked = new Request('http://x/', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ backupTaken: true }),
    })
    const answer = (await handleTransferAction(asked, `${set.manifest.id}/import`, {
      db,
      config,
      user: 'someone@example.com',
      onApplied: () => {},
      stager: (more: object) => s.h.server.importStaging.stager(person, more),
    } as never)) as Response
    expect([answer.status, ((await answer.json()) as { message: string }).message]).toEqual([
      409,
      NOT_HERE,
    ])
    expect(await new NodeRepository(db).byKey(spare)).toBeUndefined()
    rmSync(bundle, { recursive: true, force: true })
  })
})

test('the check of an import under what isn’t here says what to do, and nothing of a workspace', () => {
  const says = resolutionsFor('place-not-here').join(' ')
  expect(says).toContain('--under')
  expect(says).not.toContain('workspace')
})
