/**
 * Who a command acts as (story 350): the person signed in to the site, whom the
 * gate found before the command ran, or the command line when nobody is and
 * the site lets commands run without a sign-in.
 */
import { hasSection, type Principal } from '@crombolo/api-management/domain'
import { type Actor, operatorActor, userActor } from '@crombolo/content'
import type { Db } from '@crombolo/data'
import { CliError } from '../errors.ts'
import { commandActorName } from '../operations/commands.ts'

let person: Principal | undefined

export function actAs(principal: Principal | undefined): void {
  person = principal
}

/** The signed-in person, when there is one. */
export const signedInPerson = (): Principal | undefined => person

/** Whether whoever a command acts as may open an item of this site's. */
export const mayOpenHere = async (db: Db, key: string): Promise<boolean> =>
  (await import('@crombolo/server/content-commands')).mayOpen(db, person, key)

/** Whom the audit log names for a command: the signed-in person, by key and name. */
export const signedIn = (): { key: string; name: string } | undefined =>
  person && { key: person.id, name: person.name }

/** Whether whoever a command acts as holds what a type is changed with (story 854): Members for a member type, Code for any other. */
export const holdsType = (member: boolean): boolean =>
  !person || hasSection(person, member ? 'members' : 'code')

/** Refused where whoever a command acts as holds no such section. */
export function needsType(member: boolean): void {
  if (!holdsType(member))
    throw new CliError(
      'refused',
      `${member ? 'A member type' : 'This'} needs the ${member ? 'Members' : 'Code'} section, which your groups don't give you.`,
    )
}

/** The retired flag's answer, naming what an administrator uses now (story 672). */
export const SKIP_APPROVAL_RETIRED =
  '--skip-approval is retired: an administrator makes a covered change in Main with --without-approval --reason <text>.'

/** The hint a refusal for approval gives, naming what an administrator uses now (story 672). */
export const approvalHint = (reason: string) =>
  `${reason} An administrator may go ahead with --without-approval --reason <text>; the audit log records it.`

/**
 * The actor a write is made as. `--without-approval` asks a covered write to Main to skip its
 * workflows, where they let a publisher (story 671); with `--reason`, an administrator's goes
 * past them all (story 672). `--skip-approval` is retired.
 */
export function commandActor(
  options: { skipApproval?: boolean; withoutApproval?: boolean; reason?: string } = {},
): Actor {
  if (options.skipApproval) throw new CliError('usage', SKIP_APPROVAL_RETIRED)
  if (options.reason !== undefined && !options.withoutApproval)
    throw new CliError('usage', '--reason goes with --without-approval.')
  const asked = {
    withoutApproval: options.withoutApproval,
    ...(options.reason !== undefined ? { reason: options.reason } : {}),
  }
  if (!person) return operatorActor(commandActorName(), asked)
  return userActor(person, { source: 'cli' }, asked)
}
