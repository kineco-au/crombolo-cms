/**
 * What a change to the definitions costs, which only the site's data says. Story 392: a language
 * with values and a workflow with open requests become a change that loses something, accepted by
 * name first. Stories 832 and 842: each item that takes something from pages says how many, what
 * they lose, and what else the workspace does to them. Story 837: a template removed is one of them.
 */
import { CHANGE_CLASSES, type ChangeKind, needsAcceptance } from '@crombolo/core'
import {
  type AffectedItem,
  type AffectedItems,
  countAffected,
  type Db,
  LanguageRepository,
  type LanguageUse,
  languageUseWords,
  madeOfType,
  type TakenAway,
  type WorkspaceDoing,
} from '@crombolo/data'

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
}

/** What an item costs here; `loses` in words, "12 pages lose their subtitle, 2 edited". */
export type Costed<T> = T &
  Partial<AffectedItems> & {
    loses?: string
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
  use.words + use.hostNames + use.schedules + use.groups.length > 0 ||
  use.pages > n.pages ||
  use.media > n.media ||
  use.libraryItems > n.libraryItems

/** Each item as it costs on this site; `workspaceId`, whose change it is. */
export async function withLosses<T extends Item>(
  db: Db,
  items: readonly T[],
  workspaceId?: number,
): Promise<Array<Costed<T>>> {
  const taken = takenAway(items)
  const asked = taken.filter((one) => one !== undefined)
  const counts = await countAffected(db, asked, workspaceId)
  const composed = await composing(db, items)
  const held = await languagesHeld(db, items)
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
        out.push(item)
        continue
      }
      const counted = losesWords(
        item.kind === 'type-retired' && item.pageType
          ? { ...item, lost: composed.has(item.subject) ? `${item.lost} fields` : undefined }
          : item,
        n,
      )
      const loses =
        language && saysMore(language.use, n)
          ? [...(n.pages + n.media + n.libraryItems > 0 ? [counted] : []), language.words]
              .join('. ')
              .replace(/\.$/, '')
          : counted
      // As a direct save takes it (story 1166): there is nothing to lose where nothing is made of it.
      const free =
        one.what === 'property' &&
        CHANGE_CLASSES[item.kind] === 'breaking' &&
        n.pages + n.media + n.members + n.libraryItems === 0 &&
        !(await madeOfType(db, one.type))
      out.push({
        ...item,
        ...(free ? { accept: false, class: 'additive' as const } : {}),
        ...n,
        ...(language ? { seen: language.seen } : {}),
        loses,
        says: `${item.says} ${loses}.`,
      })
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
