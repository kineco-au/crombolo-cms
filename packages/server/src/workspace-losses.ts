/**
 * What a change to the definitions costs, which only the site's data says. Story 392: a language
 * with values and a workflow with open requests become a change that loses something, accepted by
 * name first. Stories 832 and 842: each item that takes something from pages says how many, what
 * they lose, and what else the workspace does to them. Story 837: a template removed is one of them.
 */
import { CHANGE_CLASSES, type ChangeKind, needsAcceptance, type SiteForm } from '@crombolo/core'
import {
  type AffectedItem,
  type AffectedItems,
  countAffected,
  type Db,
  FormEntryRepository,
  LanguageRepository,
  type LanguageUse,
  languageUseWords,
  madeOfType,
  type TakenAway,
  type WorkspaceDoing,
} from '@crombolo/data'
import { entriesWords, typesWithEntries } from './types-with-entries.ts'

interface Item {
  id: string
  kind: ChangeKind
  class: string
  subject: string
  type?: string
  property?: string
  accept: boolean
  says: string
  title?: string
  lost?: string | undefined
  pageType?: true
  /** Story 837: the type a removed file drew, which nothing draws after it. */
  template?: string
  /** The type a file draws, for a template removed or moved. */
  draws?: string
}

/** What an item costs here; `loses` in words, "12 pages lose their subtitle, 2 edited". */
export type Costed<T> = T &
  Partial<AffectedItems> & {
    loses?: string
    /** Story 1244: how many entries answer the field, or were sent with the type. */
    entries?: number
    /** Story 888: stands for all a language takes with it, and changes with any of it. */
    seen?: string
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
export function takenAway(items: readonly Item[]): Array<TakenAway | undefined> {
  const types = new Map<string, string>()
  const properties = new Map<string, string>()
  for (const { kind, subject, type, property } of items) {
    if (kind === 'type-renamed' && type) types.set(type, subject)
    if (kind === 'property-renamed' && type && property)
      properties.set(`${type}.${property}`, subject.slice(subject.lastIndexOf('.') + 1))
  }
  return items.map(({ kind, subject, type, property, template }) => {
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
      case 'file-removed':
        return template ? { what: 'template', type: template } : undefined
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
      case 'language-values-dropped':
        return { what: 'language', language: subject }
      default:
        return undefined
    }
  })
}

/** The type of Main's that an item renames, removes or takes something from, or whose template goes. */
export function typesTouched(items: readonly Item[]): Array<string | undefined> {
  const types = new Map(
    items.flatMap((i) => (i.kind === 'type-renamed' && i.type ? [[i.type, i.subject]] : [])),
  )
  return items.map(({ kind, class: cost, subject, type, draws }) => {
    if (kind === 'type-renamed' || kind === 'type-retired') return subject
    if (kind === 'file-removed' || kind === 'file-moved') return draws
    if (!type || !kind.startsWith('property-')) return undefined
    return kind.endsWith('-renamed') || kind.endsWith('-retired') || cost === 'breaking'
      ? (types.get(type) ?? type)
      : undefined
  })
}

/** What the workspace does to those it counts, in the order they are said and listed. */
export const DOING: ReadonlyArray<[WorkspaceDoing, string]> = [
  ['new', 'new'],
  ['edited', 'edited'],
  ['deleted', 'deleted'],
  ['moved', 'moved'],
  ['taken-down', 'taken down'],
]

const NOUNS: Record<AffectedItem['counts'], [string, string]> = {
  pages: ['page', 'pages'],
  media: ['media item', 'media items'],
  members: ['member', 'members'],
  libraryItems: ['Library item', 'Library items'],
}

/** A name as it is said mid-sentence, one of capitals ("SEO title") left as it is. */
const within = (name: string) =>
  /^\p{Lu}(\p{Ll}|$)/u.test(name) ? name.charAt(0).toLowerCase() + name.slice(1) : name

/** What an item takes, said of one item or of several. */
function lossOf({ kind, lost, template }: Item, one: boolean): string {
  const its = one ? 'its' : 'their'
  const loses = one ? 'loses' : 'lose'
  if (template !== undefined) return `${loses} ${its} template`
  if (lost === undefined) return `${loses} ${its} ${kind === 'type-retired' ? 'type' : 'values'}`
  switch (kind) {
    case 'language-removed':
    case 'language-values-dropped':
      return `${loses} ${lost}`
    case 'property-editor-changed':
      return `may lose ${its} ${within(lost)}`
    case 'property-made-invariant':
      return `${loses} ${its} ${within(lost)} in other languages`
    case 'property-environments-dropped':
      return `${loses} ${its} ${within(lost)} for each environment`
    default:
      return `${loses} ${its} ${within(lost)}`
  }
}

/** "12 pages lose their subtitle, 2 edited, 2 deleted. 140 media items lose their subtitle". */
export function losesWords(item: Item, n: AffectedItems): string {
  const said = (Object.keys(NOUNS) as Array<AffectedItem['counts']>).flatMap((counts) => {
    const many = n[counts]
    if (many === 0) return []
    const does = DOING.flatMap(([doing, word]) => {
      const some = n.does?.[counts]?.[doing] ?? 0
      return some > 0 ? [`, ${some} ${word}`] : []
    })
    const [one, several] = NOUNS[counts]
    const live =
      item.template !== undefined && counts === 'pages' ? `, ${n.livePages || 'none'} live` : ''
    return [
      `${many} ${many === 1 ? one : several} ${lossOf(item, many === 1)}${live}${does.join('')}`,
    ]
  })
  return said.length > 0 ? said.join('. ') : 'No pages'
}

/** An item in a few words: its title, or the sentence it is said in. */
export const titleOf = (item: { title?: string; says: string }): string =>
  item.title ?? item.says.replace(/\.$/, '')

/** The types removed that others are composed of: what goes is their fields, not a page's type. */
async function composing(db: Db, items: readonly Item[]): Promise<Set<string>> {
  const types = items.flatMap((i) => (i.kind === 'type-retired' ? [i.subject] : []))
  if (types.length === 0) return new Set()
  const rows = await db.q
    .selectFrom('content_type as ct')
    .innerJoin('content_type_composition as c', 'c.parent_content_type_id', 'ct.node_id')
    .select('ct.alias')
    .distinct()
    .where('ct.alias', 'in', types)
    .where('ct.workspace_id', 'is', null)
    .execute()
  return new Set(rows.map((r) => String(r.alias)))
}

/** The languages removed that hold anything, with what goes in words and what stands for it. */
async function languagesHeld(
  db: Db,
  items: readonly Item[],
): Promise<Map<string, { words: string; use: LanguageUse; seen: string }>> {
  const languages = new LanguageRepository(db)
  const out = new Map<string, { words: string; use: LanguageUse; seen: string }>()
  for (const { kind, subject } of items) {
    if (kind !== 'language-removed') continue
    const found = await languages.deletion(subject)
    const words = found && languageUseWords(found.language.cultureName, found.use)
    // As long as a mark of what was accepted has room for.
    if (words) out.set(subject, { words, use: found.use, seen: found.seen.slice(0, 12) })
  }
  return out
}

/** What a language takes that its pages, media and Library items as they are now do not say. */
const saysMore = (use: LanguageUse, n: AffectedItems): boolean =>
  use.words + use.hostNames + use.groups.length > 0 ||
  use.pages > n.pages ||
  use.media > n.media ||
  use.libraryItems > n.libraryItems

/** What takes a field's or a type's name from the entries kept under it. */
const NAMES_GO = /^(type|property)-(renamed|retired)$/

/** Said of a type that only items of open workspaces use, which are in no count. */
const IN_WORKSPACES = 'Used in an open workspace'

/** Each item as it costs on this site; `workspaceId`, whose change it is. */
export async function withLosses<T extends Item>(
  db: Db,
  items: readonly T[],
  workspaceId?: number,
  /** The site's forms as Main has them: whose entries are over a type. */
  forms: () => Promise<readonly SiteForm[]> = async () => [],
): Promise<Array<Costed<T>>> {
  const taken = takenAway(items)
  const asked = taken.filter((one) => one !== undefined)
  const counts = await countAffected(db, asked, workspaceId)
  const composed = await composing(db, items)
  const held = await languagesHeld(db, items)
  // Story 1166: there is nothing to lose, and nothing to accept, where nothing is made of a type.
  const touched = typesTouched(items)
  // A template that names no type isn't one: what it is for isn't known.
  const made = new Map<string, Awaited<ReturnType<typeof madeOfType>>>()
  for (const type of new Set(touched))
    if (type) made.set(type, await madeOfType(db, type, workspaceId))
  const madeAt = (at: number) => made.get(touched[at] ?? '')
  // Story 1240: an entry keeps its answers whatever its field becomes, under the name it had.
  const ofForms = items.flatMap(({ kind }, at) => (NAMES_GO.test(kind) ? [touched[at] ?? ''] : []))
  const answered = await typesWithEntries(db, [...new Set(ofForms)].filter(Boolean), forms)
  const named = ({ kind }: Costed<T>, at: number) =>
    answered.has(touched[at] ?? '') && NAMES_GO.test(kind)
  /** Story 1244: with how many entries answer what it renames or removes, after what else goes. */
  const withEntries = async (item: Costed<T>, at: number): Promise<Costed<T>> => {
    if (!named(item, at)) return item
    const field = item.kind.startsWith('property-')
      ? item.subject.slice(item.subject.lastIndexOf('.') + 1)
      : undefined
    const over = answered.get(touched[at] ?? '') ?? []
    const entries = await new FormEntryRepository(db).countOver(over, field)
    const words = entriesWords(entries, field === undefined ? 'type' : 'field')
    const loses = item.loses === undefined ? words : `${item.loses}. ${words}`
    return { ...item, entries, loses, says: `${item.says} ${words}.` }
  }
  const freed = <C extends Costed<T>>(item: C, at: number): C =>
    madeAt(at) === 'nothing' && !named(item, at)
      ? { ...item, accept: false, ...(item.class === 'breaking' ? { class: 'additive' } : {}) }
      : item
  const out: Array<Costed<T>> = []
  for (const [at, found] of items.entries()) {
    const one = taken[at]
    if (one) {
      const n = counts[asked.indexOf(one)]
      const language = found.kind === 'language-removed' ? held.get(found.subject) : undefined
      const item = language
        ? raised(found, 'language-values-dropped', `${found.says} Its values go with it.`)
        : found
      if (!n) {
        out.push(freed(item, at))
        continue
      }
      const counted = losesWords(
        item.kind === 'type-retired' && item.pageType
          ? { ...item, lost: composed.has(item.subject) ? `${item.lost} fields` : undefined }
          : item,
        n,
      )
      const none = n.pages + n.media + n.members + n.libraryItems === 0
      const goes =
        language && saysMore(language.use, n)
          ? [...(n.pages + n.media + n.libraryItems > 0 ? [counted] : []), language.words]
              .join('. ')
              .replace(/\.$/, '')
          : none && madeAt(at) === 'workspace'
            ? IN_WORKSPACES
            : none && named(item, at)
              ? undefined
              : counted
      const costs = {
        ...(none ? freed(item, at) : item),
        ...n,
        ...(language ? { seen: language.seen } : {}),
        ...(goes === undefined ? {} : { loses: goes, says: `${item.says} ${goes}.` }),
      }
      out.push(await withEntries(costs, at))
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
    } else out.push(await withEntries(freed(found, at), at))
  }
  return out
}
