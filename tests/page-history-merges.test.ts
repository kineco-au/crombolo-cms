/**
 * Story 714: a page's history names the workspaces merged into it: which versions each wrote,
 * who merged it, and what it changed, in every language or one; one that wrote no version, or
 * whose versions cleanup removed, too; and what each version follows.
 */

import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { SYSTEM_CONTENT_TYPE_KEYS } from '@crombolo/core'
import { ContentTypeRepository } from '@crombolo/data'
import type { ItemHistory } from '@crombolo/server'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, signedInServer, V1 } from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`
const HISTORY = `${BACKOFFICE}/crombolo/api/history/content`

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

type Values = { en: string; fr: string; hero: string }

async function site() {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'history-merges-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'schema/languages.ts': `import { language } from '@crombolo/crombolo/schema'

export const enUS = language({ iso: 'en-US', name: 'English', default: true })

export const frFR = language({ iso: 'fr-FR', name: 'French' })
`,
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
  })
  const h = await signedInServer({
    eachPublished: true,
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      componentsCacheDir: join(root, '.cache', 'components'),
      workspaces: true,
    },
  })
  open.push(h)
  const typeKey = (await new ContentTypeRepository(h.server.db).byAlias('localised'))?.key as string
  const send = async (method: string, path: string, body?: unknown, workspace?: string) => {
    const done = await h.call(path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(workspace ? { 'crombolo-workspace': workspace } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    expect(done.status, await done.clone().text()).toBeLessThan(300)
    return done
  }
  const page = (v: Values) => ({
    template: null,
    values: [
      { alias: 'title', culture: 'en-US', segment: null, value: v.en },
      { alias: 'title', culture: 'fr-FR', segment: null, value: v.fr },
      { alias: 'hero', culture: null, segment: null, value: v.hero },
    ],
    variants: [
      { culture: 'en-US', segment: null, name: 'Home' },
      { culture: 'fr-FR', segment: null, name: 'Accueil' },
    ],
  })
  const create = async (v: Values) =>
    (
      await send('POST', `${V1}/document`, {
        ...page(v),
        documentType: { id: typeKey },
        parent: null,
      })
    ).headers.get('umb-generated-resource') as string
  const save = (key: string, v: Values, workspace?: string) =>
    send('PUT', `${V1}/document/${key}`, page(v), workspace)
  const opened = async (name: string) =>
    ((await (await send('POST', WORKSPACES, { name })).json()) as { key: string }).key
  const merge = async (workspace: string) => {
    const plan = (await (await send('GET', `${WORKSPACES}/${workspace}/publish`)).json()) as {
      findings?: Array<{ id: string }>
    }
    await send('POST', `${WORKSPACES}/${workspace}/publish`, {
      accept: (plan.findings ?? []).map((f) => f.id),
    })
  }
  /** A page saved in a workspace of this name, merged. */
  const merged = async (name: string, key: string, v: Values) => {
    const workspace = await opened(name)
    await save(key, v, workspace)
    await merge(workspace)
  }
  const history = async (key: string, query = '', workspace?: string) =>
    (await (
      await send('GET', `${HISTORY}/${key}/history${query}`, undefined, workspace)
    ).json()) as ItemHistory
  return { h, send, create, save, opened, merge, merged, history }
}

/** All but what the site was set up by. */
const notSetUp = (history: ItemHistory) => history.workspaces.filter((w) => w.name !== 'Set up')

const FIRST = { en: 'Hello', fr: 'Bonjour', hero: 'a.jpg' }

describe(`the merges in a page's history (${dialectUnderTest}, story 714)`, () => {
  test('each names its versions, who merged it and the version before it, compared with it', async () => {
    const s = await site()
    const key = await s.create(FIRST)
    await s.merged('Spring campaign', key, { ...FIRST, en: 'Hi' })
    await s.save(key, { ...FIRST, en: 'Hi', hero: 'b.jpg' })

    const history = await s.history(key)
    const spring = history.workspaces.filter((w) => w.name === 'Spring campaign')
    expect(spring).toHaveLength(1)
    const [merge] = spring as [ItemHistory['workspaces'][number]]
    expect(merge).toMatchObject({
      name: 'Spring campaign',
      by: { name: 'Administrator' },
      sentBy: null,
      goesLiveAt: null,
      cleaned: false,
      draft: false,
      changes: [{ property: 'title', name: 'Title', culture: 'en-US' }],
    })
    const own = history.versions.filter((v) => v.workspace === merge.id)
    expect(own.map((v) => v.id)).toEqual(merge.versions)
    expect(own.length).toBeGreaterThan(0)
    const latest = history.versions[history.versions.findIndex((v) => v.workspace === merge.id) - 1]
    const first = history.versions.at(-1)
    expect(latest).toMatchObject({ before: { id: merge.versions[0] } })
    expect(latest?.workspace).not.toBe(merge.id)
    const live =
      history.versions[history.versions.findLastIndex((v) => v.workspace === merge.id) + 1]
    expect(merge.before).toEqual({ id: live?.id as string, date: live?.date as string })
    expect(first?.before).toBeNull()

    type Answer = { rows: Array<{ property: string; from: unknown; to: unknown; same: boolean }> }
    const compared = (await (
      await s.send(
        'GET',
        `${HISTORY}/${key}/compare?from=${merge.before?.id}&to=${merge.versions[0]}`,
      )
    ).json()) as Answer
    expect(compared.rows.filter((r) => !r.same)).toMatchObject([
      { property: 'title', from: 'Hello', to: 'Hi' },
    ])
    const alone = (await (
      await s.send('GET', `${HISTORY}/${key}/compare?from=none&to=${first?.id}`)
    ).json()) as Answer
    expect(alone.rows.find((r) => r.property === 'hero')).toMatchObject({ from: null, to: 'a.jpg' })
  }, 60_000)

  test('one language lists the merges that changed it or what all share', async () => {
    const s = await site()
    const key = await s.create(FIRST)
    await s.merged('English', key, { ...FIRST, en: 'Hi' })
    await s.merged('Shared', key, { ...FIRST, en: 'Hi', hero: 'b.jpg' })
    await s.save(key, { ...FIRST, en: 'Hi', fr: 'Salut', hero: 'b.jpg' })
    const names = async (show: string) =>
      (await s.history(key, `?show=${show}`)).workspaces
        .map((m) => m.name)
        .filter((name) => name !== 'Set up')
    expect(await names('all')).toEqual(['Shared', 'English'])
    expect(await names('fr-FR')).toEqual(['Shared'])
    expect(await names('en-US')).toEqual(['Shared', 'English'])
    expect(await names('shared')).toEqual(['Shared'])
  }, 60_000)

  test('one that wrote no version of the page is listed, with none to compare', async () => {
    const s = await site()
    const other = await s.create(FIRST)
    const key = await s.create(FIRST)
    const workspace = await s.opened('Moved')
    const sorting = [key, other].map((id, sortOrder) => ({ id, sortOrder }))
    await s.send('PUT', `${V1}/document/sort`, { parent: null, sorting }, workspace)
    await s.merge(workspace)
    const history = await s.history(key)
    expect(notSetUp(history)).toMatchObject([
      { name: 'Moved', versions: [], cleaned: false, changes: [] },
    ])
    const [moved] = notSetUp(history)
    expect(history.versions.some((v) => v.workspace === moved?.id)).toBe(false)
    // Nothing says which language it touched, so each lists it, as it does an event.
    expect(notSetUp(await s.history(key, '?show=fr-FR'))).toHaveLength(1)
  }, 60_000)

  test('one whose versions cleanup removed stays, their records its own', async () => {
    const s = await site()
    const key = await s.create(FIRST)
    await s.merged('Long ago', key, { ...FIRST, en: 'Hi' })
    const { db } = s.h.server
    // As a site left it from before cleanup kept what a merge wrote.
    await db.exec(
      `UPDATE content_transfer_change SET before_event_id = 900000, event_id = 900002
       WHERE node_key = ? AND event_id = (SELECT MAX(event_id) FROM content_transfer_change WHERE node_key = ?)`,
      [key, key],
    )
    const node = (await db.q
      .selectFrom('node')
      .select('id')
      .where('unique_id', '=', key)
      .executeTakeFirst()) as { id: number }
    await db.q
      .insertInto('content_version_record')
      .values({
        node_id: Number(node.id),
        version_id: 900001,
        kind: 'save',
        version_date: '2026-01-02 03:04:05',
      } as never)
      .execute()
    const history = await s.history(key)
    const [merge] = history.workspaces
    expect(merge).toMatchObject({ name: 'Long ago', versions: [], cleaned: true, before: null })
    expect(history.removed.map((r) => r.workspace)).toEqual([merge?.id])
  }, 60_000)

  test('a workspace’s own versions are no merge’s, and follow what they were copied from', async () => {
    const s = await site()
    const key = await s.create(FIRST)
    const mine = await s.opened('Mine')
    await s.save(key, { ...FIRST, fr: 'Salut' }, mine)
    await s.merged('Theirs', key, { ...FIRST, en: 'Hi' })
    await s.save(key, { ...FIRST, fr: 'Coucou' }, mine)
    const history = await s.history(key, '', mine)
    const own = history.versions.filter((v) => v.where === 'workspace')
    expect(own.map((v) => v.workspace)).toEqual([undefined, undefined])
    expect(own[0]?.before?.id).toBe(own[1]?.id as string)
    const [merge] = history.workspaces
    const setUp = history.versions.find((v) => v.where !== 'workspace' && v.workspace !== merge?.id)
    expect(own[1]?.before?.id).toBe(setUp?.id as string)
    expect(merge?.name).toBe('Theirs')
    expect(merge?.before?.id).toBe(setUp?.id as string)
  }, 60_000)

  test('a Library item’s history has its versions alone', async () => {
    const s = await site()
    const made = await s.send('POST', `${V1}/element`, {
      documentType: { id: SYSTEM_CONTENT_TYPE_KEYS.Menu },
      parent: null,
      values: [],
      variants: [{ culture: null, segment: null, name: 'Main menu' }],
    })
    const key = made.headers.get('umb-generated-resource') as string
    const history = await s.history(key)
    expect(history.page.kind).toBe('element')
    expect(history.workspaces).toEqual([])
    expect(history.versions.at(-1)?.before).toBeNull()
  }, 60_000)
})
