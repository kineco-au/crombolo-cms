/** The search indexes of the site a profile names (story 596), over the remote protocol. */
import { CliError } from '../errors.ts'
import type { ProfileFlagValues } from '../profiles/choose.ts'
import type { WorkSite } from './work-site.ts'

/** Whether the command acts on a site named, rather than this folder's. */
export const siteNamed = (flags: ProfileFlagValues) =>
  flags.profile !== undefined || flags.env !== undefined

export async function withSearchIndexes<T>(
  flags: ProfileFlagValues,
  work: (site: WorkSite) => Promise<T>,
): Promise<T> {
  const { workSite } = await import('./work-site.ts')
  const site = await workSite(flags)
  try {
    if (!site.offers('search-indexes'))
      throw new CliError('refused', 'This site needs a newer crombolo for its search indexes.', {
        hint: `${site.site} has to be upgraded first.`,
      })
    return await work(site)
  } finally {
    await site.close()
  }
}
