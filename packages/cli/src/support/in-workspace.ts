/**
 * `--workspace` on the commands that read and write pages (story 627): the open
 * workspace it names, for whoever is at this command line.
 */

import type { Db, Workspace } from '@crombolo/data'
import {
  type CromboloConfig,
  openNamed,
  refuseWhereLocked,
  type WorkspaceAsker,
  workspaceAsked,
} from '@crombolo/server'
import { Flags } from '@oclif/core'
import { CliError } from '../errors.ts'
import { signedInPerson } from './acting.ts'
import { asCliError } from './refusals.ts'
import { opensNew } from './workspace-name.ts'

export { COVERED_HINT, refusalWords } from './refusals.ts'

export const workspaceFlag = Flags.string({
  summary:
    'in this workspace, by its name or key, rather than the one in CROMBOLO_WORKSPACE; main, to read what is published',
  helpValue: '<name>',
})

/** Story 1120: beside `workspaceFlag` on every command that changes something. */
export const newWorkspaceFlag = Flags.boolean({
  summary: 'make the workspace if there is none of that name',
})

/** Where a command that changes something makes the change. */
export const changeFlags = { workspace: workspaceFlag, new: newWorkspaceFlag }

export const workspaceField = {
  name: 'workspace',
  type: 'string',
  nullable: true,
  description: 'the workspace it is in; null for what the site holds',
} as const

/**
 * The open workspace a name or key names, or undefined for `main`. With `--new`, one that no open
 * workspace has is opened.
 */
export async function workspaceHere(
  db: Db,
  config: CromboloConfig,
  named: string,
  options: { reading?: boolean } = {},
): Promise<Workspace | undefined> {
  try {
    return await workspaceAsked(db, named, askerHere(db, config), options)
  } catch (error) {
    throw asCliError(error)
  }
}

/** The open workspace a name or key names, opening none: undefined for `main` and for one still to open. */
export async function workspaceUnopened(
  db: Db,
  config: CromboloConfig,
  named: string,
): Promise<{ workspace: Workspace | undefined }> {
  let toOpen = false
  const asker: WorkspaceAsker = {
    person: signedInPerson(),
    mayWrite: () => refuseWhereLocked(config),
    ...(opensNew()
      ? {
          async open(name: string) {
            toOpen = true
            return { name } as Workspace
          },
        }
      : {}),
  }
  try {
    const found = await workspaceAsked(db, named, asker)
    return { workspace: toOpen ? undefined : found }
  } catch (error) {
    throw asCliError(error)
  }
}

/** Whoever is at this command line, as naming a workspace asks for them (story 669). */
export const askerHere = (db: Db, config: CromboloConfig): WorkspaceAsker => ({
  person: signedInPerson(),
  mayWrite: () => refuseWhereLocked(config),
  ...(opensNew() ? { open: (name: string) => openedHere(db, config, name) } : {}),
})

/** A workspace of this name opened for whoever is at this command line. */
export async function openedHere(db: Db, config: CromboloConfig, name: string): Promise<Workspace> {
  const owner = await ownerHere(db)
  if (!owner) throw new CliError('refused', 'Sign in first: `crombolo login`.')
  return openNamed(db, config, name, owner)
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
