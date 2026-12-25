/** The languages a workspace holds, read for its site: `workspace-languages.ts` writes them. */
import type { LanguageInput } from '@crombolo/api-management/domain'
import { type Db, WorkspaceFileRepository } from '@crombolo/data/store'
import type { SchemaLanguage } from '@crombolo/schema/reading'
import { SCHEMA_PREFIX, withDefinitionTree } from '../definition-tree.ts'

/** Where a workspace keeps its languages among its files. */
export const WORKSPACE_LANGUAGES = `${SCHEMA_PREFIX}languages.ts`

/** Where a languages file in TypeScript is read and written: it imports nothing of the site's. */
export const PLACE = {
  siteDir: '/site',
  schemaDir: '/site/schema',
  componentsDir: '/site/components',
}

/** A languages file's languages; undefined where it does not read. */
export function languagesIn(key: string, text: string): SchemaLanguage[] | undefined {
  return withDefinitionTree(new Map([[key, text]]), PLACE, (tree) =>
    tree.loaded.problems.length > 0 ? undefined : tree.loaded.set.languages,
  )
}

/** The workspace's languages file. */
export async function languagesFileOf(
  store: WorkspaceFileRepository,
  workspaceId: number,
): Promise<{ key: string; text: string } | undefined> {
  const text = (await store.files(workspaceId, WORKSPACE_LANGUAGES)).get(WORKSPACE_LANGUAGES)
  return text === undefined ? undefined : { key: WORKSPACE_LANGUAGES, text }
}

export const toInput = (l: SchemaLanguage): LanguageInput => ({
  isoCode: l.iso,
  name: l.name,
  isDefault: l.default,
  isMandatory: l.mandatory,
  fallbackIsoCode: l.fallback ?? null,
})

/** The languages a workspace holds, where its file reads; undefined where it has none. */
export async function workspaceLanguages(
  db: Db,
  workspaceId: number,
): Promise<LanguageInput[] | undefined> {
  const own = await languagesFileOf(new WorkspaceFileRepository(db), workspaceId)
  return own === undefined ? undefined : languagesIn(own.key, own.text)?.map(toInput)
}
