/** What turning a middleware off and on shares (story 770), loading no site package until one runs. */
import { CliError } from '../errors.ts'
import type { ProfileFlagValues } from '../profiles/choose.ts'

/** Turns one off or on, on the site chosen: here, or the one a profile names; or in one workspace of it. */
export async function turnMiddleware(
  flags: ProfileFlagValues & { workspace?: string },
  name: string,
  on: boolean,
) {
  const { MAIN, workSite, workspaceNamed } = await import('./work-site.ts')
  const site = await workSite(flags)
  try {
    if (!site.offers('component-middleware'))
      throw new CliError(
        'refused',
        'This site needs a newer crombolo to turn its middleware off and on.',
        { hint: `${site.site} has to be upgraded first.` },
      )
    const chosen = flags.workspace ? await workspaceNamed(site, flags.workspace) : undefined
    const workspace = chosen?.key === MAIN ? undefined : chosen
    // An older site would turn it off or on for every visitor instead.
    if (workspace && !site.offers('component-middleware-workspaces'))
      throw new CliError(
        'refused',
        'This site needs a newer crombolo to turn middleware on in a workspace.',
        { hint: `${site.site} has to be upgraded first.` },
      )
    const answer = await site.json<{
      changed: boolean
      allOff: boolean
      middleware?: { name: string; stage: string; notRun: 'stage' | 'off' | 'all-off' | null }
    }>('PUT', 'component-middleware', {
      name,
      on,
      ...(workspace ? { workspace: workspace.key } : {}),
    })
    return { where: site.where(), ...answer, workspace: workspace?.name ?? null }
  } finally {
    await site.close()
  }
}
