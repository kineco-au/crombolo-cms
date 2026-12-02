/**
 * Story 479: a site's back-office users in a file of their own, as 477 moves members.
 * `users export` writes user groups and users, sealed, marked `users`; `users import` is the
 * only thing that applies one, adding unless told to update. A user group here keeps its
 * rights; the user running the import is never changed; an import that would leave no
 * enabled administrator is refused; and a user whose password, e-mail or disabled flag it
 * changed is signed out.
 */
import { AuthStore } from '@crombolo/auth'
import { normaliseUuid } from '@crombolo/core'
import {
  currentSchemaState,
  type Db,
  type Finding,
  type TransferRun,
  TransferRunRepository,
  UserGroupRepository,
  UserRepository,
} from '@crombolo/data'
import {
  applyPeople,
  type BundlePeople,
  exportPeople,
  type NodeResolutions,
  type PersonPlan,
  planPeople,
  type Resolution,
  type RevertResult,
  usersFilePeople,
} from '@crombolo/transfer'
import { CommandError } from './bundle-install.ts'
import { type CromboloConfig, groupsManaged, usersManaged } from './config.ts'
import {
  auditPeopleFile,
  isPeopleRun,
  peopleRun,
  peopleRuns,
  readPeopleFile,
  revertPeopleRun,
  writePeopleFile,
} from './people-file.ts'

/** The Administrators group's alias, whose enabled members keep a site reachable. */
const ADMIN_ALIAS = 'admin'

/** Stories 404, 405: why a site whose users or groups come from elsewhere moves none. Pure. */
const managedElsewhere = (config: CromboloConfig): string | undefined =>
  usersManaged(config)
    ? 'This site’s users are managed outside it, so they do not move in a file.'
    : groupsManaged(config)
      ? 'This site’s user groups are defined outside it, so its users do not move in a file.'
      : undefined

export interface UsersExportOptions {
  out: string
  passphrase: string
  /** User group aliases: only those groups, their users and memberships of them. */
  groups?: readonly string[]
  withPasswords?: boolean
  anonymise?: boolean
  by?: string
}

export interface UsersExportResult {
  out: string
  userGroups: number
  users: number
  passwords: boolean
  anonymised: boolean
}

/** Writes this site's user groups and users to a sealed users file. */
export async function exportUsers(
  db: Db,
  config: CromboloConfig,
  options: UsersExportOptions,
): Promise<UsersExportResult> {
  const elsewhere = managedElsewhere(config)
  if (elsewhere) throw new CommandError(elsewhere)
  if (!options.passphrase)
    throw new CommandError('A users file is always sealed: give a passphrase.')
  const shaped = usersFilePeople(await exportPeople(db, { members: false, users: true }), {
    ...(options.groups ? { groups: options.groups } : {}),
    withPasswords: Boolean(options.withPasswords),
    anonymise: Boolean(options.anonymise),
  })
  if ('problem' in shaped) throw new CommandError(`Nothing was written: ${shaped.problem}.`)
  const people = shaped.people
  const label = await writePeopleFile(db, config, 'users', people, options)
  await auditPeopleFile(
    db,
    config,
    'users',
    {
      action: 'Export',
      name: label,
      detail: `${people.userGroups.length} user group(s), ${people.users.length} user(s)${options.withPasswords ? ', with passwords' : ''}${options.anonymise ? ', anonymised' : ''}`,
    },
    { ...(options.by ? { by: options.by } : {}) },
  )
  return {
    out: options.out,
    userGroups: people.userGroups.length,
    users: people.users.length,
    passwords: Boolean(options.withPasswords),
    anonymised: Boolean(options.anonymise),
  }
}

export interface UsersImportOptions {
  /** The unpacked users file's directory. */
  file: string
  passphrase: string
  /** Users already here take the file's details; without it the import only adds. */
  update?: boolean
  dryRun?: boolean
  resolutions?: Readonly<Record<string, NodeResolutions>>
  resolveAll?: Resolution
  /** The user running it, who is never changed: the person signed in, over the remote. */
  importer?: string
  by?: string
  source?: 'cli' | 'request'
}

export interface UsersImportResult {
  runId: string | undefined
  dryRun: boolean
  findings: Finding[]
  outstanding: Finding[]
  counts: {
    userGroups: { create: number; kept: number }
    users: { create: number; update: number; skip: number; left: number }
  }
  /** New users who arrived with no password. */
  withoutPassword: number
  /** Users the import changed who were signed out. */
  signedOut: number
}

const finding = (kind: Finding['kind'], code: string, key: string, message: string): Finding => ({
  kind,
  code,
  subjectType: 'user',
  subjectKey: key,
  subjectName: key,
  propertyAlias: null,
  culture: null,
  message,
  link: null,
})

/** Checks a users file against this site and, unless asked only to check, applies it. */
export async function importUsers(
  db: Db,
  config: CromboloConfig,
  options: UsersImportOptions,
): Promise<UsersImportResult> {
  const elsewhere = managedElsewhere(config)
  if (elsewhere) throw new CommandError(elsewhere)
  const { bundle, people } = readPeopleFile(config, 'users', options.file, options.passphrase)
  const manifest = bundle.set.manifest
  const state = await currentSchemaState(db)
  const nodeState = { version: state.version, revision: state.revision }
  const importer = options.importer ? normaliseUuid(options.importer) : undefined

  const decided = await db.transaction(async (tx) => {
    const planned = await planPeople(tx, people, {
      resolutions: options.resolutions ?? {},
      resolveAll: options.resolveAll,
      createOnly: !options.update,
    })
    const findings = [...planned.findings]
    // The user running it is left as they are, whatever the file says of them.
    const plan: PersonPlan[] = planned.plan.map((p) => {
      if (p.kind !== 'user' || p.action !== 'update' || !importer) return p
      if (normaliseUuid(p.localKey ?? p.key) !== importer) return p
      findings.push(
        finding('auto', 'importer-kept', p.key, 'you, running this import, are left as you are'),
      )
      return { ...p, action: 'unchanged' as const }
    })
    if (!(await leavesAnAdministrator(tx, people, plan)))
      findings.push(
        finding(
          'blocking',
          'no-administrator',
          ADMIN_ALIAS,
          'this would leave the site with no enabled administrator: nobody could sign in to manage it',
        ),
      )
    const outstanding = findings.filter((f) => f.kind === 'blocking' || f.kind === 'person')
    if (options.dryRun || outstanding.length > 0)
      return { plan, findings, outstanding, runId: undefined, changed: [] as number[] }

    const users = new UserRepository(tx)
    const before = new Map<string, { email: string; approved: boolean; hash: string | null }>()
    for (const p of plan)
      if (p.kind === 'user' && p.action === 'update') {
        const key = p.localKey ?? p.key
        const here = await users.byKey(key)
        if (here)
          before.set(normaliseUuid(key), {
            email: here.email,
            approved: here.isApproved,
            hash: await users.passwordHash(key),
          })
      }
    const runs = new TransferRunRepository(tx)
    const run = peopleRun('users', bundle, {
      schemaStateId: state.id,
      appliedBy: options.by ?? config.nodeId,
    })
    await runs.start(run)
    const applied = await applyPeople(tx, people, plan, {
      id: run.id,
      runs,
      nodeState,
      nodeId: config.nodeId,
      source: options.source ?? 'cli',
    })
    await runs.finish(run.id, applied.length)
    // A user whose password, e-mail or disabled flag changed is signed out everywhere.
    const changed: number[] = []
    for (const [key, was] of before) {
      const now = await users.byKey(key)
      if (!now) continue
      if (
        now.email !== was.email ||
        now.isApproved !== was.approved ||
        (await users.passwordHash(key)) !== was.hash
      ) {
        await users.renewSecurityStamp(key)
        changed.push(now.id)
      }
    }
    return { plan, findings, outstanding, runId: run.id, changed }
  })

  const auth = new AuthStore(db)
  for (const id of decided.changed) await auth.endAllSessionsForUser(id)

  const userPlans = decided.plan.filter((p) => p.kind === 'user')
  const groupPlans = decided.plan.filter((p) => p.kind === 'user-group')
  const created = new Set(userPlans.filter((p) => p.action === 'create').map((p) => p.key))
  const counts: UsersImportResult['counts'] = {
    userGroups: {
      create: groupPlans.filter((p) => p.action === 'create').length,
      kept: groupPlans.filter((p) => p.action === 'unchanged').length,
    },
    users: {
      create: userPlans.filter((p) => p.action === 'create').length,
      update: userPlans.filter((p) => p.action === 'update').length,
      skip: userPlans.filter((p) => p.action === 'skip').length,
      left: userPlans.filter((p) => p.action === 'unchanged').length,
    },
  }
  const withoutPassword = people.users.filter((u) => created.has(u.key) && !u.passwordHash).length
  if (decided.runId)
    await auditPeopleFile(
      db,
      config,
      'users',
      {
        action: 'Import',
        name: manifest.label ?? manifest.id,
        detail: `run ${decided.runId}: ${counts.users.create} user(s) created, ${counts.users.update} updated, ${counts.users.left} left as they were, ${counts.userGroups.create} group(s) created${options.update ? ', with --update' : ''}, ${decided.changed.length} signed out`,
      },
      { ...(options.by ? { by: options.by } : {}), source: options.source ?? 'cli' },
    )
  return {
    runId: decided.runId,
    dryRun: Boolean(options.dryRun),
    findings: decided.findings,
    outstanding: decided.outstanding,
    counts,
    withoutPassword,
    signedOut: decided.changed.length,
  }
}

/** Whether, once this plan is applied, an enabled user is in the Administrators group. */
async function leavesAnAdministrator(
  db: Db,
  people: BundlePeople,
  plan: readonly PersonPlan[],
): Promise<boolean> {
  const admins = await new UserGroupRepository(db).byAlias(ADMIN_ALIAS)
  if (!admins) return true
  const adminKey = normaliseUuid(admins.key)
  // The file's group aliases that land in Administrators here.
  const landsInAdmins = new Set(
    people.userGroups
      .filter((g) => {
        const p = plan.find((q) => q.kind === 'user-group' && q.key === g.key)
        return p && p.action !== 'skip' && normaliseUuid(p.localKey ?? g.key) === adminKey
      })
      .map((g) => g.alias),
  )
  const planFor = new Map(plan.filter((p) => p.kind === 'user').map((p) => [p.key, p]))
  const enabled = new Map<string, boolean>()
  for (const user of await new UserRepository(db).all())
    if (user.kind === 'Default' && user.groupKeys.some((k) => normaliseUuid(k) === adminKey))
      enabled.set(normaliseUuid(user.key), user.isApproved)
  for (const user of people.users) {
    const p = planFor.get(user.key)
    if (!p || p.action === 'skip' || p.action === 'unchanged') continue
    const target = normaliseUuid(p.localKey ?? user.key)
    const joins = user.groupAliases.some((alias) => landsInAdmins.has(alias))
    // Memberships are only ever added, so one already an administrator stays one.
    if (enabled.has(target) || joins) enabled.set(target, !user.disabled)
  }
  return [...enabled.values()].some(Boolean)
}

/** The users files imported here and their reverts, newest first. */
export function usersRuns(
  db: Db,
  skip = 0,
  take = 20,
): Promise<{ total: number; items: TransferRun[] }> {
  return peopleRuns(db, 'users', skip, take)
}

/** Whether a run is a users file's, which only `users revert` undoes. */
export function isUsersRun(db: Db, runId: string): Promise<boolean> {
  return isPeopleRun(db, 'users', runId)
}

/** Undoes a users file's import: what it created is removed, what it changed is reported kept. */
export function revertUsers(
  db: Db,
  config: CromboloConfig,
  runId: string,
  options: { by?: string } = {},
): Promise<RevertResult> {
  return revertPeopleRun(db, config, 'users', runId, options)
}
