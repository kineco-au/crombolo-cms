/**
 * Any error a command lets go of, as a `CliError`: the kind it is, so the exit
 * code and the envelope follow from one table.
 */
import {
  classifyContention,
  InTheWayError,
  MigrationStepError,
  SensitiveFieldKept,
  UpgradeRefusedError,
  UpgradeStateError,
} from '@crombolo/data'
import {
  BackupRefusedError,
  BackupRequiredError,
  CommandError,
  CommandRefusal,
  PassphraseError,
  PgToolsMissingError,
  setting,
} from '@crombolo/server'
import { CliError, ERROR_KINDS, type ErrorKind } from './errors.ts'
import { RemoteError, TimedOut } from './remote/client.ts'
import { LOCKED_CODE, SCHEDULED_CHANGE, SCHEDULED_HINT } from './support/accept.ts'
import { codeDetails } from './support/not-staged-now.ts'
import { cliRefusal } from './support/refusals.ts'

const REMOTE_CODES: Record<string, ErrorKind> = {
  [SCHEDULED_CHANGE]: 'refused',
  'sign-in-required': 'auth',
  'ci-sign-in-refused': 'auth',
  'ci-identity-unavailable': 'auth',
  'ci-sign-in-unsupported': 'auth',
  'host-refused': 'refused',
  [LOCKED_CODE]: 'refused',
  'not-staged': 'refused',
  'loses-answers': 'refused',
  'unknown-group': 'refused',
  'server-behind': 'unavailable',
  'editing-paused': 'unavailable',
  'insecure-remote': 'usage',
  unreachable: 'unavailable',
  'not-a-remote': 'not_found',
}

function remoteKind(error: RemoteError): ErrorKind {
  const { code, status } = error.problem
  const known = REMOTE_CODES[code]
  if (known) return known
  if (status === 401) return 'auth'
  if (status === 403) return 'refused'
  if (status === 404) return 'not_found'
  if (status === 409) return 'conflict'
  if (status === 429 || status >= 500) return 'unavailable'
  return 'refused'
}

const SYSTEM_CODES: Record<string, ErrorKind> = {
  ENOENT: 'io',
  EACCES: 'io',
  EPERM: 'io',
  ENOSPC: 'io',
  EISDIR: 'io',
  ENOTDIR: 'io',
  ECONNREFUSED: 'unavailable',
  ECONNRESET: 'unavailable',
  ETIMEDOUT: 'unavailable',
  ENOTFOUND: 'unavailable',
  EAI_AGAIN: 'unavailable',
}

/**
 * The parser's sentence without its advice: the note about a repeatable flag
 * swallowing arguments does not apply, since every repeatable flag here takes
 * one value each time, and the pointer to --help is the hint.
 */
function parserMessage(message: string): string {
  return (
    message
      .split(/\n\s*\nNote: /)[0]
      ?.split('\n')
      .filter((line) => !/^See more help with/.test(line))
      .join('\n')
      .trim() ?? message
  )
}

export function classify(error: unknown): CliError {
  if (error instanceof CliError) return error
  if (error instanceof CommandRefusal) return cliRefusal(error)
  if (error instanceof TimedOut)
    return new CliError('timeout', error.message, {
      hint: `The job carries on at the remote: \`crombolo remote job ${error.job.id}\` watches it again.`,
    })
  if (error instanceof RemoteError)
    return new CliError(remoteKind(error), error.message, {
      details: error.problem.scheduled ?? error.problem.items ?? codeDetails(error),
      ...(error.problem.code === SCHEDULED_CHANGE ? { hint: SCHEDULED_HINT } : {}),
    })
  if (error instanceof InTheWayError)
    return new CliError('refused', `${error.message}.`, {
      hint: SCHEDULED_HINT,
      details: error.changes,
    })
  if (error instanceof SensitiveFieldKept) return new CliError('refused', error.message)
  if (error instanceof PassphraseError)
    return new CliError('auth', error.message, { details: error.problems })
  if (error instanceof CommandError)
    return new CliError('refused', error.message, {
      details: error.problems.length > 0 ? error.problems : undefined,
    })
  if (error instanceof BackupRequiredError)
    return new CliError(
      'refused',
      `Postgres needs a backup before this writes${error.detail ? `, and none could be taken: ${error.detail}` : '.'}`,
      {
        hint: 'Or set CROMBOLO_PG_DUMP to a command that takes one, or take one yourself and pass --backup-taken.',
      },
    )
  if (error instanceof BackupRefusedError || error instanceof PgToolsMissingError)
    return new CliError('refused', error.message)
  if (error instanceof UpgradeStateError) return new CliError('refused', error.message)
  if (error instanceof UpgradeRefusedError) return new CliError('refused', error.message)
  if (error instanceof MigrationStepError) return new CliError('internal', error.message)
  if (classifyContention(error)) return new CliError('conflict', (error as Error).message)
  if (error instanceof Error) {
    const renamed = renamedCommand(error.message)
    if (renamed) return new CliError('usage', renamed)
    const retired = retiredCommand(error.message)
    if (retired) return new CliError('usage', retired.message, { hint: retired.hint })
  }
  // The parser's own errors: an unknown flag, a missing argument, a bad value;
  // and, before any command runs, an unknown command.
  // A flag's own parse, such as an integer's, throws a plain Error the parser only rewords.
  if (
    error instanceof Error &&
    ('parse' in error ||
      /^command .* not found$/.test(error.message) ||
      /^Parsing --\S+ \n/.test(error.message))
  )
    return new CliError('usage', parserMessage(error.message), {
      hint: 'Pass --help to see what it takes.',
    })
  const code = (error as { code?: unknown } | null)?.code
  if (typeof code === 'string' && SYSTEM_CODES[code])
    return new CliError(SYSTEM_CODES[code], (error as Error).message)
  return new CliError('internal', error instanceof Error ? error.message : String(error), {
    details: setting('CROMBOLO_DEBUG') && error instanceof Error ? error.stack : undefined,
  })
}

/** The names a workspace being published took in 0.111 (story 794), said whole. */
const RENAMED: ReadonlyArray<[was: RegExp, says: string]> = [
  [/^command workspace:merge\b.* not found$/, 'This is now `crombolo workspace publish`.'],
  [
    /^Nonexistent flags?:(?=[^\n]* --merge(?:,|\s|$))/,
    '`--merge` has gone: publish with `crombolo workspace publish`.',
  ],
  [/^Nonexistent flags?:(?=[^\n]* --merged(?:,|\s|$))/, '`--merged` is now `--published`.'],
]

/** What is said of a command or flag called something else now; undefined for any other. */
export const renamedCommand = (message: string): string | undefined =>
  RENAMED.find(([was]) => was.test(message))?.[1]

/** The commands that have gone, in which release, and what does what each did (stories 752 and 765). */
const RETIRED: ReadonlyArray<[command: RegExp, release: string, hint: string]> = [
  [
    /^forms:field\b/,
    '0.109.0',
    'A form asks what its type does: `crombolo types property add|update|remove <type> <field>`.',
  ],
  [
    /^forms:(?:page|group)\b/,
    '0.109.0',
    "A form's steps and layout are the markup in its file, components/forms/<alias>.tsx.",
  ],
  [
    /^forms:(?:handler|workflow)\b/,
    '0.109.0',
    'What a form does is its action: `crombolo components new actions/<name>`.',
  ],
  [
    /^forms:update\b/,
    '0.109.0',
    "A form's name and words are in its file, components/forms/<alias>.tsx; its limits and approval are its type's: `crombolo types update <type>`.",
  ],
  [
    /^forms:entries\b/,
    '0.110.0',
    'What visitors sent is under `crombolo entries list|show|export|approve|reject|delete`.',
  ],
  [
    /^content:unschedule\b/,
    '0.118.0',
    'A page has no time of its own. `crombolo workspace unschedule <name>` takes the time off a workspace.',
  ],
]

/** What is said of a command that has gone; undefined for one there never was. */
export function retiredCommand(message: string): { message: string; hint: string } | undefined {
  const command = /^command (\S+) not found$/.exec(message)?.[1]
  const gone = command ? RETIRED.find(([name]) => name.test(command)) : undefined
  if (!command || !gone) return undefined
  const [, release, hint] = gone
  return { message: `\`crombolo ${command.replaceAll(':', ' ')}\` is gone in ${release}.`, hint }
}

/** A detail in words: a string as it is, an object by its text or message, anything else as JSON. */
function detailText(item: unknown): string {
  if (typeof item === 'string') return item
  if (item && typeof item === 'object') {
    const { text, message } = item as { text?: unknown; message?: unknown }
    if (typeof text === 'string') return text
    if (typeof message === 'string') return message
  }
  return JSON.stringify(item) ?? String(item)
}

/**
 * Says a failure. In JSON mode stderr's last line is the envelope; in text mode
 * a person reads sentences, and when stderr is not a terminal the envelope
 * follows them as the last line, so a script reading a pipe can branch on it
 * without asking for JSON.
 */
export function reportFailure(failure: CliError, json: boolean): void {
  if (!json) {
    // What is in the way of a scheduled workspace is its message already.
    if (Array.isArray(failure.details) && failure.hint !== SCHEDULED_HINT)
      for (const item of failure.details) process.stderr.write(`  ${detailText(item)}\n`)
    else if (typeof failure.details === 'string') process.stderr.write(`${failure.details}\n`)
    process.stderr.write(`${failure.message}\n`)
    if (failure.hint) process.stderr.write(`  ${failure.hint}\n`)
    if (process.stderr.isTTY) return
  }
  const kind = ERROR_KINDS[failure.kind]
  process.stderr.write(
    `${JSON.stringify({
      error: {
        kind: failure.kind,
        message: failure.message,
        ...(failure.hint ? { hint: failure.hint } : {}),
        ...(failure.details !== undefined ? { details: failure.details } : {}),
        exit_code: kind.exitCode,
        ...('retryable' in kind ? { retryable: kind.retryable } : {}),
      },
    })}\n`,
  )
}
