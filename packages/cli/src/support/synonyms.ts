/** What the synonyms commands share (story 596), loading no site package until one runs. */
import { CliError } from '../errors.ts'
import type { ProfileFlagValues } from '../profiles/choose.ts'
import { hostedWorkspace } from './hosted-workspace.ts'
import { changeFlags } from './in-workspace.ts'
import { profileFlags } from './remote.ts'

export interface Synonyms {
  id: string
  words: string[]
  culture: string | null
}

export const synonymFlags = { ...changeFlags, ...profileFlags }

export const groupFields = [
  { name: 'id', type: 'string' },
  { name: 'words', type: 'array', items: { type: 'string' } },
  { name: 'culture', type: 'string', description: 'null for every language' },
] as const

export const groupLine = (group: Synonyms) =>
  `${group.words.join(', ')}${group.culture ? `  (${group.culture})` : ''}`

/** A culture as it is sent: `all` is every language. */
export const cultureOf = (given: string) => (given.toLowerCase() === 'all' ? null : given)

export interface SynonymSite {
  where: string
  ask<T>(method: string, path?: string, body?: unknown): Promise<T>
  /** The site's groups, refused where site search takes none. */
  groups(): Promise<Synonyms[]>
  /** The group a word is in, by any of its words or by its id. */
  group(word: string): Promise<Synonyms>
}

/** Runs `work` on the site chosen, in the workspace named. */
export async function withSynonyms<T>(
  flags: ProfileFlagValues & { workspace?: string },
  work: (site: SynonymSite) => Promise<T>,
  { reading = false }: { reading?: boolean } = {},
): Promise<T> {
  const { workSite, jsonOf } = await import('./work-site.ts')
  const { synonymWord } = await import('@crombolo/data')
  const site = await workSite(flags)
  try {
    if (!site.offers('synonyms'))
      throw new CliError('refused', 'This site needs a newer crombolo for synonyms.', {
        hint: `${site.site} has to be upgraded first.`,
      })
    const inOne =
      flags.workspace === undefined || flags.workspace.toLowerCase() === 'main'
        ? undefined
        : await hostedWorkspace(
            (path, method, body) => site.json(method, path, body),
            flags.workspace,
            {
              reading,
            },
          )
    const ask = async <A>(method: string, path = '', body?: unknown): Promise<A> =>
      jsonOf<A>(
        await site.call(
          method,
          `synonyms${path}`,
          body,
          inOne ? { 'crombolo-workspace': inOne.key } : {},
        ),
      )
    const groups = async () => {
      const found = await ask<{ takes: boolean; items?: Synonyms[] }>('GET')
      if (!found.takes)
        throw new CliError('refused', 'Site search on this site does not take synonyms.', {
          hint: 'The built-in search has none: docs/search.md, "Typesense".',
        })
      return found.items ?? []
    }
    const where = site.where(inOne?.name)
    return await work({
      where,
      ask,
      groups,
      async group(word) {
        const held = await groups()
        const found =
          held.find((g) => g.id === word.toLowerCase()) ??
          held.find((g) => g.words.some((w) => synonymWord(w) === synonymWord(word)))
        if (!found) throw new CliError('not_found', `No synonyms have “${word}” on ${where}.`)
        return found
      },
    })
  } finally {
    await site.close()
  }
}
