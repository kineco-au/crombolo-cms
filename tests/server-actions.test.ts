/**
 * Story 219: server actions. A form posting to one without JavaScript and
 * returned to with its result; the same action answering a JSON caller; an
 * island given one as a prop. Story 644: they are modules under
 * components/actions/, loaded with each generation of the views, so a change
 * reaches the page and its action together.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { isOk, isOutcome, reviveActions } from '@crombolo/common'
import { ContentTypeRepository, DocumentRepository } from '@crombolo/data'
import {
  IslandPropsError,
  islandStub,
  loadActions,
  renderScope,
  serializeProps,
  startedAtTopLevel,
} from '@crombolo/render'
import {
  buildBundleFromDirectory,
  buildIslands,
  checkComponents,
  installBundleContent,
  loadConfig,
  returnPath,
  serverImportRefusal,
} from '@crombolo/server'
import { expectServerError } from './support/answers.ts'
import { resetPostgresSchema } from './support/db.ts'
import { createServer, type Harness, ORIGIN, signedInServer } from './support/harness.ts'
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

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
})
`

const ACTIONS = `import { Outcome, ok } from '@crombolo/common'
import { redirect } from '@crombolo/crombolo/navigation'

export async function save(formData) {
  const name = String(formData.get('name') ?? '')
  if (formData.has('__return') || formData.has('__antiforgery')) throw new Error('not taken out')
  if (name === 'away') redirect('/elsewhere')
  if (name === '') return Outcome.unprocessableContent([{ field: 'name', message: 'Say who you are.' }], 'Not yet.')
  return ok({ hello: name })
}

export function remove() {
  return ok('removed')
}
`

/** A form posting to `notes.save`, a button to `notes.remove`, and what came back. */
const VIEW = `import { actionState } from '@crombolo/crombolo'
import * as notes from '../actions/notes.ts'

export default function Page() {
  const state = actionState(notes.save)
  return (
    <main>
      <p id="state">{JSON.stringify(state ?? null)}</p>
      <form action={notes.save}>
        <input name="name" />
        <button formAction={notes.remove}>Remove</button>
      </form>
    </main>
  )
}
`

async function site(files: Record<string, string> = {}) {
  const root = mkdtempSync(join(process.cwd(), 'output', 'actions-'))
  dirs.push(root)
  writeFileSync(
    join(root, 'package.json'),
    JSON.stringify({ name: 'actions-site', type: 'module' }),
  )
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts': PAGE_TYPE,
    'components/content-types/contentPage.tsx': VIEW,
    'components/actions/notes.ts': ACTIONS,
    ...files,
  })
  const h = await signedInServer({
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      componentsCacheDir: join(root, '.crombolo'),
    },
  })
  open.push(h)
  const db = h.server.db
  const docs = new DocumentRepository(db, { nodeState: h.server.schema.nodeState })
  const doc = await docs.create({
    key: crypto.randomUUID(),
    contentTypeKey: (await new ContentTypeRepository(db).byAlias('contentPage'))?.key as string,
    parentKey: null,
    variants: [{ culture: null, segment: null, name: 'Home' }],
    values: [],
  })
  await docs.publish(doc.key, null)
  h.server.cache.invalidate()
  await h.server.cache.fresh()
  const post = (id: string, fields: Record<string, string>, headers: Record<string, string> = {}) =>
    h.server.fetch(
      new Request(`${ORIGIN}/crombolo/actions/${id}`, {
        method: 'POST',
        body: new URLSearchParams(fields),
        headers: { 'content-type': 'application/x-www-form-urlencoded', ...headers },
        redirect: 'manual',
      }),
    )
  const visit = async (cookie?: string) => {
    const response = await h.server.fetch(
      new Request(`${ORIGIN}/`, { headers: cookie ? { cookie } : {} }),
    )
    const html = await response.text()
    const state = /<p id="state">([^<]*)<\/p>/.exec(html)?.[1]?.replaceAll('&quot;', '"')
    return { response, html, state: state ? JSON.parse(state) : undefined }
  }
  /** Writes files under components/ and takes them, as a save in the back office does. */
  const change = async (changed: Record<string, string>) => {
    writeFiles(join(root, 'components'), changed)
    await h.server.snapshots.refresh()
  }
  return { h, root, post, visit, change }
}

const flashOf = (response: Response) =>
  /crombolo-action=[^;]+/.exec(response.headers.get('set-cookie') ?? '')?.[0]

describe('loading actions', () => {
  test("each export is one, its id the module's path and the export's name", async () => {
    const root = mkdtempSync(join(process.cwd(), 'output', 'actions-load-'))
    dirs.push(root)
    writeFiles(root, {
      'actions/cart.ts': 'export function add() {}\nexport function remove() {}\n',
      'actions/shop/cart.ts': 'export function add() {}\nexport function dispose() {}\n',
      'actions/.gitkeep': '',
    })
    const loaded = await loadActions(root)
    expect(loaded.problems).toEqual([])
    expect([...loaded.ids].sort()).toEqual(['cart.add', 'cart.remove', 'shop/cart.add'])
    expect(loaded.idOf(loaded.byId('shop/cart.add'))).toBe('shop/cart.add')
    expect(loaded.byId('shop/cart.dispose')).toBeUndefined()
  })

  test('what cannot be one is refused, naming its file', async () => {
    const root = mkdtempSync(join(process.cwd(), 'output', 'actions-load-'))
    dirs.push(root)
    writeFiles(root, {
      'actions/notes.ts': "export function save() {}\nexport const label = 'Notes'\n",
      'actions/a.b.ts': 'export function other() {}\n',
      'actions/shop.old/cart.ts': 'export function add() {}\n',
      'actions/twice.ts': 'export function go() {}\n',
      'actions/twice.tsx': 'export function go() {}\n',
      'actions/again.ts': "export { save as keep } from './notes.ts'\n",
    })
    const problems = (await loadActions(root)).problems.join('\n')
    expect(problems).toContain('components/actions/notes.ts: "notes.label" is not a function')
    expect(problems).toContain('components/actions/a.b.ts: "a.b" has a dot in its name')
    expect(problems).toContain('components/actions/shop.old/cart.ts: "shop.old" has a dot')
    expect(problems).toContain('both answer as "twice.go"')
    expect(problems).toContain('one function is two actions, "again.keep" and "notes.save"')
  })

  test('a timer, a listener or a connection started as a module loads is warned of, with its line', () => {
    const source = `import { createPool } from 'somewhere'
// setInterval(() => {}, 10) in a comment is nothing
const pool = createPool({ size: 2 })
setInterval(() => console.log('tick'), 1000)
process.on('exit', () => {})

export async function save(form) {
  setTimeout(() => {}, 10)
  return 'setTimeout(1) in a string is nothing'
}
export const later = () => setInterval(() => {}, 5)
`
    expect(startedAtTopLevel(source)).toEqual([
      { line: 3, what: 'a connection' },
      { line: 4, what: 'a timer' },
      { line: 5, what: 'a listener' },
    ])
  })

  test('a site whose first views have an action that cannot be is not booted', async () => {
    const root = mkdtempSync(join(process.cwd(), 'output', 'actions-boot-'))
    dirs.push(root)
    writeFiles(root, {
      'schema/schema.ts': SCHEMA_TS,
      'components/actions/notes.ts': "export const label = 'Notes'\n",
    })
    // An earlier file's pages, left on the shared Postgres database, would refuse the schema sync first.
    await resetPostgresSchema()
    const refused = await createServer(
      loadConfig({
        siteDir: root,
        schemaDir: join(root, 'schema'),
        componentsDir: join(root, 'components'),
        componentsCacheDir: join(root, '.crombolo'),
      }),
    ).catch((error: Error) => error)
    expect(refused).toBeInstanceOf(Error)
    expect((refused as Error).message).toContain('"notes.label" is not a function')
  })

  test('a form returns only to a path on this site', () => {
    expect(returnPath('/about?x=1')).toBe('/about?x=1')
    expect(returnPath('//evil.example/')).toBe('/')
    expect(returnPath('/\\evil.example')).toBe('/')
    expect(returnPath('https://evil.example/')).toBe('/')
    expect(returnPath(null)).toBe('/')
  })
})

describe('a form posting to an action', () => {
  test('renders as a post to it, with where to return, and a button to another', async () => {
    const { visit } = await site()
    const { html, state } = await visit()
    expect(state).toBeNull()
    expect(html).toMatch(/<form action="\/crombolo\/actions\/notes\.save" method="post"/)
    expect(html).toContain('<input type="hidden" name="__return" value="/"')
    expect(html).toMatch(/formaction="\/crombolo\/actions\/notes\.remove"/)
  })

  test('is answered 303 back, and the page reads the result once, privately', async () => {
    const { post, visit } = await site()
    const done = await post('notes.save', { name: 'Ada', __return: '/' })
    expect(done.status).toBe(303)
    expect(done.headers.get('location')).toBe('/')
    const cookie = flashOf(done) as string
    expect(cookie).toBeTruthy()
    const back = await visit(cookie)
    expect(back.state).toEqual({ ok: true, value: { hello: 'Ada' } })
    expect(back.response.headers.get('cache-control')).toContain('private')
    expect(back.response.headers.get('set-cookie')).toContain('crombolo-action=;')
  })

  test('an outcome returns the errors and what was typed; redirect() sends it on', async () => {
    const { post, visit } = await site()
    const refused = await post('notes.save', { name: '', password: 'hunter2', __return: '/' })
    expect(refused.status).toBe(303)
    const back = await visit(flashOf(refused))
    expect(back.state).toMatchObject({
      ok: false,
      status: 422,
      message: 'Not yet.',
      errors: [{ field: 'name', message: 'Say who you are.' }],
      values: { name: '' },
    })
    expect(back.state.values.password).toBeUndefined()
    const away = await post('notes.save', { name: 'away', __return: '/' })
    expect(away.status).toBe(303)
    expect(away.headers.get('location')).toBe('/elsewhere')
    const off = await post('notes.save', { name: 'Ada', __return: '//evil.example/' })
    expect(off.headers.get('location')).toBe('/')
  })

  test('answers a JSON caller with the result itself', async () => {
    const { post } = await site()
    const json = { accept: 'application/json' }
    const done = await post('notes.save', { name: 'Ada' }, json)
    expect(await done.json()).toEqual({ ok: true, value: { hello: 'Ada' } })
    const refused = await post('notes.save', { name: '' }, json)
    expect(refused.status).toBe(422)
    expect(await refused.json()).toMatchObject({ ok: false, status: 422, message: 'Not yet.' })
    const away = await post('notes.save', { name: 'away' }, json)
    expect(await away.json()).toEqual({ ok: true, redirect: '/elsewhere' })
    expect((await post('notes.nothing', {})).status).toBe(404)
  })

  test('a function from anywhere but components/actions/ fails the render, naming the folder', async () => {
    const unlisted = () => undefined
    expect(() =>
      renderScope({} as never, () => serializeProps({ act: unlisted }, 'notes-island'), {}),
    ).toThrow(IslandPropsError)
    const { visit } = await site({
      'components/content-types/contentPage.tsx': `export default function Page() {
  return <form action={() => undefined}><button>Go</button></form>
}
`,
    })
    expectServerError("is not one of the site's server actions")
    const { response, html } = await visit()
    expect(response.status).toBe(500)
    expect(html).not.toContain('/crombolo/actions/')
  })

  test('an unknown function given an id of its own is still refused', async () => {
    const unlisted = () => undefined
    const render = () =>
      renderScope({} as never, () => serializeProps({ act: unlisted }, 'notes-island'), {
        actions: { idOf: () => undefined },
      })
    expect(render).toThrow(IslandPropsError)
  })
})

describe('an action given to an island', () => {
  test('is not imported by browser code: client modules are given it instead', () => {
    const components = '/site/components'
    const refused = (from: string, specifier: string) =>
      serverImportRefusal(components, `/site/components/${from}`, specifier)
    expect(refused('client/map.ts', '../actions/notes.ts')).toContain('a server action')
    expect(refused('actions/shop/a.ts', '../notes.ts')).toContain('a server action')
    expect(refused('client/map.ts', '../routes/notes.ts')).toBe(
      'imports ../routes/notes.ts, a route handler. Code that runs in the browser calls its address instead.',
    )
    expect(refused('client/map.ts', '../shared/x.ts')).toBeUndefined()
    expect(refused('client/map.ts', '@crombolo/common')).toBeUndefined()
  })

  test('a client module importing one fails the build, and components check names it', async () => {
    const root = mkdtempSync(join(process.cwd(), 'output', 'actions-island-'))
    dirs.push(root)
    const source = `'use client'
import { save } from '../actions/notes.ts'
export default function Saver() { return <button onClick={() => save(new FormData())}>Save</button> }
`
    const dir = join(root, 'generation')
    mkdirSync(join(dir, 'shared'), { recursive: true })
    mkdirSync(join(dir, '.islands', 'src', 'shared'), { recursive: true })
    writeFiles(dir, { 'actions/notes.ts': ACTIONS })
    writeFileSync(join(dir, 'shared', 'saver.tsx'), islandStub('shared/saver.tsx', source))
    writeFileSync(join(dir, '.islands', 'src', 'shared', 'saver.tsx'), source)
    const failed = await buildIslands({
      dir,
      hash: '0123456789abcdef',
      transformed: ['shared/saver.tsx'],
      development: true,
    }).catch((error: Error) => error.message)
    expect(failed).toContain(
      'components/shared/saver.tsx imports ../actions/notes.ts, a server action. Code that runs in the browser is given an action as a prop instead.',
    )

    writeFiles(root, {
      'components/shared/saver.tsx': source,
      'components/actions/notes.ts': ACTIONS,
      // A type alone is no import of its code.
      'components/client/typed.ts':
        "import type * as notes from '../actions/notes.ts'\nexport const x: typeof notes | undefined = undefined\n",
    })
    const report = await checkComponents({ componentsDir: join(root, 'components'), siteDir: root })
    expect(report.problems).toContainEqual({
      file: 'components/shared/saver.tsx',
      message:
        'imports ../actions/notes.ts, a server action. Code that runs in the browser is given an action as a prop instead.',
    })
    expect(report.problems.map((p) => p.file)).not.toContain('components/client/typed.ts')
  })

  test('travels as its id, and any other function is still refused', () => {
    const save = () => undefined
    const json = renderScope({} as never, () => serializeProps({ save, n: 1 }, 'notes'), {
      actions: { idOf: (fn) => (fn === save ? 'notes.save' : undefined) },
    })
    expect(JSON.parse(json)).toEqual({ save: { $action: 'notes.save' }, n: 1 })
    expect(() =>
      renderScope({} as never, () => serializeProps({ other: () => 1 }, 'notes'), {
        actions: { idOf: () => undefined },
      }),
    ).toThrow("only data, or one of the site's server actions")
  })

  test('is called from the browser: a Result back, and a redirect navigates', async () => {
    const sent: Request[] = []
    const answers: Response[] = [
      Response.json({ ok: true, value: 3 }),
      Response.json({ ok: false, status: 422, message: 'No.', errors: [] }, { status: 422 }),
      Response.json({ ok: true, redirect: '/thanks' }),
    ]
    const navigated: string[] = []
    const realFetch = globalThis.fetch
    const realLocation = (globalThis as { location?: unknown }).location
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      sent.push(new Request(new URL(String(input), 'http://site.test'), init))
      return answers.shift() as Response
    }) as typeof fetch
    ;(globalThis as { location?: unknown }).location = {
      assign: (to: string) => navigated.push(to),
    }
    try {
      const { save } = reviveActions(
        { save: { $action: 'notes.save' } },
        () => 'token',
      ) as unknown as {
        save: (input: Record<string, string>) => Promise<unknown>
      }
      const first = await save({ name: 'Ada' })
      expect(isOk(first as never) && (first as { value: unknown }).value).toBe(3)
      const second = await save({ name: '' })
      expect(isOutcome(second) && second.status).toBe(422)
      await save({ name: 'away' })
      expect(navigated).toEqual(['/thanks'])
      expect(new URL(sent[0]?.url as string).pathname).toBe('/crombolo/actions/notes.save')
      expect(sent[0]?.headers.get('accept')).toBe('application/json')
      expect(sent[0]?.headers.get('crombolo-antiforgery')).toBe('token')
      expect((await sent[0]?.formData())?.get('name')).toBe('Ada')
    } finally {
      globalThis.fetch = realFetch
      ;(globalThis as { location?: unknown }).location = realLocation
    }
  })
})

describe('a change to the components (story 644)', () => {
  test('reaches the page and its action together, and a post runs the current code', async () => {
    const { post, change } = await site()
    const json = { accept: 'application/json' }
    expect(await (await post('notes.remove', {}, json)).json()).toEqual({
      ok: true,
      value: 'removed',
    })
    await change({
      'actions/notes.ts': `${ACTIONS.replace("ok('removed')", "ok('gone, for good')")}`,
    })
    expect(await (await post('notes.remove', {}, json)).json()).toEqual({
      ok: true,
      value: 'gone, for good',
    })
  })

  test('a module in a subfolder answers at its path; a moved one is gone from the old address', async () => {
    const { post, visit, root, h } = await site({
      'components/actions/shop/cart.ts':
        "import { ok } from '@crombolo/common'\nexport function add() { return ok('added') }\n",
    })
    const json = { accept: 'application/json' }
    expect(await (await post('shop/cart.add', {}, json)).json()).toEqual({
      ok: true,
      value: 'added',
    })
    const components = join(root, 'components')
    mkdirSync(join(components, 'actions', 'store'), { recursive: true })
    renameSync(
      join(components, 'actions', 'shop', 'cart.ts'),
      join(components, 'actions', 'store', 'cart.ts'),
    )
    await h.server.snapshots.refresh()
    expect((await post('shop/cart.add', {}, json)).status).toBe(404)
    expect(await (await post('store/cart.add', {}, json)).json()).toEqual({
      ok: true,
      value: 'added',
    })
    expect((await visit()).response.status).toBe(200)
  })

  test('one that cannot be is not taken: the last good views keep serving, and say why', async () => {
    const { post, change, h } = await site()
    const json = { accept: 'application/json' }
    const before = h.server.snapshots.status().hash
    await change({ 'actions/notes.ts': `${ACTIONS}\nexport const label = 'Notes, now longer'\n` })
    const status = h.server.snapshots.status()
    expect(status.hash).toBe(before)
    expect(status.refused).toContain('"notes.label" is not a function')
    expect(await (await post('notes.remove', {}, json)).json()).toEqual({
      ok: true,
      value: 'removed',
    })
  })

  test('dispose() is called when its generation is retired, and an error in it changes nothing', async () => {
    const stopped = join(process.cwd(), 'output', `actions-disposed-${crypto.randomUUID()}`)
    const disposing = `${ACTIONS}
export function dispose() {
  require('node:fs').writeFileSync(${JSON.stringify(stopped)}, 'stopped')
  throw new Error('and then it failed')
}
`
    const { post, change } = await site({ 'components/actions/notes.ts': disposing })
    await change({ 'actions/notes.ts': `${ACTIONS}// changed\n` })
    await Bun.sleep(20)
    expect(await Bun.file(stopped).text()).toBe('stopped')
    rmSync(stopped, { force: true })
    const json = { accept: 'application/json' }
    expect((await post('notes.remove', {}, json)).status).toBe(200)
  })
})

describe('a bundle (story 644)', () => {
  test('carries the actions with components/, so its pages and their forms work where it is installed', async () => {
    const source = mkdtempSync(join(process.cwd(), 'output', 'actions-bundle-'))
    dirs.push(source)
    writeFiles(source, {
      'package.json': JSON.stringify({ name: 'actions-bundle', type: 'module' }),
      'schema/schema.ts': SCHEMA_TS,
      'components/content-types/contentPage.type.ts': PAGE_TYPE,
      'components/content-types/contentPage.tsx': VIEW,
      'components/actions/notes.ts': ACTIONS,
    })
    const built = await buildBundleFromDirectory(source)
    expect(built.problems).toEqual([])
    expect(built.files?.map((file) => file.path)).toContain('components/actions/notes.ts')
    const out = join(source, 'built')
    for (const file of built.files ?? [])
      writeFiles(out, { [file.path]: file.text ?? new TextDecoder().decode(file.bytes) })

    const root = mkdtempSync(join(process.cwd(), 'output', 'actions-installed-'))
    dirs.push(root)
    writeFiles(root, { 'schema/schema.ts': SCHEMA_TS })
    const h = await signedInServer({
      config: {
        siteDir: root,
        schemaDir: join(root, 'schema'),
        componentsDir: join(root, 'components'),
        componentsCacheDir: join(root, '.crombolo'),
      },
    })
    open.push(h)
    // An action is code, as a template is: installing it is asked for.
    const unasked = await installBundleContent(h.server.db, h.server.config, {
      bundle: out,
      backupTaken: true,
      firstContent: true,
    })
    expect(unasked.problems).toContain('components/actions/notes.ts')
    const installed = await installBundleContent(h.server.db, h.server.config, {
      bundle: out,
      backupTaken: true,
      firstContent: true,
      installTemplates: true,
    })
    expect(installed.problems).toEqual([])
    await h.server.snapshots.refresh()
    const docs = new DocumentRepository(h.server.db, { nodeState: h.server.schema.nodeState })
    const doc = await docs.create({
      key: crypto.randomUUID(),
      contentTypeKey: (await new ContentTypeRepository(h.server.db).byAlias('contentPage'))
        ?.key as string,
      parentKey: null,
      variants: [{ culture: null, segment: null, name: 'Home' }],
      values: [],
    })
    await docs.publish(doc.key, null)
    h.server.cache.invalidate()
    await h.server.cache.fresh()
    const page = await h.server.fetch(new Request(`${ORIGIN}/`))
    expect(page.status).toBe(200)
    expect(await page.text()).toContain('action="/crombolo/actions/notes.save"')
    const posted = await h.server.fetch(
      new Request(`${ORIGIN}/crombolo/actions/notes.save`, {
        method: 'POST',
        body: new URLSearchParams({ name: 'Ada' }),
        headers: {
          accept: 'application/json',
          'content-type': 'application/x-www-form-urlencoded',
        },
      }),
    )
    expect(await posted.json()).toEqual({ ok: true, value: { hello: 'Ada' } })
  })
})

describe('where actions answer', () => {
  test('never on an api node', async () => {
    const root = mkdtempSync(join(process.cwd(), 'output', 'actions-api-'))
    dirs.push(root)
    writeFiles(root, { 'components/actions/notes.ts': ACTIONS })
    const server = await createServer(
      loadConfig({
        role: 'api',
        componentsDir: join(root, 'components'),
        componentsCacheDir: join(root, '.crombolo'),
      }),
    ).catch((error: Error) => error)
    if (server instanceof Error) return
    try {
      const response = await server.fetch(
        new Request(`${ORIGIN}/crombolo/actions/notes.save`, {
          method: 'POST',
          body: new FormData(),
        }),
      )
      expect(response.status).toBe(404)
    } finally {
      await server.close()
    }
  })
})
