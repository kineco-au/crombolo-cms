/**
 * Story 544: settings and hand-made redirects as files of keyed lines: written from the rows,
 * merged by item, applied item by item, taken quietly at the upgrade and carried whole by the
 * next change, and a locked site's conflict a finding.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import {
  ChangeRepository,
  ExtensionSettingRepository,
  LEVELLED,
  RedirectRepository,
  readKeyValue,
  SETTINGS_LEVELLING,
  SETTINGS_SEO_FILE,
  SITE_REDIRECTS_FILE,
  SiteFileRepository,
  WorkspaceFileRepository,
  WorkspaceRepository,
  writeKeyValue,
} from '@crombolo/data'
import { reconcileSiteFiles, siteFileSourceFor } from '@crombolo/server'
import {
  databaseFileText,
  keyedChanges,
  keyedConflicts,
  mergeKeyedLines,
  readKeyedLines,
  writeKeyedLines,
} from '../packages/server/src/database-files.ts'
import {
  extensionSettingsFile,
  extensionSettingsFiles,
  redirectsFile,
  seoFile,
} from '../packages/server/src/settings-files.ts'
import { createWorkspaceSchema } from '../packages/server/src/workspace-schema.ts'
import { dialectUnderTest } from './support/db.ts'
import { type Harness, signedInServer } from './support/harness.ts'

const open: Harness[] = []
afterEach(async () => {
  for (const h of open.splice(0)) await h.server.db.close().catch(() => {})
})

const lines = (...items: Array<Record<string, unknown> & { key: string }>) => writeKeyedLines(items)

describe('story 544: keyed lines', () => {
  test('are written by key, each field in name order, and read back', () => {
    const text = lines({ key: 'b', z: 1, a: 2 }, { key: 'a', value: 'x' })
    expect(text).toBe('{"key":"a","value":"x"}\n{"a":2,"key":"b","z":1}\n')
    expect([...readKeyedLines(`${text}not json\n\n`).keys()]).toEqual(['a', 'b'])
  })

  test('merge by item: each side changing another item comes through', () => {
    const base = lines({ key: 'a', value: 1 }, { key: 'b', value: 1 })
    const mine = lines({ key: 'a', value: 2 }, { key: 'b', value: 1 })
    const theirs = lines({ key: 'a', value: 1 }, { key: 'b', value: 3 }, { key: 'c', value: 4 })
    expect(mergeKeyedLines(base, mine, theirs)?.text).toBe(
      lines({ key: 'a', value: 2 }, { key: 'b', value: 3 }, { key: 'c', value: 4 }),
    )
  })

  test('an item both changed differently is a conflict, unless mine is preferred', () => {
    const base = lines({ key: 'a', value: 1 }, { key: 'b', value: 1 })
    const mine = lines({ key: 'a', value: 2 }, { key: 'b', value: 1 })
    const theirs = lines({ key: 'a', value: 3 }, { key: 'b', value: 5 })
    expect(mergeKeyedLines(base, mine, theirs)).toBeNull()
    expect(keyedConflicts(base, mine, theirs)).toEqual(['a'])
    expect(mergeKeyedLines(base, mine, theirs, { prefer: 'mine' })?.text).toBe(
      lines({ key: 'a', value: 2 }, { key: 'b', value: 5 }),
    )
  })

  test('with no base, what only one side holds is kept', () => {
    const merged = mergeKeyedLines(
      null,
      lines({ key: 'a', value: 1 }),
      lines({ key: 'b', value: 2 }),
    )
    expect(merged?.text).toBe(lines({ key: 'a', value: 1 }, { key: 'b', value: 2 }))
  })

  test('changes are what was put and what went', () => {
    const { put, gone } = keyedChanges(
      lines({ key: 'a', value: 1 }, { key: 'b', value: 1 }),
      lines({ key: 'a', value: 2 }, { key: 'c', value: 1 }),
    )
    expect(put.map((i) => i.key)).toEqual(['a', 'c'])
    expect(gone.map((i) => i.key)).toEqual(['b'])
  })
})

describe(`story 544: each settings file against the rows (${dialectUnderTest})`, () => {
  const server = async () => {
    const h = await signedInServer({ config: { workspaces: true } })
    open.push(h)
    return h
  }

  test('search and sharing carries what is content, and keeps the rest', async () => {
    const { server: s } = await server()
    await writeKeyValue(
      s.db,
      'Crombolo.Seo.Settings',
      JSON.stringify({ siteName: 'Harbour', sitemap: false, robotsTxt: 'User-agent: *' }),
    )
    const before = await seoFile.shared(s.db, SETTINGS_SEO_FILE)
    expect(before).toBe(lines({ key: 'siteName', value: 'Harbour' }))
    const after = lines({ key: 'titleSuffix', value: ' | Harbour' })
    await seoFile.apply(s.db, SETTINGS_SEO_FILE, after, before)
    expect(JSON.parse((await readKeyValue(s.db, 'Crombolo.Seo.Settings')) as string)).toEqual({
      sitemap: false,
      robotsTxt: 'User-agent: *',
      titleSuffix: ' | Harbour',
    })
  })

  test("an extension's sealed settings never leave or change", async () => {
    const { server: s } = await server()
    const store = new ExtensionSettingRepository(s.db)
    await store.set('shop', 'currency', 'AUD', null)
    await store.set('shop', 'apiKey', { sealed: 'xyz' }, null)
    const path = extensionSettingsFile('shop')
    expect(await extensionSettingsFiles.paths(s.db)).toEqual([path])
    const before = await extensionSettingsFiles.shared(s.db, path)
    expect(before).toBe(lines({ key: 'currency', value: 'AUD' }))
    await extensionSettingsFiles.apply(
      s.db,
      path,
      lines({ key: 'apiKey', value: 'leaked' }, { key: 'region', value: 'au' }),
      before,
    )
    expect(await store.of('shop')).toEqual({ apiKey: { sealed: 'xyz' }, region: 'au' })
  })

  test('hand-made redirects keep their keys, and what the tracker records is left', async () => {
    const { server: s } = await server()
    const repo = new RedirectRepository(s.db)
    const rule = {
      matchKind: 'exact' as const,
      pattern: '/old',
      rootKey: null,
      culture: null,
      targetKind: 'url' as const,
      target: '/new',
      statusCode: 301,
      sortOrder: 0,
    }
    const key = crypto.randomUUID()
    await repo.putManual(key, { ...rule, source: 'manual' })
    await repo.save({ ...rule, pattern: '/tracked', source: 'tracked' })
    const before = await redirectsFile.shared(s.db, SITE_REDIRECTS_FILE)
    expect([...readKeyedLines(before).keys()]).toEqual([key])
    await redirectsFile.apply(s.db, SITE_REDIRECTS_FILE, null, before)
    expect((await repo.all()).map((r) => r.pattern)).toEqual(['/tracked'])
    await redirectsFile.apply(s.db, SITE_REDIRECTS_FILE, before, null)
    expect((await repo.byKey(key))?.target).toBe('/new')
  })
})

describe(`story 544: the upgrade and the first change (${dialectUnderTest})`, () => {
  test('settings listed the first time are no change, and the next one carries them whole', async () => {
    const h = await signedInServer({ config: { workspaces: true } })
    open.push(h)
    const db = h.server.db
    // As a site from before 544: the list kept, the settings not yet in it.
    await db.q
      .deleteFrom('key_value')
      .where('key', '=', 'Crombolo.SiteFiles.SettingsTaken')
      .execute()
    await writeKeyValue(db, 'Crombolo.Seo.Settings', JSON.stringify({ siteName: 'Harbour' }))
    const source = await siteFileSourceFor(db, h.server.config)
    const outcome = await reconcileSiteFiles(db, source, { by: h.server.config.nodeId })
    expect(outcome.changeId).toBeUndefined()
    expect((await new SiteFileRepository(db).list()).has(SETTINGS_SEO_FILE)).toBe(true)
    expect(await readKeyValue(db, SETTINGS_LEVELLING)).toBe('1')

    const changes = new ChangeRepository(db)
    const id = await changes.begin({ kind: 'edit', name: null, madeBy: 'someone' })
    const items = await changes.itemsOf(id)
    expect(items.map((i) => [i.path, i.kind, i.before])).toEqual([
      [SETTINGS_SEO_FILE, LEVELLED, null],
    ])
    expect(await readKeyValue(db, SETTINGS_LEVELLING)).toBeUndefined()
    const next = await changes.begin({ kind: 'edit', name: null, madeBy: 'someone' })
    expect(await changes.itemsOf(next)).toEqual([])
  })
})

describe(`story 544: a locked site's settings in conflict (${dialectUnderTest})`, () => {
  test('are a finding to accept, the change winning item by item', async () => {
    const h = await signedInServer({ config: { workspaces: true } })
    open.push(h)
    const db = h.server.db
    h.server.config.contentEditing = 'locked'
    await writeKeyValue(
      db,
      'Crombolo.Seo.Settings',
      JSON.stringify({ siteName: 'Live name', titleSuffix: ' | Live' }),
    )
    const workspace = await new WorkspaceRepository(db).open({
      name: 'Staged',
      ownerKey: crypto.randomUUID(),
      quiet: true,
    })
    const change = lines({ key: 'siteName', value: 'Made name' })
    await new WorkspaceFileRepository(db).rebase(workspace.id, SETTINGS_SEO_FILE, null, change)
    const schema = createWorkspaceSchema(db, h.server.config, {
      nodeId: 'node',
      nodeState: { version: '1.0.0', revision: '0' },
    })
    const plan = await schema.plan(workspace.id)
    expect(plan.conflicts).toEqual([])
    expect(plan.items.filter((i) => i.accept).map((i) => [i.kind, i.subject])).toEqual([
      ['settings-overwritten', SETTINGS_SEO_FILE],
    ])
    expect(plan.writes[SETTINGS_SEO_FILE]).toBe(
      lines({ key: 'siteName', value: 'Made name' }, { key: 'titleSuffix', value: ' | Live' }),
    )
    expect(await databaseFileText(db, SETTINGS_SEO_FILE)).toBe(
      lines({ key: 'siteName', value: 'Live name' }, { key: 'titleSuffix', value: ' | Live' }),
    )
  })

  test('are a conflict where the site is not locked', async () => {
    const h = await signedInServer({ config: { workspaces: true } })
    open.push(h)
    const db = h.server.db
    await writeKeyValue(db, 'Crombolo.Seo.Settings', JSON.stringify({ siteName: 'Shared name' }))
    const workspace = await new WorkspaceRepository(db).open({
      name: 'Mine',
      ownerKey: crypto.randomUUID(),
      quiet: true,
    })
    await new WorkspaceFileRepository(db).rebase(
      workspace.id,
      SETTINGS_SEO_FILE,
      null,
      lines({ key: 'siteName', value: 'Mine' }),
    )
    const schema = createWorkspaceSchema(db, h.server.config, {
      nodeId: 'node',
      nodeState: { version: '1.0.0', revision: '0' },
    })
    const plan = await schema.plan(workspace.id)
    expect(plan.conflicts.map((c) => c.path)).toEqual([SETTINGS_SEO_FILE])
  })
})
