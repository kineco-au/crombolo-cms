/**
 * The declarations the backoffice's view editor loads into monaco, so a view is
 * checked in the editor against the same types `tsc` checks it against on disk.
 *
 * Nothing here is generated from the types: `@crombolo/crombolo` ships its own
 * sources, as do the packages it re-exports to a view, `render`, `core` and `common`,
 * so they are served as they are and cannot drift — with React's DOM types and the CSS
 * types under them, which the sources import for each tag's attributes. What only
 * `@crombolo/server` or `@crombolo/data` holds is found and untyped. The one
 * generated file is the schema's `content-types.d.ts`, read fresh on every
 * request so a content type added a minute ago is already in the editor.
 */

import { existsSync, readFileSync } from 'node:fs'
import { readdir, readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, join, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { intendedTypes } from './models-builder.ts'

/** A file in the editor's virtual file system. `path` is a URL, not a disk path. */
export interface EditorTypeLib {
  path: string
  content: string
}

/**
 * Where `import … from '@crombolo/crombolo'` lands, by TypeScript's own directory-index
 * lookup: no import map and no `paths` entry, because the editor's compiler
 * options have neither a base URL nor a working directory to resolve against. Each
 * package's entries are files of the same names, so `@crombolo/crombolo/server` is found too.
 */
const PACKAGES_DIR = 'file:///node_modules/@crombolo'

/** `@crombolo/crombolo`, where this package cannot find it: what a view is written with, untyped by a form's type. */
const WITHOUT_CROMBOLO: Readonly<Record<string, string>> = {
  'index.ts': "export * from '@crombolo/render'\nexport type * from '@crombolo/core'\n",
  'headers.ts': "export * from '@crombolo/render/headers'\n",
  'navigation.ts': "export * from '@crombolo/render/navigation'\n",
  'jsx-runtime.ts': "export * from '@crombolo/render/jsx-runtime'\n",
  'loose/jsx-runtime.ts': "export * from '@crombolo/render/loose/jsx-runtime'\n",
}

/**
 * The generated types, at the depth they sit on disk. A view is opened under
 * `components/`, so `../schema/content-types.d.ts` resolves in the editor exactly as
 * it does in the site.
 */
export const EDITOR_CONTENT_TYPES = 'file:///schema/content-types.d.ts'

/** The site's `components/`, which a view is opened inside at its own depth. */
const EDITOR_COMPONENTS = 'file:///components'

/** Where the render sources' `import type … from 'react'` lands, by TypeScript's `@types` lookup. */
const REACT_TYPES_DIR = 'file:///node_modules/@types/react'
/** Where React's own `import … from 'csstype'` lands. */
const CSSTYPE_DIR = 'file:///node_modules/csstype'

/** The JSX modes a site may choose, by the `jsxImportSource` that selects each. */
export const JSX_IMPORT_SOURCES = ['@crombolo/crombolo', '@crombolo/crombolo/loose'] as const
export type JsxImportSource = (typeof JSX_IMPORT_SOURCES)[number]

let cached: Promise<EditorTypeLib[]> | undefined

/** The packages' sources, read where each is installed, and the type packages they import. */
function moduleLibs(): Promise<EditorTypeLib[]> {
  cached ??= (async () => {
    const dir = dirname(fileURLToPath(import.meta.resolve('@crombolo/render')))
    const sources = async (from: string, name: string) =>
      Promise.all(
        (await readdir(from, { recursive: true }))
          .filter((file) => file.endsWith('.ts'))
          .sort()
          .map(async (file) => ({
            path: `${PACKAGES_DIR}/${name}/${file.split(sep).join('/')}`,
            content: await readFile(join(from, file), 'utf8'),
          })),
      )
    // Resolved from the render package, as its own `import type` resolves them.
    const beside = createRequire(join(dir, 'index.ts'))
    const reactDir = dirname(beside.resolve('@types/react/package.json'))
    const cssDir = dirname(
      createRequire(join(reactDir, 'index.d.ts')).resolve('csstype/package.json'),
    )
    const declaration = async (from: string, name: string, to: string) => ({
      path: `${to}/${name}`,
      content: await readFile(join(from, name), 'utf8'),
    })
    // Found where the site installed it: `@crombolo/crombolo` depends on this package, not the reverse.
    const crombolo = async () => {
      try {
        return await sources(
          dirname(fileURLToPath(import.meta.resolve('@crombolo/crombolo'))),
          'crombolo',
        )
      } catch {
        return Object.entries(WITHOUT_CROMBOLO).map(([file, content]) => ({
          path: `${PACKAGES_DIR}/crombolo/${file}`,
          content,
        }))
      }
    }
    return [
      ...(await crombolo()),
      ...(await sources(dir, 'render')),
      ...(await sources(dirname(beside.resolve('@crombolo/core')), 'core')),
      ...(await sources(dirname(beside.resolve('@crombolo/common')), 'common')),
      await declaration(reactDir, 'index.d.ts', REACT_TYPES_DIR),
      await declaration(reactDir, 'global.d.ts', REACT_TYPES_DIR),
      await declaration(reactDir, 'jsx-runtime.d.ts', REACT_TYPES_DIR),
      await declaration(cssDir, 'index.d.ts', CSSTYPE_DIR),
    ]
  })()
  return cached
}

/**
 * The JSX mode the site's `tsconfig.json` chooses, so the editor checks a view
 * as `tsc` would. Read leniently, since a tsconfig may carry comments; anything
 * other than a mode this package serves is the default.
 */
export function siteJsxImportSource(siteDir: string): JsxImportSource {
  const file = join(siteDir, 'tsconfig.json')
  if (!existsSync(file)) return '@crombolo/crombolo'
  const found = /"jsxImportSource"\s*:\s*"([^"]+)"/.exec(readFileSync(file, 'utf8'))?.[1]
  return (JSX_IMPORT_SOURCES as readonly string[]).includes(found ?? '')
    ? (found as JsxImportSource)
    : '@crombolo/crombolo'
}

const isView = (file: string) => /\.tsx?$/.test(file)

/** The site's views, where a view's relative imports land: `../shared/layout.tsx`. */
async function viewLibs(componentsDir: string): Promise<EditorTypeLib[]> {
  if (!existsSync(componentsDir)) return []
  const files = await readdir(componentsDir, { recursive: true })
  return Promise.all(
    files
      .filter(isView)
      .sort()
      .map(async (file) => ({
        path: `${EDITOR_COMPONENTS}/${file.split(sep).join('/')}`,
        content: await readFile(join(componentsDir, file), 'utf8'),
      })),
  )
}

/** The same of a workspace's views, by path under `components/`. */
const heldViewLibs = (held: ReadonlyMap<string, string>): EditorTypeLib[] =>
  [...held]
    .filter(([file]) => isView(file))
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([file, content]) => ({ path: `${EDITOR_COMPONENTS}/${file}`, content }))

export async function editorTypeLibs(options: {
  schemaDir: string
  componentsDir?: string
  /** A workspace's components, by path under `components/`, in place of those on disk. */
  components?: ReadonlyMap<string, string>
}): Promise<EditorTypeLib[]> {
  const views = async () => {
    if (options.components) return heldViewLibs(options.components)
    return options.componentsDir ? viewLibs(options.componentsDir) : []
  }
  const libs = [...(await moduleLibs()), ...(await views())]
  const intended = intendedTypes(options.schemaDir, options.componentsDir)
  // Left out rather than stubbed when the schema does not generate: a view that
  // imports it then says the file is missing, which is true, instead of being
  // checked against types that silently have nothing in them.
  if ('types' in intended) libs.push({ path: EDITOR_CONTENT_TYPES, content: intended.types })
  return libs
}
