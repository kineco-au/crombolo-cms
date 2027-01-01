/**
 * The TSX dialect in the backoffice's view editor: the declarations the server
 * hands monaco, and the editor configuration that makes a view type-check
 * against them.
 *
 * The configuration itself is browser code, so what is held to here is the
 * server's half in full and the editor's half at the source level — the same way
 * `security.test.ts` guards the login page. What it actually looks like in a
 * browser is `tests/browser/settings.browser.ts`.
 */

import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DEFAULT_BACKOFFICE_PATH } from '@crombolo/core'
import { WorkspaceFileRepository, WorkspaceRepository } from '@crombolo/data'
import { EDITOR_CONTENT_TYPES, editorTypeLibs, siteJsxImportSource } from '@crombolo/server'
import { propertyMissing } from '../packages/backoffice-host/plugin/type-tabs.js'
import {
  fileBeingCreated,
  folderOf,
  modelExtension,
} from '../packages/backoffice-host/plugin/view-parts.js'
import { type Harness, signedInServer, signInAsGroup, V1 } from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const EDITOR_TYPES = `${DEFAULT_BACKOFFICE_PATH}/crombolo/api/editor-types`

interface Lib {
  path: string
  content: string
}

const dirs: string[] = []
const open: Harness[] = []
afterEach(async () => {
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

const HOME = `import { pageType, seoFields, textstring } from '@crombolo/crombolo/schema'

export const homePage = pageType({
  name: 'Home Page',
  allowAtRoot: true,
  compositions: [seoFields],
  properties: { title: { type: textstring, name: 'Title' } },
})
`

/** A site's schema, with its one type beside the views. */
function schemaFiles(): string {
  const root = mkdtempSync(join(process.cwd(), 'output', 'editor-types-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/homePage.type.ts': HOME,
  })
  return join(root, 'schema')
}

async function site() {
  const schemaDir = schemaFiles()
  const h = await signedInServer({
    config: { schemaDir, componentsDir: join(schemaDir, '..', 'components') },
  })
  open.push(h)
  return { h, schemaDir }
}

const source = (file: string) => Bun.file(`packages/backoffice-host/${file}`).text()

/** A compiler run over the served declarations, laid out as the editor's virtual file system. */
async function checkedAsServed(
  libs: readonly Lib[],
  files: Record<string, string>,
  jsxImportSource = '@crombolo/crombolo',
): Promise<string[]> {
  // Outside the repo, whose own packages would answer for one the editor is not served.
  const root = mkdtempSync(join(tmpdir(), 'editor-tsc-'))
  dirs.push(root)
  for (const lib of libs) await Bun.write(join(root, lib.path.replace('file:///', '')), lib.content)
  for (const [file, content] of Object.entries(files)) await Bun.write(join(root, file), content)
  await Bun.write(
    join(root, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: {
        target: 'ESNext',
        module: 'ESNext',
        moduleResolution: 'bundler',
        jsx: 'react-jsx',
        jsxImportSource,
        allowImportingTsExtensions: true,
        noEmit: true,
        strict: true,
        lib: ['ESNext', 'DOM', 'DOM.Iterable'],
      },
      include: ['components/**/*'],
    }),
  )
  // Run through bun rather than the `tsc` shim, which wants a node on the PATH
  // that the test image does not have.
  const tsc = Bun.spawn(['bun', 'node_modules/typescript/bin/tsc', '-p', root], {
    cwd: process.cwd(),
    stdout: 'pipe',
    stderr: 'pipe',
  })
  const out = `${await new Response(tsc.stdout).text()}${await new Response(tsc.stderr).text()}`
  await tsc.exited
  // Only what is wrong with the site's files: what the served sources import and are not
  // served is, in the editor, in libraries whose diagnostics are never shown.
  return out
    .split('\n')
    .filter((line) => /(^|\/)components\/\S+\(\d+,\d+\): error/.test(line))
    .map((line) => line.slice(line.indexOf('components/')))
}

/** Type-checks one view as the editor does. */
async function typecheck(view: string, jsxImportSource = '@crombolo/crombolo'): Promise<string[]> {
  const found = await checkedAsServed(
    await editorTypeLibs({ schemaDir: schemaFiles() }),
    { 'components/homePage.type.ts': HOME, 'components/view.tsx': view },
    jsxImportSource,
  )
  return found.filter((line) => line.startsWith('components/view.tsx'))
}

describe('the declarations the view editor checks a view against', () => {
  test('are the module a view imports, and the schema it was written for', async () => {
    const { h } = await site()
    const { libs } = await h.json<{ libs: Lib[] }>(EDITOR_TYPES)
    const at = (path: string) => libs.find((lib) => lib.path === path)

    // Where `import type { PageProps } from '@crombolo/crombolo'` lands, by TypeScript's
    // own directory-index lookup.
    expect(at('file:///node_modules/@crombolo/crombolo/index.ts')?.content).toContain(
      "from '@crombolo/render'",
    )
    expect(at('file:///node_modules/@crombolo/render/model.ts')?.content).toContain(
      'export interface PageProps',
    )
    expect(at('file:///node_modules/@crombolo/render/jsx-runtime.ts')?.content).toContain(
      'namespace JSX',
    )

    // The site's types, beside the views that import them.
    expect(at('file:///components/content-types/homePage.type.ts')?.content).toContain(
      'export const homePage',
    )

    // Virtual paths throughout: a disk path would name this machine's checkout
    // and resolve to nothing in the editor.
    for (const lib of libs) expect(lib.path.startsWith('file:///')).toBe(true)
  })

  test('cover every module of each package a view’s types are from, so a new one cannot go missing', async () => {
    const { h } = await site()
    const { libs } = await h.json<{ libs: Lib[] }>(EDITOR_TYPES)
    for (const name of ['crombolo', 'render', 'core', 'common']) {
      const at = `file:///node_modules/@crombolo/${name}/`
      const served = libs
        .filter((lib) => lib.path.startsWith(at))
        .map((lib) => lib.path.slice(at.length))
        .sort()
      const dir = dirname(fileURLToPath(import.meta.resolve(`@crombolo/${name}`)))
      const onDisk = (await readdir(dir, { recursive: true }))
        .filter((file) => file.endsWith('.ts'))
        .sort()
      expect(onDisk).toContain('index.ts')
      expect(served).toEqual(onDisk)
    }
  })

  test('leave the generated types out when the schema does not generate', async () => {
    // Left out rather than empty: a view that imports them then says the file is
    // missing, instead of being checked against types with nothing in them.
    const libs = await editorTypeLibs({
      schemaDir: join(process.cwd(), 'output', 'no-schema-here'),
    })
    expect(libs.some((lib) => lib.path === EDITOR_CONTENT_TYPES)).toBe(false)
    expect(libs.some((lib) => lib.path.endsWith('/model.ts'))).toBe(true)
  })

  test('include React’s DOM types and the CSS types beneath them, which the sources import', async () => {
    const { h } = await site()
    const { libs } = await h.json<{ libs: Lib[] }>(EDITOR_TYPES)
    const at = (path: string) => libs.find((lib) => lib.path === path)?.content
    expect(at('file:///node_modules/@types/react/index.d.ts')).toContain(
      'interface IntrinsicElements',
    )
    expect(at('file:///node_modules/@types/react/global.d.ts')).toBeDefined()
    // An island's own `jsxImportSource`.
    expect(at('file:///node_modules/@types/react/jsx-runtime.d.ts')).toBeDefined()
    expect(at('file:///node_modules/csstype/index.d.ts')).toContain('StandardLonghandProperties')
  })

  test('say which JSX mode the site chose, as its tsconfig does', async () => {
    const { h } = await site()
    expect((await h.json<{ jsxImportSource: string }>(EDITOR_TYPES)).jsxImportSource).toBe(
      '@crombolo/crombolo',
    )
    const siteDir = mkdtempSync(join(process.cwd(), 'output', 'editor-jsx-'))
    dirs.push(siteDir)
    expect(siteJsxImportSource(siteDir)).toBe('@crombolo/crombolo')
    writeFileSync(
      join(siteDir, 'tsconfig.json'),
      '{\n  // upgrading\n  "compilerOptions": { "jsxImportSource": "@crombolo/crombolo/loose" }\n}\n',
    )
    expect(siteJsxImportSource(siteDir)).toBe('@crombolo/crombolo/loose')
    // Anything this package does not serve is checked as the default.
    writeFileSync(
      join(siteDir, 'tsconfig.json'),
      '{ "compilerOptions": { "jsxImportSource": "react" } }',
    )
    expect(siteJsxImportSource(siteDir)).toBe('@crombolo/crombolo')
  })

  test('are fetched again only when they have changed', async () => {
    const { h } = await site()
    const first = await h.call(EDITOR_TYPES)
    const etag = first.headers.get('etag') as string
    expect(first.headers.get('cache-control')).toBe('private, no-cache')
    expect(etag).toMatch(/^"\w+"$/)
    const again = await h.call(EDITOR_TYPES, { headers: { 'if-none-match': etag } })
    expect(again.status).toBe(304)
    expect(await again.text()).toBe('')
    const stale = await h.call(EDITOR_TYPES, { headers: { 'if-none-match': '"other"' } })
    expect(stale.status).toBe(200)
  })

  test('need a session, and only answer a GET', async () => {
    const { h } = await site()
    const anonymous = await h.server.fetch(new Request(`http://localhost${EDITOR_TYPES}`))
    expect(anonymous.status).toBe(401)

    const posted = await h.call(EDITOR_TYPES, { method: 'POST' })
    expect(posted.status).toBe(405)
  })

  test('type a template from its type’s file, as `tsc` does on disk (story 501)', async () => {
    const definition = `import { pageType, textstring } from '@crombolo/crombolo/schema'
export const blogPost = pageType({
  name: 'Blog post',
  properties: { title: { type: textstring, name: 'Title' } },
})
`
    const template = (reads: string) => `import type { PageProps } from '@crombolo/crombolo'
import type { blogPost } from './blogPost.type.ts'
export default function BlogPost({ model }: PageProps<typeof blogPost>) {
  return <h1>{model.value('${reads}')}</h1>
}
`
    const checked = async (reads: string) =>
      (
        await checkedAsServed(await editorTypeLibs({ schemaDir: schemaFiles() }), {
          'components/blogPost.type.ts': definition,
          'components/view.tsx': template(reads),
        })
      ).filter((line) => /components\/(view|blogPost\.type)/.test(line))
    expect(await checked('title')).toEqual([])
    const wrong = await checked('subtitle')
    expect(wrong).toHaveLength(1)
    // The editor's underline says it plainly, from the message TypeScript gives.
    const message = wrong[0]?.replace(/^.*error TS\d+: /, '') ?? ''
    expect(propertyMissing(message, 'Blog post')).toBe("Blog post has no property 'subtitle'.")
    expect(propertyMissing("Cannot find name 'x'.", 'Blog post')).toBeUndefined()
    const quoted = `Argument of type '"subtitle"' is not assignable to parameter of type '"title" | { readonly description: "The site's landing page"; }'.`
    expect(propertyMissing(quoted, 'Home Page')).toBe("Home Page has no property 'subtitle'.")
  }, 60_000)
})

describe('in a workspace (story 1357)', () => {
  const RECIPE = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const recipe = pageType({
  name: 'Recipe',
  properties: { serves: { type: textstring, name: 'Serves' } },
})
`
  const HOME_WITH_INTRO = HOME.replace(
    "name: 'Title' },",
    "name: 'Title' },\n    intro: { type: textstring, name: 'Intro' },",
  )
  const BADGE = `export const Badge = ({ text }: { text: string }) => <b>{text}</b>
`
  const TEMPLATES = {
    'components/content-types/recipe.tsx': `import type { PageProps } from '@crombolo/crombolo'
import { Badge } from '../shared/badge.tsx'
import type { recipe } from './recipe.type.ts'

export default function Recipe({ model }: PageProps<typeof recipe>) {
  return <p>{model.value('serves')}<Badge text="New" /></p>
}
`,
    'components/content-types/homePage.tsx': `import type { PageProps } from '@crombolo/crombolo'
import type { homePage } from './homePage.type.ts'

export default function HomePage({ model }: PageProps<typeof homePage>) {
  return <p>{model.value('intro')}</p>
}
`,
  }

  async function workspaceSite() {
    const schemaDir = schemaFiles()
    const h = await signedInServer({
      config: {
        schemaDir,
        componentsDir: join(schemaDir, '..', 'components'),
        schemaWritable: true,
        workspaces: true,
      },
    })
    open.push(h)
    const opened = await h.post(`${DEFAULT_BACKOFFICE_PATH}/crombolo/api/workspaces`, {
      name: 'Recipes',
    })
    const { key } = (await opened.json()) as { key: string }
    const workspace = await new WorkspaceRepository(h.db).byKey(key)
    const files = new WorkspaceFileRepository(h.db)
    for (const [path, text] of [
      ['content-types/recipe.type.ts', RECIPE],
      ['content-types/homePage.type.ts', HOME_WITH_INTRO],
      ['shared/badge.tsx', BADGE],
    ] as const)
      await files.write(workspace?.id as number, `components/${path}`, text, 'additive')
    const headers = { 'crombolo-workspace': key }
    return { h, headers }
  }

  const libsOf = async (response: Response) => ((await response.json()) as { libs: Lib[] }).libs

  test('a view is checked against the types and components made there, and in Main against Main’s', async () => {
    const { h, headers } = await workspaceSite()
    const there = await libsOf(await h.call(EDITOR_TYPES, { headers }))
    expect(there.find((lib) => lib.path === EDITOR_CONTENT_TYPES)?.content).toContain('serves')
    expect(await checkedAsServed(there, TEMPLATES)).toEqual([])

    const main = await libsOf(await h.call(EDITOR_TYPES))
    expect(JSON.stringify(main)).not.toContain('serves')
    const refused = (await checkedAsServed(main, TEMPLATES)).join('\n')
    expect(refused).toContain('recipe.type.ts')
    expect(refused).toContain('badge.tsx')
    expect(refused).toContain('"intro"')
  }, 60_000)

  test('somebody who may not use it is answered as the forms screen answers them', async () => {
    const { h, headers } = await workspaceSite()
    const made = await h.post(`${V1}/user-group`, {
      name: 'Developers',
      alias: 'developers',
      icon: 'icon-users',
      sections: ['Umb.Section.Content', 'Crombolo.Section.Code'],
      languages: [],
      hasAccessToAllLanguages: true,
      documentRootAccess: true,
      mediaRootAccess: true,
      elementRootAccess: true,
      fallbackPermissions: [],
      permissions: [],
    })
    expect(made.status).toBe(201)
    const other = await signInAsGroup(h, 'developers')
    const forms = await other.call(`${DEFAULT_BACKOFFICE_PATH}/crombolo/api/site-forms/new`, {
      headers,
    })
    const types = await other.call(EDITOR_TYPES, { headers })
    expect(types.status).toBe(404)
    expect([types.status, await types.json()]).toEqual([forms.status, await forms.json()])
    expect((await other.call(EDITOR_TYPES)).status).toBe(200)
  })
})

describe('what a site’s code imports besides the views’ module', () => {
  const ACTION = `import { type ActionContext, Outcome, ok } from '@crombolo/crombolo/routes'

export async function save(form: FormData, { site, member }: ActionContext) {
  const name = String(form.get('name') ?? '')
  if (!name) return Outcome.unprocessableContent([{ field: 'name', message: 'Give a name.' }])
  await member()
  void site()
  return ok({ name })
}
`

  test('an action is checked, its context and answers typed', async () => {
    expect(await typecheck(ACTION)).toEqual([])
    const wrong = await typecheck(
      ACTION.replace('await member()', 'await members()')
        .replace('{ site, member }', '{ site, members }')
        .replace('Outcome.unprocessableContent', 'Outcome.unprocessable'),
    )
    expect(wrong).toHaveLength(2)
    expect(wrong[0]).toContain("'members' does not exist on type")
    expect(wrong[1]).toContain("'unprocessable' does not exist on type")
  }, 60_000)

  test('every entry a component, an action, a browser file or a test imports is found', async () => {
    expect(
      await typecheck(`import { clientAction } from '@crombolo/crombolo/client'
import { cookies } from '@crombolo/crombolo/headers'
import { notFound } from '@crombolo/crombolo/navigation'
import { route } from '@crombolo/crombolo/routes'
import { interceptable, ok, site } from '@crombolo/crombolo/server'
import { intercept } from '@crombolo/crombolo/testing'

export const all = [clientAction, cookies, notFound, route, ok, site, intercept]
export const charge = (id: string) =>
  interceptable('Charge a card', async () => ({ id }), {
    whenIntercepted: ({ scratch }) => scratch.put('charge', id, { id }),
  })
`),
    ).toEqual([])
    const refused = await typecheck(`import { interceptable } from '@crombolo/crombolo/server'
export const charge = () => interceptable('Charge a card', async () => ({ id: 'ch_1' }))
`)
    expect(refused).toHaveLength(1)
  }, 60_000)
})

describe('what a shop or a form is written with (story 760)', () => {
  test.each(['harbourstone', 'crombolo-demo'])(
    'nothing the %s site imports from this CMS is underlined in its components',
    async (name) => {
      const site = join(process.cwd(), 'sites', name)
      const libs = await editorTypeLibs({
        schemaDir: join(site, 'schema'),
        componentsDir: join(site, 'components'),
      })
      const found = await checkedAsServed(libs, {}, siteJsxImportSource(site))
      // Node's own globals are not the editor's to know.
      expect(found.filter((line) => !line.includes("Cannot find name 'process'"))).toEqual([])
    },
    120_000,
  )

  test('a form’s fields are its type’s, and one it does not have is underlined', async () => {
    const libs = await editorTypeLibs({ schemaDir: schemaFiles() })
    const form = (field: string) => ({
      'components/tableBooking.type.ts': `import { formType, textstring } from '@crombolo/crombolo/schema'
export const tableBooking = formType({
  name: 'Table booking',
  properties: { name: { type: textstring, name: 'Name' }, guests: { type: textstring, name: 'Guests' } },
})
`,
      'components/view.tsx': `import { defineForm } from '@crombolo/crombolo'
import { tableBooking } from './tableBooking.type.ts'
export const TableBookings = defineForm(
  { name: 'Table bookings', type: tableBooking },
  ({ fields, submit, sent }) => {
    const known: 'name' | 'guests' = null as unknown as keyof typeof fields
    return sent ? <p>Thank you, {known}</p> : <>{fields.name}{fields.${field}}{submit('Book')}</>
  },
)
`,
    })
    expect(await checkedAsServed(libs, form('guests'))).toEqual([])
    const wrong = await checkedAsServed(libs, form('gusets'))
    expect(wrong).toHaveLength(1)
    expect(wrong[0]).toContain("'gusets' does not exist on type")
  }, 120_000)
})

describe('a view’s relative imports', () => {
  const componentsDir = () => {
    const dir = mkdtempSync(join(process.cwd(), 'output', 'editor-views-'))
    dirs.push(dir)
    mkdirSync(join(dir, 'shared'))
    writeFileSync(join(dir, 'shared', 'layout.tsx'), 'export const Layout = () => null\n')
    writeFileSync(join(dir, 'notes.md'), 'not a view\n')
    return dir
  }

  test('land on the site’s views, at the paths they have on disk', async () => {
    const libs = await editorTypeLibs({ schemaDir: schemaFiles(), componentsDir: componentsDir() })
    const ours = libs.filter((lib) => lib.path.startsWith('file:///components/'))
    expect(ours).toEqual([
      {
        path: 'file:///components/shared/layout.tsx',
        content: 'export const Layout = () => null\n',
      },
    ])
  })

  test('carry the site’s forms, beside their components, so a component can import its form for its types (527)', async () => {
    const schemaDir = schemaFiles()
    mkdirSync(join(schemaDir, '..', 'components', 'forms', 'support'), { recursive: true })
    writeFileSync(
      join(schemaDir, '..', 'components', 'forms', 'support', 'contactUs.form.ts'),
      'export const contactUs = 1\n',
    )
    const libs = await editorTypeLibs({
      schemaDir,
      componentsDir: join(schemaDir, '..', 'components'),
    })
    expect(libs.filter((lib) => lib.path.startsWith('file:///components/forms/'))).toEqual([
      {
        path: 'file:///components/forms/support/contactUs.form.ts',
        content: 'export const contactUs = 1\n',
      },
    ])
  })

  test('resolve because a view opens in its own folder', () => {
    expect(folderOf('/pages/homePage.tsx')).toBe('/pages')
    expect(folderOf('pages/homePage.tsx')).toBe('/pages')
    expect(folderOf('/pages/deep/homePage.tsx')).toBe('/pages/deep')
    expect(folderOf('/homePage.tsx')).toBe('')
    expect(folderOf(undefined)).toBe('')
  })
})

describe('a module in the editor', () => {
  test('opens as .ts, so its generics are not read as JSX', () => {
    expect(modelExtension('/shared/dates.ts')).toBe('.ts')
    expect(modelExtension('/shared/layout.tsx')).toBe('.tsx')
    expect(modelExtension(undefined)).toBe('.tsx')
  })

  test('being created knows its folder and kind from the address', () => {
    const at = '/crombolo/section/settings/workspace/partial-view/create/parent'
    expect(fileBeingCreated(`${at}/partial-view-root/null`)).toBe('/new.tsx')
    expect(fileBeingCreated(`${at}/partial-view-root/null/module`)).toBe('/new.ts')
    expect(fileBeingCreated(`${at}/partial-view-folder/%2Fshared/module`)).toBe('/shared/new.ts')
    expect(
      fileBeingCreated('/crombolo/section/settings/workspace/partial-view/edit/x'),
    ).toBeUndefined()
  })
})

describe('the editor configuration', () => {
  test('is enough to check a view, according to the compiler the repo uses', async () => {
    // The endpoint and the options are only worth having if a view built from
    // them type-checks, so this lays the declarations out the way the editor
    // does and asks `tsc`. It covers what nothing else can: that a bare
    // `@crombolo/crombolo` resolves to the served module, that `jsxImportSource` reaches
    // the JSX namespace so a tag is legal at all, and that a view reads its type's file.
    expect(
      await typecheck(`import type { PageProps } from '@crombolo/crombolo'
import type { homePage } from './homePage.type.ts'

export default function Template({ model }: PageProps<typeof homePage>) {
  const title: string | undefined = model.value('title')
  return (
    <div>
      <h1>{title}</h1>
    </div>
  )
}
`),
    ).toEqual([])
  })

  test('types a page by its type, built-in compositions included', async () => {
    expect(
      await typecheck(`import { type PageProps, type PublishedContent, SeoHead } from '@crombolo/crombolo'
import type { homePage } from './homePage.type.ts'

function Crumb({ page }: { page: PublishedContent }) {
  const untyped: unknown = page.value('anything')
  return <span>{page.name}{untyped ? '' : ''}</span>
}

export default function Template(props: PageProps<typeof homePage>) {
  const { model, nav } = props
  const title: string | undefined = model.value('title')
  const hidden: boolean | undefined = model.value('seoNoindex')
  return (
    <html>
      <head><SeoHead {...props} /></head>
      <body>
        <h1>{title ?? model.name}</h1>
        <Crumb page={model} />
        {hidden ? null : nav.children(model).map((child) => <a href={child.url}>{child.name}</a>)}
      </body>
    </html>
  )
}
`),
    ).toEqual([])
  })

  test('and refuses a property the type does not have, or the wrong type for one', async () => {
    const errors = await typecheck(`import type { PageProps } from '@crombolo/crombolo'
import type { homePage } from './homePage.type.ts'

export function Untyped({ model }: PageProps) {
  const still: number = model.value('anything')
  return <p>{still}</p>
}

export default function Template({ model }: PageProps<typeof homePage>) {
  const count: number = model.value('title')
  return <h1>{model.text('titel')}</h1>
}
`)
    expect(errors.join('\n')).toContain(
      `Argument of type '"titel"' is not assignable to parameter of type`,
    )
    expect(errors.join('\n')).toContain(
      "Type 'string | undefined' is not assignable to type 'number'",
    )
    // An untyped page still reads as unknown, not any.
    expect(errors.join('\n')).toContain("Type 'unknown' is not assignable to type 'number'")
  })

  test('checks each tag’s attributes, and accepts how HTML spells them', async () => {
    expect(
      await typecheck(`import type { Child } from '@crombolo/crombolo'

declare module '@crombolo/crombolo' {
  interface ExtraAttributes {
    popoverx?: 'auto' | 'manual'
  }
}

export default function Template() {
  return (
    <html lang="en">
      <head>
        <meta charset="utf-8" />
      </head>
      <body class="page" data-open={false} aria-hidden={true} hx-get="/more">
        <label for="q">Search</label>
        <input id="q" tabindex={1} readonly maxLength={20} value={null} />
        <my-widget any-attribute="x" />
        <div style={{ marginTop: 4, '--gap': 2, color: null }} popoverx="auto" />
        <select multiple value={['a']}>
          <option value="a">A</option>
        </select>
        <p>{Promise.resolve('later') as Child}</p>
      </body>
    </html>
  )
}
`),
    ).toEqual([])
  })

  test('and reports a misspelt attribute, a wrong value, a handler, or text methods on markup', async () => {
    const errors = (
      await typecheck(`export const a = <a herf="/x">x</a>
export const b = <input tabIndex="first" />
export const c = <div style={{ colour: 'red' }} />
export const d = <button type="button" onClick={() => {}}>Go</button>
export const e = (<b>x</b>).toUpperCase()
`)
    ).join('\n')
    expect(errors).toContain("Type '{ herf: string; children: string; }' is not assignable")
    expect(errors).toContain("Type 'string' is not assignable to type 'number'")
    expect(errors).toContain("'colour' does not exist in type 'CSSProperties'")
    expect(errors).toContain("Type '() => void' is not assignable to type 'never'")
    expect(errors).toContain("Property 'toUpperCase' does not exist on type 'Html'")
  })

  test('in loose mode, accepts any attribute, as before', async () => {
    expect(
      await typecheck(
        `export default function Template() {
  const text: string = <b>bold</b>
  return <a herf="/x" tabIndex="first">{text}</a>
}
`,
        '@crombolo/crombolo/loose',
      ),
    ).toEqual([])
  })

  test('types usePage() by the page’s interface, and a Provider’s children as a function', async () => {
    const errors = (
      await typecheck(`import { createContext, usePage, useContext } from '@crombolo/crombolo'
import type { PropertiesOfType } from '@crombolo/crombolo/schema'
import type { homePage } from './homePage.type.ts'

type HomePage = PropertiesOfType<typeof homePage>

const Theme = createContext('light')

function Heading() {
  const title: string | undefined = usePage<HomePage>().model.value('title')
  return <h1 class={useContext(Theme)}>{title}</h1>
}

export const fine = <Theme.Provider value="dark">{() => <Heading />}</Theme.Provider>
export const plain = <Theme.Provider value="dark"><Heading /></Theme.Provider>
export const wrong = <Theme value={3}>{() => <Heading />}</Theme>
export const typo = () => usePage<HomePage>().model.text('titel')
`)
    ).join('\n')
    expect(errors).toContain("Type 'Html' is not assignable to type '() => Child'")
    expect(errors).toContain("Type 'number' is not assignable to type 'string'")
    expect(errors).toContain(`Argument of type '"titel"' is not assignable`)
    // Those three, and nothing from the lines written as intended.
    expect(errors.split('\n')).toHaveLength(3)
  })

  test('and reports a real mistake, rather than passing everything', async () => {
    const errors = await typecheck(`import type { PageProps } from '@crombolo/crombolo'

export default function Template({ model }: PageProps) {
  return <h1>{model.nosuchthing()}</h1>
}
`)
    expect(errors.join('\n')).toContain("Property 'nosuchthing' does not exist")
  })

  test('reaches the TypeScript service where this monaco actually keeps it', async () => {
    // The one thing a source-level guard cannot know, and the one that went
    // wrong: the vendored bundle exports each language service as a top-level
    // namespace (`monaco.typescript`), not under `languages`. Configured against
    // the wrong one, the service is never set up and a view is shown as a page
    // of syntax errors — so the bundle is asked here instead of assumed.
    const bundle = await Bun.file(
      'packages/backoffice-dist/dist/external/monaco-editor/index.js',
    ).text()
    // `typescript` sits in the export map wherever upstream's key order puts it:
    // anchoring on `{` alone broke on the release that added an `lsp` namespace
    // in front of it, which is a rename of nothing and must not fail a test.
    const namespace = /[{,]\s*typescript:\s*\(\)\s*=>\s*(\w+)/.exec(bundle)
    expect(namespace).not.toBeNull()
    // And the names the configuration destructures off it. The declaration is
    // searched for rather than sliced at a guessed offset: an anchor that is not
    // found otherwise reads the end of the file, and every name below then fails
    // for a reason that has nothing to do with the names.
    const declaration = new RegExp(`\\b${namespace?.[1]}\\s*=\\s*\\{\\s*\\}`).exec(bundle)
    expect(declaration, `${namespace?.[1]} is not declared as a namespace object`).not.toBeNull()
    const exports = bundle.slice(declaration?.index ?? 0, (declaration?.index ?? 0) + 600)
    for (const name of ['typescriptDefaults', 'ScriptTarget', 'ModuleKind', 'JsxEmit']) {
      expect(exports).toContain(`${name}:`)
    }

    const editors = await source('plugin/tsx-editors.js')
    expect(editors).toContain('monaco.typescript ?? monaco.languages?.typescript')
  })

  test('says so in the console when it cannot configure the dialect', async () => {
    const editors = await source('plugin/tsx-editors.js')
    // The first failure was silent, which is why it reached a person rather than
    // a test: the browser suite fails on a console error, so this is what makes
    // the next one fail a test instead.
    expect(editors).toContain('console.error(')
    // And a view is left as plain text rather than as TypeScript that cannot
    // read JSX, which is what underlines every tag.
    expect(editors).toContain("setModelLanguage(created, 'plaintext')")
    // Types that do not arrive are the same trap by another route: nothing
    // resolves, so there is no `JSX.IntrinsicElements` and every tag reds out.
    // Checking is turned off instead, and the dialect itself still works.
    expect(editors).toContain('noSemanticValidation: libs.length === 0')
  })
})
