/**
 * Where a command's change to a Settings value goes, in a site's own folder and on a hosted
 * one alike: the workspace `--workspace` names, opened if there is none, or Main, where a
 * workflow naming settings holds it. docs/workflows.md, "Kinds in Main".
 */
import type { Principal } from '@crombolo/api-management/domain'
import type { MediaActor } from '@crombolo/content'
import {
  type Db,
  isWorkspaceMember,
  type Workspace,
  WorkspaceFileRepository,
  WorkspaceRepository,
} from '@crombolo/data'
import { CommandRefusal } from './command-refusal.ts'
import { type CromboloConfig, contentLocked, groupsManaged } from './config.ts'
import { openWorkspaceFor } from './content-operations.ts'
import { kindCoveredInMain, recordKindPassed } from './kinds-in-main.ts'
import { GROUPS_DEFINED_OUTSIDE } from './managed-users.ts'
import type { TellOptions } from './without-approval.ts'
import {
  LEFT_BEHIND,
  lockedSays,
  MAIN_NAME_TAKEN,
  runInWorkspace,
  STAGED_WHOLE,
  sentReadOnly,
} from './workspaces.ts'

const MAIN = 'main'
const UUID_SHAPE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

/** Who names a workspace. */
export interface WorkspaceAsker {
  /** Undefined for the command line itself, which may use any. */
  person: Principal | undefined
  /** Opens one of this name for whoever asks, or refuses. Left out where none is to be opened. */
  open?(name: string): Promise<Workspace>
  /** Throws where the site takes no change but the ones sent to it: `refuseWhereLocked`. */
  mayWrite?(): void
}

async function called(db: Db, named: string, person: Principal | undefined) {
  const wanted = named.trim().toLowerCase()
  const all = (await new WorkspaceRepository(db).all()).filter((w) => w.state === 'open')
  const open = all.filter((w) => !person || isWorkspaceMember(w, person.id, person.groupKeys))
  const byName = open.filter((w) => w.name.toLowerCase() === wanted)
  return {
    // Story 1148: a change with no workspace only where no workspace has the name.
    found: open.find((w) => w.key === wanted) ?? byName.find((w) => !w.changeOnly) ?? byName[0],
    open: open.filter((w) => !w.changeOnly),
    /** Whether an open one has the name, whoever's it is. */
    taken: all.some((w) => w.key === wanted || (!w.changeOnly && w.name.toLowerCase() === wanted)),
  }
}

/** The open workspace a name or key names, if there is one; undefined for `main` too. */
export async function workspaceIfOpen(
  db: Db,
  named: string | undefined,
  person: Principal | undefined,
): Promise<Workspace | undefined> {
  if (named === undefined) return undefined
  return (await called(db, named, person)).found
}

/** What to do about a name no open workspace has: `--new` where the command could open it. */
export const noSuchHint = (open: ReadonlyArray<{ name: string }>, opens: boolean): string =>
  [
    opens ? 'Add --new to make it.' : undefined,
    open.length > 0
      ? `Open ones: ${open.map((w) => w.name).join(', ')}.`
      : opens
        ? undefined
        : '`crombolo workspace open <name>` opens one.',
  ]
    .filter(Boolean)
    .join(' ')

/**
 * The open workspace a name or key names, or undefined for `main`. One that no open workspace has
 * is refused, unless whoever asks said to open it (story 1120).
 */
export async function workspaceAsked(
  db: Db,
  named: string,
  asker: WorkspaceAsker,
  options: { reading?: boolean } = {},
): Promise<Workspace | undefined> {
  const wanted = named.trim().toLowerCase()
  if (wanted === MAIN) return undefined
  if (!options.reading) asker.mayWrite?.()
  const { found, open, taken } = await called(db, named, asker.person)
  if (!found) {
    const mayBeOpened = !taken && !UUID_SHAPE.test(wanted)
    // What is read before the first write to one still to open is as Main has it.
    if (mayBeOpened && asker.open) return options.reading ? undefined : asker.open(named.trim())
    throw new CommandRefusal(
      'not_found',
      `There is no open workspace "${named}".`,
      noSuchHint(open, !options.reading && mayBeOpened),
    )
  }
  if (found.sent && !options.reading) throw new CommandRefusal('refused', sentReadOnly(found))
  if (found.changeOnly && !options.reading)
    throw new CommandRefusal(
      'refused',
      `"${found.name}" is a change with no workspace, so nothing goes into it.`,
      `\`crombolo changes edit ${found.key}\` makes it a workspace.`,
    )
  if (found.stagedReadOnly && !options.reading) throw new CommandRefusal('refused', STAGED_WHOLE)
  return found
}

/** Refused where the site takes its content by change, as its back office refuses it. */
export function refuseWhereLocked(
  config: Pick<CromboloConfig, 'contentEditing' | 'contentEditedAt'>,
): void {
  if (!contentLocked(config)) return
  throw new CommandRefusal('refused', lockedSays(config.contentEditedAt))
}

/**
 * The same for a user group, which the back office holds as content, unless groups are defined
 * outside the site: then nobody changes one here.
 */
export function refuseGroupWhereLocked(
  config: Pick<CromboloConfig, 'contentEditing' | 'contentEditedAt' | 'groups'>,
): void {
  if (contentLocked(config) && groupsManaged(config))
    throw new CommandRefusal('refused', GROUPS_DEFINED_OUTSIDE)
  refuseWhereLocked(config)
}

/** A change to a Settings value, as a command asks for it. */
export interface SettingAsked {
  /** The workspace named; Main without one. */
  workspace?: string
  asker: WorkspaceAsker
  actor: MediaActor
  /** False where the site is known to hold nothing in Main. */
  gated?: boolean
  tell?: TellOptions
}

/**
 * Story 684: a Settings value saved where its change goes: in the workspace named, or Main,
 * refused where a workflow naming settings covers it unless an administrator gives a reason.
 */
export async function saveSettingAsked<T>(
  db: Db,
  config: CromboloConfig,
  asked: SettingAsked,
  item: { key: string; name: string },
  save: () => Promise<T>,
): Promise<{ value: T; workspace?: Workspace }> {
  const workspace =
    asked.workspace === undefined
      ? undefined
      : await workspaceAsked(db, asked.workspace, asked.asker)
  if (workspace) {
    if ((await new WorkspaceFileRepository(db).leftBehind(workspace.id)).length > 0)
      throw new CommandRefusal('refused', `${LEFT_BEHIND.title}. ${LEFT_BEHIND.detail}`)
    return { value: await runInWorkspace(workspace, save), workspace }
  }
  const verdict =
    asked.gated === false
      ? undefined
      : await kindCoveredInMain(db, asked.actor, [{ kind: 'settings', ...item, does: 'change' }], {
          on: config.publishWithoutApproval !== false,
          workspaceOnly: config.mainWorkspaceOnly === true,
        })
  if (verdict && 'refusal' in verdict)
    throw new CommandRefusal('covered', verdict.refusal.reason, 'Nothing was changed.')
  const value = await save()
  if (verdict) await recordKindPassed(db, asked.actor, verdict.passed, asked.tell)
  return { value }
}

/** Refused where a workspace to be opened may not have this name. */
export function needWorkspaceName(name: string): void {
  if (!name || name.length > 255)
    throw new CommandRefusal('usage', 'A workspace needs a name of up to 255 characters.')
  if (name.toLowerCase() === MAIN) throw new CommandRefusal('usage', MAIN_NAME_TAKEN)
}

/** A workspace opened by name for someone, its name held to the back office's rules. */
export async function openNamed(
  db: Db,
  config: CromboloConfig,
  name: string,
  owner: { key: string; name: string },
  from?: Parameters<typeof openWorkspaceFor>[4],
): Promise<Workspace> {
  needWorkspaceName(name)
  return openWorkspaceFor(db, config, name, owner, from)
}
