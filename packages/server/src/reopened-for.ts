/** Story 1072: whom the work of an undone change is reopened for. docs/changes.md, "Reverting". */
import type { Principal } from '@crombolo/api-management/domain'
import { normaliseUuid } from '@crombolo/core'
import {
  type Change,
  type Db,
  isWorkspaceMember,
  publishedWith,
  UserGroupRepository,
  type UserRecord,
  UserRepository,
  userState,
  type Workspace,
  WorkspaceRepository,
} from '@crombolo/data'

interface Named {
  key: string
  name: string
}

/** Who the reopened workspace is shared with; `says` is for those in it. */
export interface ReopenedFor {
  owner?: Named
  people: Named[]
  groups: Named[]
  /** Every editor may look at it, as they could at the one published. */
  editors: boolean
  says: string[]
}

const APART = 'It is not shared with anyone: nobody was in every workspace the change held.'
const UNOWNED = 'It belongs to the API client: nobody who could own it had all of it.'
const UNTOLD =
  'It is not shared with anyone: which workspaces the change held can’t be told any more.'

const list = (names: readonly string[]) =>
  names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : (names[0] ?? '')
const named = ({ key, name }: Named): Named => ({ key: normaliseUuid(key), name })

/** Whoever undid it is a person who can sign in and share it, rather than CI or an API client. */
const isPerson = (principal: Principal, user: UserRecord | undefined) =>
  !principal.ci && !principal.viaClient && user !== undefined && user.kind !== 'Api'

/** Those in all of these workspaces, each still here and not disabled. */
async function inEvery(db: Db, workspaces: readonly Workspace[]) {
  const [first] = workspaces as [Workspace]
  const shared = first.groupKeys.filter((key) => workspaces.every((w) => w.groupKeys.includes(key)))
  const groups = (await new UserGroupRepository(db).byKeys(shared)).map(named)
  const users = new UserRepository(db)
  const alone = workspaces.length === 1
  // Of several, one can be in each through another group.
  const all = alone ? await users.byKeys([first.ownerKey, ...first.memberKeys]) : await users.all()
  const here = (user: UserRecord) =>
    userState(user) !== 'Disabled' &&
    workspaces.every((w) => isWorkspaceMember(w, user.key, user.groupKeys))
  const byGroup = (user: UserRecord) =>
    !workspaces.every((w) => isWorkspaceMember(w, user.key)) &&
    user.groupKeys.some((key) => groups.some((g) => g.key === normaliseUuid(key)))
  const people = all.filter((user) => here(user) && !byGroup(user))
  const owners = new Set(workspaces.map((w) => normaliseUuid(w.ownerKey)))
  const mayOwn = [
    ...people.filter((user) => owners.has(normaliseUuid(user.key))),
    ...people,
    ...(groups.length > 0 && !people.some((user) => user.kind !== 'Api')
      ? (await users.all()).filter(
          (user) =>
            userState(user) !== 'Disabled' &&
            user.groupKeys.some((key) => groups.some((g) => g.key === normaliseUuid(key))),
        )
      : []),
  ].filter((user) => user.kind !== 'Api')
  return { groups, people, mayOwn }
}

/**
 * Shares a reopened workspace with whoever was in the one the change published, or in every one of
 * several. Undone by a client nobody signs in as, one of them owns it, and the client is in it too.
 */
export async function shareReopened(
  tx: Db,
  change: Change,
  key: string,
  principal: Principal,
): Promise<ReopenedFor | undefined> {
  const held = await publishedWith(tx, change)
  if (held === undefined) return undefined
  if (held === 'unknown') return { people: [], groups: [], editors: false, says: [UNTOLD] }
  const workspaces = new WorkspaceRepository(tx)
  const reopened = await workspaces.byKey(key)
  if (!reopened) return undefined
  const { groups, people, mayOwn } = await inEvery(tx, held)
  const editors = held.every((w) => w.visibility === 'editors')
  const me = normaliseUuid(principal.id)
  const own = isPerson(principal, await new UserRepository(tx).byKey(principal.id))
  const owner = own ? undefined : mayOwn[0]
  if (owner) {
    await workspaces.setOwner(reopened.id, owner.key)
    await workspaces.addMember(reopened.id, principal.id)
  }
  await workspaces.setPrivacy(reopened.id, {
    visibility: editors ? 'editors' : 'members',
    tellOthers: held.every((w) => w.tellOthers),
  })
  const others = people
    .map(named)
    .filter((one) => one.key !== me && one.key !== (owner && normaliseUuid(owner.key)))
  for (const one of others) await workspaces.addMember(reopened.id, one.key)
  for (const group of groups) await workspaces.addGroup(reopened.id, group.key)
  const names = [
    ...others.map((one) => one.name),
    ...groups.map((group) => `the group ${group.name}`),
  ]
  const says = [
    ...(owner ? [`It belongs to ${owner.name}.`] : []),
    ...(names.length > 0 ? [`It is shared with ${list(names)}.`] : []),
    ...(names.length === 0 && !owner && held.length > 1 ? [APART] : []),
    ...(!own && !owner ? [UNOWNED] : []),
    ...(editors ? ['Every editor may look at it.'] : []),
  ]
  return { ...(owner ? { owner: named(owner) } : {}), people: others, groups, editors, says }
}
