/**
 * A renamed type's template is renamed with it (story 498): the file of the old
 * name becomes the file of the new one, in the same folder.
 */
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { templatesIn } from '@crombolo/render'

/** A file a rename writes; null removes it. */
export interface TemplateRenameEdit {
  file: string
  next: string | null
}

/** Thrown when the new name's template is already there. */
export class TemplateRenameClash extends Error {}

/**
 * What the template imports from its type's definition keeps the name the
 * template uses, from the file's new name: `{ article as blogPost }`.
 */
export function followTypeRename(text: string, from: string, to: string): string {
  const escaped = from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const importOf = new RegExp(
    `(import\\s+(?:type\\s+)?\\{)([^}]*)(\\}\\s+from\\s+['"])(\\.\\/)${escaped}(\\.type\\.ts)?(['"])`,
    'g',
  )
  return text.replace(importOf, (_all, open, names: string, mid, dot, ext, quote) => {
    const renamed = names.replace(
      new RegExp(`(^|[\\s,])(type\\s+)?${escaped}(?=\\s*(?:,|$))`, 'g'),
      (_m, lead, type) => `${lead}${type ?? ''}${to} as ${from}`,
    )
    return `${open}${renamed}${mid}${dot}${to}${ext ?? ''}${quote}`
  })
}

/** The edits that move a type's template to its new name; none when it has no template. */
export function templateRenameEdits(
  componentsDir: string,
  type: { isElement: boolean },
  from: string,
  to: string,
): TemplateRenameEdit[] {
  if (from === to) return []
  const kind = type.isElement ? 'block' : 'page'
  const alias = templatesIn(componentsDir, kind).get(from)
  if (!alias) return []
  const file = join(componentsDir, `${alias}.tsx`)
  const target = join(dirname(file), `${to}.tsx`)
  if (existsSync(target)) throw new TemplateRenameClash(`there is already a template named "${to}"`)
  return [
    { file, next: null },
    { file: target, next: followTypeRename(readFileSync(file, 'utf8'), from, to) },
  ]
}
