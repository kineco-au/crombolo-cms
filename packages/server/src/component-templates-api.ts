/**
 * `<backoffice>/crombolo/api/templates` (outside the contract): every component
 * on disk, with the key it answers to where it is a page type's template (story
 * 498). Nothing is registered: a template is the file of its type's name.
 */
import type { Principal } from '@crombolo/api-management'
import { typeTemplateKey } from '@crombolo/core'
import { ContentTypeRepository, type Db } from '@crombolo/data'
import { templatesIn } from '@crombolo/render'
import { listComponents } from './components.ts'

export interface ComponentTemplate {
  alias: string
  /** The template's key, or null for a component no template row names yet. */
  id: string | null
  /** The extension that renders it, by name, when one does (story 312). */
  extension?: string
}

/**
 * Every component on disk, every extension's, and every template row, joined by
 * alias, by alias. The site's own file wins over an extension's of the same alias. Pure.
 */
export function componentTemplates(
  onDisk: readonly string[],
  rows: readonly { key: string; alias: string }[],
  extensions: readonly { alias: string; extension: string }[] = [],
): ComponentTemplate[] {
  const keys = new Map(rows.map((row) => [row.alias, row.key]))
  const files = new Set(onDisk)
  const owners = new Map(
    extensions
      .filter((entry) => !files.has(entry.alias))
      .map((entry) => [entry.alias, entry.extension]),
  )
  const aliases = new Set([...onDisk, ...owners.keys(), ...rows.map((row) => row.alias)])
  return [...aliases].sort().map((alias) => {
    const extension = owners.get(alias)
    return { alias, id: keys.get(alias) ?? null, ...(extension ? { extension } : {}) }
  })
}

export async function handleComponentTemplates(
  request: Request,
  principal: Principal,
  options: {
    db: Db
    componentsDir: string
    /** The extensions' components, read-only, each with its extension's name. */
    extensionComponents?: () => readonly { alias: string; extension: string }[]
  },
): Promise<Response> {
  const onDisk = listComponents(options.componentsDir).map((file) => file.alias)
  const extensions = options.extensionComponents?.() ?? []

  if (request.method === 'GET') {
    // Story 498: a template is its page type's, so it answers to a key made from the type's.
    const files = templatesIn(options.componentsDir, 'page')
    const rows = (await new ContentTypeRepository(options.db).all()).flatMap((type) => {
      const alias = type.isElement ? undefined : files.get(type.alias)
      return alias ? [{ key: typeTemplateKey(type.key), alias }] : []
    })
    return Response.json({ items: componentTemplates(onDisk, rows, extensions) })
  }
  void principal
  return new Response('Method Not Allowed', { status: 405 })
}
