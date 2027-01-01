/** Story 1147: how a change stands, from when it is begun, as commands say it. */
import { CliError } from '../errors.ts'
import type { WorkSite } from './work-site.ts'

export interface ChangeSaid {
  id: string
  key: string
  state: 'open' | 'scheduled' | 'not-published' | 'published' | 'undone'
}

const WORDS: Record<ChangeSaid['state'], string> = {
  open: 'open',
  scheduled: 'scheduled',
  'not-published': 'not published',
  published: 'published',
  undone: 'reverted',
}

/** `scheduled for 2027-03-01 09:00`, or how it stands alone. */
export const stateWords = ({
  state,
  goLive,
}: {
  state?: ChangeSaid['state']
  goLive?: { at: string }
}): string =>
  state === undefined
    ? ''
    : state === 'scheduled' && goLive
      ? `scheduled for ${goLive.at.slice(0, 16).replace('T', ' ')}`
      : WORDS[state]

interface Named {
  id: string
  name: string | null
}

/** Story 1119: `reverts "Spring"  <id>` and `reverted by "Revert of Spring"  <id>`, as a site says them. */
export const undoWords = ({ undoes, undoneBy }: { undoes?: Named; undoneBy?: Named }): string[] =>
  [['reverts', undoes] as const, ['reverted by', undoneBy] as const].flatMap(([says, one]) =>
    one ? [`${says} "${one.name ?? 'a change'}"  ${one.id}`] : [],
  )

/** A site on an earlier release answers `--state` with every change, so it isn't asked. */
export function needsChangeStates(site: Pick<WorkSite, 'offers' | 'site'>): void {
  if (!site.offers('change-states'))
    throw new CliError(
      'refused',
      'This site needs a newer crombolo to list changes by their state.',
      {
        hint: `${site.site} has to be upgraded first.`,
      },
    )
}
