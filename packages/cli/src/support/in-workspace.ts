/**
 * `--workspace` on the commands that read and write pages (story 627): the open
 * workspace it names, for whoever is at this command line.
 */

import type { Db } from '@crombolo/data'
import { isWorkspaceMember, type Workspace, WorkspaceRepository } from '@crombolo/data'
import {
  type CromboloConfig,
  openWorkspaceFor,
  ownWorkspace,
  SENT_READ_ONLY,
  STAGED_WHOLE,
} from '@crombolo/server'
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
  if (wanted === MAIN) {
    if (config.workspacesRequired && !options.reading)
      throw new CliError('refused', 'This site is changed in a workspace: name one, or none.')
    return undefined
  }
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
  if (found.sent && !options.reading) throw new CliError('refused', SENT_READ_ONLY)
  if (found.stagedReadOnly && !options.reading) throw new CliError('refused', STAGED_WHOLE)
  return found
}

/** Whose own workspace a change made here goes into: the person signed in, or the site's administrator. */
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

/**
 * The workspace a page command works in: the one named, or the person's own where the site
 * requires one, as the back office's does (stories 386, 627); none for Main.
 */
export async function workspaceForPages(
  db: Db,
  config: CromboloConfig,
  named: string | undefined,
  options: { reading?: boolean } = {},
): Promise<Workspace | undefined> {
  if (named !== undefined) return workspaceHere(db, config, named, options)
  if (!config.workspaces || !config.workspacesRequired) return undefined
  const owner = await ownerHere(db)
  return owner && ownWorkspace(db, owner)
}

/** A Library item with `--workspace`, refused: the flag is for pages. */
export function refuseLibraryInWorkspace(workspace: string | undefined): void {
  if (workspace !== undefined)
    throw new CliError('usage', '--workspace is for pages, not Library items.')
}

/** Where a change went, for a command to end with. */
export const heldIn = (workspace: Pick<Workspace, 'name'>): string =>
  `\nIn the workspace "${workspace.name}": \`crombolo workspace merge\` brings it into the site.`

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
