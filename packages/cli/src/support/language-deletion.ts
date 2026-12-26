/**
 * Deleting a language with what it holds (story 839), here or on a hosted site: what goes, said
 * before it does. docs/data-model.md, "Deleting a language".
 */
import type { LanguageHeldBy, LanguageUse } from '@crombolo/data'
import { CliError } from '../errors.ts'
import type { ProfileFlagValues } from '../profiles/choose.ts'
import type { Io } from './site.ts'

export const DELETED = 'deleted'

export interface LanguageDeletionView {
  isoCode: string
  name: string
  inUse: boolean
  use: LanguageUse
  seen: string
  heldBy: LanguageHeldBy[]
}

const HELD: Record<LanguageHeldBy['state'], string> = {
  waiting: 'Waiting for approval',
  approved: 'Approved',
  scheduled: 'Scheduled',
}

/** A language's name without its place, as "German" of "German (Germany)". Pure. */
export const shortLanguage = (name: string): string => name.replace(/\s*\([^)]*\)\s*$/, '') || name

/** What goes with it, a line each, in the back office's words. Pure. */
export function deletionLines({ name, use }: Pick<LanguageDeletionView, 'name' | 'use'>): string[] {
  const own = shortLanguage(name)
  const line = (label: string, n: number, more = '') => (n > 0 ? [`${label}: ${n}${more}`] : [])
  const list = (title: string, names: readonly string[]) =>
    names.length > 0 ? [`${title}:`, ...names.map((one) => `  ${one}`)] : []
  return [
    ...line(`Pages in ${own}`, use.pages, `, ${use.pagesLive} live`),
    ...line(`Library items in ${own}`, use.libraryItems, `, ${use.libraryItemsLive} live`),
    ...line(
      `Media items in ${own}`,
      use.media,
      `, ${use.files} ${use.files === 1 ? 'file' : 'files'}`,
    ),
    ...line('Dictionary words', use.words),
    ...line('Host names', use.hostNames),
    ...line('Scheduled publishes', use.schedules),
    ...line('User groups', use.groups.length - use.leftWithout.length),
    ...list(`Only in ${own}, so taken down`, use.takenDown),
    ...list('Left with no language', use.leftWithout),
  ]
}

/** Deletes one on the site chosen, or says what would go; refused until `accepted`. */
export async function deleteLanguage(
  io: Io,
  flags: ProfileFlagValues,
  isoCode: string,
  how: { accepted: boolean; dryRun: boolean },
): Promise<{ deletion: LanguageDeletionView; changed: boolean }> {
  const { workSite, jsonOf } = await import('./work-site.ts')
  const site = await workSite(flags)
  try {
    if (!site.offers('language-deletion'))
      throw new CliError('refused', 'This site needs a newer crombolo to delete a language.', {
        hint: `${site.site} has to be upgraded first.`,
      })
    const path = `languages/${encodeURIComponent(isoCode)}`
    const deletion = await jsonOf<LanguageDeletionView>(await site.call('GET', `${path}/deletion`))
    io.say(`  ${site.where()}`)
    if (deletion.inUse) {
      io.say(`  Deleted for good with ${deletion.name}:`)
      for (const line of deletionLines(deletion)) io.say(`    ${line}`)
    } else io.say(`  Nothing uses ${deletion.name}.`)
    if (deletion.heldBy.length > 0) {
      io.say(`  Workspaces with changes in ${shortLanguage(deletion.name)}:`)
      for (const one of deletion.heldBy) io.say(`    ${one.name} (${HELD[one.state]})`)
    }
    if (how.dryRun) {
      io.say('\nNothing was changed (--dry-run).')
      return { deletion, changed: false }
    }
    if (deletion.heldBy.length > 0)
      throw new CliError('refused', `${deletion.name} can’t be deleted yet.`, {
        hint: 'Publish those workspaces, or take them back, first.',
      })
    if (deletion.inUse && !how.accepted)
      throw new CliError('confirmation_required', `${deletion.name} was not deleted.`, {
        hint: 'Add --accept deleted to delete all of that for good.',
      })
    const { inFiles } = await jsonOf<{ inFiles: boolean }>(
      await site.call('DELETE', `${path}?seen=${deletion.seen}`),
    )
    io.say(`  ${deletion.name} is deleted.`)
    if (inFiles)
      io.say(
        '  It is still in schema/languages.ts. Take it out there too, or the next deploy adds it back, empty.',
      )
    return { deletion, changed: true }
  } finally {
    await site.close()
  }
}
