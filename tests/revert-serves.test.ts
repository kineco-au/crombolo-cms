/**
 * Story 594: reverting a change leaves a page served as it was before the change, in each
 * language, and puts back the draft it had, with none of it live.
 */

import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { ContentTypeRepository, DocumentRepository, TransferRunRepository } from '@crombolo/data'
import { exportBundle, importBundle, revertRun } from '@crombolo/transfer'
import { aboutMain } from './support/about-main.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, signedInServer, V1 } from './support/harness.ts'
import { inVersions } from './support/in-versions.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'
import { undone } from './support/undone.ts'

const open: Harness[] = []
const dirs: string[] = []
afterEach(async () => {
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

const FILES = {
  'schema/schema.ts': SCHEMA_TS,
  'schema/languages.ts': `import { language } from '@crombolo/crombolo/schema'

export const enUS = language({ iso: 'en-US', name: 'English', default: true })

export const frFR = language({ iso: 'fr-FR', name: 'French' })
`,
  'components/content-types/plain.type.ts': `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const plain = pageType({
  name: 'Plain',
  allowAtRoot: true,
  properties: { title: { type: textstring, name: 'Title' } },
})
`,
  'components/content-types/plain.tsx': 'export default () => <main />\n',
  'components/content-types/localised.type.ts': `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const localised = pageType({
  name: 'Localised',
  allowAtRoot: true,
  variesByCulture: true,
  properties: {
    title: { type: textstring, name: 'Title', variesByCulture: true },
    hero: { type: textstring, name: 'Hero' },
  },
})
`,
  'components/content-types/localised.tsx': 'export default () => <main />\n',
}

type Words = { en: string; fr: string; hero: string }

async function site() {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'revert-serves-'))
  dirs.push(root)
  writeFiles(root, FILES)
  const h = await signedInServer({
    eachPublished: true,
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      workspaces: true,
    },
  })
  open.push(h)
  const db = h.server.db
  const repo = new DocumentRepository(db, { nodeState: h.server.schema.nodeState })
  const types = new ContentTypeRepository(db)
  const keyOf = async (alias: string) => (await types.byAlias(alias))?.key as string
  const [plain, localised] = [await keyOf('plain'), await keyOf('localised')]

  const plainBody = (title: string) => ({
    values: [{ alias: 'title', culture: null, segment: null, value: title }],
    variants: [{ culture: null, segment: null, name: 'Page' }],
  })
  const wordsBody = (w: Words) => ({
    values: [
      { alias: 'title', culture: 'en-US', segment: null, value: w.en },
      { alias: 'title', culture: 'fr-FR', segment: null, value: w.fr },
      { alias: 'hero', culture: null, segment: null, value: w.hero },
    ],
    variants: [
      { culture: 'en-US', segment: null, name: 'Home' },
      { culture: 'fr-FR', segment: null, name: 'Accueil' },
    ],
  })
  const bodyOf = (words: string | Words) =>
    typeof words === 'string' ? plainBody(words) : wordsBody(words)
  const input = (key: string, words: string | Words) => ({
    key,
    contentTypeKey: typeof words === 'string' ? plain : localised,
    componentKey: null,
    parentKey: null,
    ...bodyOf(words),
  })

  /** Straight through the repository: what a change finds, and no change of its own. */
  const setUp = {
    make: async (words: string | Words) =>
      (await repo.create(input(crypto.randomUUID(), words))).key,
    save: (key: string, words: string | Words) => repo.update(input(key, words)),
    publish: (key: string, cultures: string[] | null = null) => repo.publish(key, cultures),
  }
  const ok = async (response: Promise<Response>) => {
    const done = await response
    expect(done.status, await done.clone().text()).toBe(200)
    return done
  }
  const headers = (workspace?: string) => ({
    'content-type': 'application/json',
    ...(workspace ? { 'crombolo-workspace': workspace } : {}),
  })
  /** A person's own writes, which their change records. */
  const save = (key: string, words: string | Words, workspace?: string) =>
    ok(
      h.call(`${V1}/document/${key}`, {
        method: 'PUT',
        headers: headers(workspace),
        body: JSON.stringify({ template: null, ...bodyOf(words) }),
      }),
    )
  const publish = (key: string, cultures: Array<string | null> = [null]) =>
    ok(
      h.call(`${V1}/document/${key}/publish`, {
        method: 'PUT',
        headers: headers(),
        body: JSON.stringify({ publishSchedules: cultures.map((culture) => ({ culture })) }),
      }),
    )
  const latest = async () =>
    (
      await h.json<{ items: Array<{ id: string; kind: string }> }>(
        `${BACKOFFICE}/crombolo/api/changes`,
      )
    ).items[0] as { id: string; kind: string }
  const revert = async (id?: string) => {
    const change = id ?? (await latest()).id
    await undone(h, change)
  }
  const words = (
    doc:
      | { values: ReadonlyArray<{ alias: string; culture: string | null; value: unknown }> }
      | undefined,
  ) =>
    Object.fromEntries(
      (doc?.values ?? []).map((v) => [v.culture ? `${v.alias} ${v.culture}` : v.alias, v.value]),
    )
  /** What each language serves, as its version says; a language not live is left out. */
  const serves = async (key: string) => {
    const served = (await repo.eventMarkers(key))?.served ?? []
    const live = words(await repo.byKeyPublished(key))
    return Object.fromEntries(
      served
        .filter((s) => s.eventId !== null)
        .map((s) => [s.culture ?? 'page', live[s.culture ? `title ${s.culture}` : 'title']]),
    )
  }
  const hero = async (key: string) => words(await repo.byKeyPublished(key)).hero
  const draft = async (key: string) => words(await repo.byKey(key))
  return { h, db, repo, setUp, save, publish, revert, latest, serves, hero, draft }
}

const A: Words = { en: 'One', fr: 'Un', hero: 'Sea' }
const B: Words = { en: 'Two', fr: 'Deux', hero: 'Hill' }
const C: Words = { en: 'Three', fr: 'Trois', hero: 'Wood' }

describe(`a reverted change leaves a page served as it was (${dialectUnderTest}, story 594)`, () => {
  test('an edit published over a live page: it stays live, serving what it served', async () => {
    const s = await site()
    const key = await s.setUp.make('Old')
    await s.setUp.publish(key)
    await s.save(key, 'New')
    await s.publish(key)
    expect(await s.serves(key)).toEqual({ page: 'New' })
    await s.revert()
    expect(await s.serves(key)).toEqual({ page: 'Old' })
    expect(await s.draft(key)).toEqual({ title: 'Old' })
  })

  test('an edit only saved: what is live and its text are as they were', async () => {
    aboutMain('1123')
    const s = await site()
    const key = await s.setUp.make('Old')
    await s.setUp.publish(key)
    await s.save(key, 'New')
    await s.revert()
    expect(await s.serves(key)).toEqual({ page: 'Old' })
    expect(await s.draft(key)).toEqual({ title: 'Old' })
  })

  test('a page never published before is not live after, and its draft is back', async () => {
    aboutMain('1123')
    const s = await site()
    const key = await s.setUp.make('Old')
    await s.save(key, 'New')
    await s.publish(key)
    await s.revert()
    expect(await s.serves(key)).toEqual({})
    expect((await s.repo.byKey(key))?.published).toBe(false)
    expect(await s.draft(key)).toEqual({ title: 'Old' })
  })

  test('a draft waiting when the change came never went live, and is among its versions', async () => {
    const s = await site()
    const key = await s.setUp.make('Live')
    await s.setUp.publish(key)
    await s.setUp.save(key, 'Waiting')
    await s.save(key, 'New')
    await s.publish(key)
    await s.revert()
    expect(await s.serves(key)).toEqual({ page: 'Live' })
    expect(await s.draft(key)).toEqual({ title: 'Live' })
    expect(await inVersions(s.db, key)).toContain('Waiting')
  })

  test('a take-down and a move to the recycle bin put the page back live', async () => {
    const s = await site()
    const down = await s.setUp.make('Down')
    await s.setUp.publish(down)
    expect((await s.h.put(`${V1}/document/${down}/unpublish`, { cultures: null })).status).toBe(200)
    expect(await s.serves(down)).toEqual({})
    await s.revert()
    expect(await s.serves(down)).toEqual({ page: 'Down' })

    const binned = await s.setUp.make('Binned')
    await s.setUp.publish(binned)
    expect((await s.h.put(`${V1}/document/${binned}/move-to-recycle-bin`, {})).status).toBe(200)
    await s.revert()
    expect((await s.repo.byKey(binned))?.published).toBe(true)
    expect(await s.serves(binned)).toEqual({ page: 'Binned' })
  })

  test('live in one language of two: the other stays unpublished', async () => {
    aboutMain('1123')
    const s = await site()
    const key = await s.setUp.make(A)
    await s.setUp.publish(key, ['en-US'])
    await s.save(key, B)
    await s.publish(key, ['en-US', 'fr-FR'])
    expect(await s.serves(key)).toEqual({ 'en-US': 'Two', 'fr-FR': 'Deux' })
    await s.revert()
    expect(await s.serves(key)).toEqual({ 'en-US': 'One' })
    expect(await s.hero(key)).toBe('Sea')
    expect(await s.draft(key)).toEqual({ 'title en-US': 'One', 'title fr-FR': 'Un', hero: 'Sea' })
  })

  test('each language goes back to the version it served, and the draft it had is among its versions', async () => {
    const s = await site()
    const key = await s.setUp.make(A)
    await s.setUp.publish(key, ['en-US', 'fr-FR'])
    await s.setUp.save(key, B)
    await s.setUp.publish(key, ['en-US'])
    const before = [await s.serves(key), await s.hero(key)]
    expect(before).toEqual([{ 'en-US': 'Two', 'fr-FR': 'Un' }, 'Hill'])
    await s.setUp.save(key, { en: 'Draft', fr: 'Brouillon', hero: 'Sand' })
    await s.save(key, C)
    await s.publish(key, ['en-US', 'fr-FR'])
    await s.revert()
    expect([await s.serves(key), await s.hero(key)]).toEqual(before)
    expect(await s.draft(key)).toEqual({
      'title en-US': 'Two',
      'title fr-FR': 'Un',
      hero: 'Hill',
    })
    expect(await inVersions(s.db, key)).toEqual(
      expect.arrayContaining(['Draft', 'Brouillon', 'Sand']),
    )
  })

  test('a revert reverted serves the change again', async () => {
    const s = await site()
    const key = await s.setUp.make('Old')
    await s.setUp.publish(key)
    await s.save(key, 'New')
    await s.publish(key)
    await s.revert()
    const again = await s.latest()
    expect(again.kind).toBe('published-workspace')
    await s.revert(again.id)
    expect(await s.serves(key)).toEqual({ page: 'New' })
  })

  test('a workspace’s merge', async () => {
    const s = await site()
    const key = await s.setUp.make('Live')
    await s.setUp.publish(key)
    const opened = await s.h.post(`${BACKOFFICE}/crombolo/api/workspaces`, { name: 'Mine' })
    const workspace = ((await opened.json()) as { key: string }).key
    await s.save(key, 'Mine', workspace)
    const merged = await s.h.post(`${BACKOFFICE}/crombolo/api/workspaces/${workspace}/publish`, {})
    expect(merged.status, await merged.clone().text()).toBe(200)
    expect(await s.serves(key)).toEqual({ page: 'Mine' })
    const merge = await s.latest()
    expect(merge.kind).toBe('published-workspace')
    await s.revert(merge.id)
    expect(await s.serves(key)).toEqual({ page: 'Live' })
    expect(await s.draft(key)).toEqual({ title: 'Live' })
  })

  test('an applied bundle, with a draft waiting and one language of two live', async () => {
    const s = await site()
    const key = await s.setUp.make(B)
    await s.setUp.publish(key, ['en-US', 'fr-FR'])
    const node = await s.repo.nodes.byKey(key)
    if (!node) throw new Error('no page')
    const { set: bundle } = await exportBundle(s.db, {
      roots: [node],
      asGiven: [key],
      descendants: false,
      snapshot: 'published',
      blueprints: false,
      withBlobs: false,
      siteName: 'Source',
      nodeId: 'source',
    })
    await s.repo.unpublish(key, ['fr-FR'])
    await s.setUp.save(key, A)
    await s.setUp.publish(key, ['en-US'])
    await s.setUp.save(key, C)
    const imported = await importBundle(s.db, bundle, { resolveAll: 'take-bundle', publish: true })
    expect(await s.serves(key)).toEqual({ 'en-US': 'Two', 'fr-FR': 'Deux' })
    await revertRun(s.db, imported.runId as string)
    expect(await s.serves(key)).toEqual({ 'en-US': 'One' })
    expect(await s.draft(key)).toEqual({
      'title en-US': 'Three',
      'title fr-FR': 'Trois',
      hero: 'Wood',
    })
  })

  test('a run from before this was kept is reverted as it was then', async () => {
    const s = await site()
    const key = await s.setUp.make('Old')
    await s.setUp.publish(key)
    await s.save(key, 'New')
    await s.publish(key)
    await s.db.q.deleteFrom('change_published_before').execute()
    const change = await s.latest()
    expect(
      (await new TransferRunRepository(s.db).changes(change.id))[0]?.servedBefore,
    ).toBeUndefined()
    await s.revert(change.id)
    expect(await s.serves(key)).toEqual({ page: 'Old' })
  })

  test('cleanup keeps the versions a change says were served', async () => {
    const s = await site()
    const key = await s.setUp.make(A)
    await s.setUp.publish(key, ['en-US', 'fr-FR'])
    await s.save(key, B)
    await s.publish(key, ['en-US', 'fr-FR'])
    const kept = (
      await s.db.q.selectFrom('change_published_before').select('event_id').execute()
    ).map((r) => Number(r.event_id))
    expect(kept).toHaveLength(2)
    await s.repo.cleanupVersions(new Date(Date.now() + 86_400_000 * 365), {
      keepAllVersionsNewerThanDays: 0,
      keepLatestVersionPerDayForDays: 0,
    })
    await s.revert()
    expect(await s.serves(key)).toEqual({ 'en-US': 'One', 'fr-FR': 'Un' })
  })
})
