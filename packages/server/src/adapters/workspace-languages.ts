/**
 * The languages a workspace holds (story 392): its copy of `schema/languages.ts`, read and
 * written as the localization port in that workspace. The merge brings the file into
 * Shared with the other definitions. docs/workspaces.md.
 */
import type { LanguageInput, LocalizationPort } from '@crombolo/api-management/domain'
import { type Db, LanguageRepository, WorkspaceFileRepository } from '@crombolo/data'
import { type SchemaLanguage, setupText } from '@crombolo/schema'
import {
  languagesFileOf,
  languagesIn,
  PLACE,
  toInput,
  WORKSPACE_LANGUAGES,
} from './workspace-languages-read.ts'

export {
  languagesIn,
  toInput,
  WORKSPACE_LANGUAGES,
  workspaceLanguages,
} from './workspace-languages-read.ts'

const toSchema = (l: LanguageInput): SchemaLanguage => ({
  iso: l.isoCode,
  name: l.name,
  default: l.isDefault,
  mandatory: l.isMandatory,
  ...(l.fallbackIsoCode ? { fallback: l.fallbackIsoCode } : {}),
})

/** The languages as `schema/languages.ts` holds them, `current` its text where there is one. */
export const writeLanguagesFile = (languages: readonly LanguageInput[], current?: string): string =>
  setupText(
    `${PLACE.schemaDir}/languages.ts`,
    current,
    { kind: 'languages', languages: languages.map(toSchema) },
    { schemaDir: PLACE.schemaDir },
  )

/** Main's languages as the file they would be written as, for a site with none (story 861). */
export const mainLanguagesFile = async (db: Db): Promise<string> =>
  writeLanguagesFile(
    (await new LanguageRepository(db).all()).map(({ cultureName: name, ...l }) => ({ ...l, name })),
  )

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

/** The localization port, in a workspace: its languages file, else Main's languages. */
export function workspaceLocalizationPort(
  db: Db,
  shared: LocalizationPort,
  workspaceId: number,
  /** Why the languages cannot be changed here, where something says so. */
  readOnly: () => string | undefined = () => undefined,
  /** Run before a write: the workspace's files brought to Main's. */
  beforeWrite: () => Promise<unknown> = async () => {},
): LocalizationPort {
  const store = new WorkspaceFileRepository(db)
  const load = async (): Promise<LanguageInput[]> => {
    const own = await languagesFileOf(store, workspaceId)
    const parsed = own === undefined ? undefined : languagesIn(own.key, own.text)
    return parsed ? parsed.map(toInput) : shared.allLanguages()
  }
  const save = async (languages: LanguageInput[]) => {
    const own = await languagesFileOf(store, workspaceId)
    const text = writeLanguagesFile(languages, own?.text)
    // The workspace took every file Main had as it opened: without one, Main had none, and it
    // began from Main's languages as they are.
    if (own !== undefined) await store.write(workspaceId, WORKSPACE_LANGUAGES, text)
    else await store.rebase(workspaceId, WORKSPACE_LANGUAGES, await mainLanguagesFile(db), text)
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
      await beforeWrite()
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
      await beforeWrite()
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
