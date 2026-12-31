/**
 * Story 645: server actions in the back office. Listed in Components with where each is
 * used, opened and saved with Code, never while code is locked; and shown apart from the
 * rest in a change. Story 722: a workspace holds its own copy, following Main's while it has
 * not changed one, made, saved, renamed and deleted there under a template's rules. Story 723:
 * merged, diffed and exported with the rest of its changes, and refused where Main's actions
 * would not load after.
 */

import { afterEach, describe, expect, test } from 'bun:test'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { typeTemplateKey } from '@crombolo/core'
import {
  ContentTypeRepository,
  connect,
  fileHash,
  WorkspaceFileRepository,
  WorkspaceRepository,
} from '@crombolo/data'
import { loadActions } from '@crombolo/render'
import { actionModules, actionScaffold } from '@crombolo/server'
import {
  actionChoices,
  actionModuleHref,
  actionsAsEdited,
  actionsCount,
  actionsReadOnlyWords,
  actionsUnder,
  actionsUsedIn,
  actionUsesIn,
  addressAfter,
  changedActionRows,
  moduleFileName,
  moduleOfAction,
  movedPath,
  newActionHref,
  openedAt,
  openedFor,
  usedByHref,
  usedByWords,
} from '../packages/backoffice-host/plugin/actions-model.js'
import {
  ACTION_NAME_SAID,
  actionNames,
  actionUses,
  changedActions,
  isActionPath,
} from '../packages/server/src/action-modules.ts'
import { FOLDERS_IN_MAIN } from '../packages/server/src/actions-api.ts'
import { areaOfFile } from '../packages/server/src/change-areas.ts'
import { BACKOFFICE, type Harness, signedInServer, signInAsGroup, V1 } from './support/harness.ts'
import { localSite } from './support/local-site.ts'
import { cliLive } from './support/published.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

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

const PAGE_TYPE = `import { pageType } from '@crombolo/crombolo/schema'

export const contentPage = pageType({ name: 'Cart page', allowAtRoot: true })
`

const CART = `import { ok } from '@crombolo/common'

export async function add() {
  return ok('added')
}

export function remove() {
  return ok('removed')
}

export function dispose() {}
`

const VIEW = `import * as cart from '../actions/cart.ts'

export default function Page() {
  return (
    <main>
      <form action={cart.remove}><button>Remove</button></form>
    </main>
  )
}
`

const PLAIN = 'export default () => <main />\n'

const BUTTON = `import { add as addOne } from '../actions/cart.ts'

export default function AddButton() {
  return <form action={addOne}><button>Add</button></form>
}
`

const JOIN = `import { ok } from '@crombolo/common'

export function join() {
  return ok('joined')
}
`

const ACTIONS = `${BACKOFFICE}/crombolo/api/actions`
const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`
const enc = encodeURIComponent

interface Listed {
  modules: Array<{
    path: string
    folder: string
    name: string
    actions: Array<{
      id: string
      name: string
      usedBy: Array<{ path: string; name: string; kind: string; typeKey?: string; shown: string }>
      intercepted?: { whole: boolean; operations: unknown[]; rule: string | null }
    }>
  }>
  folders: string[]
  editable: boolean
  readOnlyBecause: string | null
  foldersEditable: boolean
}

async function site(config: Record<string, unknown> = {}, { used = true } = {}) {
  const root = mkdtempSync(join(process.cwd(), 'output', 'actions-backoffice-'))
  dirs.push(root)
  writeFileSync(join(root, 'package.json'), '{ "name": "site", "type": "module" }\n')
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts': PAGE_TYPE,
    'components/content-types/contentPage.tsx': used ? VIEW : PLAIN,
    ...(used ? { 'components/parts/add-button.tsx': BUTTON } : {}),
    'components/actions/cart.ts': CART,
    'components/actions/shop/newsletter.ts': JOIN,
  })
  const h = await signedInServer({
    eachPublished: true,
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      componentsCacheDir: join(root, '.cache', 'components'),
      schemaWritable: true,
      workspaces: true,
      ...config,
    },
  })
  open.push(h)
  const send = (method: string, path: string, body?: unknown, workspace?: string) =>
    h.call(path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(workspace ? { 'crombolo-workspace': workspace } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const list = async (workspace?: string) =>
    (await (await send('GET', ACTIONS, undefined, workspace)).json()) as Listed
  const save = (path: string, content: string, workspace?: string) =>
    send('PUT', `${V1}/partial-view/${enc(path)}`, { content }, workspace)
  const opened = async (name: string) => {
    const response = await send('POST', WORKSPACES, { name })
    expect(response.status).toBe(201)
    return (await response.json()) as { key: string }
  }
  return { h, root, send, list, save, opened }
}

describe('reading action modules', () => {
  test('each export but dispose is an action, by name', () => {
    expect(actionNames(CART)).toEqual(['add', 'remove'])
    expect(actionNames('export type T = 1\nexport interface I {}\n')).toEqual([])
    expect(actionNames('export function (')).toEqual([])
  })

  test('a component uses what it imports from actions/, by namespace or by name', () => {
    expect(actionUses(VIEW, 'content-types/contentPage.tsx')).toEqual([
      { module: 'cart', name: 'remove', shown: 'cart.remove' },
    ])
    expect(actionUses(BUTTON, 'parts/add-button.tsx')).toEqual([
      { module: 'cart', name: 'add', shown: 'addOne' },
    ])
    // Not an action: elsewhere, a type only, a package, or in a comment.
    expect(
      actionUses(
        `import type { T } from '../actions/cart.ts'
import { x } from '../shared/cart.ts'
import { y } from 'actions/cart'
// import { z } from '../actions/cart.ts'
`,
        'parts/x.tsx',
      ),
    ).toEqual([])
  })

  test('an action path is a module under components/actions/', () => {
    expect(isActionPath('components/actions/cart.ts')).toBe(true)
    expect(isActionPath('components/actions/shop/cart.tsx')).toBe(true)
    expect(isActionPath('components/actions/types.d.ts')).toBe(false)
    expect(isActionPath('components/parts/cart.ts')).toBe(false)
  })

  test('a change lists its action modules apart, new, changed or removed, with their actions', () => {
    expect(
      changedActions([
        { path: 'components/parts/x.tsx', before: null, after: 'x' },
        { path: 'components/actions/cart.ts', before: CART, after: `${CART}\n` },
        { path: 'components/actions/shop/newsletter.ts', before: null, after: JOIN },
        { path: 'components/actions/old.ts', before: JOIN, after: null },
        { path: 'components/actions/same.ts', before: JOIN, after: JOIN },
      ]),
    ).toEqual([
      {
        path: 'components/actions/cart.ts',
        change: 'changed',
        actions: ['cart.add', 'cart.remove'],
      },
      { path: 'components/actions/old.ts', change: 'deleted', actions: ['old.join'] },
      {
        path: 'components/actions/shop/newsletter.ts',
        change: 'new',
        actions: ['shop/newsletter.join'],
      },
    ])
  })
})

describe('the back office’s words for actions', () => {
  const listed = {
    folders: ['shop'],
    modules: [
      { path: 'cart.ts', folder: '', name: 'cart.ts', actions: [{ id: 'cart.add' }] },
      { path: 'shop/newsletter.ts', folder: 'shop', name: 'newsletter.ts', actions: [] },
    ],
  }

  test('the tree: folders first, then modules, one level at a time', () => {
    expect(actionsUnder(listed, '')).toEqual([
      { kind: 'folder', path: 'shop', name: 'shop' },
      { kind: 'module', path: 'cart.ts', name: 'cart.ts', count: 1, intercepts: false },
    ])
    expect(actionsUnder(listed, 'shop')).toEqual([
      {
        kind: 'module',
        path: 'shop/newsletter.ts',
        name: 'newsletter.ts',
        count: 0,
        intercepts: false,
      },
    ])
    expect(openedFor('/crombolo/section/content/structure', '')).toEqual([])
    expect(
      openedFor('/crombolo/section/content/structure/actions', '?module=shop%2Fdeep%2Fx.ts'),
    ).toEqual(['', 'shop', 'shop/deep'])
    expect(actionsCount(1)).toBe('1 action')
    expect(actionsCount(2)).toBe('2 actions')
  })

  test('a module’s panel follows its code before it is saved (story 759)', () => {
    const saved = `${CART}const helper = () => ok('again')
export { helper as again }
`
    const module = {
      path: 'cart.ts',
      actions: ['add', 'again', 'remove'].map((name) => ({
        id: `cart.${name}`,
        name,
        usedBy: name === 'add' ? [{ path: 'parts/add-button.tsx' }] : [],
      })),
    }
    expect(actionsAsEdited(module, saved, undefined)).toEqual(module.actions)
    expect(actionsAsEdited(module, saved, saved)).toEqual(module.actions)

    const edited = `${saved.replace('function remove(', 'function takeOut(')}
export const count = async () => ok(1)
export type Kept = string
// export function commented() {}
`
    const now = actionsAsEdited(module, saved, edited)
    expect(now.map((action: { id: string }) => action.id)).toEqual([
      'cart.add',
      'cart.again',
      'cart.count',
      'cart.takeOut',
    ])
    expect(now.map((action: { name: string }) => action.name)).toEqual(actionNames(edited))
    expect(now[0]).toBe(module.actions[0])
    expect(now[2]).toMatchObject({ usedBy: [], unsaved: true })
    // An action the code names in a way not read here stays until the module is saved.
    const odd = { path: 'x.ts', actions: [{ id: 'x.a', name: 'a', usedBy: [] }] }
    expect(actionsAsEdited(odd, 'export const { a } = all\n', '// changed\n')).toEqual(odd.actions)
    // A new module's code has no panel until it is saved.
    expect(actionsAsEdited(undefined, '', CART)).toEqual([])
  })

  test('a template’s actions, and where each opens', () => {
    expect(actionsUsedIn(VIEW, 'content-types/contentPage.tsx')).toEqual(['cart.remove'])
    expect(actionUsesIn(BUTTON, 'parts/add-button.tsx')).toEqual([
      { id: 'cart.add', shown: 'addOne' },
    ])
    expect(moduleOfAction(listed, 'cart.add')?.path).toBe('cart.ts')
    expect(moduleOfAction(listed, 'shop/newsletter.join')?.path).toBe('shop/newsletter.ts')
    expect(actionModuleHref('shop/newsletter.ts')).toBe(
      'section/content/structure/actions?module=shop%2Fnewsletter.ts',
    )
    expect(usedByHref({ kind: 'template', typeKey: 'k', path: 'x' })).toBe(
      'section/content/structure/workspace/document-type/edit/k/view/template',
    )
    expect(usedByHref({ kind: 'component', path: 'parts/add-button.tsx' })).toBe(
      'section/content/code/workspace/partial-view/edit/%2Fparts%2Fadd-button%25dot%25tsx',
    )
  })

  test('why a module opens read-only, and a change’s rows', () => {
    expect(actionsReadOnlyWords('workspace')).toBeUndefined()
    expect(actionsReadOnlyWords('locked')).toBeDefined()
    expect(actionsReadOnlyWords(null)).toBeUndefined()
    expect(
      changedActionRows([
        { path: 'a', change: 'new', actions: ['newsletter.join'] },
        { path: 'b', change: 'changed', actions: ['cart.add'] },
      ]),
    ).toEqual([
      { id: 'newsletter.join', says: 'New' },
      { id: 'cart.add', says: 'Changed' },
    ])
  })
})

describe('the Actions row (story 713)', () => {
  const AT = '/crombolo/section/content/structure/actions'

  test('what each row offers: nothing where read-only', () => {
    const labels = (kind: string, path: string, editable = true) =>
      actionChoices(kind, path, editable).map((choice) => choice.label)
    expect(labels('folder', '')).toEqual(['New action', 'New folder…'])
    expect(labels('folder', 'shop')).toEqual(['New action', 'New folder…', 'Rename…', 'Delete'])
    expect(labels('module', 'cart.ts')).toEqual(['Rename…', 'Delete'])
    expect(actionChoices('folder', '', true)[0]).toMatchObject({ verb: 'new', quick: true })
    for (const [kind, path] of [
      ['folder', ''],
      ['folder', 'shop'],
      ['module', 'cart.ts'],
    ] as const)
      expect(labels(kind, path, false)).toEqual([])
    // Story 722: in a workspace, its modules are made, renamed and deleted; folders are Main's.
    const inWorkspace = (kind: string, path: string) =>
      actionChoices(kind, path, true, false).map((choice) => choice.label)
    expect(inWorkspace('folder', '')).toEqual(['New action'])
    expect(inWorkspace('folder', 'shop')).toEqual(['New action'])
    expect(inWorkspace('module', 'shop/cart.ts')).toEqual(['Rename…', 'Delete'])
  })

  test('what an address opens', () => {
    expect(openedAt(AT, '')).toEqual({ kind: 'list' })
    expect(openedAt(AT, '?module=shop%2Fcart.ts')).toEqual({ kind: 'module', path: 'shop/cart.ts' })
    expect(openedAt(AT, '?new=')).toEqual({ kind: 'new', folder: '' })
    expect(openedAt('/crombolo/section/content/structure/forms', '?new=')).toBeUndefined()
    expect(newActionHref('shop')).toBe('section/content/structure/actions?new=shop')
  })

  test('the open screen follows a rename or a delete of what it shows', () => {
    const cart = '?module=shop%2Fcart.ts'
    expect(addressAfter(AT, cart, { from: 'shop/cart.ts', to: 'shop/basket.ts' })).toBe(
      actionModuleHref('shop/basket.ts'),
    )
    expect(addressAfter(AT, cart, { from: 'shop', to: 'store' })).toBe(
      actionModuleHref('store/cart.ts'),
    )
    expect(addressAfter(AT, cart, { from: 'shop/cart.ts' })).toBe(
      'section/content/structure/actions',
    )
    expect(addressAfter(AT, cart, { from: 'sho', to: 'x' })).toBeUndefined()
    expect(addressAfter(AT, '?new=shop', { from: 'shop', to: 'store' })).toBe(
      newActionHref('store'),
    )
    expect(addressAfter(AT, '', { from: 'shop', to: 'store' })).toBeUndefined()
    expect(addressAfter('/crombolo/section/media', cart, { from: 'shop' })).toBeUndefined()
    expect(movedPath('shop/deep', 'shop', 'store')).toBe('store/deep')
  })

  test('a file’s name from what was typed, and what uses it', () => {
    expect(moduleFileName(' cart ')).toBe('cart.ts')
    expect(moduleFileName('cart.tsx')).toBe('cart.tsx')
    expect(moduleFileName('basket', 'cart.tsx')).toBe('basket.tsx')
    expect(moduleFileName('cart.v2')).toBe('cart.v2.ts')
    const used = (name: string) => ({ actions: [{ usedBy: [{ name }, { name: 'Cart page' }] }] })
    const list = {
      modules: [
        { path: 'shop/cart.ts', ...used('add-button') },
        { path: 'shop/pay.ts', ...used('Pay page') },
        { path: 'x.ts', actions: [{ usedBy: [] }] },
      ],
    }
    expect(usedByWords(list, 'shop/cart.ts')).toBe('Used by add-button, Cart page.')
    expect(usedByWords(list, 'shop')).toBe('Used by add-button, Cart page, Pay page.')
    expect(usedByWords(list, 'x.ts')).toBe('')
  })

  test('a new action loads as one, reads the form and answers, and starts nothing', async () => {
    const root = mkdtempSync(join(process.cwd(), 'output', 'actions-scaffold-'))
    dirs.push(root)
    writeFiles(root, { 'actions/contact.ts': actionScaffold() })
    const actions = await loadActions(root)
    expect(actions.problems).toEqual([])
    expect(actions.warnings).toEqual([])
    expect(actions.ids).toEqual(['contact.send'])
    const send = async (fields: Record<string, string>) => {
      const form = new FormData()
      for (const [name, value] of Object.entries(fields)) form.append(name, value)
      return JSON.parse(JSON.stringify(await actions.byId('contact.send')?.(form, {} as never)))
    }
    expect(await send({ name: ' Ada ' })).toMatchObject({ value: { name: 'Ada' } })
    expect(await send({})).toMatchObject({ status: 422 })
  })
})

describe('making, renaming and deleting actions (story 713)', () => {
  const FOLDERS = `${ACTIONS}/folders`
  const filesOf = (root: string) =>
    (readdirSync(join(root, 'components', 'actions'), { recursive: true }) as string[]).sort()

  type Site = Awaited<ReturnType<typeof site>>
  const make = (s: Site, name: string, folder = '', content = JOIN, workspace?: string) =>
    s.send(
      'POST',
      `${V1}/partial-view`,
      { name, parent: { path: folder ? `/actions/${folder}` : '/actions' }, content },
      workspace,
    )
  const rename = (s: Site, path: string, name: string, workspace?: string) =>
    s.send('PUT', `${V1}/partial-view/${enc(`/actions/${path}`)}/rename`, { name }, workspace)

  test('the first on a site with none is made with its folder, listed and answered', async () => {
    const s = await site({}, { used: false })
    rmSync(join(s.root, 'components', 'actions'), { recursive: true })
    expect((await s.list()).modules).toEqual([])
    const starter = (await (await s.send('GET', `${ACTIONS}?new`)).json()) as { content: string }
    expect(starter.content).toBe(actionScaffold())

    // Refused, nothing is written: not even the folder.
    expect((await make(s, 'contact.ts', '', 'export function (')).status).toBe(400)
    expect((await make(s, 'con.tact.ts')).status).toBe(400)
    expect(existsSync(join(s.root, 'components', 'actions'))).toBe(false)

    expect((await make(s, 'contact.ts', '', starter.content)).status).toBe(201)
    const listed = await s.list()
    expect(listed.modules.map((m) => m.actions.map((a) => a.id))).toEqual([['contact.send']])
  })

  test('a name no action can have, or one taken, is refused in words, and nothing written', async () => {
    const s = await site()
    const before = filesOf(s.root)
    const said = async (response: Response) => {
      expect(response.status).toBe(400)
      return ((await response.json()) as { detail?: string }).detail
    }
    for (const name of ['cart.v2.ts', 'my cart.ts', 'café.ts', '.ts'])
      expect(await said(await make(s, name)), name).toBe(ACTION_NAME_SAID)
    for (const name of ['cart.ts', 'cart.tsx', 'Cart.ts'])
      expect(await said(await make(s, name)), name).toBe('There is already an action cart.ts.')
    expect(await said(await rename(s, 'cart.ts', 'cart.v2.ts'))).toBe(ACTION_NAME_SAID)
    expect((await make(s, 'pay.ts', 'shop')).status).toBe(201)
    expect(await said(await rename(s, 'shop/pay.ts', 'newsletter.tsx'))).toBe(
      'There is already an action newsletter.ts.',
    )
    expect(filesOf(s.root)).toEqual([...before, 'shop/pay.ts'].sort())
    // Elsewhere under components/ a name keeps the file API's own rules.
    const part = { name: 'a.b.tsx', parent: { path: '/parts' }, content: BUTTON }
    expect((await s.send('POST', `${V1}/partial-view`, part)).status).toBe(201)
  })

  test('a module is renamed, its extension too, and deleted', async () => {
    const s = await site({}, { used: false })
    expect((await rename(s, 'cart.ts', 'cart.tsx')).status).toBe(201)
    expect((await rename(s, 'cart.tsx', 'basket.ts')).status).toBe(201)
    expect((await s.list()).modules.map((m) => m.path)).toEqual(['basket.ts', 'shop/newsletter.ts'])
    const at = `${V1}/partial-view/${enc('/actions/basket.ts')}`
    expect((await s.send('DELETE', at)).status).toBe(200)
    expect((await s.list()).modules.map((m) => m.path)).toEqual(['shop/newsletter.ts'])
  })

  test('a folder is made, shown empty, renamed and deleted while it is empty', async () => {
    const s = await site()
    const answer = async (method: string, body: unknown) => {
      const response = await s.send(method, FOLDERS, body)
      return [response.status, ((await response.json()) as { message?: string }).message]
    }
    expect(await answer('POST', { path: 'shop/pay' })).toEqual([200, undefined])
    expect((await s.list()).folders).toEqual(['shop', 'shop/pay'])
    expect(await answer('POST', { path: 'shop' })).toEqual([409, 'There is already a folder shop.'])
    expect(await answer('POST', { path: 'my shop' })).toEqual([400, ACTION_NAME_SAID])
    expect(await answer('POST', { path: '../parts/x' })).toEqual([400, ACTION_NAME_SAID])
    expect(await answer('PUT', { from: 'shop/pay', to: 'a.b' })).toEqual([400, ACTION_NAME_SAID])
    expect(await answer('DELETE', { path: 'shop' })).toEqual([409, 'shop is not empty.'])

    // One with actions in it changes in a workspace, as they do (story 1119).
    expect(await answer('PUT', { from: 'shop', to: 'store' })).toEqual([
      409,
      'This folder has actions in it. Change them in a workspace.',
    ])
    expect(await answer('PUT', { from: 'shop/pay', to: 'shop/till' })).toEqual([200, undefined])
    const listed = await s.list()
    expect(listed.folders).toEqual(['shop', 'shop/till'])
    expect(listed.modules.map((m) => m.path)).toEqual(['cart.ts', 'shop/newsletter.ts'])

    expect(await answer('DELETE', { path: 'shop/till' })).toEqual([200, undefined])
    expect((await s.list()).folders).toEqual(['shop'])
    const audited = await s.h.server.db.q
      .selectFrom('audit_entry')
      .select(['action'])
      .where('entity_type', '=', 'PartialViewFolder')
      .execute()
    expect(audited.map((a) => a.action).sort()).toEqual(['Create', 'Delete', 'Save'])
  })

  /** Every way of making, renaming and deleting, each to be refused. */
  const everyChange = (send: (method: string, path: string, body?: unknown) => Promise<Response>) =>
    Promise.all([
      send('POST', `${V1}/partial-view`, {
        name: 'more.ts',
        parent: { path: '/actions' },
        content: JOIN,
      }),
      send('PUT', `${V1}/partial-view/${enc('/actions/cart.ts')}/rename`, { name: 'x.ts' }),
      send('DELETE', `${V1}/partial-view/${enc('/actions/cart.ts')}`),
      send('POST', `${V1}/partial-view/folder`, { name: 'more', parent: { path: '/actions' } }),
      send('DELETE', `${V1}/partial-view/folder/${enc('/actions/empty')}`),
      send('POST', FOLDERS, { path: 'more' }),
      send('PUT', FOLDERS, { from: 'shop', to: 'store' }),
      send('DELETE', FOLDERS, { path: 'empty' }),
    ])
  const withEmpty = async (config: Record<string, unknown> = {}) => {
    const s = await site(config)
    mkdirSync(join(s.root, 'components', 'actions', 'empty'))
    return { ...s, before: filesOf(s.root) }
  }

  test('in a workspace, a module is made, renamed and deleted there; a folder is Main’s', async () => {
    const s = await withEmpty()
    const { key } = await s.opened('Spring sale')
    const said = async (response: Response) => {
      const { detail, message } = (await response.json().catch(() => ({}))) as {
        detail?: string
        message?: string
      }
      return [response.status, detail ?? message ?? '']
    }
    const made = { name: 'more.ts', parent: { path: '/actions' }, content: JOIN }
    expect((await s.send('POST', `${V1}/partial-view`, made, key)).status).toBe(201)
    expect(
      await said(await s.send('POST', `${V1}/partial-view`, { ...made, name: 'More.tsx' }, key)),
    ).toEqual([400, 'There is already an action more.ts.'])
    expect(
      await said(await s.send('POST', `${V1}/partial-view`, { ...made, name: 'a.b.ts' }, key)),
    ).toEqual([400, ACTION_NAME_SAID])
    const at = (path: string) => `${V1}/partial-view/${enc(`/actions/${path}`)}`
    expect(
      await said(await s.send('PUT', `${at('cart.ts')}/rename`, { name: 'more.ts' }, key)),
    ).toEqual([400, 'There is already an action more.ts.'])
    expect(
      (await s.send('PUT', `${at('cart.ts')}/rename`, { name: 'basket.ts' }, key)).status,
    ).toBe(201)
    expect((await s.send('DELETE', at('more.ts'), undefined, key)).status).toBe(200)
    expect((await s.list(key)).modules.map((m) => m.path)).toEqual([
      'basket.ts',
      'shop/newsletter.ts',
    ])
    // No folder changes in a workspace, as for a template's.
    for (const [method, path, body] of [
      ['POST', `${V1}/partial-view/folder`, { name: 'more', parent: { path: '/actions' } }],
      ['DELETE', `${V1}/partial-view/folder/${enc('/actions/empty')}`, undefined],
    ] as const)
      expect((await s.send(method, path, body, key)).status).toBe(409)
    for (const [method, body] of [
      ['POST', { path: 'more' }],
      ['PUT', { from: 'shop', to: 'store' }],
      ['DELETE', { path: 'empty' }],
    ] as const)
      expect(await said(await s.send(method, FOLDERS, body, key))).toEqual([409, FOLDERS_IN_MAIN])
    // Main's are as they were.
    expect(filesOf(s.root)).toEqual(s.before)
    expect((await s.list()).modules.map((m) => m.path)).toEqual(['cart.ts', 'shop/newsletter.ts'])
  })

  test('each is refused while code is locked', async () => {
    const s = await withEmpty({ code: 'locked' })
    for (const response of await everyChange((method, path, body) => s.send(method, path, body)))
      expect(response.ok).toBe(false)
    expect(filesOf(s.root)).toEqual(s.before)
  })

  test('each is refused without Code', async () => {
    const s = await withEmpty()
    const writer = await signInAsGroup(s.h, 'writer')
    const answers = await everyChange((method, path, body) =>
      writer.call(path, {
        method,
        headers: { 'content-type': 'application/json' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    )
    expect(answers.map((response) => response.status)).toEqual(answers.map(() => 403))
    expect(filesOf(s.root)).toEqual(s.before)
  })
})

describe('actions in Components (story 645)', () => {
  test('are listed with their folders, and each action with the templates and components using it', async () => {
    const { h, list } = await site()
    const typeKey = (await new ContentTypeRepository(h.server.db).byAlias('contentPage'))?.key
    const listed = await list()
    expect(listed).toMatchObject({ editable: true, readOnlyBecause: null, folders: ['shop'] })
    expect(listed.modules.map((m) => m.path)).toEqual(['cart.ts', 'shop/newsletter.ts'])
    expect(listed.modules[0]?.actions).toEqual([
      {
        id: 'cart.add',
        name: 'add',
        usedBy: [
          { path: 'parts/add-button.tsx', shown: 'addOne', name: 'add-button', kind: 'component' },
        ],
        intercepted: { whole: false, operations: [], rule: null },
      },
      {
        id: 'cart.remove',
        name: 'remove',
        usedBy: [
          {
            path: 'content-types/contentPage.tsx',
            shown: 'cart.remove',
            name: 'Cart page',
            kind: 'template',
            typeKey,
          },
        ],
        intercepted: { whole: false, operations: [], rule: null },
      },
    ])
    expect(listed.modules[1]?.actions.map((a) => a.id)).toEqual(['shop/newsletter.join'])
  })

  test('a module is read from Main, and saved with Code, audited and posted to at once', async () => {
    const { h, root, send, save } = await site()
    const read = await send('GET', `${ACTIONS}?module=${enc('cart.ts')}`)
    expect(await read.json()).toEqual({ path: 'cart.ts', content: CART, readOnlyBecause: null })
    expect((await send('GET', `${ACTIONS}?module=${enc('../parts/add-button.tsx')}`)).status).toBe(
      404,
    )

    const changed = CART.replace("ok('removed')", "ok('gone')")
    expect((await save('/actions/cart.ts', changed)).status).toBe(200)
    expect(readFileSync(join(root, 'components', 'actions', 'cart.ts'), 'utf8')).toBe(changed)
    const audit = await h.server.db.q
      .selectFrom('audit_entry')
      .select(['entity_key', 'entity_name', 'action'])
      .where('entity_type', '=', 'PartialView')
      .execute()
    expect(
      audit.some((a) => `${a.entity_key} ${a.entity_name}`.includes('actions/cart.ts')),
      JSON.stringify(audit),
    ).toBe(true)

    // The views are taken as the folder's watcher takes them after a save.
    await h.server.snapshots.refresh()
    const posted = await h.server.fetch(
      new Request('http://localhost/crombolo/actions/cart.remove', {
        method: 'POST',
        body: new URLSearchParams({}),
        headers: {
          accept: 'application/json',
          'content-type': 'application/x-www-form-urlencoded',
        },
      }),
    )
    expect(await posted.json()).toEqual({ ok: true, value: 'gone' })

    // One that does not compile is refused, as any component is.
    expect((await save('/actions/cart.ts', 'export function (')).status).toBe(400)
  })

  test('someone without Code may neither list nor save them', async () => {
    const { h, root } = await site()
    const writer = await signInAsGroup(h, 'writer')
    expect((await writer.call(ACTIONS)).status).toBe(403)
    const saved = await writer.call(`${V1}/partial-view/${enc('/actions/cart.ts')}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ content: JOIN }),
    })
    expect(saved.status).toBe(403)
    expect(readFileSync(join(root, 'components', 'actions', 'cart.ts'), 'utf8')).toBe(CART)
  })

  test('while code is locked they open read-only, and a save is refused', async () => {
    const { root, list, save } = await site({ code: 'locked' })
    expect(await list()).toMatchObject({ editable: false, readOnlyBecause: 'locked' })
    expect((await save('/actions/cart.ts', JOIN)).status).not.toBe(200)
    expect(readFileSync(join(root, 'components', 'actions', 'cart.ts'), 'utf8')).toBe(CART)
  })
})

describe('actions in a workspace (story 722)', () => {
  const CART_KEY = 'components/actions/cart.ts'
  const idOf = async (h: Harness, key: string) =>
    (await new WorkspaceRepository(h.server.db).byKey(key))?.id as number
  const text = async (
    send: (method: string, path: string, body?: unknown, workspace?: string) => Promise<Response>,
    path: string,
    workspace?: string,
  ) => {
    const response = await send('GET', `${ACTIONS}?module=${enc(path)}`, undefined, workspace)
    return response.status === 200 ? ((await response.json()) as { content: string }).content : null
  }

  test('a workspace takes a copy as it opens, each kept once by hash, and lists its own', async () => {
    const { h, send, list, opened } = await site()
    const sale = await opened('Spring sale')
    const summer = await opened('Summer')
    const store = new WorkspaceFileRepository(h.server.db)
    const hashes = await store.hashes(await idOf(h, sale.key))
    expect(hashes.get(CART_KEY)).toEqual({ base: fileHash(CART), now: fileHash(CART) })
    expect(hashes.get('components/actions/shop/newsletter.ts')).toEqual({
      base: fileHash(JOIN),
      now: fileHash(JOIN),
    })
    expect((await store.hashes(await idOf(h, summer.key))).get(CART_KEY)?.base).toBe(fileHash(CART))
    const blobs = await h.server.db.q
      .selectFrom('file_blob')
      .select('hash')
      .where('hash', '=', fileHash(CART))
      .execute()
    expect(blobs).toHaveLength(1)

    const listed = await list(sale.key)
    expect(listed).toMatchObject({
      editable: true,
      readOnlyBecause: null,
      foldersEditable: false,
      folders: ['shop'],
    })
    expect(listed.modules.map((m) => m.path)).toEqual(['cart.ts', 'shop/newsletter.ts'])
    expect(listed.modules[0]?.actions.map((a) => [a.id, a.usedBy.map((u) => u.name)])).toEqual([
      ['cart.add', ['add-button']],
      ['cart.remove', ['Cart page']],
    ])
    expect(await text(send, 'cart.ts', sale.key)).toBe(CART)
    expect((await list()).foldersEditable).toBe(true)
  })

  test('one is saved there with Code, compiled first and audited; Main keeps its own', async () => {
    const { h, root, send, save, list, opened } = await site()
    const sale = await opened('Spring sale')
    const changed = CART.replace("ok('removed')", "ok('gone')")
    expect((await save('/actions/cart.ts', changed, sale.key)).status).toBe(200)
    expect(await text(send, 'cart.ts', sale.key)).toBe(changed)
    expect(await text(send, 'cart.ts')).toBe(CART)
    expect(readFileSync(join(root, 'components', 'actions', 'cart.ts'), 'utf8')).toBe(CART)
    const audit = await h.server.db.q
      .selectFrom('audit_entry')
      .select(['entity_key', 'entity_name'])
      .where('entity_type', '=', 'PartialView')
      .execute()
    expect(audit.some((a) => `${a.entity_key} ${a.entity_name}`.includes('actions/cart.ts'))).toBe(
      true,
    )
    // One that does not compile is refused, as any component is.
    expect((await save('/actions/cart.ts', 'export function (', sale.key)).status).toBe(400)
    expect(await text(send, 'cart.ts', sale.key)).toBe(changed)
    // Without Code, neither listed nor saved.
    const writer = await signInAsGroup(h, 'writer')
    const headers = { 'content-type': 'application/json', 'crombolo-workspace': sale.key }
    expect((await writer.call(ACTIONS, { headers })).status).toBe(403)
    const refused = await writer.call(`${V1}/partial-view/${enc('/actions/cart.ts')}`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({ content: JOIN }),
    })
    expect(refused.status).toBe(403)
    expect((await list(sale.key)).modules[0]?.actions.map((a) => a.id)).toEqual([
      'cart.add',
      'cart.remove',
    ])
  })

  test('never while code is locked', async () => {
    const { send, save, list, opened } = await site({ code: 'locked' })
    const sale = await opened('Spring sale')
    expect(await list(sale.key)).toMatchObject({ editable: false, readOnlyBecause: 'locked' })
    expect((await save('/actions/cart.ts', JOIN, sale.key)).status).not.toBe(200)
    expect(await text(send, 'cart.ts', sale.key)).toBe(CART)
  })

  test('one it has not changed follows Main’s; one it changed keeps its own, Changed in Main', async () => {
    const { send, save, list, opened } = await site()
    const sale = await opened('Spring sale')
    const mine = JOIN.replace("ok('joined')", "ok('mine')")
    expect((await save('/actions/shop/newsletter.ts', mine, sale.key)).status).toBe(200)

    // Main changes both, makes one and removes none yet.
    const theirs = CART.replace("ok('removed')", "ok('theirs')")
    expect((await save('/actions/cart.ts', theirs)).status).toBe(200)
    expect((await save('/actions/shop/newsletter.ts', JOIN.replace('joined', 'main'))).status).toBe(
      200,
    )
    const made = { name: 'pay.ts', parent: { path: '/actions' }, content: JOIN }
    expect((await send('POST', `${V1}/partial-view`, made)).status).toBe(201)

    expect(await text(send, 'cart.ts', sale.key)).toBe(theirs)
    expect(await text(send, 'pay.ts', sale.key)).toBe(JOIN)
    expect(await text(send, 'shop/newsletter.ts', sale.key)).toBe(mine)
    const files = (await (await send('GET', `${WORKSPACES}/${sale.key}/files`)).json()) as {
      changes: Array<{ path: string; where: string; changedInMain?: boolean }>
    }
    expect(files.changes).toEqual([
      expect.objectContaining({
        path: 'components/actions/shop/newsletter.ts',
        where: 'Actions',
        changedInMain: true,
      }),
    ])
    const marks = (await (await send('GET', `${WORKSPACES}/${sale.key}/marks`)).json()) as {
      main: string[]
    }
    expect(marks.main).toContain('/actions/shop/newsletter.ts')

    // Main removes one it has not changed: gone from the workspace too.
    expect((await send('DELETE', `${V1}/partial-view/${enc('/actions/pay.ts')}`)).status).toBe(200)
    expect((await list(sale.key)).modules.map((m) => m.path)).toEqual([
      'cart.ts',
      'shop/newsletter.ts',
    ])
  })

  test('the trees mark one it changed, and the folders above it, by their paths', async () => {
    const { send, save, opened } = await site()
    const sale = await opened('Spring sale')
    const mine = JOIN.replace("ok('joined')", "ok('mine')")
    expect((await save('/actions/shop/newsletter.ts', mine, sale.key)).status).toBe(200)
    const marks = (await (await send('GET', `${WORKSPACES}/${sale.key}/marks`)).json()) as {
      items: Record<string, string>
      below: string[]
      undo: Record<string, unknown>
    }
    expect(marks.items['/actions/shop/newsletter.ts']).toBe('changed')
    expect(marks.undo['/actions/shop/newsletter.ts']).toEqual({
      path: 'components/actions/shop/newsletter.ts',
      name: 'newsletter.ts',
    })
    expect(marks.below).toEqual(expect.arrayContaining(['/actions', '/actions/shop']))
    expect(marks.items['/actions/cart.ts']).toBeUndefined()
  })

  test('undone, copied and updated from Main as any file of the workspace', async () => {
    const { send, save, opened } = await site()
    const sale = await opened('Spring sale')
    const summer = await opened('Summer')
    const mine = CART.replace("ok('removed')", "ok('mine')")
    expect((await save('/actions/cart.ts', mine, sale.key)).status).toBe(200)

    // Story 678: copied to another workspace.
    const copied = await send('POST', `${WORKSPACES}/${sale.key}/changes/copy`, {
      to: summer.key,
      path: CART_KEY,
    })
    expect(copied.status, await copied.clone().text()).toBe(200)
    expect(await text(send, 'cart.ts', summer.key)).toBe(mine)

    // Story 679: Main changes another line; the update brings it in, keeping mine.
    const theirs = mine.replace("ok('added')", "ok('main')")
    expect(
      (await save('/actions/cart.ts', theirs.replace("ok('mine')", "ok('removed')"))).status,
    ).toBe(200)
    const diff = (await (
      await send('GET', `${WORKSPACES}/${sale.key}/changes/diff?path=${enc(CART_KEY)}`)
    ).json()) as { changedInMain: boolean; clashes: unknown[] }
    expect(diff).toMatchObject({ changedInMain: true, clashes: [] })
    const updated = await send('POST', `${WORKSPACES}/${sale.key}/changes/update`, {
      path: CART_KEY,
    })
    expect(updated.status, await updated.clone().text()).toBe(200)
    expect(await text(send, 'cart.ts', sale.key)).toBe(theirs)

    // Story 677: undone, it is Main's again.
    const undone = await send('DELETE', `${WORKSPACES}/${sale.key}/changes`, { path: CART_KEY })
    expect(undone.status, await undone.clone().text()).toBe(200)
    expect(await text(send, 'cart.ts', sale.key)).toBe(
      theirs.replace("ok('mine')", "ok('removed')"),
    )
    // The one copied to Summer is its own still.
    expect(await text(send, 'cart.ts', summer.key)).toBe(mine)
  })

  test('both changed one line: the update asks, and the answer is kept', async () => {
    const { send, save, opened } = await site()
    const sale = await opened('Spring sale')
    expect((await save('/actions/cart.ts', CART.replace('removed', 'mine'), sale.key)).status).toBe(
      200,
    )
    expect((await save('/actions/cart.ts', CART.replace('removed', 'theirs'))).status).toBe(200)
    const diff = (await (
      await send('GET', `${WORKSPACES}/${sale.key}/changes/diff?path=${enc(CART_KEY)}`)
    ).json()) as { clashes: Array<{ id: string; mine: string; theirs: string }> }
    expect(diff.clashes.map((c) => [c.mine.trim(), c.theirs.trim()])).toEqual([
      ["return ok('mine')", "return ok('theirs')"],
    ])
    const answered = await send('POST', `${WORKSPACES}/${sale.key}/changes/update`, {
      path: CART_KEY,
      answers: { [diff.clashes[0]?.id as string]: 'theirs' },
    })
    expect(answered.status, await answered.clone().text()).toBe(200)
    expect(await text(send, 'cart.ts', sale.key)).toBe(CART.replace('removed', 'theirs'))
  })

  test('its views hold its own: a template importing one it made compiles, and a post runs Main’s', async () => {
    const { h, send, save, opened } = await site()
    const sale = await opened('Spring sale')
    const made = { name: 'gift.ts', parent: { path: '/actions' }, content: JOIN }
    expect((await send('POST', `${V1}/partial-view`, made, sale.key)).status).toBe(201)
    const usingGift = VIEW.replace(
      "import * as cart from '../actions/cart.ts'",
      "import * as cart from '../actions/cart.ts'\nimport { join } from '../actions/gift.ts'",
    ).replace('<main>', '<main>\n      <form action={join}><button>Gift</button></form>')
    expect((await save('/content-types/contentPage.tsx', usingGift, sale.key)).status).toBe(200)
    const typeKey = (await new ContentTypeRepository(h.server.db).byAlias('contentPage'))
      ?.key as string
    const page = await send('POST', `${V1}/document`, {
      documentType: { id: typeKey },
      template: { id: typeTemplateKey(typeKey) },
      parent: null,
      values: [],
      variants: [{ culture: null, segment: null, name: 'Cart' }],
    })
    expect(page.status, await page.clone().text()).toBe(201)
    const id = page.headers.get('umb-generated-resource') as string
    const published = await send('PUT', `${V1}/document/${id}/publish`, {
      publishSchedules: [{ culture: null }],
    })
    expect(published.status).toBe(200)

    const rendered = (await (
      await send('GET', `${WORKSPACES}/${sale.key}/render?path=/`)
    ).json()) as { status: string; html?: string; error?: string }
    expect(rendered.status, JSON.stringify(rendered)).not.toBe('failed')
    expect(rendered.html).toContain('Gift')

    // A post from its site still runs Main's, which has no gift.
    const posted = await h.server.fetch(
      new Request('http://localhost/crombolo/actions/gift.join', {
        method: 'POST',
        body: new URLSearchParams({}),
        headers: {
          accept: 'application/json',
          'content-type': 'application/x-www-form-urlencoded',
        },
      }),
    )
    expect(posted.status).toBe(404)

    // A generation whose actions fail their checks is not taken: the page renders as before.
    expect((await save('/actions/gift.ts', 'export const join = 1\n', sale.key)).status).toBe(200)
    const after = (await (await send('GET', `${WORKSPACES}/${sale.key}/render?path=/`)).json()) as {
      status: string
      html?: string
    }
    expect(after.html).toContain('Gift')
  })

  test('an action file is code, as a template is', () => {
    expect(areaOfFile(CART_KEY)).toBe('code')
    expect(areaOfFile('components/actions/shop/newsletter.ts')).toBe('code')
  })
})

describe('a workspace’s actions merge with it (story 723)', () => {
  const CART_KEY = 'components/actions/cart.ts'
  const MAIN_CART = () => readFileSync(join(siteRoot, 'components', 'actions', 'cart.ts'), 'utf8')
  let siteRoot = ''
  const idOf = async (h: Harness, key: string) =>
    (await new WorkspaceRepository(h.server.db).byKey(key))?.id as number
  type Preview = {
    notes?: Array<{ says: string }>
    files: { writes: string[]; conflicts: Array<{ path: string }>; problems: string[] }
  }
  const merging = async (send: Sent, key: string) => {
    const preview = (await (await send('GET', `${WORKSPACES}/${key}/publish`)).json()) as Preview
    return preview
  }
  type Sent = (
    method: string,
    path: string,
    body?: unknown,
    workspace?: string,
  ) => Promise<Response>
  const refusedWith = async (send: Sent, key: string) => {
    const refused = await send('POST', `${WORKSPACES}/${key}/publish`, {})
    expect(refused.status).toBe(409)
    return ((await refused.json()) as { blockers: string[] }).blockers
  }
  const opening = async () => {
    const made = await site()
    siteRoot = made.root
    return made
  }

  test('merged by line with Main’s, listed apart in its diff, and carried by the change it is exported as', async () => {
    const { h, send, save, opened } = await opening()
    const sale = await opened('Spring sale')
    const drafted = CART.replace("ok('removed')", "ok('drafted')")
    expect((await save('/actions/cart.ts', drafted, sale.key)).status).toBe(200)
    expect(
      (await save('/parts/add-button.tsx', BUTTON.replace('Add<', 'Add one<'), sale.key)).status,
    ).toBe(200)
    // Main changes another line of it.
    expect((await save('/actions/cart.ts', CART.replace("ok('added')", "ok('main')"))).status).toBe(
      200,
    )

    const diff = (await (await send('GET', `${WORKSPACES}/${sale.key}/diff`)).json()) as {
      actions: Array<{ path: string; change: string; actions: string[] }>
      files: Array<{ path: string; mine: string | null; merged?: string | null }>
    }
    expect(diff.files.map((f) => f.path)).toEqual([CART_KEY, 'components/parts/add-button.tsx'])
    expect(diff.actions).toEqual([
      { path: CART_KEY, change: 'changed', actions: ['cart.add', 'cart.remove'] },
    ])
    const merged = CART.replace("ok('added')", "ok('main')").replace(
      "ok('removed')",
      "ok('drafted')",
    )
    expect(diff.files[0]?.merged).toBe(merged)

    // What the bar counts to offer Merge: its files by path, read without a merge plan.
    const listed = (await (
      await send('GET', `${WORKSPACES}/${sale.key}/files?listed=true`)
    ).json()) as { changes: Array<{ path: string }>; conflicts?: unknown }
    expect(listed).toEqual({
      changes: [{ path: CART_KEY }, { path: 'components/parts/add-button.tsx' }],
    })

    const preview = await merging(send, sale.key)
    expect(preview.notes).toBeUndefined()
    expect(preview.files.writes).toEqual([CART_KEY, 'components/parts/add-button.tsx'])
    expect(preview.files.problems).toEqual([])

    const taken = await h.server.fetch(
      new Request(`http://localhost${BACKOFFICE}/crombolo/api/workspaces/${sale.key}/change`, {
        headers: { authorization: `Bearer ${await h.bearer()}` },
      }),
    )
    expect(taken.status).toBe(200)
    const bundle = Buffer.from(Bun.gunzipSync(new Uint8Array(await taken.arrayBuffer())))
    expect(bundle.includes("ok('drafted')")).toBe(true)

    const done = await send('POST', `${WORKSPACES}/${sale.key}/publish`, {})
    expect(done.status, await done.clone().text()).toBe(200)
    expect(MAIN_CART()).toBe(merged)
    // The change the merge is recorded as lists it among its actions.
    const changeId = ((await done.json()) as { changeId: string }).changeId
    const recorded = (await (
      await send('GET', `${BACKOFFICE}/crombolo/api/changes/${changeId}`)
    ).json()) as { actions?: Array<{ path: string; change: string; actions: string[] }> }
    expect(recorded.actions).toEqual([
      { path: CART_KEY, change: 'changed', actions: ['cart.add', 'cart.remove'] },
    ])
  })

  test('changed here and in Main on one line: settled in the conflict view, then merged', async () => {
    const { send, save, opened } = await opening()
    const sale = await opened('Spring sale')
    const mine = CART.replace("ok('removed')", "ok('mine')")
    expect((await save('/actions/cart.ts', mine, sale.key)).status).toBe(200)
    expect(
      (await save('/actions/cart.ts', CART.replace("ok('removed')", "ok('theirs')"))).status,
    ).toBe(200)
    expect((await merging(send, sale.key)).files.conflicts.map((c) => c.path)).toEqual([CART_KEY])
    expect((await send('POST', `${WORKSPACES}/${sale.key}/publish`, {})).status).toBe(409)
    const settled = await send('POST', `${WORKSPACES}/${sale.key}/files/resolve`, {
      path: CART_KEY,
      side: 'mine',
    })
    expect(settled.status, await settled.clone().text()).toBe(200)
    const done = await send('POST', `${WORKSPACES}/${sale.key}/publish`, {})
    expect(done.status, await done.clone().text()).toBe(200)
    expect(MAIN_CART()).toBe(mine)
  })

  test('one Main changed and the workspace did not is left as Main has it', async () => {
    const { send, save, opened } = await opening()
    const sale = await opened('Spring sale')
    expect(
      (await save('/parts/add-button.tsx', BUTTON.replace('Add<', 'Add one<'), sale.key)).status,
    ).toBe(200)
    const theirs = CART.replace("ok('removed')", "ok('theirs')")
    expect((await save('/actions/cart.ts', theirs)).status).toBe(200)
    expect((await merging(send, sale.key)).files.writes).toEqual([
      'components/parts/add-button.tsx',
    ])
    expect((await send('POST', `${WORKSPACES}/${sale.key}/publish`, {})).status).toBe(200)
    expect(MAIN_CART()).toBe(theirs)
  })

  test('merged on a site with a sign-up form, whose member type is not among the components (story 753)', async () => {
    const { send, save, opened } = await opening()
    writeFiles(siteRoot, {
      'schema/member-types/trader.type.ts': `import { memberType } from '@crombolo/crombolo/schema'

export const trader = memberType({ name: 'Trader' })
`,
      'components/actions/account.ts': `import { formAction } from '@crombolo/crombolo/server'
import { trader } from '../../schema/member-types/trader.type.ts'

export const signUp = formAction(trader, (entry) => entry.accept())
`,
      'components/forms/signUp.tsx': `import { defineForm } from '@crombolo/crombolo'
import { trader } from '../../schema/member-types/trader.type.ts'
import { signUp } from '../actions/account.ts'

export const SignUp = defineForm({ name: 'Sign up', type: trader, fields: ['name'], action: signUp })
`,
    })
    const sale = await opened('Spring sale')
    const button = BUTTON.replace('Add<', 'Add one<')
    expect((await save('/parts/add-button.tsx', button, sale.key)).status).toBe(200)
    expect((await merging(send, sale.key)).files.problems).toEqual([])
    const merged = await send('POST', `${WORKSPACES}/${sale.key}/publish`, {})
    expect(merged.status, await merged.clone().text()).toBe(200)
  })

  test('refused, naming the file, where Main’s actions would not load after; nothing is written', async () => {
    const { h, send, save, opened } = await opening()
    const store = new WorkspaceFileRepository(h.server.db)
    const unchanged = () => {
      expect(MAIN_CART()).toBe(CART)
      expect(existsSync(join(siteRoot, 'components', 'actions', 'cart.tsx'))).toBe(false)
      expect(
        readFileSync(join(siteRoot, 'components', 'actions', 'shop', 'newsletter.ts'), 'utf8'),
      ).toBe(JOIN)
    }

    // An export that is not a function.
    const one = await opened('Not a function')
    expect(
      (await save('/actions/shop/newsletter.ts', 'export const join = 1\n', one.key)).status,
    ).toBe(200)
    expect(await refusedWith(send, one.key)).toContainEqual(
      expect.stringMatching(
        /^A component would break: components\/actions\/shop\/newsletter\.ts: "shop\/newsletter\.join" is not a function\./,
      ),
    )
    unchanged()

    // A module that does not compile, as a merge by line can leave one.
    const two = await opened('Does not compile')
    await store.write(await idOf(h, two.key), CART_KEY, 'export function add( {\n')
    expect(await refusedWith(send, two.key)).toContainEqual(
      expect.stringMatching(/^A component would break: components\/actions\/cart\.ts/),
    )
    unchanged()

    // Two modules answering as one id.
    const three = await opened('Twins')
    await store.write(
      await idOf(h, three.key),
      'components/actions/cart.tsx',
      "export function add() {\n  return 'twin'\n}\n",
    )
    expect(await refusedWith(send, three.key)).toContainEqual(
      'A component would break: components/actions/cart.tsx: and components/actions/cart.ts both answer as "cart.add".',
    )
    unchanged()

    // An action Main's templates import, removed.
    const four = await opened('Removed')
    expect(
      (await send('DELETE', `${V1}/partial-view/${enc('/actions/cart.ts')}`, undefined, four.key))
        .status,
    ).toBe(200)
    const blockers = await refusedWith(send, four.key)
    expect(blockers.filter((b) => b.startsWith('A component would break'))).toEqual([
      'A component would break: components/content-types/contentPage.tsx: imports components/actions/cart.ts, which publishing it removes.',
      'A component would break: components/parts/add-button.tsx: imports components/actions/cart.ts, which publishing it removes.',
    ])
    unchanged()
    for (const { key } of [one, two, three, four])
      expect((await new WorkspaceRepository(h.server.db).byKey(key))?.state).toBe('open')
  })

  test('merging one needs Code, and the refusal says so', async () => {
    const { h, send, save, opened } = await opening()
    const sale = await opened('Spring sale')
    expect(
      (await save('/actions/cart.ts', CART.replace("ok('removed')", "ok('gone')"), sale.key))
        .status,
    ).toBe(200)
    const writer = await signInAsGroup(h, 'writer')
    const joined = await send('POST', `${WORKSPACES}/${sale.key}/members`, {
      userKey: (await writer.json<{ id: string }>(`${V1}/user/current`)).id,
    })
    expect(joined.status, await joined.clone().text()).toBeLessThan(300)
    const refused = await writer.call(`${WORKSPACES}/${sale.key}/publish`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({}),
    })
    expect(refused.status).toBe(403)
    expect(((await refused.json()) as { refusals: string[] }).refusals).toContain(
      'You may not change the site’s templates, actions, routes, middleware, stylesheets, scripts or public files.',
    )
    expect(MAIN_CART()).toBe(CART)
  })
})

describe('crombolo components list (story 645)', () => {
  test('names action modules as actions, with their ids', () => {
    const here = localSite('actions-list')
    dirs.push(here.dir)
    writeFiles(here.dir, {
      'components/actions/cart.ts': CART,
      'components/parts/add-button.tsx': BUTTON,
    })
    const run = cliLive(here, ['components', 'list', '-o', 'json'])
    expect(run.code, run.err).toBe(0)
    const { items } = JSON.parse(run.out) as { items: Array<Record<string, unknown>> }
    expect(items.find((i) => String(i.path).endsWith('cart.ts'))).toMatchObject({
      kind: 'action',
      actions: ['cart.add', 'cart.remove'],
    })
    expect(items.find((i) => String(i.path).endsWith('add-button.tsx'))).toMatchObject({
      kind: 'component',
      actions: [],
    })
    expect(actionModules(join(here.dir, 'components')).modules).toHaveLength(1)
  })
})

describe('crombolo components new actions/<name> (story 713)', () => {
  test('writes the back office’s own starter, and refuses a name, a clash and a folder', () => {
    const here = localSite('actions-new')
    dirs.push(here.dir)
    const run = (...args: string[]) => cliLive(here, ['components', 'new', ...args, '-o', 'json'])
    const made = run('actions/shop/contact')
    expect(made.code, made.err).toBe(0)
    expect(JSON.parse(made.out)).toEqual({
      created: 'components/actions/shop/contact.ts',
      template: false,
      email: false,
      block: false,
      form: false,
      action: true,
      route: false,
      middleware: false,
    })
    const dir = join(here.dir, 'components', 'actions')
    expect(readFileSync(join(dir, 'shop', 'contact.ts'), 'utf8')).toBe(actionScaffold())

    for (const [args, says] of [
      [['actions/shop/contact'], 'There is already an action contact.ts.'],
      [['actions/con.tact'], ACTION_NAME_SAID],
      [['actions/other', '--folder'], 'An action is one file, not a folder.'],
    ] as const) {
      const refused = run(...args)
      expect(refused.code, args.join(' ')).not.toBe(0)
      expect(`${refused.out}${refused.err}`).toContain(says)
    }
    expect(readdirSync(dir, { recursive: true }).sort()).toEqual(['shop', 'shop/contact.ts'])
  }, 30_000)

  test('with --workspace, it is made in that workspace, as a template is (story 722)', async () => {
    const here = localSite('actions-new-workspace')
    dirs.push(here.dir)
    for (const args of [
      ['types', 'sync'],
      ['workspace', 'open', 'Spring'],
    ]) {
      const ran = cliLive(here, args)
      expect(ran.code, ran.out + ran.err).toBe(0)
    }
    const made = cliLive(here, [
      'components',
      'new',
      'actions/contact',
      '--workspace',
      'Spring',
      '-o',
      'json',
    ])
    expect(made.code, made.out + made.err).toBe(0)
    expect(JSON.parse(made.out)).toMatchObject({
      created: 'components/actions/contact.ts',
      action: true,
    })
    expect(existsSync(join(here.dir, 'components', 'actions', 'contact.ts'))).toBe(false)
    const db = await connect({ dialect: 'sqlite', file: here.config.sqliteFile })
    try {
      const rows = await db.q
        .selectFrom('workspace_file')
        .select(['base_hash', 'hash'])
        .where('path', '=', 'components/actions/contact.ts')
        .execute()
      expect(rows).toEqual([{ base_hash: null, hash: fileHash(actionScaffold()) }])
    } finally {
      await db.close()
    }
  }, 60_000)
})
