/**
 * Story 1148: what the `changes` commands that act on one share: the change named, by its id or by
 * a name only one has, and the line saying where it is.
 */
import { Args } from '@oclif/core'
import { CliError } from '../errors.ts'
import type { Io } from './site.ts'
import type { OpenPlace, WorkSite } from './work-site.ts'

export const changeArg = Args.string({
  required: true,
  description: 'one change, by its id, or by its name where only one has it',
})

export const WORKSPACE_OR_CHANGE =
  'the workspace, or the change with no workspace, by its name, key or id, or main for what the site holds'

/** What a change is named by, and the key its routes answer. */
export interface ChosenChange {
  id: string
  key: string
  name: string
}

export const changeField = {
  name: 'change',
  type: 'object',
  fields: [
    { name: 'id', type: 'string' },
    { name: 'name', type: 'string' },
  ],
} as const

export const saidOf = ({ id, name }: ChosenChange) => ({ id, name })

/** A site on an earlier release has no changes apart from workspaces. */
function needsChangeActions(site: Pick<WorkSite, 'offers' | 'site'>): void {
  if (!site.offers('change-actions'))
    throw new CliError('refused', 'This site needs a newer crombolo to act on a change.', {
      hint: `${site.site} has to be upgraded first. \`crombolo workspace\` acts on what was staged there.`,
    })
}

const idOf = (one: OpenPlace) => one.change?.id ?? one.key

/** The change `named` is, not published yet; a workspace's is refused, with the command it has. */
export function changeAmong(
  places: readonly OpenPlace[],
  named: string,
  verb: string,
  where: string,
): ChosenChange {
  const wanted = named.trim().toLowerCase()
  const called = places.filter((one) => one.name.toLowerCase() === wanted)
  const byName = called.filter((one) => one.changeOnly)
  const found =
    places.find((one) => idOf(one) === wanted) ??
    places.find((one) => one.key === wanted || one.change?.key === wanted) ??
    byName[0] ??
    called[0]
  if (!found)
    throw new CliError('not_found', `There is no change "${named}" to publish on ${where}.`, {
      hint: '`crombolo changes --state open` lists those there are.',
    })
  if (!found.changeOnly)
    throw new CliError('refused', `"${found.name}" is a workspace.`, {
      hint:
        verb === 'edit'
          ? 'It is one to work in already.'
          : `\`crombolo workspace ${verb} "${found.name}"\``,
    })
  if (found === byName[0] && byName.length > 1 && idOf(found) !== wanted && found.key !== wanted)
    throw new CliError('usage', `${byName.length} changes are called "${found.name}".`, {
      hint: `Name one by its id: ${byName.map(idOf).join(', ')}.`,
    })
  return { id: idOf(found), key: found.key, name: found.name }
}

/** For a workspace's command that takes a change with no workspace too: the one `named`, if any is. */
export async function orChange(site: WorkSite, named: string): Promise<ChosenChange | undefined> {
  const { openPlaces } = await import('./work-site.ts')
  const changes = (await openPlaces(site)).filter((one) => one.changeOnly)
  try {
    return changeAmong(changes, named, 'conflicts', site.where())
  } catch (error) {
    if (error instanceof CliError && error.kind === 'not_found') return undefined
    throw error
  }
}

/** Opens the site, finds the change there, says where it is and runs `work`. */
export async function onChange<T>(
  io: Io,
  flags: { profile?: string; env?: string },
  named: string,
  verb: string,
  work: (site: WorkSite, change: ChosenChange) => Promise<T>,
): Promise<T & { where: string; change: { id: string; name: string } }> {
  const { openPlaces, workSite } = await import('./work-site.ts')
  const site = await workSite(flags, { besideBroken: true })
  try {
    needsChangeActions(site)
    const change = changeAmong(await openPlaces(site), named, verb, site.where())
    const where = site.where().replace(/\(main\)$/, `› change ${change.name}`)
    io.say(`  ${where}`)
    return { where, change: saidOf(change), ...(await work(site, change)) }
  } finally {
    await site.close()
  }
}
