/**
 * Which workspace a command works in (story 1120): the one `--workspace` names, else the one in
 * the environment, else Main for a command that reads and a refusal for one that changes
 * something. Here on a site and with `--profile` alike. docs/workspaces.md, "Which workspace a command works in".
 */
import { setting } from '@crombolo/server/settings'
import { CliError } from '../errors.ts'
import { refuseGone } from './gone-flags.ts'

export const WORKSPACE_VARIABLE = 'CROMBOLO_WORKSPACE'

/**
 * What a command does with the workspace: `change` needs one, `read` has Main without one,
 * `asks` settles it itself once it knows what it changes, and `flag` takes only `--workspace`.
 */
export type WorkspaceUse = 'change' | 'read' | 'asks' | 'flag'

export interface WorkspaceFlagValues {
  workspace?: string
  new?: boolean
}

export interface NamedWorkspace {
  /** Undefined for Main. */
  workspace: string | undefined
  /** Whether the environment named it. */
  fromEnvironment: boolean
}

let opens = false

/** Whether this command was given `--new`: a workspace no open one is named as is opened. */
export const opensNew = (): boolean => opens

/** Told of `--new` as the command's flags are read. */
export function askNew(asked: boolean): void {
  opens = asked
}

const isMain = (named: string) => named.toLowerCase() === 'main'

/** The workspace in the environment, if one is named there. */
export const workspaceInEnvironment = (): string | undefined =>
  setting(WORKSPACE_VARIABLE)?.trim() || undefined

/** The workspace named, by the flag or the environment; undefined where neither names one. */
export function workspaceGiven(flags: WorkspaceFlagValues): NamedWorkspace {
  const given = flags.workspace?.trim()
  if (flags.workspace !== undefined && !given)
    throw new CliError('usage', '--workspace needs the name of a workspace.')
  const workspace = given ?? workspaceInEnvironment()
  return { workspace, fromEnvironment: !given && workspace !== undefined }
}

const quoted = (word: string) =>
  /^[\w./:@=,+-]+$/.test(word) ? word : `'${word.replaceAll("'", "'\\''")}'`

/** The command as it was typed, with a workspace made for it. */
export function withNewWorkspace(command: string, argv: readonly string[]): string {
  const rest = argv.includes('--') ? argv.slice(argv.indexOf('--')) : []
  const said = (words: readonly string[]) => words.map((word) => ` ${quoted(word)}`).join('')
  const typed = [...command.split(':'), ...argv.slice(0, argv.length - rest.length)]
  return `crombolo${said(typed)} --workspace "My changes" --new${said(rest)}`
}

/** Refused for want of a workspace to change something in. */
export const needsWorkspace = (command: string, argv: readonly string[]): CliError =>
  new CliError(
    'usage',
    `Name a workspace to make this change in, with --workspace <name> or ${WORKSPACE_VARIABLE}. Nothing was changed.`,
    { hint: `To make one for it: ${withNewWorkspace(command, argv)}` },
  )

/** The workspace a command works in, refused where it changes something and none is named. */
export function workspaceNamed(
  flags: WorkspaceFlagValues,
  { reading, command, argv }: { reading: boolean; command: string; argv: readonly string[] },
): NamedWorkspace {
  const named = workspaceGiven(flags)
  if (reading) return named
  if (named.workspace === undefined) throw needsWorkspace(command, argv)
  if (isMain(named.workspace))
    throw new CliError(
      'usage',
      'Main changes only when a workspace is published. Nothing was changed.',
      { hint: `Name a workspace, with --workspace <name> or ${WORKSPACE_VARIABLE}.` },
    )
  return named
}

/** The workspace a `workspace` command names, or the environment's where none is written. */
export function workspaceWritten(written: string | undefined): NamedWorkspace {
  if (written !== undefined) return { workspace: written, fromEnvironment: false }
  const workspace = workspaceInEnvironment()
  if (workspace === undefined)
    throw new CliError('usage', `Name the workspace, or set ${WORKSPACE_VARIABLE} to its name.`)
  return { workspace, fromEnvironment: true }
}

/** What a command says of itself that decides its place. */
interface Declared {
  flags?: Record<string, object>
  args?: Record<string, object>
  spec?: { effects: string }
  workspaceUse?: WorkspaceUse
}

interface Parsed {
  flags: object
  args: object
}

/**
 * Reads the place a command works in into what was parsed of it, refusing a flag that has gone.
 * Undefined for a command that has none, or settles its own.
 */
export function inPlace(
  { flags: takes = {}, args: names = {}, spec, workspaceUse }: Declared,
  command: string,
  argv: readonly string[],
  parsed: Parsed,
): NamedWorkspace | undefined {
  const flags = parsed.flags as WorkspaceFlagValues & Record<string, unknown>
  const args = parsed.args as Record<string, unknown>
  refuseGone(takes, flags, flags.workspace?.trim() || workspaceInEnvironment())
  askNew(flags.new === true)
  const arg = Object.keys(names).find(
    (name) => (names[name] as { fromEnvironment?: true }).fromEnvironment,
  )
  if (arg !== undefined) {
    const written = workspaceWritten(args[arg] as string | undefined)
    args[arg] = written.workspace
    return written
  }
  if (!('workspace' in takes)) return undefined
  const use = workspaceUse ?? (spec?.effects === 'read_only' ? 'read' : 'change')
  if (use === 'asks' || use === 'flag') return undefined
  const named = workspaceNamed(flags, { reading: use === 'read', command, argv })
  if (named.workspace === undefined) delete flags.workspace
  else flags.workspace = named.workspace
  return named
}
