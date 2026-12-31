/**
 * Stories 784 and 1118: an item leads to every workspace and change that changes it, however old:
 * the person's own first, each with what it does to the item and its time, naming one only where
 * the person may open it (`GET workspaces/touched/{item}`).
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { SYSTEM_CONTENT_TYPE_KEYS, SYSTEM_MEDIA_TYPE_KEYS, typeTemplateKey } from '@crombolo/core'
import { ContentTypeRepository, DbDate, UserGroupRepository } from '@crombolo/data'
import { writeTreeSchema } from './support/content-tree.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, signedInServer, signInAsGroup, V1 } from './support/harness.ts'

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

const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`
const DAY = 24 * 60 * 60 * 1000

interface Does {
  at: string
  owner: string
  does: string
  stands: string
  goLive?: { at: string }
}
interface Drafts {
  items: Array<Does & { workspace?: { key: string; name: string } }>
  mine: Array<Does & { workspace: { key: string; name: string }; owned: boolean }>
  changes: unknown[]
}

async function site() {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'workspace-drafts-'))
  dirs.push(root)
  writeTreeSchema(root)
  const h = await signedInServer({
    eachPublished: true,
    config: {
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      mediaDir: join(root, 'media'),
      workspaces: true,
    },
  })
  open.push(h)
  const db = h.server.db
  const typeKey = (await new ContentTypeRepository(db).byAlias('contentPage'))?.key as string
  const send = (who: Harness, method: string, path: string, body?: unknown, headers = {}) =>
    who.call(path, {
      method,
      headers: { 'content-type': 'application/json', ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const page = async (name: string) => {
    const created = await h.post(`${V1}/document`, {
      documentType: { id: typeKey },
      template: { id: typeTemplateKey(typeKey) },
      parent: null,
      values: [{ alias: 'title', culture: null, segment: null, value: name }],
      variants: [{ culture: null, segment: null, name }],
    })
    expect(created.status).toBe(201)
    const key = created.headers.get('umb-generated-resource') as string
    const published = await send(h, 'PUT', `${V1}/document/${key}/publish`, {
      publishSchedules: [{ culture: null }],
    })
    expect(published.status).toBe(200)
    return key
  }
  const opened = async (who: Harness, name: string, more: Record<string, unknown> = {}) => {
    const response = await send(who, 'POST', WORKSPACES, { name, ...more })
    expect(response.status).toBe(201)
    return (await response.json()) as { key: string; name: string }
  }
  const inside = (key: string) => ({ 'crombolo-workspace': key })
  const save = async (who: Harness, key: string, title: string, workspace?: string) => {
    const copy = await who.call(`${V1}/document/${key}`, {
      headers: workspace ? inside(workspace) : {},
    })
    const document = (await copy.json()) as Record<string, unknown>
    const saved = await send(
      who,
      'PUT',
      `${V1}/document/${key}`,
      { ...document, values: [{ alias: 'title', culture: null, segment: null, value: title }] },
      { 'if-match': copy.headers.get('etag') as string, ...(workspace ? inside(workspace) : {}) },
    )
    expect(saved.status, await saved.clone().text()).toBe(200)
  }
  const drafts = (who: Harness, item: string) => who.json<Drafts>(`${WORKSPACES}/touched/${item}`)
  /** Puts a workspace's changes `days` ago. */
  const aged = (workspace: string, days: number) =>
    db.q
      .updateTable('content_version')
      .set({ version_date: DbDate.toDb(new Date(Date.now() - days * DAY)) })
      .where('workspace_id', 'in', (eb) =>
        eb.selectFrom('workspace').select('id').where('key', '=', workspace),
      )
      .execute()
  return { h, db, send, page, opened, inside, save, drafts, aged }
}

describe(`an item's own drafts and who else has one (${dialectUnderTest}, story 784)`, () => {
  test('lists each of the person’s own however old, theirs first then shared, latest first, with when', async () => {
    const s = await site()
    const home = await s.page('Home')
    const writer = await signInAsGroup(s.h, 'writer')
    open.push(writer)
    const older = await s.opened(s.h, 'Price review')
    const latest = await s.opened(s.h, 'Spring sale')
    const shared = await s.opened(writer, 'Their sale')
    await s.save(s.h, home, 'Old', older.key)
    await s.save(s.h, home, 'New', latest.key)
    await s.save(writer, home, 'Shared', shared.key)
    const admin = (await s.h.json<{ id: string }>(`${V1}/user/current`)).id
    expect(
      (await s.send(writer, 'POST', `${WORKSPACES}/${shared.key}/members`, { userKey: admin }))
        .status,
    ).toBeLessThan(300)
    await s.aged(older.key, 30)
    await s.aged(latest.key, 2)

    const told = await s.drafts(s.h, home)
    expect(told.mine.map((d) => [d.workspace.name, d.owned])).toEqual([
      ['Spring sale', true],
      ['Price review', true],
      ['Their sale', false],
    ])
    expect(told.mine[0]?.workspace.key).toBe(latest.key)
    const days = (at: string) => Math.round((Date.now() - new Date(at).getTime()) / DAY)
    expect(told.mine.map((d) => days(d.at))).toEqual([2, 30, 0])
    // Those the person is in are theirs, not someone else's.
    expect(told.items).toEqual([])
    // Never what was changed.
    expect(JSON.stringify(told)).not.toContain('Shared')
  })

  test('someone else’s is named by whose, and by which only where the reader may open it', async () => {
    const s = await site()
    const home = await s.page('Home')
    const writer = await signInAsGroup(s.h, 'writer')
    const editor = await signInAsGroup(s.h, 'editor')
    open.push(writer, editor)
    const hidden = await s.opened(writer, 'Secret plan')
    const shown = await s.opened(writer, 'Summer campaign', { visibility: 'editors' })
    await s.save(writer, home, 'Hidden', hidden.key)
    await s.save(writer, home, 'Shown', shown.key)
    await s.aged(hidden.key, 1)

    const toldEditor = await s.drafts(editor, home)
    expect(toldEditor.mine).toEqual([])
    expect(toldEditor.items.map((d) => [d.owner, d.workspace?.name])).toEqual([
      ['writer@example.com', 'Summer campaign'],
      ['writer@example.com', undefined],
    ])
    expect(toldEditor.items[1]).not.toHaveProperty('workspace')
    expect(JSON.stringify(toldEditor)).not.toContain('Secret plan')
    expect(JSON.stringify(toldEditor)).not.toContain(hidden.key)
    expect(toldEditor.items.every((d) => typeof d.at === 'string')).toBe(true)
    // By its path, as the command line asks, the same.
    expect(await editor.json<Drafts>(`${WORKSPACES}/touched/Home`)).toEqual(toldEditor)
    expect((await editor.call(`${WORKSPACES}/touched/Nowhere`)).status).toBe(404)

    // An administrator may open every workspace, so is told which.
    const toldAdmin = await s.drafts(s.h, home)
    expect(toldAdmin.items.map((d) => d.workspace?.name)).toEqual([
      'Summer campaign',
      'Secret plan',
    ])

    // One left for a month still changes the page.
    await s.aged(shown.key, 30)
    expect((await s.drafts(editor, home)).items.map((d) => d.workspace?.name)).toEqual([
      undefined,
      'Summer campaign',
    ])
  })

  test('each says what it does to the item, and its time, a private one too', async () => {
    const s = await site()
    const home = await s.page('Home')
    const about = await s.page('About')
    const editor = await signInAsGroup(s.h, 'editor')
    const reader = await signInAsGroup(s.h, 'editor', 'reader@example.com')
    open.push(editor, reader)
    const does = async (workspace: string, action: string, page: string) => {
      const answer = await s.send(
        editor,
        'POST',
        `${BACKOFFICE}/crombolo/api/publishing/${action}`,
        { page },
        s.inside(workspace),
      )
      expect(await answer.json()).toMatchObject({ outcome: 'done', route: 'workspace' })
    }
    const edits = await s.opened(editor, 'Edits')
    await s.save(editor, home, 'Edited', edits.key)
    const down = await s.opened(editor, 'Down')
    await does(down.key, 'unpublish', home)
    // What else it holds is not what it does to this one.
    await s.save(editor, about, 'About it', down.key)
    const bins = await s.opened(editor, 'Bins')
    expect(
      (
        await s.send(
          editor,
          'PUT',
          `${V1}/document/${home}/move-to-recycle-bin`,
          undefined,
          s.inside(bins.key),
        )
      ).status,
    ).toBe(200)
    const at = new Date(Date.now() + DAY).toISOString()
    const { findings } = await editor.json<{ findings: Array<{ id: string }> }>(
      `${WORKSPACES}/${down.key}/publish`,
    )
    const scheduled = await s.send(editor, 'POST', `${WORKSPACES}/${down.key}/publish`, {
      at,
      accept: findings.map(({ id }) => id),
    })
    expect(scheduled.status, await scheduled.clone().text()).toBe(200)

    const { mine } = await s.drafts(editor, home)
    expect(
      Object.fromEntries(
        mine.map((d) => [d.workspace.name, [d.does, d.stands, d.goLive?.at ?? null]]),
      ),
    ).toEqual({
      Edits: ['edited', 'open', null],
      Down: ['unpublished', 'scheduled', at],
      Bins: ['deleted', 'open', null],
    })
    const told = await s.drafts(reader, home)
    expect(told.items.every((d) => !('workspace' in d))).toBe(true)
    expect(told.items.map((d) => [d.owner, d.does, d.goLive?.at ?? null]).sort()).toEqual([
      ['editor@example.com', 'deleted', null],
      ['editor@example.com', 'edited', null],
      ['editor@example.com', 'unpublished', at],
    ])
    expect(JSON.stringify(told)).not.toContain('Edits')
  })

  test('someone who may not open the item in Main is told their own, and nobody else’s', async () => {
    const s = await site()
    const home = await s.page('Home')
    const news = await s.page('News')
    const writer = await signInAsGroup(s.h, 'writer')
    const editor = await signInAsGroup(s.h, 'editor')
    open.push(writer, editor)
    for (const [who, name] of [
      [writer, 'Theirs'],
      [editor, 'Mine'],
    ] as const) {
      const workspace = await s.opened(who, name, { visibility: 'editors' })
      await s.save(who, home, name, workspace.key)
    }
    for (const who of [s.h, editor]) {
      const asked = await who.post(`${BACKOFFICE}/crombolo/api/publishing/unpublish`, {
        page: home,
        asChange: true,
      })
      expect(await asked.json()).toMatchObject({ outcome: 'done' })
    }
    const told = async (who: Harness) => {
      const { mine, items, changes } = await s.drafts(who, home)
      return {
        mine: mine.map((d) => d.workspace.name),
        items: items.map((d) => d.workspace?.name),
        changes: (changes as Array<{ mine: boolean }>).map((d) => d.mine).sort(),
      }
    }
    const all = { mine: ['Mine'], items: ['Theirs'], changes: [false, true] }
    expect(await told(editor)).toEqual(all)

    const groups = new UserGroupRepository(s.db)
    const editors = await groups.byAlias('editor')
    if (!editors) throw new Error('There is no editor group.')
    const startNodes = { ...editors.startNodes, document: { root: false, key: news } }
    expect(await groups.save({ ...editors, startNodes })).toBe('saved')
    expect((await editor.call(`${V1}/document/${home}`)).status).toBe(403)
    expect(await told(editor)).toEqual({ mine: ['Mine'], items: [], changes: [true] })
    expect(await told(s.h)).toEqual({
      mine: [],
      items: ['Mine', 'Theirs'],
      changes: [false, true],
    })
  })

  test('asking opens, renames and merges nothing; one merged or discarded is no longer said', async () => {
    const s = await site()
    const home = await s.page('Home')
    const first = await s.opened(s.h, 'Spring sale')
    const second = await s.opened(s.h, 'Price review')
    await s.save(s.h, home, 'Sale on', first.key)
    await s.save(s.h, home, 'Prices', second.key)
    const before = await s.db.q.selectFrom('workspace').selectAll().orderBy('id').execute()
    await s.drafts(s.h, home)
    expect(await s.db.q.selectFrom('workspace').selectAll().orderBy('id').execute()).toEqual(before)

    expect((await s.send(s.h, 'POST', `${WORKSPACES}/${first.key}/publish`, {})).status).toBe(200)
    expect((await s.drafts(s.h, home)).mine.map((d) => d.workspace.name)).toEqual(['Price review'])
    // The second of two drafts to merge is still shown the conflict.
    const refused = await s.send(s.h, 'POST', `${WORKSPACES}/${second.key}/publish`, {})
    expect(refused.status).toBe(409)
    expect(await refused.json()).toMatchObject({
      conflicts: [{ key: home, words: 'title', mine: 'Prices', theirs: 'Sale on' }],
    })
    expect((await s.send(s.h, 'DELETE', `${WORKSPACES}/${second.key}`)).status).toBeLessThan(300)
    expect(await s.drafts(s.h, home)).toEqual({ items: [], mine: [], changes: [] })
  })

  test('media and Library items alike', async () => {
    const s = await site()
    const spring = await s.opened(s.h, 'Spring sale')
    const made = async (path: string, body: unknown) => {
      const answer = await s.send(s.h, 'POST', `${V1}/${path}`, body)
      expect(answer.status, await answer.clone().text()).toBe(201)
      return answer.headers.get('umb-generated-resource') as string
    }
    const renamed = (name: string) => ({
      values: [],
      variants: [{ culture: null, segment: null, name }],
    })
    const media = await made('media', {
      mediaType: { id: SYSTEM_MEDIA_TYPE_KEYS.Folder },
      parent: null,
      values: [],
      variants: [{ culture: null, segment: null, name: 'Logos' }],
    })
    const saved = await s.send(s.h, 'PUT', `${V1}/media/${media}`, renamed('Spring logos'), {
      ...s.inside(spring.key),
      'crombolo-saved-from-main': 'true',
      'crombolo-saved-item': media,
    })
    expect(saved.status, await saved.clone().text()).toBe(200)
    expect((await s.drafts(s.h, media)).mine.map((d) => d.workspace.name)).toEqual(['Spring sale'])

    const library = await made('element', {
      documentType: { id: SYSTEM_CONTENT_TYPE_KEYS.Menu },
      parent: null,
      values: [],
      variants: [{ culture: null, segment: null, name: 'Footer' }],
    })
    const kept = await s.send(s.h, 'PUT', `${V1}/element/${library}`, renamed('Bottom'), {
      ...s.inside(spring.key),
      'crombolo-saved-from-main': 'true',
      'crombolo-saved-item': library,
    })
    expect(kept.status, await kept.clone().text()).toBe(200)
    expect((await s.drafts(s.h, library)).mine.map((d) => d.workspace.name)).toEqual([
      'Spring sale',
    ])
  })
})
