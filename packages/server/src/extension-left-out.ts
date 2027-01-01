/** The user groups, languages and workflows an extension carries, which no site takes from it (story 1372). */
import { readFileSync } from 'node:fs'
import { basename } from 'node:path/posix'
import type { LoadedBundle } from '@crombolo/transfer'
import { languagesIn } from './adapters/workspace-languages-read.ts'
import { definitionName } from './sites-own.ts'

/** Its author's words, on one line whatever they hold. */
const plain = (text: string) => text.replace(/\p{C}+/gu, ' ').trim()

/** Each of them by name, as `the user group "Editors" (editors)`. */
export function extensionLeftOut({ leftOut }: Pick<LoadedBundle, 'leftOut'>): string[] {
  const files = [...(leftOut ?? [])].map(([path, file]) => ({
    path: path.toLowerCase(),
    alias: plain(basename(path).replace(/\.tsx?$/, '')),
    text: readFileSync(file, 'utf8'),
  }))
  const named = (folder: string, kind: string) =>
    files
      .filter(({ path }) => path.startsWith(folder))
      .map(({ alias, text }) => `the ${kind} "${plain(definitionName(text) ?? alias)}" (${alias})`)
  const languages = files
    .filter(({ path }) => path === 'schema/languages.ts')
    .flatMap(({ text }) => {
      const found = languagesIn('schema/languages.ts', text) ?? []
      return found.length > 0
        ? found.map(({ iso, name }) => `the language "${plain(name)}" (${plain(iso)})`)
        : ['its languages']
    })
  return [
    ...named('schema/user-groups/', 'user group'),
    ...languages,
    ...named('components/workflows/', 'approval workflow'),
  ]
}

/** What whoever checks or installs one is told of them; nothing where it has none. */
export const extensionLeftOutSaid = (names: readonly string[] = []): string | undefined =>
  names.length === 0
    ? undefined
    : `Left out, as an extension brings no user group, language or approval workflow: ${[
        ...(names.length > 2 ? [names.slice(0, -2).join(', ')] : []),
        names.slice(-2).join(' and '),
      ].join(', ')}.`
