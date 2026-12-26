/**
 * What a user group may do on one page and the pages below it, in place of what it may do
 * elsewhere (story 166): the same for the command line and the remote protocol, saved through the
 * group screen's own save. docs/permissions.md, "On one page".
 */
import {
  type HandoverAsked,
  type Principal,
  type UserGroupInput,
  type UserGroupStatus,
  withheldId,
} from '@crombolo/api-management/domain'
import {
  DocumentPermissions,
  normaliseUuid,
  ObjectTypes,
  PERMISSION_NAMES,
  permissionName,
  permissionVerb,
} from '@crombolo/core'
import { type Db, describeRefFailure, NodeRepository, type UserGroupRecord } from '@crombolo/data'
import { createNodeLookup } from './access.ts'
import { reachOf, resolveWithin } from './content-commands/reach.ts'
import { HIDDEN_PAGE, openableNodes } from './openable.ts'
import {
  check,
  groupInput,
  groupNamed,
  pathOf,
  UserAdminError,
  type UserPorts,
} from './user-admin.ts'

/** Those the group screen offers for a page; a protected field's and the recycle bin's are not a page's. */
const PAGE_PERMISSIONS: ReadonlySet<string> = new Set(
  PERMISSION_NAMES.filter(
    (p) =>
      p.area === 'pages' &&
      p.verb !== DocumentPermissions.PropertyValueWrite &&
      p.verb !== DocumentPermissions.RecycleBinRestore,
  ).map((p) => p.verb),
)

interface PagePlace {
  key: string
  path: string
}

export interface GroupPageAccess {
  group: { key: string; alias: string; name: string }
  page: PagePlace
  /** Where what it may do here is set: on the page, on one above it, or nowhere. */
  rule: 'own' | 'ancestor' | 'none'
  /** The page above that sets it; one the person asking may not be told of has no key of its own. */
  setOn: PagePlace | null
  /** What it may do on the page, by name; none is nothing at all. */
  permissions: string[]
  /** What it may do on a page where nothing is set. */
  elsewhere: string[]
  /** The pages below with permissions of their own, which keep them. */
  below: PagePlace[]
  /** How many more there are that the person asking may not open; absent from an older site. */
  hidden?: number
}

export interface GroupPageAccessChanged {
  access: GroupPageAccess
  /** What it could do on the page before. */
  was: string[]
  changed: boolean
}

const place = async (db: Db, key: string): Promise<PagePlace> => ({
  key,
  path: (await pathOf(db, key)) ?? key,
})

const names = (verbs: Iterable<string>) =>
  [...new Set(verbs)]
    .filter((verb) => PAGE_PERMISSIONS.has(verb))
    .map(permissionName)
    .sort()

/** The verbs a group sets on each page, by key; an empty list allows nothing. */
function verbsByPage(group: UserGroupRecord): Map<string, string[]> {
  const out = new Map<string, string[]>()
  for (const row of group.granular) {
    if (row.context !== 'Document' || !row.key) continue
    const key = normaliseUuid(row.key)
    out.set(key, [...(out.get(key) ?? []), ...(row.permission ? [row.permission] : [])])
  }
  return out
}

async function pageKey(db: Db, person: Principal, ref: string): Promise<string> {
  const found = await resolveWithin(db, person, [ObjectTypes.Document], ref.trim())
  if (!found.ok) throw new UserAdminError('not_found', describeRefFailure(ref, found))
  if (found.node.objectType !== ObjectTypes.Document)
    throw new UserAdminError('not_found', `"${ref}" is not a page.`)
  return normaliseUuid(found.node.key)
}

async function accessOf(
  db: Db,
  person: Principal,
  group: UserGroupRecord,
  page: string,
): Promise<GroupPageAccess> {
  const set = verbsByPage(group)
  const chains = await createNodeLookup(db).documents([...new Set([page, ...set.keys()])])
  const chain = (chains.get(page)?.chain ?? [page]).map(normaliseUuid)
  const nearest = [...chain].reverse().find((key) => set.has(key))
  const below = [...set.keys()].filter(
    (key) => key !== page && chains.get(key)?.chain.some((k) => normaliseUuid(k) === page),
  )
  const above = nearest === undefined || nearest === page ? undefined : nearest
  const nodes = new NodeRepository(db)
  const rows = await nodes.byKeys(below)
  const may = await openableNodes(db, person, rows, undefined, { anySection: true })
  const theirs = rows.filter((row) => may.has(row.id)).map((row) => normaliseUuid(row.key))
  const setter = above && (await nodes.byKey(above))
  const setOn = above
    ? setter && (await reachOf(db, person).names(setter))
      ? await place(db, above)
      : { key: withheldId(0), path: HIDDEN_PAGE.replace(/^A/, 'a') }
    : null
  return {
    group: { key: group.key, alias: group.alias, name: group.name },
    page: await place(db, page),
    rule: nearest === undefined ? 'none' : nearest === page ? 'own' : 'ancestor',
    setOn,
    permissions: names(nearest === undefined ? group.permissions : (set.get(nearest) ?? [])),
    elsewhere: names(group.permissions),
    below: (await Promise.all(theirs.map((key) => place(db, key)))).sort((a, b) =>
      a.path.localeCompare(b.path),
    ),
    hidden: below.length - theirs.length,
  }
}

export async function groupPageAccess(
  ports: UserPorts,
  principal: Principal,
  alias: string,
  page: string,
): Promise<GroupPageAccess> {
  const group = await groupNamed(ports.db, alias)
  if ((await ports.groups.get(principal, group.key)) === 'Forbidden')
    throw new UserAdminError('refused', 'You can only see a group you are in or own.')
  return accessOf(ports.db, principal, group, await pageKey(ports.db, principal, page))
}

/** The verbs asked for, by name; `none` alone is nothing at all. */
function verbsOf(permissions: readonly string[]): string[] {
  const asked = [...new Set(permissions.map((p) => p.trim()))]
  if (asked.length === 0)
    throw new UserAdminError(
      'usage',
      'Say what the group may do there, all of it.',
      'Pass --permission <permission> for each, or --permission none for nothing.',
    )
  if (asked.length === 1 && asked[0]?.toLowerCase() === 'none') return []
  return asked.map((name) => {
    const found = permissionVerb(name)
    if (!found.ok)
      throw new UserAdminError(
        'usage',
        `${found.reason}.`,
        '`crombolo users groups permissions` lists them.',
      )
    if (!PAGE_PERMISSIONS.has(found.verb))
      throw new UserAdminError(
        'usage',
        `${permissionName(found.verb)} is not set page by page.`,
        `A page takes ${names(PAGE_PERMISSIONS).join(', ')}.`,
      )
    return found.verb
  })
}

/**
 * Sets the whole of what a group may do on a page, or with `null` takes it away, so the page
 * goes by the one above it again. A dry run says what would change.
 */
export async function setGroupPageAccess(
  ports: UserPorts,
  principal: Principal,
  alias: string,
  page: string,
  permissions: readonly string[] | null,
  options: { dryRun?: boolean; asked?: HandoverAsked } = {},
): Promise<GroupPageAccessChanged> {
  const group = await groupNamed(ports.db, alias)
  if (!principal.isAdmin) check('AdministratorsOnly')
  const verbs = permissions === null ? null : verbsOf(permissions)
  const key = await pageKey(ports.db, principal, page)
  const before = await accessOf(ports.db, principal, group, key)
  const had = verbsByPage(group).get(key)
  const changed =
    verbs === null
      ? had !== undefined
      : had === undefined || had.length !== verbs.length || verbs.some((v) => !had.includes(v))
  const granular = [
    ...group.granular.filter(
      (row) => !(row.context === 'Document' && row.key && normaliseUuid(row.key) === key),
    ),
    ...(verbs === null
      ? []
      : (verbs.length > 0 ? verbs : ['']).map((permission) => ({
          key,
          permission,
          context: 'Document' as const,
        }))),
  ]
  const answer = async (now: UserGroupRecord) => ({
    access: await accessOf(ports.db, principal, now, key),
    was: before.permissions,
    changed,
  })
  if (!changed || options.dryRun) return answer({ ...group, granular })
  const input = await groupInput(ports, principal, group)
  const others = input.permissions.filter(
    (p) =>
      !(
        p.$type === 'DocumentPermissionPresentationModel' &&
        normaliseUuid((p as { document: { id: string } }).document.id) === key
      ),
  )
  const here = { $type: 'DocumentPermissionPresentationModel', document: { id: key }, verbs }
  const status: UserGroupStatus = await ports.groups.update(
    principal,
    group.key,
    {
      ...input,
      permissions: [...others, ...(verbs === null ? [] : [here])] as UserGroupInput['permissions'],
    },
    options.asked,
  )
  check(status)
  return answer(await groupNamed(ports.db, group.alias))
}
