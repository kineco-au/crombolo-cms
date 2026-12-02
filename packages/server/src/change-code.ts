/**
 * Which of a change's files are code (story 481): templates, the files the site reads as
 * it starts, a stylesheet that loads a module, and a module a stylesheet loads. Applying
 * any of them needs Install code. docs/remote-protocol.md.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join, resolve, sep } from 'node:path'
import type { ChangeBundle } from '@crombolo/transfer'
import type { CromboloConfig } from './config.ts'
import { fileAreasOf } from './workspace-schema.ts'

const MODULE_RULE = /@(?:plugin|config)\s+(["'])([^"'\n]+)\1/g
const STYLESHEETS = 'stylesheets/'

/** The modules a stylesheet's `@plugin` and `@config` lines name, which the compiler imports. */
export function stylesheetModules(css: string): string[] {
  return [...css.matchAll(MODULE_RULE)].map((found) => found[2] as string)
}

/** Every stylesheet under a folder, dot folders and packages left out. */
export function stylesheetsIn(dir: string): string[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name.startsWith('.') || entry.name === 'node_modules') return []
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return stylesheetsIn(path)
    return entry.name.toLowerCase().endsWith('.css') ? [path] : []
  })
}

/** Whether a file is the module a line names: itself, with an extension, or its folder's index. */
export const namesModule = (module: string, file: string) =>
  file === module || file.startsWith(`${module}.`) || file.startsWith(`${module}${sep}`)

/** Where the modules named in the site's own files would be, for stylesheets by their place. */
export const moduleFilesOf = (sheets: ReadonlyMap<string, string>): string[] =>
  [...sheets].flatMap(([path, css]) =>
    stylesheetModules(css)
      .filter((id) => id.startsWith('.') || id.startsWith('/'))
      .map((id) => resolve(dirname(path), id)),
  )

/** The change's files that are code here, by their paths in it. */
export function codeFilesOf(change: ChangeBundle, config: CromboloConfig): string[] {
  const areas = fileAreasOf(config)
  const placed = change.files.flatMap((file) => {
    const area = areas.find((a) => file.path.startsWith(a.prefix))
    return area
      ? [{ file, at: resolve(area.dir, ...file.path.slice(area.prefix.length).split('/')) }]
      : []
  })
  // Each stylesheet as it would be: the site's, with the change's laid over them.
  const sheets = new Map<string, string>()
  for (const path of stylesheetsIn(resolve(config.stylesheetsDir)))
    sheets.set(path, readFileSync(path, 'utf8'))
  for (const { file, at } of placed)
    if (file.path.startsWith(STYLESHEETS) && file.after !== null) sheets.set(at, file.after)
  const modules = moduleFilesOf(sheets)
  return change.files
    .filter((file) => {
      if (file.path.startsWith('components/') || file.path.startsWith('site/')) return true
      if (file.path.startsWith(STYLESHEETS) && stylesheetModules(file.after ?? '').length > 0)
        return true
      const at = placed.find((p) => p.file === file)?.at
      return at !== undefined && modules.some((module) => namesModule(module, at))
    })
    .map((file) => file.path)
}
