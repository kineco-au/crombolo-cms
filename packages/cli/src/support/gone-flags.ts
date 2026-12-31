/**
 * Flags a command took before 0.118.0 (story 1120). Each is still read, kept out of the help, and
 * refused with what to write instead, so that a script finds out before it changes anything.
 */
import { Flags } from '@oclif/core'
import { CliError } from '../errors.ts'

const PUBLISHES = 'Main changes only when a workspace is published.'

interface Gone {
  says: string
  /** The command to run in its place, for the workspace named. */
  instead(workspace: string): string
}

const GONE = {
  publish: { says: PUBLISHES, instead: (w) => `crombolo workspace publish ${w}` },
  'to-main': { says: PUBLISHES, instead: (w) => `crombolo workspace publish ${w}` },
  at: {
    says: 'A workspace is what is published at a time.',
    instead: (w) => `crombolo workspace publish ${w} --at <time>`,
  },
  until: {
    says: 'A workspace is what is published until a time.',
    instead: (w) => `crombolo workspace publish ${w} --until <time>`,
  },
  'skip-workflows': {
    says: 'Approval is skipped as a workspace is published.',
    instead: (w) => `crombolo workspace publish ${w} --without-approval`,
  },
  'skip-approval': {
    says: 'Approval is skipped as a workspace is published.',
    instead: (w) => `crombolo workspace publish ${w} --without-approval`,
  },
  'without-approval': {
    says: 'Approval is skipped as a workspace is published.',
    instead: (w) => `crombolo workspace publish ${w} --without-approval`,
  },
  reason: {
    says: 'Approval is skipped as a workspace is published.',
    instead: (w) => `crombolo workspace publish ${w} --without-approval --reason <text>`,
  },
} satisfies Record<string, Gone>

export type GoneName = keyof typeof GONE

/** The three that skipped approval of a change made in Main. */
export const APPROVAL_GONE = ['skip-approval', 'without-approval', 'reason'] as const

const TAKES_A_VALUE: ReadonlySet<GoneName> = new Set(['at', 'until', 'reason'])
/** Each flag that has gone, with its own words where a command has some. */
const gone = new WeakMap<object, OwnWords | undefined>()

/** What a command that never had a workspace to publish says instead. */
interface OwnWords {
  says: string
  hint: string
}

/** The flags named, as ones that have gone. */
export function goneFlags(...names: GoneName[]) {
  return Object.fromEntries(
    names.map((name) => {
      const summary = `gone: ${GONE[name].instead('<name>')}`
      const flag = TAKES_A_VALUE.has(name)
        ? Flags.string({ summary, hidden: true })
        : Flags.boolean({ summary, hidden: true })
      gone.set(flag, undefined)
      return [name, flag]
    }),
  )
}

/** `--publish` on a command that never named a workspace to publish, in its own words. */
export function gonePublish(words: OwnWords) {
  const publish = Flags.boolean({ summary: `gone: ${words.says}`, hidden: true })
  gone.set(publish, words)
  return { publish }
}

/** Refused where a flag that has gone was given. */
export function refuseGone(
  declared: Record<string, object>,
  given: Record<string, unknown>,
  workspace: string | undefined,
): void {
  const name = Object.keys(declared).find(
    (one) => gone.has(declared[one] as object) && given[one] !== undefined && given[one] !== false,
  ) as GoneName | undefined
  if (name === undefined) return
  const own = gone.get(declared[name] as object)
  if (!own) refuse(name, workspace)
  throw new CliError('usage', `--${name} has gone. ${own.says} Nothing was changed.`, {
    hint: own.hint,
  })
}

/** `--without-approval` refused where a workspace holds the change. */
export const refuseApprovalGone = (workspace: string | undefined): never =>
  refuse('without-approval', workspace)

function refuse(name: GoneName, workspace: string | undefined): never {
  const { says, instead } = GONE[name]
  const named = workspace === undefined || workspace.toLowerCase() === 'main' ? '<name>' : workspace
  throw new CliError('usage', `--${name} has gone. ${says} Nothing was changed.`, {
    hint: `Make the change with --workspace, then \`${instead(/^[\w.<>-]+$/.test(named) ? named : `"${named}"`)}\`.`,
  })
}
