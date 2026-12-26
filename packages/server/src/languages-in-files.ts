/** The files of a site that name its languages, besides the list of them: user groups and hostnames. */
import { existsSync, readFileSync } from 'node:fs'
import { sameIso } from '@crombolo/data'
import { type LoadedSchema, setupText } from '@crombolo/schema'
import { domainsFilePath, readDomainsFile } from './domains.ts'

export interface LanguageEdit {
  file: string
  before: string
  after: string
}

/** Each user group's file that names one of these languages, written without it. */
export function groupsWithout(
  loaded: LoadedSchema,
  schemaDir: string,
  isoCodes: readonly string[],
): LanguageEdit[] {
  return (loaded.set.userGroups ?? []).flatMap((group) => {
    const file = loaded.files.get(`user-group:${group.alias}`)
    if (!file || group.languages === 'all') return []
    const languages = group.languages.filter((iso) => !isoCodes.some((gone) => sameIso(gone, iso)))
    if (languages.length === group.languages.length) return []
    const before = readFileSync(file, 'utf8')
    const value = { kind: 'userGroup' as const, group: { ...group, languages } }
    return [{ file, before, after: setupText(file, before, value, { schemaDir }) }]
  })
}

/** `domains.ts` without the hostnames of these languages; undefined where it names none. */
export function domainsWithout(
  site: { siteDir: string; schemaDir: string },
  isoCodes: readonly string[],
): LanguageEdit | undefined {
  const gone = (culture: string | undefined) => isoCodes.some((iso) => sameIso(culture, iso))
  const domains = readDomainsFile(site.siteDir)?.declarations ?? []
  const kept = domains
    .filter((d) => !gone(d.culture))
    .map((d) => (gone(d.defaultCulture) ? { ...d, defaultCulture: undefined } : d))
    .filter((d) => d.host || d.defaultCulture)
  if (JSON.stringify(kept) === JSON.stringify(domains)) return undefined
  const file = domainsFilePath(site.siteDir)
  if (!existsSync(file)) return undefined
  const before = readFileSync(file, 'utf8')
  const { schemaDir } = site
  return {
    file,
    before,
    after: setupText(file, before, { kind: 'domains', domains: kept }, { schemaDir }),
  }
}
