/**
 * Who may bring a user group's definition to a site (story 482). A file in
 * `schema/user-groups/` sets a group's sections and permissions at the next sync, so a
 * new or altered one arriving by a change, a schema edit or a bundle is taken only from
 * an administrator signed in as themselves. docs/remote-protocol.md.
 */
import type { Principal } from '@crombolo/api-management/domain'

/** A file's path inside `schema/`, read as the folder it would land in. */
export const isGroupFile = (schemaPath: string): boolean =>
  /^(\.?\/)*user-groups\//i.test(schemaPath.replaceAll('\\', '/'))

/**
 * An administrator, in person: their own sign-in or their command-line token. Never CI, an
 * API client, or a sign-in a tool exchanged for them, whatever those hold.
 */
export const mayChangeGroups = (principal: Principal): boolean =>
  principal.isAdmin === true && !principal.ci && !principal.viaClient && !principal.viaExchange

export const GROUPS_NEED_ADMINISTRATOR = {
  code: 'groups-need-administrator',
  title: 'Only an administrator, signed in, changes a user group here',
  detail:
    "It carries a user group that is new here or differs from the one here. A group's file sets what its members may do, so it is taken only from an administrator signed in as themselves, never from CI, an API client or a tool acting for a person.",
} as const
