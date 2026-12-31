/**
 * Story 1282: the member types of the site that holds this one's members, which may lack a
 * type or a field this site has. What it lacks is not offered here, and is refused by name.
 * docs/configuration.md, "Members on the live site".
 */
import type { SaveMember } from '@crombolo/api-management/domain'
import { normaliseUuid } from '@crombolo/core'
import { ContentTypeRepository, type Db } from '@crombolo/data'

/** Offered by a site that says which member types it has. */
export const MEMBER_TYPES_HELD = 'member-types-held'

/** A member type of the site holding the members, its fields by alias, its compositions' included. */
export interface HeldMemberType {
  key: string
  properties: string[]
}

/** A member type of this site's, and its fields' names by alias. */
export interface MemberTypeHere {
  key: string
  name: string
  fields: ReadonlyMap<string, string>
}

export interface MemberTypesHere {
  all(): Promise<MemberTypeHere[]>
  byKey(key: string): Promise<MemberTypeHere | undefined>
}

export function memberTypesHere(db: Db): MemberTypesHere {
  const types = new ContentTypeRepository(db, { kind: 'member' })
  const shown = async ({ key, name }: { key: string; name: string | null }) => ({
    key: normaliseUuid(key),
    name: name ?? '',
    fields: new Map((await types.resolveProperties(key)).map((p) => [p.alias, p.name])),
  })
  return {
    all: async () => Promise.all((await types.all()).map(shown)),
    async byKey(key) {
      const type = await types.byKey(key)
      return type && shown(type)
    },
  }
}

const filledIn = (value: unknown) => value !== null && value !== undefined && value !== ''

/** The fields a save gives a value, by alias. Pure. */
export const fieldsFilled = (values: SaveMember['values']): string[] => [
  ...new Set(values.filter((v) => filledIn(v.value)).map((v) => v.alias)),
]

/** What a save of a member uses that the site holding them lacks. Pure. */
export function lackingFor(
  there: readonly HeldMemberType[],
  typeKey: string,
  filled: readonly string[],
): { type: true } | { fields: string[] } | undefined {
  const type = there.find((one) => normaliseUuid(one.key) === normaliseUuid(typeKey))
  if (!type) return { type: true }
  const fields = filled.filter((alias) => !type.properties.includes(alias))
  return fields.length > 0 ? { fields } : undefined
}

const listed = (names: readonly string[]) => {
  const said = names.map((name) => `"${name}"`)
  return said.length < 2 ? said.join('') : `${said.slice(0, -1).join(', ')} and ${said.at(-1)}`
}
const namesOf = (type: MemberTypeHere | undefined, fields: readonly string[]) =>
  fields.map((alias) => type?.fields.get(alias) || alias)

/** What is sent of a save's values: none for a field the other site lacks, which were left empty. Pure. */
export function valuesFor(
  there: readonly HeldMemberType[],
  typeKey: string | undefined,
  values: SaveMember['values'],
): SaveMember['values'] {
  const type = there.find((one) => typeKey && normaliseUuid(one.key) === normaliseUuid(typeKey))
  return type ? values.filter((value) => type.properties.includes(value.alias)) : values
}

/** The types here that a member may be added with, where that site says what it has. Pure. */
export const offeredHere = <T extends { key: string }>(
  here: readonly T[],
  there: readonly HeldMemberType[],
): T[] => {
  const keys = new Set(there.map((type) => normaliseUuid(type.key)))
  return here.filter((type) => keys.has(normaliseUuid(type.key)))
}

/** The refusal of a member of a type the site holding the members lacks. Pure. */
export const typeLackingAt = (source: string, name: string) =>
  `Nobody can be added as "${name}" yet: ${source}, where members are kept, doesn't have that member type. Add it there first.`

/** The refusal of values for fields it lacks. Pure. */
export function fieldsLackingAt(
  source: string,
  type: MemberTypeHere | undefined,
  fields: readonly string[],
): string {
  const [those, them] = fields.length === 1 ? ['that field', 'it'] : ['those fields', 'them']
  const on = type ? ` on "${type.name}"` : ''
  return `${listed(namesOf(type, fields))} can't be filled in yet: ${source}, where members are kept, doesn't have ${those}${on}. Add ${them} there first, or leave ${them} empty.`
}

/** What is said where a site that can't be asked what it has fails on a save. Pure. */
export const maybeLackingAt = (
  source: string,
  type: MemberTypeHere | undefined,
  fields: readonly string[],
) =>
  `${source}, where members are kept, wouldn't save this member. It runs an earlier release of crombolo, which doesn't say why. It may not have a field you filled in: ${namesOf(
    type,
    fields,
  )
    .map((name) => `"${name}"`)
    .join(', ')}.`

/** What is said of each type's fields that aren't there, by the type's key. Pure. */
export function lackingFields(
  source: string,
  here: readonly MemberTypeHere[],
  there: readonly HeldMemberType[],
): Record<string, string> {
  const byKey = new Map(there.map((type) => [normaliseUuid(type.key), new Set(type.properties)]))
  return Object.fromEntries(
    here.flatMap((type) => {
      const has = byKey.get(type.key)
      const fields = has ? [...type.fields.keys()].filter((alias) => !has.has(alias)) : []
      if (fields.length === 0) return []
      const [field, are, it] =
        fields.length === 1 ? ['field', "isn't", 'it'] : ['fields', "aren't", 'they']
      const line = `The ${field} ${listed(namesOf(type, fields))} of "${type.name}" ${are} at ${source} yet, so ${it} can't be filled in.`
      return [[type.key, line]]
    }),
  )
}

/** What the Members section says of this site's types and fields that aren't there. Pure. */
export function lackingLines(
  source: string,
  here: readonly MemberTypeHere[],
  there: readonly HeldMemberType[],
): string[] {
  const sorted = [...here].sort((a, b) => a.name.localeCompare(b.name))
  const offered = new Set(offeredHere(sorted, there))
  return [
    ...sorted
      .filter((type) => !offered.has(type))
      .map((type) => `"${type.name}" isn't at ${source} yet, so nobody can be added with it.`),
    ...Object.values(lackingFields(source, sorted, there)),
  ]
}
