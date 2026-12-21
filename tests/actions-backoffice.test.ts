/**
 * Story 645: server actions in the back office. Listed in Components with where each is
 * used, opened and saved with Code in Main, never while code is locked; never copied into a
 * workspace, which opens them read-only; and shown apart from the rest in a change.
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
import {
  ChangeRepository,
  ContentTypeRepository,
  WorkspaceFileRepository,
  WorkspaceRepository,
} from '@crombolo/data'
import { loadActions } from '@crombolo/render'
import { actionModules, actionScaffold } from '@crombolo/server'
import {
  actionChoices,
  actionModuleHref,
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
import { MAIN_ONLY_DETAIL } from '../packages/server/src/adapters/workspace-file-port.ts'
import { BACKOFFICE, type Harness, signedInServer, signInAsGroup, V1 } from './support/harness.ts'
import { cli, localSite } from './support/local-site.ts'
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
    }>
  }>
  folders: string[]
  editable: boolean
  readOnlyBecause: string | null
}

async function site(config: Record<string, unknown> = {}) {
  const root = mkdtempSync(join(process.cwd(), 'output', 'actions-backoffice-'))
  dirs.push(root)
  writeFileSync(join(root, 'package.json'), '{ "name": "site", "type": "module" }\n')
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts': PAGE_TYPE,
    'components/content-types/contentPage.tsx': VIEW,
    'components/parts/add-button.tsx': BUTTON,
    'components/actions/cart.ts': CART,
    'components/actions/shop/newsletter.ts': JOIN,
  })
  const h = await signedInServer({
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
      { kind: 'module', path: 'cart.ts', name: 'cart.ts', count: 1 },
    ])
    expect(actionsUnder(listed, 'shop')).toEqual([
      { kind: 'module', path: 'shop/newsletter.ts', name: 'newsletter.ts', count: 0 },
    ])
    expect(openedFor('/crombolo/section/content/structure', '')).toEqual([])
    expect(
      openedFor('/crombolo/section/content/structure/actions', '?module=shop%2Fdeep%2Fx.ts'),
    ).toEqual(['', 'shop', 'shop/deep'])
    expect(actionsCount(1)).toBe('1 action')
    expect(actionsCount(2)).toBe('2 actions')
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
    expect(actionsReadOnlyWords('workspace')).toBe('Actions are changed in Main.')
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
    const s = await site()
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
    const s = await site()
    expect((await rename(s, 'cart.ts', 'cart.tsx')).status).toBe(201)
    expect((await rename(s, 'cart.tsx', 'basket.ts')).status).toBe(201)
    expect((await s.list()).modules.map((m) => m.path)).toEqual(['basket.ts', 'shop/newsletter.ts'])
    const at = `${V1}/partial-view/${enc('/actions/basket.ts')}`
    expect((await s.send('DELETE', at)).status).toBe(200)
    expect((await s.list()).modules.map((m) => m.path)).toEqual(['shop/newsletter.ts'])
  })

  test('a folder is made, shown empty, renamed with its modules on the record, and deleted when empty', async () => {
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
    expect(await answer('PUT', { from: 'shop', to: 'a.b' })).toEqual([400, ACTION_NAME_SAID])
    expect(await answer('DELETE', { path: 'shop' })).toEqual([409, 'shop is not empty.'])

    expect(await answer('PUT', { from: 'shop', to: 'store' })).toEqual([200, undefined])
    const listed = await s.list()
    expect(listed.folders).toEqual(['store', 'store/pay'])
    expect(listed.modules.map((m) => m.path)).toEqual(['cart.ts', 'store/newsletter.ts'])
    const changes = new ChangeRepository(s.h.server.db)
    for (const folder of ['shop', 'store'])
      expect(
        await changes.touching({ file: `components/actions/${folder}/newsletter.ts` }),
      ).toHaveLength(1)

    expect(await answer('DELETE', { path: 'store/pay' })).toEqual([200, undefined])
    expect((await s.list()).folders).toEqual(['store'])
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

  test('each is refused in a workspace, saying where actions are changed', async () => {
    const s = await withEmpty()
    const { key } = await s.opened('Spring sale')
    const said: Array<[number, string]> = []
    for (const response of await everyChange((method, path, body) =>
      s.send(method, path, body, key),
    )) {
      const { detail, message } = (await response.json()) as { detail?: string; message?: string }
      said.push([response.status, detail ?? message ?? ''])
    }
    // The file API holds no folder change in any workspace, whichever folder it is.
    expect(said.map(([status]) => status)).toEqual([403, 403, 403, 409, 409, 403, 403, 403])
    for (const [status, says] of said) if (status === 403) expect(says).toBe(MAIN_ONLY_DETAIL)
    expect(filesOf(s.root)).toEqual(s.before)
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

describe('actions and a workspace (story 645)', () => {
  test('a workspace takes no copy of them, lists them read-only, and refuses a change', async () => {
    const { h, root, send, list, save, opened } = await site()
    const sale = await opened('Spring sale')
    const id = (await new WorkspaceRepository(h.server.db).byKey(sale.key))?.id as number
    const files = await new WorkspaceFileRepository(h.server.db).files(id, 'components/')
    expect([...files.keys()].some((key) => key.startsWith('components/actions/'))).toBe(false)
    expect(files.has('components/parts/add-button.tsx')).toBe(true)

    // Listed from Main all the same, read-only; its text is Main's.
    const listed = await list(sale.key)
    expect(listed).toMatchObject({ editable: false, readOnlyBecause: 'workspace' })
    expect(listed.modules.map((m) => m.path)).toEqual(['cart.ts', 'shop/newsletter.ts'])
    expect(
      await (await send('GET', `${ACTIONS}?module=${enc('cart.ts')}`, undefined, sale.key)).json(),
    ).toMatchObject({ content: CART, readOnlyBecause: 'workspace' })

    // A save, a new module, a rename or a delete there is refused, saying where to change it.
    const refused = await save('/actions/cart.ts', JOIN, sale.key)
    expect(refused.status).not.toBe(200)
    expect(JSON.stringify(await refused.json())).toContain(MAIN_ONLY_DETAIL)
    const made = await send(
      'POST',
      `${V1}/partial-view`,
      { name: 'more.ts', parent: { path: '/actions' }, content: JOIN },
      sale.key,
    )
    expect(made.status).not.toBe(201)
    expect(
      (await send('DELETE', `${V1}/partial-view/${enc('/actions/cart.ts')}`, undefined, sale.key))
        .status,
    ).not.toBe(200)
    expect(readFileSync(join(root, 'components', 'actions', 'cart.ts'), 'utf8')).toBe(CART)

    // Its tree of components has no actions folder.
    const tree = (await (
      await send('GET', `${V1}/tree/partial-view/root?skip=0&take=100`, undefined, sale.key)
    ).json()) as { items: Array<{ name: string }> }
    expect(tree.items.map((i) => i.name)).not.toContain('actions')

    // Nothing of them goes to the merge.
    const diff = (await (await send('GET', `${WORKSPACES}/${sale.key}/diff`)).json()) as {
      actions: unknown[]
      files: Array<{ path: string }>
    }
    expect(diff.actions).toEqual([])
    expect(diff.files.some((f) => f.path.startsWith('components/actions/'))).toBe(false)
  })

  test('an action a workspace changed itself, as one opened before could, is left out of its merge', async () => {
    const { h, root, send, save, opened } = await site()
    const sale = await opened('Spring sale')
    const id = (await new WorkspaceRepository(h.server.db).byKey(sale.key))?.id as number
    // As a workspace opened before story 645 holds it: its own copy, changed there.
    const drafted = CART.replace("ok('removed')", "ok('drafted')")
    await new WorkspaceFileRepository(h.server.db).rebase(
      id,
      'components/actions/cart.ts',
      CART,
      drafted,
    )
    expect(
      (await save('/parts/add-button.tsx', BUTTON.replace('Add<', 'Add one<'), sale.key)).status,
    ).toBe(200)

    const diff = (await (await send('GET', `${WORKSPACES}/${sale.key}/diff`)).json()) as {
      actions: unknown[]
      files: Array<{ path: string }>
    }
    expect(diff.actions).toEqual([])
    expect(diff.files.map((f) => f.path)).toEqual(['components/parts/add-button.tsx'])

    const preview = (await (await send('GET', `${WORKSPACES}/${sale.key}/merge`)).json()) as {
      notes?: Array<{ says: string }>
      files: { writes: string[] }
    }
    expect(preview.files.writes).toEqual(['components/parts/add-button.tsx'])
    expect(preview.notes?.map((n) => n.says)).toContain(
      'components/actions/cart.ts is not merged: actions are changed in Main.',
    )

    // The change it would be elsewhere carries none of it either.
    const taken = await h.server.fetch(
      new Request(`http://localhost${BACKOFFICE}/crombolo/api/workspaces/${sale.key}/change`, {
        headers: { authorization: `Bearer ${await h.bearer()}` },
      }),
    )
    expect(taken.status).toBe(200)
    const bundle = Buffer.from(Bun.gunzipSync(new Uint8Array(await taken.arrayBuffer())))
    expect(bundle.includes('Add one')).toBe(true)
    expect(bundle.includes('drafted')).toBe(false)

    expect((await send('POST', `${WORKSPACES}/${sale.key}/merge`, {})).status).toBe(200)
    expect(readFileSync(join(root, 'components', 'actions', 'cart.ts'), 'utf8')).toBe(CART)
    expect(readFileSync(join(root, 'components', 'parts', 'add-button.tsx'), 'utf8')).toContain(
      'Add one',
    )
  })

  test('a workspace that changed a view renders with Main’s actions, as they are now', async () => {
    const { root, send, save, opened } = await site()
    const sale = await opened('Spring sale')
    expect(
      (await save('/parts/add-button.tsx', BUTTON.replace('Add<', 'Add one<'), sale.key)).status,
    ).toBe(200)
    writeFileSync(
      join(root, 'components', 'actions', 'cart.ts'),
      `${CART}\nexport function empty() {}\n`,
    )
    const rendered = (await (
      await send('GET', `${WORKSPACES}/${sale.key}/render?path=/`)
    ).json()) as { status: string }
    expect(rendered.status).not.toBe('failed')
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
    const run = cli(here, ['components', 'list', '-o', 'json'])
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
  test('writes the back office’s own starter, and refuses a name, a clash, a folder and a workspace', () => {
    const here = localSite('actions-new')
    dirs.push(here.dir)
    const run = (...args: string[]) => cli(here, ['components', 'new', ...args, '-o', 'json'])
    const made = run('actions/shop/contact')
    expect(made.code, made.err).toBe(0)
    expect(JSON.parse(made.out)).toEqual({
      created: 'components/actions/shop/contact.ts',
      template: false,
      email: false,
      block: false,
      form: false,
      action: true,
    })
    const dir = join(here.dir, 'components', 'actions')
    expect(readFileSync(join(dir, 'shop', 'contact.ts'), 'utf8')).toBe(actionScaffold())

    for (const [args, says] of [
      [['actions/shop/contact'], 'There is already an action contact.ts.'],
      [['actions/con.tact'], ACTION_NAME_SAID],
      [['actions/other', '--folder'], 'An action is one file, not a folder.'],
      [['actions/other', '--workspace', 'Spring'], MAIN_ONLY_DETAIL],
    ] as const) {
      const refused = run(...args)
      expect(refused.code, args.join(' ')).not.toBe(0)
      expect(`${refused.out}${refused.err}`).toContain(says)
    }
    expect(readdirSync(dir, { recursive: true }).sort()).toEqual(['shop', 'shop/contact.ts'])
  }, 30_000)
})
