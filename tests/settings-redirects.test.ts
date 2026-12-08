/**
 * Story 544: hand-made redirects made through an extension's `redirects` capability. In a
 * workspace they are its copy of `content/redirects.jsonl`, which its site renders with; in
 * Shared they are the rows, each write by a person recorded as their edit, a rule keeping its
 * key when it is changed; a locked site takes none.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import type { Principal } from '@crombolo/api-management/domain'
import {
  ChangeRepository,
  type Db,
  RedirectRepository,
  SITE_REDIRECTS_FILE,
  WorkspaceFileRepository,
  WorkspaceRepository,
} from '@crombolo/data'
import { createPublishedContentSource } from '../packages/server/src/adapters/documents.ts'
import {
  type BundleCaller,
  bundleSettingsPlace,
  createBundleRedirects,
} from '../packages/server/src/bundles.ts'
import { readKeyedLines } from '../packages/server/src/keyed-lines.ts'
import { SETTINGS_OPERATION, type SettingsScope } from '../packages/server/src/settings-edits.ts'
import { createWorkspaceScope } from '../packages/server/src/workspaces.ts'
import { dialectUnderTest, migratedDb } from './support/db.ts'

const dbs: Db[] = []
afterEach(async () => {
  while (dbs.length > 0) await dbs.pop()?.close()
})

const OWNER = crypto.randomUUID()
const principal = { id: OWNER, name: 'Owner', groupKeys: [] } as unknown as Principal

const rule = (pattern: string, target: string) => ({
  matchKind: 'exact' as const,
  pattern,
  targetKind: 'path' as const,
  target,
})

async function site() {
  const db = await migratedDb()
  dbs.push(db)
  await new RedirectRepository(db).syncConfigured([
    {
      matchKind: 'exact',
      pattern: '/configured',
      rootKey: null,
      culture: null,
      targetKind: 'path',
      target: '/elsewhere',
      statusCode: 301,
    },
  ])
  const workspaceScope = createWorkspaceScope(db, { enabled: () => true })
  const scope: SettingsScope = (request, person) =>
    workspaceScope(request, person as unknown as Principal, { operationId: SETTINGS_OPERATION })
  /** The capability as an extension is given it, for the owner, in `workspace` if named. */
  const capability = (workspace?: string) => {
    const caller: BundleCaller = {
      kind: 'backoffice',
      principal,
      ...(workspace ? { workspace } : {}),
    }
    return createBundleRedirects({ db, by: OWNER, place: bundleSettingsPlace(() => scope, caller) })
  }
  return { db, capability }
}

describe(`story 544: hand-made redirects in Shared (${dialectUnderTest})`, () => {
  test('are saved, changed under their key and removed, each recorded as the person', async () => {
    const { db, capability } = await site()
    const redirects = capability()
    const saved = await redirects.save(rule('/old', '/new'))
    if (!saved.ok) throw new Error(saved.message)
    const changed = await redirects.replace(saved.rule.key, rule('/older', '/newer'))
    if (!changed.ok) throw new Error(changed.message)
    expect(changed.rule.key).toBe(saved.rule.key)
    expect(changed.rule.pattern).toBe('/older')
    expect((await new RedirectRepository(db).byKey(saved.rule.key))?.pattern).toBe('/older')

    const versions = await new ChangeRepository(db).versions(SITE_REDIRECTS_FILE)
    expect(versions.length).toBeGreaterThan(0)
    const after = versions.at(-1)?.after ?? null
    expect([...readKeyedLines(after).values()].map((line) => line.pattern)).toEqual(['/older'])

    expect(await redirects.remove(saved.rule.key)).toBe('deleted')
    expect(await new RedirectRepository(db).byKey(saved.rule.key)).toBeUndefined()
  })

  test('a configured rule is neither changed nor removed', async () => {
    const { capability } = await site()
    const redirects = capability()
    const configured = (await redirects.list()).items.find((r) => r.source === 'config')
    expect(configured?.editable).toBe(false)
    const key = configured?.key as string
    const changed = await redirects.replace(key, rule('/x', '/y'))
    expect(changed.ok ? undefined : changed.reason).toBe('notEditable')
    expect(await redirects.remove(key)).toBe('notEditable')
  })
})

describe(`story 544: hand-made redirects in a workspace (${dialectUnderTest})`, () => {
  test("are the workspace's copy, beside Shared's configured rules, and its site renders them", async () => {
    const { db, capability } = await site()
    const shared = capability()
    const before = await shared.save(rule('/kept', '/shared'))
    if (!before.ok) throw new Error(before.message)
    const sale = await new WorkspaceRepository(db).open({ name: 'Sale', ownerKey: OWNER })
    const redirects = capability(sale.key)

    const saved = await redirects.save(rule('/sale', '/offers'))
    if (!saved.ok) throw new Error(saved.message)
    const changed = await redirects.replace(before.rule.key, rule('/kept', '/workspace'))
    if (!changed.ok) throw new Error(changed.message)
    expect(changed.rule.key).toBe(before.rule.key)

    const listed = (await redirects.list()).items
    expect(listed.map((r) => r.pattern).sort()).toEqual(['/configured', '/kept', '/sale'])
    expect((await redirects.byKey(before.rule.key))?.target).toBe('/workspace')
    expect((await redirects.byKey(saved.rule.key))?.editable).toBe(true)

    // Shared's rows are as they were.
    const rows = await new RedirectRepository(db).all()
    expect(rows.find((r) => r.key === before.rule.key)?.target).toBe('/shared')
    expect(rows.some((r) => r.pattern === '/sale')).toBe(false)
    expect((await shared.list()).items.map((r) => r.pattern).sort()).toEqual([
      '/configured',
      '/kept',
    ])

    const own = await new WorkspaceFileRepository(db).held(sale.id, SITE_REDIRECTS_FILE)
    const lines = readKeyedLines(own?.text ?? null)
    expect([...lines.keys()].sort()).toEqual([before.rule.key, saved.rule.key].sort())

    const rendered =
      (await createPublishedContentSource(db, { workspace: sale.id }).loadRedirects?.()) ?? []
    expect(rendered.map((r) => `${r.source} ${r.pattern} ${r.target}`).sort()).toEqual([
      'config /configured /elsewhere',
      'manual /kept /workspace',
      'manual /sale /offers',
    ])
    const sharedSite = (await createPublishedContentSource(db).loadRedirects?.()) ?? []
    expect(sharedSite.some((r) => r.pattern === '/sale')).toBe(false)

    expect(await redirects.remove(saved.rule.key)).toBe('deleted')
    expect(await redirects.byKey(saved.rule.key)).toBeUndefined()
    const configured = listed.find((r) => r.source === 'config')?.key as string
    expect(await redirects.remove(configured)).toBe('notEditable')
  })

  test('a workspace that is not the caller is refused', async () => {
    const { db, capability } = await site()
    const theirs = await new WorkspaceRepository(db).open({
      name: 'Theirs',
      ownerKey: crypto.randomUUID(),
    })
    const saved = await capability(theirs.key).save(rule('/a', '/b'))
    expect(saved.ok).toBe(false)
    expect(await new RedirectRepository(db).all()).toHaveLength(1)
  })
})

describe(`story 544: hand-made redirects on a locked site (${dialectUnderTest})`, () => {
  test('are refused with the lock words, and still listed', async () => {
    const db = await migratedDb()
    dbs.push(db)
    const kept = await new RedirectRepository(db).save({
      ...rule('/kept', '/there'),
      source: 'manual',
      rootKey: null,
      culture: null,
      statusCode: 301,
      sortOrder: 0,
    })
    const redirects = createBundleRedirects({ db, locked: () => 'Edited elsewhere.' })
    expect(await redirects.save(rule('/a', '/b'))).toEqual({
      ok: false,
      message: 'Edited elsewhere.',
    })
    expect(await redirects.replace(kept.key, rule('/a', '/b'))).toEqual({
      ok: false,
      message: 'Edited elsewhere.',
    })
    expect(await redirects.remove(kept.key)).toEqual({ ok: false, message: 'Edited elsewhere.' })
    expect((await redirects.list()).total).toBe(1)
  })
})
