/** What the site-searches commands share (story 603), loading no site package until one runs. */
import { CliError } from '../errors.ts'
import type { ProfileFlagValues } from '../profiles/choose.ts'
import type { WorkSite } from './work-site.ts'

export interface SearchesSettings {
  countSearches: boolean
  keepSearchesMonths: number
}

export interface SearchesState {
  effective: SearchesSettings
  sources: Record<keyof SearchesSettings, 'backoffice' | 'config' | 'default'>
}

/** Runs `work` on the site chosen, refusing one too old to say what is searched for. */
export async function withSearches<T>(
  flags: ProfileFlagValues,
  work: (site: WorkSite) => Promise<T>,
): Promise<T> {
  const { workSite } = await import('./work-site.ts')
  const site = await workSite(flags)
  try {
    if (!site.offers('site-searches'))
      throw new CliError(
        'refused',
        'This site needs a newer crombolo to say what its visitors search for.',
        { hint: `${site.site} has to be upgraded first.` },
      )
    return await work(site)
  } finally {
    await site.close()
  }
}
