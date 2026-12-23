/** What turning a middleware off and on shares (story 770), loading no site package until one runs. */
import { CliError } from '../errors.ts'
import type { ProfileFlagValues } from '../profiles/choose.ts'

/** Turns one off or on, on the site chosen: here, or the one a profile names. */
export async function turnMiddleware(flags: ProfileFlagValues, name: string, on: boolean) {
  const { workSite } = await import('./work-site.ts')
  const site = await workSite(flags)
  try {
    if (!site.offers('component-middleware'))
      throw new CliError(
        'refused',
        'This site needs a newer crombolo to turn its middleware off and on.',
        { hint: `${site.site} has to be upgraded first.` },
      )
    const answer = await site.json<{
      changed: boolean
      allOff: boolean
      middleware?: { name: string; stage: string; notRun: 'stage' | 'off' | 'all-off' | null }
    }>('PUT', 'component-middleware', { name, on })
    return { where: site.where(), ...answer }
  } finally {
    await site.close()
  }
}
