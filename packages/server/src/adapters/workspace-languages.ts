/**
 * The languages a workspace holds (story 392): its copy of `schema/languages.toml`, or
 * of `schema/languages.ts` where the site keeps them in TypeScript (story 505), read and
 * written as the localization port in that workspace. The merge brings the file into
 * Shared with the other definitions. docs/workspaces.md.
 */
import type { LanguageInput, LocalizationPort } from '@crombolo/api-management/domain'
import { type Db, WorkspaceFileRepository } from '@crombolo/data'
import { parseLanguages, type SchemaLanguage, setupText, writeLanguages } from '@crombolo/schema'
import { withDefinitionTree } from '../definition-tree.ts'
import { WORKSPACE_SCHEMA_PREFIX } from './schema-files.ts'

/** Where a workspace keeps its languages among its files, in TOML. */
export const WORKSPACE_LANGUAGES = `${WORKSPACE_SCHEMA_PREFIX}languages.toml`
/** And in TypeScript. */
const WORKSPACE_LANGUAGES_TS = `${WORKSPACE_SCHEMA_PREFIX}languages.ts`

/** Where a languages file in TypeScript is read and written: it imports nothing of the site's. */
const PLACE = { siteDir: '/site', schemaDir: '/site/schema', componentsDir: '/site/components' }

/** A languages file's languages, in either form; undefined where it does not read. */
function languagesIn(key: string, text: string): SchemaLanguage[] | undefined {
  if (key === WORKSPACE_LANGUAGES) return parseLanguages('languages.toml', text).value
  return withDefinitionTree(new Map([[key, text]]), PLACE, {}, (tree) =>
    tree.loaded.problems.length > 0 ? undefined : tree.loaded.set.languages,
  )
}

/** The workspace's languages file, the TypeScript one where it holds that. */
async function languagesFileOf(
  store: WorkspaceFileRepository,
  workspaceId: number,
): Promise<{ key: string; text: string } | undefined> {
  const files = await store.files(workspaceId, `${WORKSPACE_SCHEMA_PREFIX}languages.`)
  for (const key of [WORKSPACE_LANGUAGES_TS, WORKSPACE_LANGUAGES]) {
    const text = files.get(key)
    if (text !== undefined) return { key, text }
  }
  return undefined
}

const toInput = (l: SchemaLanguage): LanguageInput => ({
  isoCode: l.iso,
  name: l.name,
  isDefault: l.default,
  isMandatory: l.mandatory,
  fallbackIsoCode: l.fallback ?? null,
})

const toSchema = (l: LanguageInput): SchemaLanguage => ({
  iso: l.isoCode,
  name: l.name,
  default: l.isDefault,
  mandatory: l.isMandatory,
  ...(l.fallbackIsoCode ? { fallback: l.fallbackIsoCode } : {}),
})

/** The languages as `schema/languages.toml` holds them. */
export const writeLanguagesFile = (languages: readonly LanguageInput[]): string =>
  writeLanguages(languages.map(toSchema))

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

/** The localization port, in a workspace: its languages file, else Shared's languages. */
export function workspaceLocalizationPort(
  db: Db,
  shared: LocalizationPort,
  workspaceId: number,
  /** Why the languages cannot be changed here, where something says so. */
  readOnly: () => string | undefined = () => undefined,
): LocalizationPort {
  const store = new WorkspaceFileRepository(db)
  const load = async (): Promise<LanguageInput[]> => {
    const own = await languagesFileOf(store, workspaceId)
    const parsed = own === undefined ? undefined : languagesIn(own.key, own.text)
    return parsed ? parsed.map(toInput) : shared.allLanguages()
  }
  const save = async (languages: LanguageInput[]) => {
    const own = await languagesFileOf(store, workspaceId)
    const schema = languages.map(toSchema)
    if (own?.key === WORKSPACE_LANGUAGES_TS) {
      const text = setupText(
        `${PLACE.schemaDir}/languages.ts`,
        own.text,
        { kind: 'languages', languages: schema },
        { schemaDir: PLACE.schemaDir },
      )
      await store.write(workspaceId, own.key, text)
      return
    }
    const text = writeLanguages(schema)
    // The workspace took every file Shared had as it opened: without one, Shared had none.
    if (own !== undefined) await store.write(workspaceId, WORKSPACE_LANGUAGES, text)
    else await store.rebase(workspaceId, WORKSPACE_LANGUAGES, null, text)
  }
  return {
    cultures: () => shared.cultures(),
    allLanguages: load,
    async language(isoCode) {
      return (await load()).find((l) => same(l.isoCode, isoCode))
    },
    async saveLanguage(language) {
      const refused = readOnly()
      if (refused) return { refused }
      const languages = await load()
      const rest = languages
        .filter((l) => !same(l.isoCode, language.isoCode))
        .map((l) => (language.isDefault ? { ...l, isDefault: false } : l))
      const at = languages.findIndex((l) => same(l.isoCode, language.isoCode))
      const next = [...rest]
      next.splice(at < 0 ? next.length : at, 0, language)
      await save(next)
    },
    async deleteLanguage(isoCode) {
      const refused = readOnly()
      if (refused) return { refused }
      const languages = await load()
      const found = languages.find((l) => same(l.isoCode, isoCode))
      if (!found) return 'not-found'
      if (found.isDefault) return 'default'
      if (languages.some((l) => l.fallbackIsoCode && same(l.fallbackIsoCode, isoCode)))
        return 'in-use'
      await save(languages.filter((l) => l !== found))
      return 'deleted'
    },
  }
}

/** The languages a workspace holds, where its file reads; undefined where it has none. */
export async function workspaceLanguages(
  db: Db,
  workspaceId: number,
): Promise<LanguageInput[] | undefined> {
  const own = await languagesFileOf(new WorkspaceFileRepository(db), workspaceId)
  return own === undefined ? undefined : languagesIn(own.key, own.text)?.map(toInput)
}
