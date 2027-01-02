/** The user groups and languages an extension carries, which no site takes from it (story 1372). */
import { readFileSync } from 'node:fs'
import { basename } from 'node:path/posix'
import type { LoadedBundle } from '@crombolo/transfer'
import { languagesIn } from './adapters/workspace-languages-read.ts'
import { definitionName } from './sites-own.ts'

/** Its author's words, on one line whatever they hold. */
const plain = (text: string) => text.replace(/\p{C}+/gu, ' ').trim()

/** Each of them by name, as `the user group "Editors" (editors)`. */
export function extensionLeftOut({ leftOut }: Pick<LoadedBundle, 'leftOut'>): string[] {
  const said = [...(leftOut ?? [])].map(([path, file]) => {
    const text = readFileSync(file, 'utf8')
    if (path.toLowerCase() === 'schema/languages.ts') {
      const languages = languagesIn('schema/languages.ts', text) ?? []
      return {
        groups: [],
        languages:
          languages.length > 0
            ? languages.map(({ iso, name }) => `the language "${plain(name)}" (${plain(iso)})`)
            : ['its languages'],
      }
    }
    const alias = plain(basename(path).replace(/\.tsx?$/, ''))
    return {
      groups: [`the user group "${plain(definitionName(text) ?? alias)}" (${alias})`],
      languages: [],
    }
  })
  return [...said.flatMap(({ groups }) => groups), ...said.flatMap(({ languages }) => languages)]
}

/** What whoever checks or installs one is told of them; nothing where it has none. */
export const extensionLeftOutSaid = (names: readonly string[] = []): string | undefined =>
  names.length === 0
    ? undefined
    : `Left out, as an extension brings no user group or language: ${[
        ...(names.length > 2 ? [names.slice(0, -2).join(', ')] : []),
        names.slice(-2).join(' and '),
      ].join(', ')}.`
