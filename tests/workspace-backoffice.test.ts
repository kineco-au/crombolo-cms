/**
 * Story 384: workspaces in the back office. The switch's choices, each workspace's
 * colour and the header a tab sends; a workspace's privacy, chosen by its owner; the
 * notice that another workspace changed a page, by whose, never what; dropping a
 * change; the trees' mark on what a workspace changed; and what the switch is told.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { typeTemplateKey } from '@crombolo/core'
import { ContentTypeRepository, DbDate } from '@crombolo/data'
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

async function site() {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'workspace-backoffice-'))
  dirs.push(root)
  writeTreeSchema(root)
  const h = await signedInServer({
    eachPublished: true,
    config: {
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
    },
  })
  open.push(h)
  const db = h.server.db
  const typeKey = (await new ContentTypeRepository(db).byAlias('contentPage'))?.key as string
  const componentKey = typeTemplateKey(typeKey)
  const send = (who: Harness, method: string, path: string, body?: unknown, headers = {}) =>
    who.call(path, {
      method,
      headers: { 'content-type': 'application/json', ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const page = async (name: string, title: string, parent: string | null = null) => {
    const created = await h.post(`${V1}/document`, {
      documentType: { id: typeKey },
      template: { id: componentKey },
      parent: parent ? { id: parent } : null,
      values: [{ alias: 'title', culture: null, segment: null, value: title }],
      variants: [{ culture: null, segment: null, name }],
    })
    expect(created.status).toBe(201)
    const key = created.headers.get('umb-generated-resource') as string
    expect(
      (
        await send(h, 'PUT', `${V1}/document/${key}/publish`, {
          publishSchedules: [{ culture: null }],
        })
      ).status,
    ).toBe(200)
    return key
  }
  const opened = async (who: Harness, name: string) => {
    const response = await send(who, 'POST', WORKSPACES, { name })
    expect(response.status).toBe(201)
    return (await response.json()) as { key: string; name: string; memberKeys: string[] }
  }
  const inside = (key: string) => ({ 'crombolo-workspace': key })
  /** A page read, as the workspace sees it when one is named. */
  const read = async (who: Harness, key: string, workspace?: string) => {
    const response = await who.call(`${V1}/document/${key}`, {
      headers: workspace ? inside(workspace) : {},
    })
    return response
  }
  const titleOf = async (who: Harness, key: string, workspace?: string) =>
    (
      (await (await read(who, key, workspace)).json()) as {
        values: Array<{ alias: string; value: unknown }>
      }
    ).values.find((v) => v.alias === 'title')?.value
  /** Saves a page's title, from a copy read the same way. */
  const save = async (who: Harness, key: string, title: string, workspace?: string) => {
    const copy = await read(who, key, workspace)
    const document = (await copy.json()) as Record<string, unknown>
    return send(
      who,
      'PUT',
      `${V1}/document/${key}`,
      { ...document, values: [{ alias: 'title', culture: null, segment: null, value: title }] },
      { 'if-match': copy.headers.get('etag') as string, ...(workspace ? inside(workspace) : {}) },
    )
  }
  const count = async (table: 'content_event' | 'search_index_queue' | 'node_file') =>
    Number(
      (
        await db.q
          .selectFrom(table)
          .select((eb) => eb.fn.countAll().as('n'))
          .execute()
      )[0]?.n,
    )
  return { h, db, send, page, opened, inside, read, titleOf, save, count, typeKey, componentKey }
}

import {
  CHANGED_IN_MAIN,
  changedInMainLine,
  changedInMainOf,
  changedPieces,
  chooseSideBySide,
  chooseWorkspace,
  colourOf,
  contrast,
  controlsFor,
  copyAsk,
  copyTargets,
  currentWorkspace,
  fileLink,
  filtered,
  headerFor,
  heldCount,
  inkOn,
  inWorkspace,
  itemQuery,
  linkedValue,
  listedRows,
  markOf,
  menuFor,
  mergedWithin,
  mergeRows,
  mergeSections,
  named,
  onceKnown,
  PALETTE,
  pageOf,
  placeOf,
  rereading,
  sideBySide,
  toAccept,
  UPDATE_LABEL,
  undoOf,
  undoRows,
  updateAnswers,
  VIEW_CHOICE_KEY,
  WORKSPACE_HEADER,
  whoSees,
  workspaceFacts,
  workspaceHeaders,
  workspaceRows,
} from '../packages/backoffice-host/plugin/workspace-client.js'

const memory = () => {
  const map = new Map<string, string>()
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  } as unknown as Storage
}

describe('the switch, in the browser', () => {
  test('a workspace’s colour comes from its key, the same each time, from the palette', () => {
    const key = '7b0f0c1e-1d2a-4f3b-9c4d-5e6f7a8b9c0d'
    expect(colourOf(key)).toBe(colourOf(key))
    expect(PALETTE as string[]).toContain(colourOf(key) as string)
  })

  test('the tab keeps its choice, and sends it; Main looked at sends nothing', () => {
    const storage = memory()
    expect(currentWorkspace(storage)).toBeNull()
    chooseWorkspace({ key: 'abc', name: 'Sale' }, storage)
    expect(currentWorkspace(storage)).toEqual({ key: 'abc', name: 'Sale' })
    const api = 'http://local/umbraco/management/api/v1/document/x'
    expect(inWorkspace(storage)(new Request(api)).headers.get(WORKSPACE_HEADER)).toBe('abc')
    expect(
      inWorkspace(storage)(new Request('http://local/umbraco/crombolo/api/x')).headers.has(
        WORKSPACE_HEADER,
      ),
    ).toBe(false)
    // Story 459: an extension's routes and screens write as the person, in the tab's workspace.
    for (const path of ['bundle/shop/make', 'bundle/shop/_screen/orders'])
      expect(
        inWorkspace(storage)(new Request(`http://local/umbraco/crombolo/api/${path}`)).headers.get(
          WORKSPACE_HEADER,
        ),
      ).toBe('abc')
    expect(workspaceHeaders(storage)).toEqual({ [WORKSPACE_HEADER]: 'abc' })
    chooseWorkspace(null, storage)
    expect(headerFor(null)).toBeUndefined()
    expect(headerFor({ key: 'main' } as never)).toBeUndefined()
  })

  test('a request waits for the server to say which workspace the tab works in', async () => {
    const storage = memory()
    chooseWorkspace({ key: 'abc', name: 'Sale' }, storage)
    const api = 'http://local/umbraco/management/api/v1/document/x'
    let answer: (mine: unknown) => void = () => {}
    const asked = new Promise((resolve) => {
      answer = resolve
    })
    let sent: Request | undefined
    const sending = onceKnown(
      asked,
      storage,
    )(new Request(api)).then((r: Request) => {
      sent = r
    })
    await Promise.resolve()
    expect(sent).toBeUndefined()
    answer({ enabled: true })
    await sending
    expect(sent?.headers.get(WORKSPACE_HEADER)).toBe('abc')
    // With workspaces off it goes as it is.
    const off = await onceKnown(Promise.resolve({ enabled: false }), storage)(new Request(api))
    expect(off.headers.has(WORKSPACE_HEADER)).toBe(false)
    // With no answer it still names the workspace, so it is never saved to Main.
    const unknown = await onceKnown(Promise.resolve(undefined), storage)(new Request(api))
    expect(unknown.headers.get(WORKSPACE_HEADER)).toBe('abc')
  })

  test('the menu offers Merge only where its person may merge that workspace; a new workspace, sharing and every workspace are not in it', () => {
    const workspaces = [
      { key: 'a', name: 'Sale', state: 'open', member: true, mine: true, mayPublish: true },
      { key: 'b', name: 'Footer', state: 'open', member: true, mine: false, mayPublish: false },
      { key: 'c', name: 'Theirs', state: 'open', member: false, mine: false, mayPublish: false },
    ]
    const actions = (o: Record<string, unknown>) =>
      (
        menuFor({
          current: null,
          workspaces,
          changes: 0,
          ...o,
        } as never) as Array<{ action: string }>
      ).map((i) => i.action)
    expect(actions({})).toEqual(['main', 'enter', 'enter'])
    expect(actions({ current: { key: 'a', name: 'Sale' }, changes: 2 })).toEqual([
      'main',
      'enter',
      'enter',
      'changes',
      'publish',
      'address',
    ])
    // Story 650: each workspace says whether its person may merge it.
    expect(actions({ current: { key: 'b', name: 'Footer' }, changes: 2 })).toEqual([
      'main',
      'enter',
      'enter',
      'changes',
      'address',
    ])
    // Main is a section of its own, apart from the workspaces and from what to do.
    const sections = (
      menuFor({
        current: { key: 'a', name: 'Sale' },
        workspaces,
        changes: 1,
      } as never) as Array<{ section: string }>
    ).map((i) => i.section)
    expect(sections).toEqual(['main', 'workspaces', 'workspaces', 'actions', 'actions', 'actions'])
  })

  test('the buttons beside the menu: merging, sharing and deleting need a workspace, and say why not (story 428)', () => {
    const workspaces = [
      { key: 'a', name: 'Sale', mine: true, mayPublish: true },
      { key: 'b', name: 'Footer', mine: false, mayPublish: true },
      { key: 'd', name: 'Shown', mine: false, mayPublish: false },
    ]
    type Control = { enabled: boolean; why?: string }
    const at = (key?: string, more: Record<string, unknown> = { changes: 2 }) =>
      controlsFor({
        current: key ? { key, name: key } : null,
        workspaces,
        ...more,
      } as never) as Record<'merge' | 'share' | 'remove', Control>
    // In Main, none.
    for (const control of Object.values(at()))
      expect(control).toEqual({ enabled: false, why: expect.stringContaining('Main') })
    // One's own, with changes, for someone who may merge: all three.
    expect(at('a')).toEqual({
      merge: { enabled: true },
      share: { enabled: true },
      remove: { enabled: true },
    })
    // Nothing to merge, or not theirs to merge.
    expect(at('a', { changes: 0 }).merge.why).toContain('no changes')
    expect(at('d', { changes: 2 }).merge.why).toContain('may not publish')
    // Someone else's: only its owner shares it; the site says who may delete it.
    expect(at('b').share).toEqual({ enabled: false, why: expect.stringContaining('owner') })
    expect(at('b').remove).toEqual({ enabled: true })
    // Story 723: a workspace holding one action and no page has something to merge.
    const held = heldCount({ items: [] }, { changes: [{ path: 'components/actions/cart.ts' }] })
    expect(held).toBe(1)
    expect(at('a', { changes: held }).merge).toEqual({ enabled: true })
    expect(
      menuFor({ current: { key: 'a', name: 'Sale' }, workspaces, changes: held } as never).map(
        (i: { action: string }) => i.action,
      ),
    ).toContain('publish')
    expect(heldCount({ items: [{ key: 'p' }] }, undefined)).toBe(1)
    expect(heldCount(undefined, undefined)).toBe(0)
  })
})

describe('Copy to workspace, as its dialog offers it (story 678)', () => {
  test('the workspaces offered are the open ones the person is in, but this one', () => {
    const offered = copyTargets(
      [
        { key: 'here', name: 'Spring', member: true, state: 'open', staged: false },
        { key: 'a', name: 'Summer', member: true, state: 'open', staged: false },
        { key: 'b', name: 'Shown to all', member: false, state: 'open', staged: false },
        { key: 'c', name: 'Merged', member: true, state: 'published', staged: false },
        { key: 'd', name: 'Staged', member: true, state: 'open', staged: true },
      ],
      'here',
    )
    expect(offered.map((w: { name: string }) => w.name)).toEqual(['Summer'])
    expect(copyTargets(undefined, 'here')).toEqual([])
  })

  test('the ask names what comes too and a change it replaces, in the approved words', () => {
    expect(
      copyAsk(true, 'Spring menu', {
        to: { name: 'Summer events' },
        comes: ['Seasonal menu'],
        replaces: true,
      }),
    ).toEqual({
      verb: 'Move',
      headline: 'Move Spring menu to Summer events?',
      lines: [
        'Seasonal menu comes too.',
        'Summer events already changed Spring menu. Its change will be replaced.',
      ],
    })
    expect(
      copyAsk(false, 'Spring menu', {
        to: { name: 'Summer' },
        comes: ['Home'],
        comesUnnamed: 2,
        replaces: false,
      }).lines,
    ).toEqual(['Home comes too.', '2 items you may not open come too.'])
    expect(
      copyAsk(false, 'Spring menu', { to: { name: 'Summer' }, comes: [], replaces: false }).lines,
    ).toEqual([])
  })
})

describe('Undo change, as the Changes panel and the menus offer it (story 677)', () => {
  test('each page once, by what says most of it, then each file, with where it is', () => {
    const rows = undoRows(
      [
        { key: 'a', name: 'Summer opening hours', kind: 'changed', where: ['Home', 'Visit'] },
        { key: 'a', name: 'Summer opening hours', kind: 'move', where: ['Home', 'Visit'] },
        { key: 'b', name: 'Spring menu', kind: 'made', where: ['Home'] },
        { key: 'c', name: 'Christmas menu', kind: 'trash', where: [] },
      ],
      [
        { path: 'components/content-types/menu.type.ts', name: 'Menu page', where: 'Types' },
        {
          path: 'stylesheets/seasonal.css',
          name: 'seasonal.css',
          where: 'Stylesheets',
          added: true,
        },
        { path: 'scripts/old.js', name: 'old.js', where: 'Scripts', removed: true },
      ],
    )
    expect(rows.map((r) => [r.name, r.where, r.stateLabel])).toEqual([
      ['Summer opening hours', 'Home › Visit', 'Changed'],
      ['Spring menu', 'Home', 'Made here'],
      ['Christmas menu', '', 'Removed'],
      ['Menu page', 'Types', 'Changed'],
      ['seasonal.css', 'Stylesheets', 'Made here'],
      ['old.js', 'Scripts', 'Removed'],
    ])
    expect(rows.map((r) => r.item)).toEqual([
      { page: 'a' },
      { page: 'b' },
      { page: 'c' },
      { path: 'components/content-types/menu.type.ts' },
      { path: 'stylesheets/seasonal.css' },
      { path: 'scripts/old.js' },
    ])
    expect(undoRows([], [])).toEqual([])
  })

  test('a tree’s item finds what it puts back by its key or its path, and others find none', () => {
    const marks = {
      items: {},
      below: [],
      undo: {
        'aaaaaaaa-0000-4000-8000-000000000001': {
          page: 'aaaaaaaa-0000-4000-8000-000000000001',
          name: 'Home',
        },
        '/site.css': { path: 'stylesheets/site.css', name: 'site.css' },
      },
    }
    expect(undoOf(marks, 'AAAAAAAA-0000-4000-8000-000000000001')).toEqual({
      page: 'aaaaaaaa-0000-4000-8000-000000000001',
      name: 'Home',
    })
    expect(undoOf(marks, '%2Fsite%dot%css')).toEqual({
      path: 'stylesheets/site.css',
      name: 'site.css',
    })
    expect(undoOf(marks, 'aaaaaaaa-0000-4000-8000-000000000002')).toBeUndefined()
    expect(undoOf({ items: {}, below: [] }, '/site.css')).toBeUndefined()
    expect(undoOf(marks, null)).toBeUndefined()
  })
})

describe('Changed in Main and Update from Main, as the Changes panel offers them (story 679)', () => {
  test('the words, and each row says whether Main changed it since, a page listed twice once', () => {
    expect(CHANGED_IN_MAIN).toBe('Changed in Main')
    expect(UPDATE_LABEL).toBe('Update from Main')
    const rows = undoRows(
      [
        { key: 'a', name: 'Summer opening hours', kind: 'changed', changedInMain: true },
        { key: 'a', name: 'Summer opening hours', kind: 'move' },
        { key: 'b', name: 'Spring menu', kind: 'changed' },
      ],
      [
        { path: 'components/menu.tsx', name: 'Menu page', where: 'Templates', changedInMain: true },
        { path: 'stylesheets/seasonal.css', name: 'seasonal.css', added: true },
      ],
    )
    expect(rows.map((r) => [r.name, r.stateLabel, r.changedInMain])).toEqual([
      ['Summer opening hours', 'Changed', true],
      ['Spring menu', 'Changed', false],
      ['Menu page', 'Changed', true],
      ['seasonal.css', 'Made here', false],
    ])
  })

  test('an item’s screen finds whether Main changed it by its key or its path', () => {
    const marks = {
      items: {},
      below: [],
      main: ['aaaaaaaa-0000-4000-8000-000000000001', '/site.css'],
    }
    expect(changedInMainOf(marks, 'AAAAAAAA-0000-4000-8000-000000000001')).toBe(true)
    expect(changedInMainOf(marks, '%2Fsite%dot%css')).toBe(true)
    expect(changedInMainOf(marks, 'aaaaaaaa-0000-4000-8000-000000000002')).toBe(false)
    expect(changedInMainOf({ items: {}, below: [] }, '/site.css')).toBe(false)
    expect(changedInMainOf(marks, null)).toBe(false)
  })

  test('an item’s screen shows the line where Main changed an item of a kind it updates, read only or not', () => {
    const workspace = { key: 'w1', name: 'Spring' }
    const home = { page: 'aaaaaaaa-0000-4000-8000-000000000001', name: 'Home' }
    const marks = {
      items: {},
      below: [],
      main: [home.page],
      undo: {
        [home.page]: home,
        'aaaaaaaa-0000-4000-8000-000000000002': { page: 'x', name: 'Other' },
      },
    }
    expect(changedInMainLine({ workspace, marks }, 'document', home.page)).toEqual({
      workspace,
      target: home,
      readOnly: false,
    })
    expect(
      changedInMainLine({ workspace, marks: { ...marks, readOnly: true } }, 'document', home.page)
        ?.readOnly,
    ).toBe(true)
    expect(
      changedInMainLine({ workspace, marks }, 'document', 'aaaaaaaa-0000-4000-8000-000000000002'),
    ).toBeUndefined()
    expect(changedInMainLine({ workspace, marks }, 'user', home.page)).toBeUndefined()
    expect(changedInMainLine({ workspace: null, marks }, 'document', home.page)).toBeUndefined()
    expect(
      changedInMainLine({ workspace, marks: { ...marks, undo: {} } }, 'document', home.page),
    ).toBeUndefined()
  })

  test('what differs between Main’s and mine is the words between what they share', () => {
    expect(changedPieces('Every day, 9 to 7', 'Every day, 9 to 6')).toEqual([
      { text: 'Every day, 9 to ', changed: false },
      { text: '7', changed: true },
    ])
    expect(changedPieces('Open until 7 every day', 'Open until 6 every day')).toEqual([
      { text: 'Open until ', changed: false },
      { text: '7', changed: true },
      { text: ' every day', changed: false },
    ])
    expect(changedPieces('Spring menu', '')).toEqual([{ text: 'Spring menu', changed: true }])
    expect(changedPieces('', 'Spring menu')).toEqual([])
    expect(changedPieces('Same', 'Same')).toEqual([{ text: 'Same', changed: false }])
  })

  test('side by side or combined is remembered, side by side at first', () => {
    const storage = memory()
    expect(sideBySide(storage)).toBe(true)
    chooseSideBySide(false, storage)
    expect(storage.getItem(VIEW_CHOICE_KEY)).toBe('combined')
    expect(sideBySide(storage)).toBe(false)
    chooseSideBySide(true, storage)
    expect(sideBySide(storage)).toBe(true)
    expect(sideBySide(undefined)).toBe(true)
  })

  test('each clash is answered, mine unless chosen, an edited block by its text', () => {
    const clashes = [
      { id: 'title||', field: 'Title', mine: 'Spring', theirs: 'Summer' },
      { id: 'lines:0', field: 'Line 2', mine: '  color: red;', theirs: '  color: blue;' },
      { id: 'lines:1', field: 'Line 9', mine: 'a', theirs: 'b' },
    ]
    expect(updateAnswers(clashes)).toEqual({
      'title||': 'mine',
      'lines:0': 'mine',
      'lines:1': 'mine',
    })
    expect(
      updateAnswers(
        clashes,
        { 'title||': 'theirs', 'lines:0': 'edit', 'lines:1': 'edit' },
        { 'lines:0': '  color: purple;' },
      ),
    ).toEqual({
      'title||': 'theirs',
      'lines:0': { text: '  color: purple;' },
      'lines:1': { text: 'a' },
    })
    expect(itemQuery({ page: 'aaaa' })).toBe('page=aaaa')
    expect(itemQuery({ path: 'stylesheets/site.css' })).toBe('path=stylesheets%2Fsite.css')
  })
})

describe('the marks beside a tree’s items', () => {
  const marks = {
    items: {
      'aaaaaaaa-0000-4000-8000-000000000001': 'changed',
      'aaaaaaaa-0000-4000-8000-000000000002': 'new',
      '/site.css': 'changed',
      '/parts/heading.tsx': 'deleted',
    },
    below: ['aaaaaaaa-0000-4000-8000-000000000009'],
  }

  test('an item is found by its key, a file by its path as a tree names it, and one above a change is below', () => {
    expect(markOf(marks, 'AAAAAAAA-0000-4000-8000-000000000001')).toBe('changed')
    expect(markOf(marks, 'aaaaaaaa-0000-4000-8000-000000000002')).toBe('new')
    expect(markOf(marks, '%2Fsite%dot%css')).toBe('changed')
    expect(markOf(marks, '%2Fparts%2Fheading%dot%tsx')).toBe('deleted')
    expect(markOf(marks, 'aaaaaaaa-0000-4000-8000-000000000009')).toBe('below')
  })

  test('one that is as Main has it carries none, and nothing does with no marks', () => {
    expect(markOf(marks, 'aaaaaaaa-0000-4000-8000-000000000003')).toBeUndefined()
    expect(markOf(marks, undefined)).toBeUndefined()
    expect(markOf(undefined, '/site.css')).toBeUndefined()
    expect(markOf({ items: {}, below: [] }, '%E0%A4%A')).toBeUndefined()
  })
})

describe('the Workspaces page', () => {
  const view = {
    createdAt: '2026-11-25T03:00:00.000Z',
    updatedAt: '2026-11-25T04:00:00.000Z',
    conflicts: 0,
    staged: false,
  }
  type Fact = { label: string; value: string; note: string }
  const facts = (...args: unknown[]) =>
    (workspaceFacts as (...a: unknown[]) => Fact[])(...args).map((f) => [f.label, f.value, f.note])

  test('lists Main, then each open workspace, marking where the tab is and what stands out', () => {
    const workspaces = [
      { key: 'a', name: 'Sale', state: 'open', member: true, conflicts: 2 },
      { key: 'b', name: 'Footer', state: 'open', member: true, conflicts: 0 },
      { key: 'c', name: 'Theirs', state: 'open', member: false, conflicts: 0 },
      { key: 'd', name: 'Autumn', state: 'published', member: true, conflicts: 0 },
    ]
    expect(workspaceRows({ current: { key: 'b' }, workspaces } as never)).toEqual([
      { key: 'main', name: 'Main', here: false, note: '' },
      { key: 'a', name: 'Sale', here: false, note: '2 conflicts' },
      { key: 'b', name: 'Footer', here: true, note: '' },
      { key: 'c', name: 'Theirs', here: false, note: 'to look at' },
    ])
    const inShared = workspaceRows({ current: null, workspaces } as never) as Array<{
      here: boolean
    }>
    expect(inShared.map((r) => r.here)).toEqual([true, false, false, false])
  })

  test('says who made a workspace and when, when it last changed, and who it is shared with', () => {
    const members = [
      { name: 'Ada', owner: true },
      { name: 'Grace', owner: false },
      { name: 'Linus', owner: false },
    ]
    expect(facts({ ...view, conflicts: 2 }, members, 3)).toEqual([
      ['Created by', 'Ada', '2026-11-25T03:00:00.000Z'],
      ['Last changed', '2026-11-25T04:00:00.000Z', '3 changes, 2 conflicts with Main'],
      ['Shared with', 'Grace, Linus', ''],
    ])
    expect(facts(view, [{ name: 'Ada', owner: true }], 0)).toEqual([
      ['Created by', 'Ada', '2026-11-25T03:00:00.000Z'],
      ['Last changed', '2026-11-25T04:00:00.000Z', 'No changes yet'],
      ['Shared with', 'Nobody else', ''],
    ])
    expect(facts({ ...view, staged: true })[2]?.[2]).toContain('another site')
  })

  test('says what it is linked to, and what each side has that the other lacks (story 730)', () => {
    const linked = (toSend: number, toBring: number) =>
      facts(view, [], 0, undefined, [], {
        name: 'Spring',
        site: { name: 'staging.example' },
        toSend,
        toBring,
      })[3]
    expect(linked(2, 1)).toEqual([
      'Linked to',
      'Spring on staging.example',
      '2 to send, 1 to bring in',
    ])
    expect(linked(0, 1)?.[2]).toBe('1 to bring in')
    expect(linked(0, 0)?.[2]).toBe('Up to date')
    expect(facts(view)).toHaveLength(3)
    expect(linkedValue({ field: '@deleted' }, true)).toBe('Deleted')
    expect(linkedValue({ field: '@published' }, false)).toBe('Not published')
    expect(linkedValue({ field: 'title||' }, 'Sale')).toBe('Sale')
  })
})

describe(`workspaces in the back office, on the server (${dialectUnderTest})`, () => {
  test('the switch is told whether its person works in them; whether its person may merge is each workspace’s (story 650)', async () => {
    const { h } = await site()
    const mine = await h.json<Record<string, unknown>>(`${WORKSPACES}/mine`)
    expect(mine).toMatchObject({ enabled: true })
    expect('mayPublish' in mine).toBe(false)
  })

  test('its owner chooses who sees it: shown to every editor, it is read by them and changed by its members', async () => {
    const { h, send, opened, page, save } = await site()
    const home = await page('Home', 'Welcome')
    const sale = await opened(h, 'Spring sale')
    expect((await save(h, home, 'Sale on', sale.key)).status).toBe(200)
    const writer = await signInAsGroup(h, 'writer')
    expect((await writer.call(`${WORKSPACES}/${sale.key}`)).status).toBe(404)
    const shown = await send(h, 'PATCH', `${WORKSPACES}/${sale.key}`, { visibility: 'editors' })
    expect(await shown.json()).toMatchObject({ visibility: 'editors' })
    const listed = await writer.json<{ items: Array<{ key: string; member: boolean }> }>(WORKSPACES)
    expect(listed.items).toEqual([
      expect.objectContaining({ key: 'main', main: true }),
      expect.objectContaining({ key: sale.key, member: false }),
    ])
    expect((await writer.call(`${WORKSPACES}/${sale.key}/changes`)).status).toBe(200)
    expect((await save(writer, home, 'Mine', sale.key)).status).toBe(404)
    expect(
      (await send(writer, 'PATCH', `${WORKSPACES}/${sale.key}`, { visibility: 'members' })).status,
    ).toBe(404)
  })

  test('opening a page another workspace changed in the last week says whose, never what', async () => {
    const { h, opened, page, save } = await site()
    const home = await page('Home', 'Welcome')
    const writer = await signInAsGroup(h, 'writer')
    const theirs = await opened(writer, 'Their sale')
    expect((await save(writer, home, 'Theirs', theirs.key)).status).toBe(200)
    const told = await h.json<{ items: Array<{ owner: string; workspace?: unknown }> }>(
      `${WORKSPACES}/touched/${home}`,
    )
    expect(told.items).toHaveLength(1)
    // An administrator sees every workspace, so is told which.
    expect(told.items[0]?.workspace).toEqual({ key: theirs.key, name: 'Their sale' })
    expect(JSON.stringify(told)).not.toContain('Theirs')
    // An editor not in it is told whose, never which.
    const editor = await signInAsGroup(h, 'editor')
    const toldEditor = await editor.json<{ items: Array<{ workspace?: unknown }> }>(
      `${WORKSPACES}/touched/${home}`,
    )
    expect(toldEditor.items).toHaveLength(1)
    expect(toldEditor.items[0]?.workspace).toBeUndefined()
    // Not of one's own.
    expect(
      (await writer.json<{ items: unknown[] }>(`${WORKSPACES}/touched/${home}`)).items,
    ).toEqual([])
    // A change older than a week is not worth a warning.
    const db = h.server.db
    await db.q
      .updateTable('content_version')
      .set({ version_date: DbDate.toDb(new Date(Date.now() - 8 * 24 * 60 * 60 * 1000)) })
      .where('workspace_id', 'is not', null)
      .execute()
    expect((await h.json<{ items: unknown[] }>(`${WORKSPACES}/touched/${home}`)).items).toEqual([])
  })

  test('a change is dropped, and the page reads as Main’s there again', async () => {
    const { h, send, opened, page, save, titleOf } = await site()
    const home = await page('Home', 'Welcome')
    const sale = await opened(h, 'Spring sale')
    await save(h, home, 'Sale on', sale.key)
    expect(await titleOf(h, home, sale.key)).toBe('Sale on')
    expect((await send(h, 'DELETE', `${WORKSPACES}/${sale.key}/changes/${home}`)).status).toBe(204)
    expect(await titleOf(h, home, sale.key)).toBe('Welcome')
  })

  test('what a workspace holds is answered item by item: changed, new, deleted, and what is above them', async () => {
    const { h, send, opened, page, save, inside, typeKey } = await site()
    const home = await page('Home', 'Welcome')
    const about = await page('About', 'About us')
    const sale = await opened(h, 'Spring sale')
    const marks = async () =>
      (await (await send(h, 'GET', `${WORKSPACES}/${sale.key}/marks`)).json()) as {
        items: Record<string, string>
        below: string[]
        undo: Record<string, unknown>
        main: string[]
        readOnly: boolean
        sent: boolean
        approved: boolean
        scheduled: boolean
        review: unknown
      }
    expect(await marks()).toEqual({
      items: {},
      below: [],
      undo: {},
      main: [],
      readOnly: false,
      sent: false,
      approved: false,
      scheduled: false,
      // Story 667: never sent, so nothing reviewed.
      review: null,
    })

    await save(h, home, 'Sale on', sale.key)
    const made = await h.call(`${V1}/document`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...inside(sale.key) },
      body: JSON.stringify({
        documentType: { id: typeKey },
        parent: { id: about },
        values: [],
        variants: [{ culture: null, segment: null, name: 'Offers' }],
      }),
    })
    expect(made.status, await made.clone().text()).toBe(201)
    const offers = made.headers.get('umb-generated-resource') as string
    const held = await marks()
    expect(held.items[home]).toBe('changed')
    expect(held.items[offers]).toBe('new')
    // About holds a new page below it, and is not changed itself.
    expect(held.below).toEqual([about])

    // Moved to the recycle bin there, it is to be deleted; Main still has it.
    const binned = await h.call(`${V1}/document/${home}/move-to-recycle-bin`, {
      method: 'PUT',
      headers: inside(sale.key),
    })
    expect(binned.status, await binned.clone().text()).toBe(200)
    expect((await marks()).items[home]).toBe('deleted')
  })

  test('the tree marks what the workspace changed, read in it', async () => {
    const { h, opened, page, save, inside } = await site()
    const home = await page('Home', 'Welcome')
    await page('About', 'About us')
    const sale = await opened(h, 'Spring sale')
    await save(h, home, 'Sale on', sale.key)
    const flags = async (workspace?: string) =>
      (
        (await (
          await h.call(`${V1}/tree/document/root?skip=0&take=10`, {
            headers: workspace ? inside(workspace) : {},
          })
        ).json()) as { items: Array<{ id: string; flags: Array<{ alias: string }> }> }
      ).items.map((i) => [i.id, i.flags.map((f) => f.alias)])
    const there = await flags(sale.key)
    expect(there.find(([id]) => id === home)?.[1]).toContain('Crombolo.Workspace.Changed')
    expect(
      there.filter(([, f]) => (f as string[]).includes('Crombolo.Workspace.Changed')),
    ).toHaveLength(1)
    expect(
      (await flags()).some(([, f]) => (f as string[]).includes('Crombolo.Workspace.Changed')),
    ).toBe(false)
  })
})

describe("a workspace's colour and Main's grid", () => {
  test('a name on its colour is always readable', () => {
    for (const colour of [...PALETTE, '#ffffff', '#f5d000', '#000000']) {
      expect(contrast(colour, inkOn(colour))).toBeGreaterThanOrEqual(4.5)
    }
    expect(inkOn('#ffffff')).toBe('#1f1d1a')
    expect(inkOn('#1f6f8b')).toBe('#ffffff')
  })

  test('shows each open workspace with its status, and merges only those without conflicts', () => {
    const at = { state: 'open', member: true, conflicts: 0, staged: false, mayPublish: true }
    type Row = {
      name: string
      colour: string
      status: { icon: string; label: string }
      merge: { enabled: boolean; why: string }
    }
    const rows: Row[] = mergeRows([
      { ...at, key: 'a', name: 'Ready' },
      { ...at, key: 'b', name: 'Clashing', conflicts: 2 },
      { ...at, key: 'c', name: 'Imported', staged: true },
      { ...at, key: 'd', name: 'Theirs', member: false },
      { ...at, key: 'e', name: 'Gone', state: 'published' },
    ])
    expect(rows.map((r: Row) => [r.name, r.status.icon, r.status.label, r.merge.enabled])).toEqual([
      ['Ready', 'icon-check', 'Ready to publish', true],
      ['Clashing', 'icon-alert', '2 conflicts with Main', false],
      ['Imported', 'icon-download-alt', 'Staged from another site', true],
      ['Theirs', 'icon-eye', 'Yours to look at', true],
    ])
    expect(rows[1]?.merge.why).toBe('Settle its conflicts in the workspace first.')
    expect(rows[0]?.colour).toBe(colourOf('a') as string)
    expect(mergeRows([{ ...at, key: 'a', name: 'Ready', mayPublish: false }])[0].merge).toEqual({
      enabled: false,
      why: 'You may not publish this workspace.',
    })
  })
})

describe('who sees a workspace (story 451)', () => {
  test("a merge's summary groups its pages by where they stand now, then its files", () => {
    const change = {
      pageChanges: [
        { key: 'A', action: 'update' },
        { key: 'b', action: 'create' },
        { key: 'c', action: 'update' },
        { key: 'd', action: 'recycle' },
        { key: 'a', action: 'update' },
        { key: 'e', action: 'update', wasLive: true },
        { key: 'f', action: 'create', kind: 'media', name: 'Banner', image: true },
        { key: 'g', action: 'update', kind: 'element', name: 'Hours', live: true },
      ],
      files: [{ path: 'components/content-types/offer.tsx', kind: 'changed' }],
    }
    const items = new Map([
      ['a', { name: 'Home', published: true, trashed: false }],
      ['b', { name: 'Offer', published: false, trashed: false }],
      ['c', { name: 'About', published: true, trashed: false }],
      ['d', { name: 'Old promo', published: false, trashed: true }],
      ['e', { name: 'Contact', published: false, trashed: false }],
    ])
    const sections = mergeSections(change, items, ['C'])
    expect(
      sections.map((x: { kind: string; rows: Array<{ name?: string; path?: string }> }) => [
        x.kind,
        x.rows.map((r) => r.name ?? r.path),
      ]),
    ).toEqual([
      ['published', ['Home', 'Hours']],
      ['down', ['Contact']],
      ['still', ['Offer']],
      ['approval', ['About']],
      ['deleted', ['Old promo']],
      ['files', ['Banner', 'components/content-types/offer.tsx']],
    ])
    expect(sections[2]?.rows[0]?.made).toBe(true)
    expect(mergeSections({}, new Map())).toEqual([])
    // Story 931: how many went with what it deleted for good.
    const gone = { pageChanges: [{ key: 'x', name: 'Offers', action: 'recycle', below: 12 }] }
    expect(mergeSections(gone, new Map())[0]?.rows[0]).toMatchObject({ name: 'Offers', below: 12 })
    // Story 840: undone, a page it made that stayed as a draft, until it is live again.
    const undone = { ...change, undone: { drafts: ['b', 'a'] } }
    expect(
      mergeSections(undone, items)
        .filter((x: { kind: string }) => x.kind === 'draft')
        .map((x: { title: string; rows: Array<{ name?: string }> }) => [
          x.title,
          x.rows.map((r) => r.name),
        ]),
    ).toEqual([['Kept as drafts', ['Offer']]])
  })

  test("a changed file opens where it is edited: a component in Code's editor", () => {
    expect(fileLink('components/content-types/homePage.tsx')).toBe(
      'section/content/code/workspace/partial-view/edit/%2Fcontent-types%2FhomePage%25dot%25tsx',
    )
    expect(fileLink('schema/types/offer.json')).toBe('section/content/structure')
    expect(fileLink('css/site.css')).toBe('section/content/code')
  })

  test('the Merged section shows the merges within the days chosen, newest first', () => {
    const now = Date.parse('2026-11-28T12:00:00Z')
    const ago = (days: number) => new Date(now - days * 24 * 60 * 60 * 1000).toISOString()
    const changes = [
      { id: 'a', kind: 'published-workspace', startedAt: ago(40) },
      { id: 'b', kind: 'published-workspace', startedAt: ago(2) },
      { id: 'c', kind: 'edit', startedAt: ago(1) },
      { id: 'd', kind: 'published-workspace', startedAt: ago(200) },
    ]
    const ids = (days: number) => mergedWithin(changes, days, now).map((c: { id: string }) => c.id)
    expect(ids(30)).toEqual(['b'])
    expect(ids(60)).toEqual(['b', 'a'])
    expect(ids(180)).toEqual(['b', 'a'])
  })

  test('the list finds a workspace by any part of its name, whatever its case', () => {
    const list = [{ name: 'Spring sale' }, { name: 'Winter 2026' }, { name: 'Sale archive' }]
    expect(named(list, 'sale').map((w: { name: string }) => w.name)).toEqual([
      'Spring sale',
      'Sale archive',
    ])
    expect(named(list, '  ')).toHaveLength(3)
    expect(named(list, 'autumn')).toEqual([])
  })

  test('the list is paged ten at a time, the page kept within those there are', () => {
    const items = Array.from({ length: 23 }, (_, i) => i + 1)
    expect(pageOf(items, 1)).toMatchObject({ page: 1, pages: 3, from: 1, to: 10, total: 23 })
    expect(pageOf(items, 3)).toMatchObject({ page: 3, from: 21, to: 23, items: [21, 22, 23] })
    expect(pageOf(items, 9).page).toBe(3)
    expect(pageOf(items, 0).page).toBe(1)
    expect(pageOf([], 1)).toMatchObject({ page: 1, pages: 1, from: 0, to: 0, total: 0 })
  })

  test("the list's filter: Mine is those the person is in, All is every one they can see", () => {
    const list = [
      { key: 'a', member: true },
      { key: 'b', member: false },
    ]
    expect(filtered(list, 'mine').map((w: { key: string }) => w.key)).toEqual(['a'])
    expect(filtered(list, 'all').map((w: { key: string }) => w.key)).toEqual(['a', 'b'])
  })

  describe('where a workspace is in the list', () => {
    const workspaces = Array.from({ length: 34 }, (_, i) => ({
      key: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
      name: `${i % 2 ? 'Sale' : 'Menu'} ${i}`,
      state: 'open',
      member: i % 3 !== 0,
    }))
    const list = { current: null, workspaces, filter: 'all', query: '' }
    const own = workspaces[4] as (typeof workspaces)[number]
    const others = workspaces[3] as (typeof workspaces)[number]

    test('every one is on the page answered for it, in the order drawn, in Mine, All or a search', () => {
      for (const filter of ['mine', 'all'])
        for (const query of ['', 'sale'])
          for (const { key } of workspaces) {
            const place = placeOf(key, { ...list, filter, query }) as {
              filter: string
              query: string
              page: number
            }
            const drawn = pageOf(listedRows({ ...list, ...place }), place.page)
            expect(drawn.items.map((row: { key: string }) => row.key)).toContain(key)
          }
    })

    test("Mine is left for one that is not the person's own, and All is not", () => {
      expect(placeOf(own.key, { ...list, filter: 'mine' })?.filter).toBe('mine')
      expect(placeOf(others.key, { ...list, filter: 'mine' })?.filter).toBe('all')
      expect(placeOf(own.key, list)?.filter).toBe('all')
    })

    test('a search that shows it is kept, and one that hides it cleared', () => {
      expect(placeOf(own.key, { ...list, query: 'menu' })?.query).toBe('menu')
      expect(placeOf(own.key, { ...list, query: 'sale' })?.query).toBe('')
    })

    test('Main, one not in the list and one merged have no place in it', () => {
      expect(placeOf('main', list)).toBeUndefined()
      expect(placeOf(undefined, list)).toBeUndefined()
      expect(placeOf('gone', list)).toBeUndefined()
      const merged = workspaces.map((w) => (w === own ? { ...w, state: 'published' } : w))
      expect(placeOf(own.key, { ...list, workspaces: merged })).toBeUndefined()
    })
  })

  test('who sees it is said in words: its owner and the administrators, then the rest', () => {
    expect(whoSees({ visibility: 'members' })).toBe('Its owner and the administrators')
    expect(whoSees({ visibility: 'editors' })).toBe(
      'Its owner, the administrators and every editor',
    )
    expect(
      whoSees(
        { visibility: 'members' },
        [{ name: 'Writers' }],
        [
          { name: 'Ann', owner: true },
          { name: 'Bo', owner: false },
        ],
      ),
    ).toBe('Its owner, the administrators, Writers and Bo')
  })

  test('the Shared with card names its groups, then its people', () => {
    const view = { createdAt: '', updatedAt: '', conflicts: 0 }
    const facts = workspaceFacts(
      view,
      [
        { name: 'Ann', owner: true },
        { name: 'Bo', owner: false },
      ],
      0,
      (iso: string) => iso,
      [{ name: 'Editors' }],
    )
    expect(facts.find((f: { label: string }) => f.label === 'Shared with')?.value).toBe(
      'Editors, Bo',
    )
  })
})

import {
  barLabel,
  besideName,
  coversWords,
  notApprovedRows,
  partRow,
  READ_ONLY_LINE,
  reasonTyped,
  refusalOf,
  requestModel,
  requestState,
  SEND_LABEL,
  SKIP_LABEL,
  SKIPPED_LABEL,
  sendBody,
  shownRequest,
  WITHOUT_APPROVAL_WORDS,
  whenWords,
  whoIsAsked,
} from '../packages/backoffice-host/plugin/workspace-request-model.js'

describe('story 668: sending a workspace from its bar', () => {
  const now = new Date('2026-12-19T12:00:00Z')
  const sentBy = { key: 'p', name: 'Priya Nair' }
  const part = (state: string, more: Record<string, unknown> = {}) => ({
    key: state,
    workflow: { alias: state, name: `${state} review` },
    state,
    stages: [],
    waitingOn: [],
    history: [],
    can: { approve: [], sendBack: [] },
    ...more,
  })
  const request = (state: string, workflows: unknown[], more: Record<string, unknown> = {}) => ({
    key: 'r',
    workspace: { key: 'w', name: 'Spring campaign' },
    state,
    sentBy,
    sentAt: '2026-12-19T09:42:00Z',
    note: 'Ready',
    publishAt: null,
    outcome: null,
    changeKey: null,
    finishedAt: null,
    workflows,
    can: { withdraw: true, decide: false },
    ...more,
  })

  test('where it stands: waiting while sent, sent back once its last request came back', () => {
    expect(requestState({ sent: true }, undefined)).toBe('waiting')
    expect(requestState({ sent: false }, { request: null, past: [] })).toBe('open')
    expect(requestState({}, { request: null, past: [{ state: 'sent-back' }] })).toBe('sent-back')
    expect(
      requestState({}, { request: null, past: [{ state: 'withdrawn' }, { state: 'sent-back' }] }),
    ).toBe('open')
    const back = { state: 'sent-back' }
    expect(shownRequest({ request: null, past: [back] })).toBe(back)
    expect(shownRequest({ request: null, past: [{ state: 'published' }] })).toBeUndefined()
    expect(barLabel('Spring campaign', 'waiting')).toBe('Spring campaign · Waiting for approval')
    expect(barLabel('Spring campaign', 'sent-back')).toBe('Spring campaign · Sent back')
    expect(barLabel('Spring campaign', 'open')).toBe('Spring campaign')
  })

  test('story 1115: beside the name, how many changes, and Publish with a time beneath it', () => {
    const view = { key: 'w', mayPublish: true }
    const menu = [{ label: 'Publish…' }, { label: 'Schedule…', when: 'time' }]
    const publish = { action: 'publish', label: 'Publish', enabled: true, menu }
    expect(besideName({ view, changes: 13, state: 'open' })).toEqual({
      count: '13 changes',
      main: publish,
      others: [],
    })
    expect(besideName({ view, changes: 1, state: 'sent-back' })).toMatchObject({
      count: '1 change',
      main: publish,
    })
    // An empty one, and Main, have neither.
    for (const at of [{ view, changes: 0, state: 'open' }, { view: undefined }])
      expect(besideName(at)).toEqual({ count: '', main: undefined, others: [] })
    // Someone who may not sees it off, and why; so does one in a release.
    const off = { enabled: false, why: 'You may not publish this workspace.' }
    expect(besideName({ view, changes: 2, state: 'open', publish: off }).main).toEqual({
      ...publish,
      ...off,
    })
  })

  test('where a workflow covers it, Send for approval; while it waits, only Withdraw', () => {
    const covered = { key: 'w', covered: true, member: true }
    const send = { action: 'send', label: SEND_LABEL, enabled: true, menu: [] }
    expect(besideName({ view: covered, changes: 3, state: 'open' }).main).toEqual(send)
    expect(besideName({ view: covered, changes: 3, state: 'sent-back' }).main).toEqual(send)
    expect(
      besideName({ view: { ...covered, member: false }, changes: 3, state: 'open' }).main,
    ).toEqual({ ...send, enabled: false })
    const waiting = (withdraw: boolean) =>
      besideName({
        view: { ...covered, sent: true },
        changes: 3,
        state: 'waiting',
        request: { can: { withdraw } },
      })
    const button = { action: 'withdraw', label: 'Withdraw', icon: 'icon-undo' }
    expect(waiting(true)).toEqual({
      count: '3 changes',
      main: undefined,
      others: [{ ...button, enabled: true }],
    })
    expect(waiting(false).others).toEqual([
      { ...button, enabled: false, why: 'Only the person who sent it can withdraw it.' },
    ])
  })

  test('scheduled, no Publish and no icons of its time; once that went by, Publish again', () => {
    const at = (state: string, more = {}) =>
      besideName({
        view: { key: 'w', mayPublish: true, goLive: { state, mayUnschedule: true, ...more } },
        changes: 2,
        state,
      })
    for (const state of ['scheduled', 'cannot-publish'])
      expect(at(state, { settle: true })).toEqual({
        count: '2 changes',
        main: undefined,
        others: [],
      })
    expect(at('not-published').main?.label).toBe('Publish')
  })

  test('approved and held, Publish for who may, and Change it', () => {
    const at = (can: object) =>
      besideName({
        view: { key: 'w', covered: true, approvedAt: 'x' },
        changes: 2,
        state: 'approved',
        request: { can },
      })
    expect(at({ publish: true, reopen: true })).toMatchObject({
      main: { action: 'publish', enabled: true },
      others: [{ action: 'change', label: 'Change it' }],
    })
    expect(at({})).toEqual({ count: '2 changes', main: undefined, others: [] })
  })

  test('the switch offers Send for approval in Merge’s place, and the request once sent', () => {
    const workspaces = [
      { key: 'a', name: 'Sale', state: 'open', member: true, covered: true, mayPublish: false },
    ]
    const actions = (state: string, changes = 2) =>
      (
        menuFor({
          current: { key: 'a', name: 'Sale' },
          workspaces,
          changes,
          state,
        } as never) as Array<{ action: string; label: string }>
      ).map((i) => i.action)
    expect(actions('open')).toEqual(['main', 'enter', 'changes', 'send', 'address'])
    expect(actions('waiting')).toEqual(['main', 'enter', 'changes', 'request', 'address'])
    expect(actions('sent-back')).toEqual(['main', 'enter', 'changes', 'request', 'send', 'address'])
    expect(actions('open', 0)).toEqual(['main', 'enter', 'changes', 'address'])
  })

  test('who is asked, each workflow with what it covers here', () => {
    const items = (kind: string, n: number) =>
      Array.from({ length: n }, (_, i) => ({
        kind,
        key: `${kind}${i}.type.ts`,
        name: '',
        does: i === 0 ? ['change', 'publish'] : i === 1 ? ['make'] : ['delete'],
      }))
    expect(coversWords(items('page', 5))).toBe('5 pages, 1 new, 1 edited, 3 deleted')
    expect(coversWords(items('page', 1))).toBe('1 page, 1 edited')
    expect(coversWords([...items('media', 2), ...items('page', 1)])).toBe(
      '1 page, 1 edited · 2 files, 1 new, 1 edited',
    )
    expect(coversWords(items('types', 3))).toBe('3 types, 1 new, 1 edited, 1 deleted')
    expect(coversWords([{ kind: 'types', key: 'css/site.css', does: ['change'] }])).toBe(
      '1 change to types and code, 1 edited',
    )
    expect(
      whoIsAsked([
        { alias: 'ed', name: 'Editorial review', items: items('page', 4) },
        { alias: 'legal', name: 'Legal review', items: items('page', 1) },
      ]),
    ).toEqual([
      {
        alias: 'ed',
        name: 'Editorial review',
        covers: '4 pages, 1 new, 1 edited, 2 deleted',
        maySkip: false,
        skipped: false,
      },
      {
        alias: 'legal',
        name: 'Legal review',
        covers: '1 page, 1 edited',
        maySkip: false,
        skipped: false,
      },
    ])
  })

  test('a refusal from the check names each thing to settle', () => {
    const error = Object.assign(new Error('You may not make every change it holds.'), {
      body: { blockers: ['You may not make these changes to the page "Memo".'] },
    })
    expect(refusalOf(error)).toEqual({
      says: 'You may not make every change it holds.',
      items: ['You may not make these changes to the page "Memo".'],
    })
    expect(refusalOf(new Error('Pick a time in the future.')).items).toEqual([])
  })

  test('Send posts the note and, at a time, that time; when approved, none', () => {
    expect(sendBody({ note: '  Ready  ', when: 'approved', at: '2026-12-21T08:00' })).toEqual({
      note: 'Ready',
      at: null,
      skip: [],
      accept: [],
    })
    expect(sendBody({ accept: new Set(['a']) }).accept).toEqual(['a'])
    const timed = sendBody({ note: '', when: 'time', at: '2026-12-21T08:00' })
    expect(timed.at).toBe(new Date('2026-12-21T08:00').toISOString())
    expect(sendBody({ when: 'time', at: 'soon' }).at).toBeNull()
  })

  test('times are said as the board says them', () => {
    expect(whenWords('2026-12-19T09:42:00Z', now, 'UTC')).toBe('today 09:42')
    expect(whenWords('2026-12-21T08:00:00Z', now, 'UTC')).toBe('Monday 21 December, 08:00')
    expect(whenWords('not a time', now, 'UTC')).toBe('')
  })

  test('while it waits: who sent it and when, when it publishes, and each workflow’s state', () => {
    const shown = requestModel(
      request(
        'waiting',
        [
          part('waiting', {
            workflow: { alias: 'legal', name: 'Legal review' },
            stages: [
              { alias: 'legal', name: 'Legal', state: 'waiting' },
              { alias: 'brand', name: 'Brand', state: 'pending' },
            ],
          }),
          part('approved', {
            workflow: { alias: 'media', name: 'Media review' },
            history: [
              { kind: 'sent', stage: null, by: sentBy, comment: null, at: '2026-12-19T09:42:00Z' },
              {
                kind: 'approved',
                stage: 'media',
                by: { key: 't', name: 'Tom Reyes' },
                comment: null,
                at: '2026-12-19T10:05:00Z',
              },
            ],
          }),
        ],
        { publishAt: '2026-12-21T08:00:00Z' },
      ),
      now,
      'UTC',
    )
    expect(shown).toEqual({
      heading: 'Waiting for approval',
      sent: { ...sentBy, when: 'today 09:42' },
      publishes: 'Publishes Monday 21 December, 08:00',
      rows: [
        {
          name: 'Legal review',
          state: 'Waiting',
          color: 'warning',
          detail: 'At Legal',
          by: undefined,
        },
        {
          name: 'Media review',
          state: 'Approved',
          color: 'positive',
          detail: '',
          by: { key: 't', name: 'Tom Reyes', when: 'today 10:05' },
        },
      ],
      sentBack: undefined,
      marked: [],
      mayWithdraw: true,
      mayPublishWithoutApproval: false,
    })
    // Story 1117: both times, or the one alone.
    const times = (more: Record<string, unknown>) =>
      requestModel(request('waiting', [], more), now, 'UTC').publishes
    const until = '2026-12-28T18:00:00Z'
    expect(times({ publishAt: '2026-12-21T08:00:00Z', until })).toBe(
      'Publishes Monday 21 December, 08:00 · Unpublishes Monday 28 December, 18:00',
    )
    expect(times({ until })).toBe('Unpublishes Monday 28 December, 18:00')
    // Skipped (story 671) is said with who skipped it.
    expect(
      partRow(
        part('skipped', {
          history: [{ kind: 'skipped', by: sentBy, at: '2026-12-19T09:42:00Z' }],
        }),
        now,
        'UTC',
      ),
    ).toMatchObject({ state: 'Skipped', by: { ...sentBy, when: 'today 09:42' } })
  })

  test('sent back: who sent it back, through which workflow, when, and their note', () => {
    const shown = requestModel(
      request('sent-back', [
        part('sent-back', {
          workflow: { alias: 'ed', name: 'Editorial review' },
          history: [
            {
              kind: 'sent-back',
              stage: 'ed',
              by: { key: 'j', name: 'Jonas Berg' },
              comment: 'Two things before Monday.',
              at: '2026-12-19T11:20:00Z',
            },
          ],
        }),
        // Ended by the other's sending back, undecided: no state is claimed for it.
        part('withdrawn', { workflow: { alias: 'legal', name: 'Legal review' } }),
      ]),
      now,
      'UTC',
    )
    expect(shown.heading).toBe('Sent back')
    expect(shown.sentBack).toEqual({
      by: { key: 'j', name: 'Jonas Berg', when: 'Editorial review, today 11:20' },
      note: 'Two things before Monday.',
    })
    expect(shown.rows.map((r) => [r.name, r.state])).toEqual([
      ['Editorial review', 'Sent back'],
      ['Legal review', ''],
    ])
    expect(shown.mayWithdraw).toBe(false)
    expect(READ_ONLY_LINE).toBe("Waiting for approval, so it can't be changed.")
  })

  test('story 672: an administrator’s Publish without approval lists what is not yet approved', () => {
    const waiting = request(
      'waiting',
      [
        part('skipped', { history: [{ kind: 'skipped', by: sentBy, at: '2026-12-19T09:42:00Z' }] }),
        part('waiting', {
          workflow: { alias: 'legal', name: 'Legal review' },
          stages: [{ alias: 'legal', name: 'Legal', state: 'waiting' }],
        }),
        part('approved', { workflow: { alias: 'media', name: 'Media review' } }),
      ],
      { can: { withdraw: false, decide: false, publishWithoutApproval: true } },
    )
    expect(requestModel(waiting, now, 'UTC').mayPublishWithoutApproval).toBe(true)
    expect(
      requestModel({ ...waiting, can: { withdraw: false, decide: false } }, now, 'UTC')
        .mayPublishWithoutApproval,
    ).toBe(false)
    expect(notApprovedRows(waiting, now, 'UTC')).toEqual([
      {
        name: 'Legal review',
        state: 'Waiting',
        color: 'warning',
        detail: 'At Legal',
        by: undefined,
      },
    ])
    expect(WITHOUT_APPROVAL_WORDS).toEqual({
      action: 'Publish without approval',
      notApproved: 'Not approved',
      reason: 'Reason',
      cancel: 'Cancel',
    })
    expect(reasonTyped('  Recall ')).toBe('Recall')
    expect(reasonTyped(' ')).toBeUndefined()
    // Once merged so, each workflow passed over says Not approved.
    expect(
      partRow(
        part('not-approved', {
          history: [
            { kind: 'not-approved', by: { key: 'a', name: 'Ada' }, at: '2026-12-19T10:00:00Z' },
          ],
        }),
        now,
        'UTC',
      ),
    ).toMatchObject({
      state: 'Not approved',
      color: 'danger',
      by: { name: 'Ada', when: 'today 10:00' },
    })
  })
})

describe('story 671: skipping a workflow on the send view', () => {
  const items = (n: number) =>
    Array.from({ length: n }, (_, i) => ({ kind: 'page', key: `${i}`, name: `${i}`, does: [] }))
  const workflows = [
    { alias: 'ed', name: 'Editorial review', items: items(4), maySkip: true },
    { alias: 'legal', name: 'Legal review', items: items(1), maySkip: false },
  ]

  test('the skip is offered only where it may be, and is unticked until chosen', () => {
    expect(SKIP_LABEL).toBe('Skip this approval')
    expect(SKIPPED_LABEL).toBe('Skipped')
    const rows = whoIsAsked(workflows)
    expect(rows.map((r) => [r.alias, r.maySkip, r.skipped])).toEqual([
      ['ed', true, false],
      ['legal', false, false],
    ])
    // Asking to skip one that may not be skipped is not shown as skipped.
    const ticked = whoIsAsked(workflows, ['ed', 'legal'])
    expect(ticked.map((r) => r.skipped)).toEqual([true, false])
  })

  test('the workflows skipped are sent', () => {
    expect(sendBody({ note: '', skip: ['ed'] }).skip).toEqual(['ed'])
  })

  test('a skipped workflow is shown as Skipped, with who chose it and when', () => {
    const row = partRow(
      {
        workflow: { alias: 'ed', name: 'Editorial review' },
        state: 'skipped',
        stages: [],
        history: [{ kind: 'skipped', by: { name: 'Priya Nair' }, at: '2026-12-19T09:42:00Z' }],
      },
      new Date('2026-12-19T12:00:00Z'),
      'UTC',
    )
    expect(row).toEqual({
      name: 'Editorial review',
      state: 'Skipped',
      color: 'default',
      detail: '',
      by: { name: 'Priya Nair', when: 'today 09:42' },
    })
  })
})

test('a publish asks for each page’s and each definition’s change to be accepted (story 832)', () => {
  const retired = { id: 'property-retired:page.summary', accept: true, says: 'Gone. 1 page, live.' }
  expect(
    toAccept({
      findings: [{ id: 'page-gone:1' }],
      files: { items: [retired, { id: 'property-added:page.x', accept: false }] },
    }),
  ).toEqual([{ id: 'page-gone:1' }, retired])
  expect(toAccept({ findings: [] })).toEqual([])
})

describe('the workspace controls read what the workspace holds again', () => {
  test('asked while a read runs, it reads once more after it, and never two at once', async () => {
    let reads = 0
    let running = 0
    let most = 0
    const gates: Array<() => void> = []
    const read = rereading(async () => {
      reads++
      running++
      most = Math.max(most, running)
      await new Promise<void>((resolve) => gates.push(resolve))
      running--
    })
    const first = read()
    const second = read()
    const third = read()
    gates.shift()?.()
    await Bun.sleep(0)
    expect(reads).toBe(2)
    gates.shift()?.()
    await Promise.all([first, second, third])
    expect(reads).toBe(2)
    expect(most).toBe(1)
    // Once it is done, the next ask reads afresh.
    const fourth = read()
    expect(reads).toBe(3)
    gates.shift()?.()
    await fourth
  })
})
