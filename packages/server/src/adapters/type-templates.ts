/**
 * A page type's template (story 498): the file of the type's name, with no
 * record of its own. The Management API's template routes read and write that
 * file through the components port, so a write lands in the workspace the
 * request names and is recorded as a change like any other file's.
 */

import { existsSync } from 'node:fs'
import type { FileResult, FileSystemPort, Principal, TemplatePort } from '@crombolo/api-management'
import {
  type ComponentModel,
  type ContentTypeAggregate,
  type Page,
  type SkipTake,
  type TreeItem,
  typeTemplateKey,
} from '@crombolo/core'
import { ContentTypeRepository, type Db, type WorkspaceScope } from '@crombolo/data'
import { templatesIn } from '@crombolo/render'
import {
  blockScaffold,
  definedBeside,
  loadSchemaDirectory,
  templateAliasFor,
  viewScaffold,
} from '@crombolo/schema'
import { fromBackofficeTemplate, scaffoldTemplate } from './content.ts'

export interface TypeTemplateFilesOptions {
  schemaDir: string
  componentsDir: string
  /** The components, by path: the workspace's own when the request names one. */
  components: FileSystemPort
  /** Told after a write, so what is served is looked at again. */
  onChange?: (alias: string) => void | Promise<void>
  readOnly?: boolean
}

/** The files page types' templates are kept in. */
export interface TypeTemplateFiles {
  readOnly: boolean
  /** The path of a type's template: where it is, else where a new one goes. */
  pathOf(type: { alias: string; isElement: boolean }): string
  read(type: { alias: string; isElement: boolean }): Promise<string | undefined>
  write(
    type: { alias: string; isElement: boolean },
    content: string,
    by?: string,
  ): Promise<FileResult>
  remove(type: { alias: string; isElement: boolean }, by?: string): Promise<FileResult>
  /** What a new template starts as: what `crombolo components new` writes (story 501). */
  scaffold(type: { alias: string; isElement: boolean; name: string }): string
}

export function createTypeTemplateFiles(options: TypeTemplateFilesOptions): TypeTemplateFiles {
  const { components } = options
  const aliasOf = (type: { alias: string; isElement: boolean }) =>
    templatesIn(options.componentsDir, 'type').get(type.alias) ??
    templateAliasFor(
      loadSchemaDirectory(options.schemaDir, { componentsDir: options.componentsDir }),
      type,
    )
  const pathOf = (type: { alias: string; isElement: boolean }) => `/${aliasOf(type)}.tsx`

  /** Makes the folders a new file sits in, then the file. */
  const create = async (path: string, content: string, by?: string): Promise<FileResult> => {
    const segments = path.split('/').filter(Boolean)
    const name = segments.pop() as string
    for (let depth = 1; depth <= segments.length; depth++) {
      const folder = `/${segments.slice(0, depth).join('/')}`
      if (await components.entry(folder)) continue
      const parent = depth === 1 ? null : `/${segments.slice(0, depth - 1).join('/')}`
      const made = await components.createFolder(parent, segments[depth - 1] as string)
      // A workspace keeps no folders of its own: its files are named by their whole path.
      if (!made.ok && made.status !== 'AlreadyExists') break
    }
    return components.create(
      segments.length > 0 ? `/${segments.join('/')}` : null,
      name,
      content,
      by,
    )
  }

  return {
    readOnly: options.readOnly === true,
    pathOf,
    async read(type) {
      return (await components.read(pathOf(type)))?.content
    },
    async write(type, content, by) {
      const path = pathOf(type)
      const there = await components.read(path)
      const result = there
        ? await components.update(path, content, by)
        : await create(path, content, by)
      if (result.ok) await options.onChange?.(aliasOf(type))
      return result
    },
    async remove(type, by) {
      const result = await components.delete(pathOf(type), by)
      if (result.ok) await options.onChange?.(aliasOf(type))
      return result
    },
    scaffold(type) {
      const site = existsSync(options.schemaDir)
        ? loadSchemaDirectory(options.schemaDir, { componentsDir: options.componentsDir })
        : undefined
      const model = site?.set.contentTypes.find((candidate) => candidate.alias === type.alias)
      if (!site || !model) return scaffoldTemplate(type.name, type.alias)
      const beside = { beside: definedBeside(site, model) }
      return model.isElement ? blockScaffold(model, beside) : viewScaffold(model, beside)
    },
  }
}

export function createTypeTemplatePort(
  db: Db,
  site: TypeTemplateFiles,
  /** Where the request names a workspace: `use` run on its own files; in Main, on the site's. */
  inPlace: <T>(
    use: (files: TypeTemplateFiles, workspace?: WorkspaceScope) => Promise<T>,
  ) => Promise<T> = (use) => use(site),
): TemplatePort {
  const typesOf = async (workspace?: WorkspaceScope) =>
    (await new ContentTypeRepository(db, { workspace }).all()).filter((type) => !type.isElement)

  const modelOf = async (
    files: TypeTemplateFiles,
    type: ContentTypeAggregate,
  ): Promise<ComponentModel | undefined> => {
    const content = await files.read(type)
    return content === undefined
      ? undefined
      : {
          key: typeTemplateKey(type.key),
          name: type.name,
          alias: type.alias,
          content,
          masterKey: null,
        }
  }
  const all = () =>
    inPlace(async (files, workspace) => {
      const found: ComponentModel[] = []
      for (const type of await typesOf(workspace)) {
        const model = await modelOf(files, type)
        if (model) found.push(model)
      }
      return found.sort((a, b) => a.name.localeCompare(b.name))
    })
  const keyed = (types: readonly ContentTypeAggregate[], key: string) =>
    types.find((type) => typeTemplateKey(type.key) === key.toLowerCase())
  const toItem = (model: ComponentModel): TreeItem => ({
    key: model.key,
    name: model.name,
    hasChildren: false,
    parentKey: null,
    icon: 'icon-layout',
    isFolder: false,
  })
  const pageOf = <T>(items: T[], paging: SkipTake): Page<T> => ({
    total: items.length,
    items: items.slice(paging.skip, paging.skip + paging.take),
  })

  return {
    readOnly: site.readOnly,
    byKey: (key) =>
      inPlace(async (files, workspace) => {
        const type = keyed(await typesOf(workspace), key)
        return type ? modelOf(files, type) : undefined
      }),
    save: (model: ComponentModel, principal: Principal) =>
      inPlace(async (files, workspace) => {
        const types = await typesOf(workspace)
        // An existing one is found by its key; a new one names its page type by alias.
        const type =
          keyed(types, model.key) ?? types.find((candidate) => candidate.alias === model.alias)
        if (!type)
          return {
            refused: `There is no page type "${model.alias}". A template draws the page type of its name.`,
          }
        const content = fromBackofficeTemplate(
          model.content ?? files.scaffold(type),
          type.name,
          type.alias,
        )
        const written = await files.write(type, content, principal.id)
        if (!written.ok) return { refused: written.detail ?? 'The template could not be written.' }
        return { key: typeTemplateKey(type.key), name: type.name, alias: type.alias, content }
      }),
    remove: (key, principal) =>
      inPlace(async (files, workspace) => {
        const type = keyed(await typesOf(workspace), key)
        if (!type || (await files.read(type)) === undefined) return false
        return (await files.remove(type, principal.id)).ok
      }),
    scaffold: scaffoldTemplate,

    async root(paging) {
      return pageOf((await all()).map(toItem), paging)
    },
    async children(_parentKey, paging) {
      return pageOf<TreeItem>([], paging)
    },
    async ancestors() {
      return []
    },
    async siblings(target, before, after) {
      const group = await all()
      const index = group.findIndex((model) => model.key === target)
      if (index < 0) return undefined
      const start = Math.max(0, index - before)
      const end = Math.min(group.length, index + after + 1)
      return {
        items: group.slice(start, end).map(toItem),
        totalBefore: start,
        totalAfter: group.length - end,
      }
    },
    async search(query, paging) {
      const q = query.toLowerCase()
      return pageOf(
        (await all()).filter(
          (model) => model.name.toLowerCase().includes(q) || model.alias.toLowerCase().includes(q),
        ),
        paging,
      )
    },
    async items(keys) {
      return (await all()).filter((model) => keys.includes(model.key)).map(toItem)
    },
  }
}

/** Each page type's template that is there: the key it answers to and the alias it is loaded by. */
export async function typeTemplateIndex(
  db: Db,
  componentsDir: string,
): Promise<Array<{ key: string; alias: string; type: string }>> {
  const files = templatesIn(componentsDir, 'type')
  return (await new ContentTypeRepository(db).all()).flatMap((type) => {
    const alias = type.isElement ? undefined : files.get(type.alias)
    return alias ? [{ key: typeTemplateKey(type.key), alias, type: type.alias }] : []
  })
}
