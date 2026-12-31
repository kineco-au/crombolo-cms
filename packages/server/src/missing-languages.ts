/** The languages a file has content in and the site it goes to lacks (story 946). */
import { readFileSync } from 'node:fs'
import { sameIso } from '@crombolo/data'
import { languagesIn } from './adapters/workspace-languages-read.ts'

/** As the file says it is; a file with no languages of its own says the code alone. */
export interface MissingLanguage {
  isoCode: string
  name: string | null
  fallback: string | null
  mandatory: boolean
  default: boolean
}

/** Those of `named` that `here` lacks, as `file`, the bundle's `schema/languages.ts`, has them. */
export function missingLanguages(
  named: readonly string[],
  here: readonly string[],
  file: string | undefined,
): MissingLanguage[] {
  const lacking = named.filter((iso) => !here.some((one) => sameIso(one, iso)))
  if (lacking.length === 0) return []
  const declared = file
    ? (languagesIn('schema/languages.ts', readFileSync(file, 'utf8')) ?? [])
    : []
  return lacking.map((isoCode) => {
    const said = declared.find((one) => sameIso(one.iso, isoCode))
    return {
      isoCode,
      name: said?.name ?? null,
      fallback: said?.fallback ?? null,
      mandatory: said?.mandatory === true,
      default: said?.default === true,
    }
  })
}
