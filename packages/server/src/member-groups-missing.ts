/** What names a member group that doesn't exist, as `crombolo health` says it (story 850). */
import { ObjectTypes } from '@crombolo/core'
import { type Db, MEMBER_GROUP_RULE } from '@crombolo/data'
import type { CromboloConfig } from './config.ts'
import { IdentityProviderOverrides } from './identity-provider-overrides.ts'

export interface MissingGroup {
  /** What names it: `page` and `media` by the item's name, the rest by the setting. */
  in: 'page' | 'media' | 'setting' | 'code' | 'route'
  name: string
  groups: string[]
}

/** The member groups this site keeps itself, by name. */
export const groupNames = async (db: Db): Promise<string[]> =>
  (
    await db.q
      .selectFrom('node')
      .select('text')
      .where('node_object_type', '=', ObjectTypes.MemberGroup)
      .execute()
  ).map((row) => String(row.text ?? ''))

/** Main's pages and media, outside the recycle bin, with each group their access names. */
async function named(db: Db): Promise<Array<{ in: 'page' | 'media'; id: number } & Named>> {
  const live = db.dialect.boolValue(false) as boolean
  const pages = await db.q
    .selectFrom('public_access_rule as r')
    .innerJoin('public_access as a', 'a.id', 'r.public_access_id')
    .innerJoin('node as n', 'n.id', 'a.node_id')
    .select(['n.id', 'n.text', 'r.rule_value as group'])
    .where('r.rule_type', '=', MEMBER_GROUP_RULE)
    .where('n.workspace_id', 'is', null)
    .where('n.trashed', '=', live)
    .orderBy('n.text')
    .orderBy('r.rule_value')
    .execute()
  const media = await db.q
    .selectFrom('media_access_rule as r')
    .innerJoin('media_access as a', 'a.id', 'r.media_access_id')
    .innerJoin('node as n', 'n.id', 'a.node_id')
    .select(['n.id', 'n.text', 'r.member_group as group'])
    .where('n.workspace_id', 'is', null)
    .where('n.trashed', '=', live)
    .orderBy('n.text')
    .orderBy('r.member_group')
    .execute()
  const of =
    (place: 'page' | 'media') => (row: { id: unknown; text: unknown; group: unknown }) => ({
      in: place,
      id: Number(row.id),
      name: String(row.text ?? ''),
      group: String(row.group),
    })
  return [...pages.map(of('page')), ...media.map(of('media'))]
}

interface Named {
  name: string
  group: string
}

/** The groups the site's own settings name, by setting. */
async function inSettings(
  db: Db,
  config: CromboloConfig,
): Promise<Array<Omit<MissingGroup, 'groups'> & Named>> {
  const own = config.members?.groups
  const out = [...(own?.selfService ?? []), ...(own?.managed ?? [])].map((group) => ({
    in: 'code' as const,
    name: 'members.groups',
    group,
  }))
  const setting = (name: string) => (group: string) => ({ in: 'setting' as const, name, group })
  const overrides = new IdentityProviderOverrides(
    db,
    config.secretKey,
    config.lockedIdentityProviders,
  )
  const providers = []
  for (const code of config.memberIdentityProviders) {
    const { oidc, groupMap, defaultGroups } = await overrides.apply('member', code)
    providers.push(
      ...[...Object.values(groupMap), ...defaultGroups].map(setting(`Sign-in with ${oidc.name}`)),
    )
  }
  return [...out, ...config.memberRegistrationGroups.map(setting('Registration')), ...providers]
}

/**
 * Everything naming a group that is not among `known`. `routes` are the groups the site's routes
 * are limited to, where a server says.
 */
export async function missingMemberGroups(
  db: Db,
  config: CromboloConfig,
  known: readonly string[],
  routes: readonly string[] = [],
): Promise<MissingGroup[]> {
  const here = new Set(known.map((name) => name.toLowerCase()))
  const found = new Map<string, MissingGroup>()
  const note = (id: string, place: MissingGroup['in'], name: string, group: string) => {
    if (here.has(group.toLowerCase())) return
    const held = found.get(id) ?? { in: place, name, groups: [] }
    if (!held.groups.includes(group)) held.groups.push(group)
    found.set(id, held)
  }
  for (const rule of await named(db)) note(`${rule.in}:${rule.id}`, rule.in, rule.name, rule.group)
  // Another site's members sign in and register there, by its own settings.
  if (!config.liveSite)
    for (const s of await inSettings(db, config)) note(`${s.in}:${s.name}`, s.in, s.name, s.group)
  for (const group of routes) note('route', 'route', 'route', group)
  return [...found.values()]
}

const listed = (groups: readonly string[]) => groups.map((g) => `"${g}"`).join(', ')

/** What a health check says of one. Pure. */
export function missingGroupWords({ in: place, name, groups }: MissingGroup): string {
  const which =
    groups.length === 1
      ? `the member group ${listed(groups)}, which doesn’t exist`
      : `the member groups ${listed(groups)}, which don’t exist`
  if (place === 'page')
    return `The page "${name}" is for ${which}. Choose who may see it again, in its public access.`
  if (place === 'media')
    return `"${name}" in Media is for ${which}. Choose who may see and change it again.`
  if (place === 'code')
    return `${name} in the site’s settings names ${which}. The site’s code can’t add members to ${groups.length === 1 ? 'it' : 'them'}.`
  if (place === 'route') return `A route in the site’s code is limited to ${which}.`
  return `${name} puts members in ${which}. They join without it.`
}
