/**
 * The remote protocol's requests for a group's definition (story 1255): the groups listed and
 * shown, and one made, changed, exported or removed, with its file. Only an administrator
 * signed in as themselves changes one, as for a group's file (story 482).
 */
import type { Principal } from '@crombolo/api-management/domain'
import type { UserGroupChanges } from '@crombolo/schema'
import { mayChangeGroups } from './group-files.ts'
import type { GroupEdited, HostedGroups } from './hosted-groups.ts'
import type { GroupPlaceChange } from './user-admin.ts'

type Body = Record<string, unknown>

const text = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined)
const texts = (value: unknown): string[] | undefined =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : undefined

/** The fields of an object that are given. */
const given = <T extends object>(fields: T): { [K in keyof T]?: NonNullable<T[K]> } =>
  Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined)) as {
    [K in keyof T]?: NonNullable<T[K]>
  }

/** What a request changes of a group's definition; empty where it names only places. */
export const definitionChangesOf = (asked: Body): UserGroupChanges =>
  given({
    name: text(asked.name),
    description: text(asked.description),
    icon: text(asked.icon),
    addSections: texts(asked.addSections),
    removeSections: texts(asked.removeSections),
    addPermissions: texts(asked.addPermissions),
    removePermissions: texts(asked.removePermissions),
    allLanguages: typeof asked.allLanguages === 'boolean' ? asked.allLanguages : undefined,
    addLanguages: texts(asked.addLanguages),
    removeLanguages: texts(asked.removeLanguages),
  })

export const changesDefinition = (asked: Body): boolean =>
  Object.keys(definitionChangesOf(asked)).length > 0

export interface GroupRequest {
  request: Request
  url: URL
  principal: Principal
  alias?: string
  /** `user-groups/{alias}/export`. */
  exporting?: boolean
  asked: Body
}

interface GroupRequestOptions {
  groups: HostedGroups
  problem(status: number, body: { code: string; title: string; detail?: string }): Response
  levelRefusal(): Response | undefined
  placeOf(asked: Body): GroupPlaceChange
  audited(
    from: GroupRequest,
    entry: { action: string; key: string; name: string },
  ): Promise<unknown>
}

/** Answers a request for a group's definition. */
export async function groupDefinition(
  options: GroupRequestOptions,
  from: GroupRequest,
): Promise<Response> {
  const { groups, problem } = options
  const { request, url, principal, alias, asked } = from
  const { method } = request
  if (method === 'GET' && !from.exporting)
    return Response.json(alias ? await groups.show(alias) : { items: await groups.list() })
  const does = from.exporting
    ? method === 'POST' && 'export'
    : alias
      ? (method === 'PATCH' && 'change') || (method === 'DELETE' && 'remove')
      : method === 'POST' && 'make'
  if (!does) return new Response(null, { status: 405 })
  if (!mayChangeGroups(principal))
    return problem(403, {
      code: 'groups-need-administrator',
      title: 'Only an administrator, signed in, changes a user group here',
      detail: 'Sign in as yourself: CI, an API client and a tool acting for a person cannot.',
    })
  const dryRun = url.searchParams.get('dryRun') === 'true' || asked.dryRun === true
  const level = dryRun ? undefined : options.levelRefusal()
  if (level) return level
  const how = { dryRun, newOwner: text(asked.newOwner)?.trim() || undefined }
  const named = alias ?? ''
  const done = async (edited: GroupEdited, action: string, status = 200) => {
    if (!dryRun && edited.changed.length > 0)
      await options.audited(from, { action, key: edited.key ?? '', name: edited.name })
    return Response.json(edited, { status: dryRun ? 200 : status })
  }
  if (does === 'export') return done(await groups.export(principal, named, how), 'Save')
  if (does === 'remove')
    return done(
      await groups.remove(principal, named, { ...how, moveUsersTo: text(asked.moveUsersTo) }),
      'Delete',
    )
  const place = options.placeOf(asked)
  if (does === 'change')
    return done(
      await groups.change(principal, named, definitionChangesOf(asked), place, how),
      'Save',
    )
  const [name, called] = [text(asked.alias)?.trim(), text(asked.name)?.trim()]
  if (!name || !called)
    return problem(400, { code: 'bad-request', title: 'A user group needs an alias and a name' })
  const made = {
    alias: name,
    name: called,
    ...(text(asked.description) ? { description: text(asked.description) } : {}),
    ...(text(asked.icon) ? { icon: text(asked.icon) } : {}),
    sections: texts(asked.sections) ?? [],
    permissions: texts(asked.permissions) ?? [],
    languages: asked.languages === 'all' ? ('all' as const) : (texts(asked.languages) ?? []),
  }
  return done(await groups.make(principal, made, place, how), 'Create', 201)
}
