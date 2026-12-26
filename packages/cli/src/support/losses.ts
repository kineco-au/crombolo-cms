/**
 * What publishing a workspace takes away (story 842), as every command that lists it says it:
 * each thing to accept, and the pages its count is of.
 */

import type { WorkSite } from './work-site.ts'
import type { ToAccept } from './workspace-commands.ts'

const DOES = {
  new: 'New',
  edited: 'Edited',
  deleted: 'Deleted',
  moved: 'Moved',
  'taken-down': 'Taken down',
} as const

const WAS = {
  down: 'Already down',
  'never-published': 'Never published',
  'in-recycle-bin': 'In the recycle bin',
} as const

/** The pages one takes something from, those the workspace changes first. */
export interface LosingPages {
  total: number
  /** Those the reader may not open, which are not named. */
  hidden: number
  items: Array<{
    key: string
    name: string
    where: string[]
    does: keyof typeof DOES | null
    was: keyof typeof WAS | null
  }>
}

interface AcceptedBy {
  by: { key: string; name: string }
  at: string
  note: string | null
}

/** One as a request has it: who accepted or rejected it, and what it was then. */
export interface ShownLoss extends ToAccept {
  accepted: AcceptedBy | null
  rejected: AcceptedBy | null
  mine: 'accepted' | 'rejected' | null
  was: string | null
}

const MOST = 1000
const SAID = 20

/** Each with the pages it takes something from, where the site lists them. */
export function withPages<T extends ToAccept>(
  site: WorkSite,
  route: string,
  losses: readonly T[],
): Promise<Array<T & { losing?: LosingPages }>> {
  return Promise.all(
    losses.map(async (loss) => {
      if (!loss.pages) return loss
      const losing = await site
        .json<LosingPages>(
          'GET',
          `${route}/losing?item=${encodeURIComponent(loss.id)}&take=${MOST}`,
        )
        .catch(() => undefined)
      return losing ? { ...loss, losing } : loss
    }),
  )
}

/** Those pages as lines, a long list cut short. Pure. */
export function losingLines(losing: LosingPages | undefined, indent: string): string[] {
  if (!losing) return []
  const shown = losing.items.slice(0, SAID)
  const more = losing.total - losing.hidden - shown.length
  return [
    ...shown.map((page) =>
      [
        `${indent}${page.name}`,
        page.where.join(' › '),
        page.does ? DOES[page.does] : '',
        page.was ? WAS[page.was] : '',
      ]
        .filter(Boolean)
        .join('  '),
    ),
    ...(more > 0 ? [`${indent}${more} more`] : []),
    ...(losing.hidden > 0 ? [`${indent}${losing.hidden} you can’t open`] : []),
  ]
}

/** One thing to accept as lines: what goes, what goes with it, and the pages. Pure. */
export const lossLines = (
  loss: ToAccept & { losing?: LosingPages },
  indent: string,
  said = '',
): string[] => [
  `${indent}${[loss.title ?? loss.says, loss.loses, said].filter(Boolean).join('  ')}`,
  `${indent}  ${loss.id}`,
  ...losingLines(loss.losing, `${indent}  `),
]
