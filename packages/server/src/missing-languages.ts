/** The languages a file has and the site it goes to lacks (story 946). */
import { readFileSync } from 'node:fs'
import { sameIso } from '@crombolo/data'
import { languagesIn } from './adapters/workspace-languages-read.ts'

/** As the file says it is; one it only has content in says the code alone. */
export interface MissingLanguage {
  isoCode: string
  name: string | null
  fallback: string | null
  mandatory: boolean
  default: boolean
  /** Whether pages, media or Library items of the file are in it. */
  used: boolean
}

/** Those the site lacks of `used`, the file's content is in, and of `file`, its `schema/languages.ts`. */
export function missingLanguages(
  used: readonly string[],
  here: readonly string[],
  file: string | undefined,
): MissingLanguage[] {
  const has = (list: readonly string[], iso: string) => list.some((one) => sameIso(one, iso))
  const declared = file
    ? (languagesIn('schema/languages.ts', readFileSync(file, 'utf8')) ?? [])
    : []
  const named = declared.map(({ iso }) => iso)
  return [...named, ...used.filter((iso) => !has(named, iso))]
    .filter((iso) => !has(here, iso))
    .map((isoCode) => {
      const said = declared.find((one) => sameIso(one.iso, isoCode))
      return {
        isoCode,
        name: said?.name ?? null,
        fallback: said?.fallback ?? null,
        mandatory: said?.mandatory === true,
        default: said?.default === true,
        used: has(used, isoCode),
      }
    })
}
