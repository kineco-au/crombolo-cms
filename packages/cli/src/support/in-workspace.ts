/**
 * `--workspace` on the commands that read and write pages (story 627): the open
 * workspace it names, for whoever is at this command line.
 */

import {
  ITEM_LIVE_WITH_WORKSPACE,
  LIVE_WITH_WORKSPACE,
  SCHEDULE_THE_WORKSPACE,
} from '@crombolo/content'
import type { Db } from '@crombolo/data'
import { isWorkspaceMember, type Workspace, WorkspaceRepository } from '@crombolo/data'
import { type CromboloConfig, openWorkspaceFor, STAGED_WHOLE, sentReadOnly } from '@crombolo/server'
import { Flags } from '@oclif/core'
import { CliError } from '../errors.ts'
import { signedInPerson } from './acting.ts'

const MAIN = 'main'

export const workspaceFlag = Flags.string({
  summary: 'in this workspace, by its name or key, opened if there is none; main for the site',
  helpValue: '<name>',
})

export const workspaceField = {
  name: 'workspace',
  type: 'string',
  nullable: true,
  description: 'the workspace it is in; null for what the site holds',
} as const

const UUID_SHAPE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

/**
 * The open workspace a name or key names, or undefined for `main`. A change naming one that
 * no open workspace has opens it (story 669).
 */
export async function workspaceHere(
  db: Db,
  config: CromboloConfig,
  named: string,
  options: { reading?: boolean } = {},
): Promise<Workspace | undefined> {
  if (!config.workspaces) throw new CliError('refused', 'This site has workspaces turned off.')
  const wanted = named.trim().toLowerCase()
  if (wanted === MAIN) return undefined
  const person = signedInPerson()
  const all = (await new WorkspaceRepository(db).all()).filter((w) => w.state === 'open')
  const open = all.filter((w) => !person || isWorkspaceMember(w, person.id, person.groupKeys))
  const found =
    open.find((w) => w.key === wanted) ?? open.find((w) => w.name.toLowerCase() === wanted)
  const isNamed = (w: Workspace) => w.key === wanted || w.name.toLowerCase() === wanted
  if (!found && !options.reading && !all.some(isNamed) && !UUID_SHAPE.test(wanted)) {
    // Story 669: a change named for a workspace that is not there opens it.
    const owner = await ownerHere(db)
    if (!owner) throw new CliError('refused', 'Sign in first: `crombolo login`.')
    return openWorkspaceFor(db, config, named.trim(), owner)
  }
  if (!found)
    throw new CliError('not_found', `There is no open workspace "${named}".`, {
      hint:
        open.length > 0
          ? `Open ones: ${open.map((w) => w.name).join(', ')}.`
          : '`crombolo workspace open <name>` opens one.',
    })
  if (found.sent && !options.reading) throw new CliError('refused', sentReadOnly(found))
  if (found.stagedReadOnly && !options.reading) throw new CliError('refused', STAGED_WHOLE)
  return found
}

/** Who a workspace opened here belongs to: the person signed in, or the site's administrator. */
export async function ownerHere(db: Db): Promise<{ key: string; name: string } | undefined> {
  const person = signedInPerson()
  if (person) return { key: person.id, name: person.name }
  const admin = await db.q
    .selectFrom('user_account as u')
    .innerJoin('user_group_member as m', 'm.user_id', 'u.id')
    .innerJoin('user_group as g', 'g.id', 'm.user_group_id')
    .select(['u.key', 'u.user_name'])
    .where('g.alias', '=', 'admin')
    .orderBy('u.id')
    .limit(1)
    .executeTakeFirst()
  return admin ? { key: String(admin.key), name: String(admin.user_name) } : undefined
}

/** The workspace a page command works in: the one named (story 627); none for Main. */
export async function workspaceForPages(
  db: Db,
  config: CromboloConfig,
  named: string | undefined,
  options: { reading?: boolean } = {},
): Promise<Workspace | undefined> {
  return named === undefined ? undefined : workspaceHere(db, config, named, options)
}

/** A Library item shown or copied with `--workspace`, refused: those are Main's (story 684). */
export function refuseLibraryInWorkspace(workspace: string | undefined): void {
  if (workspace !== undefined)
    throw new CliError('usage', 'A Library item is shown and copied in Main only.')
}

/** Where a change went, for a command to end with. */
export const heldIn = (workspace: Pick<Workspace, 'name'>): string =>
  `\nIn the workspace "${workspace.name}": \`crombolo workspace publish\` brings it into the site.`

/**
 * Story 671: a covered change made in Main all the same, where every workflow covering it lets
 * whoever is signed in skip it.
 */
export const withoutApprovalFlag = Flags.boolean({
  summary: 'make it in Main, skipping the workflows covering it where each lets you; audited',
})

/** Story 672: an administrator's reason, which takes `--without-approval` past every workflow. */
export const reasonFlag = Flags.string({
  summary:
    'with --without-approval: an administrator goes past every workflow, saying why; told to its approvers',
  helpValue: '<text>',
  dependsOn: ['without-approval'],
})

/** Story 672: retired; answered with what an administrator uses now. */
export const skipApprovalFlag = Flags.boolean({
  summary: 'retired: an administrator uses --without-approval --reason <text>',
})

/** Story 669: a covered page's refusal, naming the flag that makes the change in a workspace. */
export const COVERED_HINT =
  'Add --workspace <name> to make the change in a workspace, opened if there is none.'

/** The words a refusal is given in: a covered page's with `--workspace` named. */
export const refusalWords = (result: { kind: string; reason: string }): string =>
  result.kind === 'covered' ? `${result.reason} ${COVERED_HINT}` : result.reason

/** Story 793: a publish asked in a workspace, refused before one is opened for it. */
export function refusePublishThere(
  flags: { workspace?: string; publish?: boolean },
  library = false,
): void {
  if (!flags.publish || flags.workspace === undefined) return
  if (flags.workspace.trim().toLowerCase() === MAIN) return
  throw new CliError('refused', library ? ITEM_LIVE_WITH_WORKSPACE : LIVE_WITH_WORKSPACE, {
    hint: '`crombolo content update` saves it, and `crombolo content bring-back` brings it back.',
  })
}

/** Story 788: a page's own time asked in a workspace, refused before one is opened for it. */
export function refuseTimesThere(flags: { workspace?: string; at?: string; until?: string }): void {
  if (flags.at === undefined && flags.until === undefined) return
  if (flags.workspace === undefined || flags.workspace.trim().toLowerCase() === MAIN) return
  throw new CliError('refused', SCHEDULE_THE_WORKSPACE, {
    hint: '`crombolo workspace publish <name> --at <time>` schedules it.',
  })
}
