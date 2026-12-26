/**
 * What a members file (story 477) or a users file (479) carries, shaped from what
 * `exportPeople` gathered. Pure, so the narrowing, the passwords left out and the
 * anonymising are tested without a site.
 */
import type { BundleMember, BundlePeople, BundleUser } from './people.ts'

/** The two kinds of people file, each read only by its own import. */
export type PeopleFileKind = 'members' | 'users'

/** Where anonymised members' addresses point: a domain that never delivers. */
export const ANONYMISED_MEMBER_DOMAIN = 'example.invalid'

export interface MembersFileOptions {
  /** Member group names: only those groups, their members and memberships of them. */
  groups?: readonly string[]
  /** Password hashes travel only when asked. */
  withPasswords?: boolean
  /**
   * Replace e-mail, username and name, drop sign-in links and passwords, and clear the
   * values of each member type's sensitive properties, by type alias.
   */
  anonymise?: { sensitive: ReadonlyMap<string, ReadonlySet<string>> }
}

/** The member groups and members a members file carries, or why it cannot be written. */
export function membersFilePeople(
  people: BundlePeople,
  options: MembersFileOptions = {},
): { people: BundlePeople } | { problem: string } {
  if (options.anonymise && options.withPasswords)
    return { problem: 'an anonymised file carries no passwords: leave out --with-passwords' }
  let memberGroups = people.memberGroups
  let members = people.members
  if (options.groups && options.groups.length > 0) {
    const wanted = new Map(options.groups.map((name) => [name.toLowerCase(), name]))
    memberGroups = people.memberGroups.filter((g) => wanted.has(g.name.toLowerCase()))
    const found = new Set(memberGroups.map((g) => g.name.toLowerCase()))
    const missing = [...wanted].filter(([lower]) => !found.has(lower)).map(([, name]) => name)
    if (missing.length > 0)
      return {
        problem: `no member group here is called ${missing.map((n) => `"${n}"`).join(', ')}`,
      }
    const keys = new Set(memberGroups.map((g) => g.key))
    members = people.members
      .filter((m) => m.groupKeys.some((k) => keys.has(k)))
      .map((m) => ({ ...m, groupKeys: m.groupKeys.filter((k) => keys.has(k)) }))
  }
  if (!options.withPasswords)
    members = members.map((m) => ({ ...m, passwordHash: null, passwordConfig: null }))
  const anonymise = options.anonymise
  if (anonymise) members = members.map((m) => anonymised(m, anonymise.sensitive))
  return { people: { memberGroups, members, userGroups: [], users: [] } }
}

/** One member with nothing that says who they are; the same member gives the same stand-in. */
function anonymised(
  member: BundleMember,
  sensitive: ReadonlyMap<string, ReadonlySet<string>>,
): BundleMember {
  const id = member.key.replace(/-/g, '').slice(0, 12).toLowerCase()
  const hidden = sensitive.get(member.memberTypeAlias) ?? new Set<string>()
  const { externalLogins: _links, ...rest } = member
  return {
    ...rest,
    name: `Member ${id}`,
    username: `member-${id}`,
    email: `member-${id}@${ANONYMISED_MEMBER_DOMAIN}`,
    passwordHash: null,
    passwordConfig: null,
    values: member.values.filter((value) => !hidden.has(value.property)),
  }
}

export interface UsersFileOptions {
  /** User group aliases: only those groups, their users and memberships of them. */
  groups?: readonly string[]
  /** Password hashes travel only when asked. */
  withPasswords?: boolean
  /** Replace e-mail, username and name, and carry no passwords. */
  anonymise?: boolean
}

/** The user groups and users a users file carries, or why it cannot be written. */
export function usersFilePeople(
  people: BundlePeople,
  options: UsersFileOptions = {},
): { people: BundlePeople } | { problem: string } {
  if (options.anonymise && options.withPasswords)
    return { problem: 'an anonymised file carries no passwords: leave out --with-passwords' }
  let userGroups = people.userGroups
  let users = people.users
  if (options.groups && options.groups.length > 0) {
    const wanted = new Map(options.groups.map((alias) => [alias.toLowerCase(), alias]))
    userGroups = people.userGroups.filter((g) => wanted.has(g.alias.toLowerCase()))
    const found = new Set(userGroups.map((g) => g.alias.toLowerCase()))
    const missing = [...wanted].filter(([lower]) => !found.has(lower)).map(([, alias]) => alias)
    if (missing.length > 0)
      return {
        problem: `no user group here has the alias ${missing.map((a) => `"${a}"`).join(', ')}`,
      }
    const aliases = new Set(userGroups.map((g) => g.alias))
    users = people.users
      .filter((u) => u.groupAliases.some((a) => aliases.has(a)))
      .map((u) => ({ ...u, groupAliases: u.groupAliases.filter((a) => aliases.has(a)) }))
  }
  if (!options.withPasswords || options.anonymise)
    users = users.map((u) => ({ ...u, passwordHash: null, passwordConfig: null }))
  if (options.anonymise) users = users.map(anonymisedUser)
  return { people: { memberGroups: [], members: [], userGroups, users } }
}

/** One user with nothing that says who they are; the same user gives the same stand-in. */
function anonymisedUser(user: BundleUser): BundleUser {
  const id = user.key.replace(/-/g, '').slice(0, 12).toLowerCase()
  const { handle: _handle, ...rest } = user
  return {
    ...rest,
    name: `User ${id}`,
    userName: `user-${id}`,
    email: `user-${id}@${ANONYMISED_MEMBER_DOMAIN}`,
  }
}

/** Why a bundle is not a people file of this kind, or undefined when it is one. */
export function notAPeopleFile(
  kind: PeopleFileKind,
  manifest: Parameters<typeof notAMembersFile>[0],
  nodes: number,
): string | undefined {
  if (kind === 'members') return notAMembersFile(manifest, nodes)
  if (manifest.bundleType !== 'users') return 'it is not a users file'
  const carried = Object.entries(manifest.carries ?? {}).filter(
    ([, paths]) => (paths?.length ?? 0) > 0,
  )
  const extra = [
    ...(nodes > 0 ? ['content'] : []),
    ...(manifest.blobs.length > 0 ? ['media'] : []),
    ...carried.map(([section]) => section),
    ...(manifest.siteData ? ['site data'] : []),
    ...((manifest.people?.counts.memberGroups ?? 0) + (manifest.people?.counts.members ?? 0) > 0
      ? ['members']
      : []),
  ]
  return extra.length > 0
    ? `a users file holds user groups and users alone, and this one carries ${extra.join(', ')}`
    : undefined
}

/** Why a bundle is not a members file, or undefined when it is one. */
export function notAMembersFile(
  manifest: {
    bundleType?: string
    blobs: readonly unknown[]
    carries?: Record<string, readonly string[] | undefined>
    siteData?: unknown
    people?: {
      counts: { memberGroups: number; members: number; userGroups: number; users: number }
    }
  },
  nodes: number,
): string | undefined {
  if (manifest.bundleType !== 'members') return 'it is not a members file'
  const carried = Object.entries(manifest.carries ?? {}).filter(
    ([, paths]) => (paths?.length ?? 0) > 0,
  )
  const extra = [
    ...(nodes > 0 ? ['content'] : []),
    ...(manifest.blobs.length > 0 ? ['media'] : []),
    ...carried.map(([section]) => section),
    ...(manifest.siteData ? ['site data'] : []),
    ...((manifest.people?.counts.userGroups ?? 0) + (manifest.people?.counts.users ?? 0) > 0
      ? ['users']
      : []),
  ]
  return extra.length > 0
    ? `a members file holds member groups and members alone, and this one carries ${extra.join(', ')}`
    : undefined
}
