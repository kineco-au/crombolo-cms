/**
 * What a change to the definitions costs, which only the site's data says. Story 392: a language
 * with values and a workflow with open requests become a change that loses something, accepted by
 * name first. Story 832: each item that takes something from pages says how many, and how many
 * are live.
 */
import { CHANGE_CLASSES, type ChangeKind, needsAcceptance } from '@crombolo/core'
import { type AffectedItems, countAffected, type Db, type TakenAway } from '@crombolo/data'

interface Item {
  id: string
  kind: ChangeKind
  class: string
  subject: string
  type?: string
  property?: string
  accept: boolean
  says: string
}

const OPEN_REQUESTS = ['waiting', 'scheduled']

const raised = <T extends Item>(found: T, kind: ChangeKind, says: string): T => ({
  ...found,
  id: `${kind}:${found.subject}`,
  kind,
  class: CHANGE_CLASSES[kind],
  accept: needsAcceptance(kind),
  says,
})

/**
 * What an item takes away, by the names Main has now: a type or property renamed in the same
 * change is named by its new one in the others.
 */
function takenAway(items: readonly Item[]): Array<TakenAway | undefined> {
  const types = new Map<string, string>()
  const properties = new Map<string, string>()
  for (const { kind, subject, type, property } of items) {
    if (kind === 'type-renamed' && type) types.set(type, subject)
    if (kind === 'property-renamed' && type && property)
      properties.set(`${type}.${property}`, subject.slice(subject.lastIndexOf('.') + 1))
  }
  return items.map(({ kind, subject, type, property }) => {
    const held = (losing?: 'languages' | 'environments'): TakenAway | undefined =>
      type && property
        ? {
            what: 'property',
            type: types.get(type) ?? type,
            property: properties.get(`${type}.${property}`) ?? property,
            losing,
          }
        : undefined
    switch (kind) {
      case 'type-retired':
        return { what: 'type', type: subject }
      case 'property-retired':
      case 'property-purged':
        return type && property
          ? { what: 'property', type: types.get(type) ?? type, property }
          : undefined
      case 'property-editor-changed':
        return held()
      case 'property-made-invariant':
        return held('languages')
      case 'property-environments-dropped':
        return held('environments')
      case 'data-type-removed':
        return { what: 'data-type', dataType: subject }
      case 'language-removed':
        return { what: 'language', language: subject }
      default:
        return undefined
    }
  })
}

const some = (n: number, one: string, live?: number) => {
  if (n === 0) return []
  const counted = `${n} ${one}${n === 1 ? '' : 's'}`
  if (live === undefined) return [`${counted}.`]
  if (n === 1) return [`${counted}, ${live === 1 ? 'live' : 'not live'}.`]
  return [`${counted}, ${live === 0 ? 'none' : live} live.`]
}

/** "12 pages, 9 live. 140 media items." */
export function affectedWords(n: AffectedItems): string {
  const said = [
    ...some(n.pages, 'page', n.livePages),
    ...some(n.media, 'media item'),
    ...some(n.members, 'member'),
    ...some(n.libraryItems, 'Library item', n.liveLibraryItems),
  ]
  return said.length > 0 ? said.join(' ') : 'No pages.'
}

/** The languages removed that hold values. */
async function languagesHeld(db: Db, items: readonly Item[]): Promise<Set<string>> {
  const removed = items.flatMap((i) => (i.kind === 'language-removed' ? [i.subject] : []))
  if (removed.length === 0) return new Set()
  const rows = await db.q
    .selectFrom('language as l')
    .select('l.iso_code')
    .where('l.iso_code', 'in', removed)
    .where((eb) =>
      eb.exists(
        eb
          .selectFrom('property_value as pv')
          .select('pv.id')
          .whereRef('pv.language_id', '=', 'l.id'),
      ),
    )
    .execute()
  return new Set(rows.map((r) => String(r.iso_code)))
}

/** Each item as it costs on this site. */
export async function withLosses<T extends Item>(
  db: Db,
  items: readonly T[],
): Promise<Array<T & Partial<AffectedItems>>> {
  const taken = takenAway(items)
  const asked = taken.filter((one) => one !== undefined)
  const counts = await countAffected(db, asked)
  const held = await languagesHeld(db, items)
  const out: Array<T & Partial<AffectedItems>> = []
  for (const [at, found] of items.entries()) {
    const one = taken[at]
    if (one) {
      const n = counts[asked.indexOf(one)]
      const item = held.has(found.subject)
        ? raised(found, 'language-values-dropped', `${found.says} Its values go with it.`)
        : found
      out.push(n ? { ...item, ...n, says: `${item.says} ${affectedWords(n)}` } : item)
    } else if (found.kind === 'workflow-removed') {
      // Each request holds the workflow it was made under, whole.
      const open = await db.q
        .selectFrom('approval_request')
        .where('state', 'in', OPEN_REQUESTS)
        .select('workflow')
        .execute()
      const n = open.filter((r) => {
        try {
          return (JSON.parse(String(r.workflow)) as { alias?: string }).alias === found.subject
        } catch {
          return false
        }
      }).length
      out.push(
        n > 0
          ? raised(
              found,
              'workflow-requests-withdrawn',
              `${found.says} ${n} requests waiting under it are withdrawn.`,
            )
          : found,
      )
    } else out.push(found)
  }
  return out
}
