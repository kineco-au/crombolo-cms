/**
 * A type's template is the file of its name (story 498) under `content-types/`
 * (story 520), in whatever sub-folder its definition sits in; a form's component
 * likewise under `forms/` (story 096).
 */
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { holdsModules, SHOP_TEMPLATE_ALIASES } from '@crombolo/core'

/** The folder each kind of template is kept under: a form's component under `forms/` (story 096). */
export const TEMPLATE_DIRS = { type: 'content-types', form: 'forms' } as const

export type TemplateKind = keyof typeof TEMPLATE_DIRS

const NAME = /^([A-Za-z0-9_-]+)\.tsx$/
/** Any folder but a hidden one, or one of packages: what it may be called is asked where it is named (story 1004). */
const isRead = (folder: string) =>
  holdsModules(folder) && !folder.startsWith('.') && folder !== 'node_modules'

/** Stories 570, 738: a catalogue's product template and a cart's order are named by their folder too. */
const typeNamed = (folder: string | undefined, name: string) =>
  SHOP_TEMPLATE_ALIASES.includes(`${folder}/${name}`) ? `${folder}/${name}` : name

/**
 * Every template of a kind under a components folder, by the type alias it
 * draws, as the alias it is loaded by (`content-types/blog/blogPost`). Where two files
 * share a name the first in path order is kept; `duplicateTemplates` names them.
 */
export function templatesIn(componentsDir: string, kind: TemplateKind): Map<string, string> {
  const found = new Map<string, string>()
  for (const [name, aliases] of allTemplates(componentsDir, kind))
    found.set(name, aliases[0] as string)
  return found
}

/** The type alias a file under `content-types/` draws by its name, given its path in `components/`. */
export function templateTypeOf(path: string): string | undefined {
  const parts = path.split('/')
  const file = parts.pop() as string
  const [root, ...folders] = parts
  if (root !== TEMPLATE_DIRS.type || !folders.every(isRead)) return undefined
  const name = NAME.exec(file)?.[1]
  return name === undefined ? undefined : typeNamed(parts.at(-1), name)
}

/** Type aliases with more than one template file, with each file's alias. */
export function duplicateTemplates(
  componentsDir: string,
  kind: TemplateKind,
): Array<{ type: string; aliases: string[] }> {
  return [...allTemplates(componentsDir, kind)]
    .filter(([, aliases]) => aliases.length > 1)
    .map(([type, aliases]) => ({ type, aliases }))
}

function allTemplates(componentsDir: string, kind: TemplateKind): Map<string, string[]> {
  const found = new Map<string, string[]>()
  const walk = (dir: string, alias: string) => {
    if (!existsSync(dir)) return
    const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
      a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
    )
    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (isRead(entry.name)) walk(join(dir, entry.name), `${alias}/${entry.name}`)
        continue
      }
      const name = NAME.exec(entry.name)?.[1]
      if (!name) continue
      const type = typeNamed(alias.split('/').at(-1), name)
      found.set(type, [...(found.get(type) ?? []), `${alias}/${name}`])
    }
  }
  walk(join(componentsDir, TEMPLATE_DIRS[kind]), TEMPLATE_DIRS[kind])
  return found
}
