/** What members have filled in of the fields a change takes away (story 1256). */
import { ObjectTypes } from '@crombolo/core'
import type { Db } from '../database.ts'
import { inChunks } from '../read-ahead.ts'

export interface AnswersLost {
  /** What to pass on as accepted: the type and field with how many members it is. */
  id: string
  type: string
  typeName: string
  /** None for the type itself, where it goes with members of it. */
  field: string | null
  fieldName: string | null
  /** The name of the field's data type. */
  fieldType: string | null
  members: number
}

/** The site's member types and their fields that aren't retired, by their ids. */
export interface MemberForms {
  types: ReadonlyMap<number, { alias: string; name: string }>
  /** By `type/field`: a type has the fields of what it is composed of too. */
  fields: ReadonlyMap<string, MemberField>
}

interface MemberField {
  typeId: number
  fieldId: number
  alias: string
  name: string
  dataType: string
}

const idOf = (type: string, field: string | null, members: number) =>
  `${field === null ? type : `${type}.${field}`}:${members}`

/** Those of `lost` that nothing accepted covers: more members than were shown, or not shown. Pure. */
export function notAccepted(
  lost: readonly AnswersLost[],
  accept: readonly string[] = [],
): AnswersLost[] {
  const shown = new Map<string, number>()
  for (const id of accept) {
    const [, name, members] = /^(.+):(\d+)$/.exec(id.trim()) ?? []
    if (name) shown.set(name, Math.max(shown.get(name) ?? 0, Number(members)))
  }
  const covered = (name: string, members: number) => (shown.get(name) ?? 0) >= members
  const typesGone = new Set(
    lost.flatMap((one) => (one.field === null && covered(one.type, one.members) ? one.type : [])),
  )
  return lost.filter(
    ({ type, field, members }) =>
      !typesGone.has(type) && !covered(field === null ? type : `${type}.${field}`, members),
  )
}

/** One of them in words, for a refusal and a note. Pure. */
export const answersLostWords = (one: AnswersLost): string => {
  const people = `${one.members} ${one.members === 1 ? 'member' : 'members'}`
  const has = one.members === 1 ? 'has' : 'have'
  return one.field === null
    ? `The member type "${one.typeName}" goes, and ${people} ${has} it.`
    : `"${one.fieldName}" (${one.fieldType}) goes from the member type "${one.typeName}", and ${people} ${has} filled it in.`
}

export async function memberForms(db: Db): Promise<MemberForms> {
  const types = await db.q
    .selectFrom('content_type as ct')
    .innerJoin('node as n', 'n.id', 'ct.node_id')
    .select(['ct.node_id', 'ct.alias', 'n.text'])
    .where('n.node_object_type', '=', ObjectTypes.MemberType)
    .where('ct.workspace_id', 'is', null)
    .where('ct.retired_at', 'is', null)
    .orderBy('ct.alias')
    .execute()
  const fields = await db.q
    .selectFrom('property_type as p')
    .innerJoin('content_type as ct', 'ct.node_id', 'p.content_type_id')
    .innerJoin('node as n', 'n.id', 'ct.node_id')
    .innerJoin('node as d', 'd.id', 'p.data_type_id')
    .select(['p.id', 'p.content_type_id', 'p.alias', 'p.name', 'd.text'])
    .where('n.node_object_type', '=', ObjectTypes.MemberType)
    .where('ct.workspace_id', 'is', null)
    .where('ct.retired_at', 'is', null)
    .where('p.retired_at', 'is', null)
    .orderBy('p.alias')
    .execute()
  const composed = await db.q
    .selectFrom('content_type_composition as cc')
    .select(['cc.child_content_type_id', 'cc.parent_content_type_id'])
    .execute()
  const partsOf = (typeId: number, seen = new Set<number>()): Set<number> => {
    if (seen.has(typeId)) return seen
    seen.add(typeId)
    for (const row of composed)
      if (Number(row.child_content_type_id) === typeId)
        partsOf(Number(row.parent_content_type_id), seen)
    return seen
  }
  return {
    types: new Map(
      types.map((row) => [
        Number(row.node_id),
        { alias: String(row.alias ?? ''), name: String(row.text ?? row.alias ?? '') },
      ]),
    ),
    fields: new Map(
      types.flatMap((type) => {
        const typeId = Number(type.node_id)
        const parts = partsOf(typeId)
        return fields
          .filter((row) => parts.has(Number(row.content_type_id)))
          .map((row): [string, MemberField] => [
            `${typeId}/${Number(row.id)}`,
            {
              typeId,
              fieldId: Number(row.id),
              alias: String(row.alias),
              name: String(row.name ?? row.alias),
              dataType: String(row.text ?? ''),
            },
          ])
      }),
    ),
  }
}

/** How many members of each type have filled in each of these fields, by `type/field`. */
async function answersIn(db: Db, fields: readonly number[]): Promise<Map<string, number>> {
  const out = new Map<string, number>()
  for (const ids of inChunks(fields))
    for (const row of await db.q
      .selectFrom('property_value as v')
      .innerJoin('member as m', 'm.node_id', 'v.node_id')
      .innerJoin('content as c', 'c.node_id', 'm.node_id')
      .select((eb) => [
        'c.content_type_id',
        'v.property_type_id',
        eb.fn.count('v.node_id').distinct().as('members'),
      ])
      .where('v.property_type_id', 'in', ids)
      .where('v.is_current', '=', db.dialect.boolValue(true) as boolean)
      .where('v.workspace_id', 'is', null)
      .where((eb) =>
        eb.or([
          eb('v.int_value', 'is not', null),
          eb('v.decimal_value', 'is not', null),
          eb('v.date_value', 'is not', null),
          eb('v.varchar_value', '<>', ''),
          eb('v.text_value', '<>', ''),
        ]),
      )
      .groupBy(['c.content_type_id', 'v.property_type_id'])
      .execute())
      out.set(`${Number(row.content_type_id)}/${Number(row.property_type_id)}`, Number(row.members))
  return out
}

/** How many members there are of each of these types. */
async function membersOf(db: Db, types: readonly number[]): Promise<Map<number, number>> {
  const out = new Map<number, number>()
  for (const ids of inChunks(types))
    for (const row of await db.q
      .selectFrom('member as m')
      .innerJoin('content as c', 'c.node_id', 'm.node_id')
      .select((eb) => ['c.content_type_id', eb.fn.count('m.node_id').as('members')])
      .where('c.content_type_id', 'in', ids)
      .groupBy('c.content_type_id')
      .execute())
      out.set(Number(row.content_type_id), Number(row.members))
  return out
}

/** The member types that go with members of them, and the fields that go with answers in them. */
export async function answersLost(
  db: Db,
  before: MemberForms,
  after: MemberForms,
): Promise<AnswersLost[]> {
  const types = [...before.types].filter(([id]) => !after.types.has(id))
  const fields = [...before.fields].filter(([id]) => !after.fields.has(id))
  if (types.length + fields.length === 0) return []
  const [members, answers] = [
    await membersOf(
      db,
      types.map(([id]) => id),
    ),
    await answersIn(db, [...new Set(fields.map(([, { fieldId }]) => fieldId))]),
  ]
  return [
    ...types.flatMap(([id, { alias, name }]): AnswersLost[] => {
      const n = members.get(id) ?? 0
      return n === 0
        ? []
        : [
            {
              id: idOf(alias, null, n),
              type: alias,
              typeName: name,
              ...{ field: null, fieldName: null, fieldType: null },
              members: n,
            },
          ]
    }),
    ...fields.flatMap(([id, field]): AnswersLost[] => {
      const n = answers.get(id) ?? 0
      const type = before.types.get(field.typeId)
      return n === 0 || !type
        ? []
        : [
            {
              id: idOf(type.alias, field.alias, n),
              type: type.alias,
              typeName: type.name,
              field: field.alias,
              fieldName: field.name,
              fieldType: field.dataType,
              members: n,
            },
          ]
    }),
  ]
}
