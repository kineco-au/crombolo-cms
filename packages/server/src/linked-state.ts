/**
 * What two linked workspaces make of each other's changes (story 730). Each end's changes
 * are a state: its files by path and its pages by field. An exchange compares what comes in
 * with what the two last agreed and with what this end has now, and says what to stage here,
 * what both changed apart, and what is agreed after. Pure but for the merge of a file's text.
 * docs/workspaces.md, "Linked to its copy on another site".
 */
import { fieldWords, mergedField } from '@crombolo/content'
import { normaliseUuid, sameValue } from '@crombolo/core'
import type { LinkedConflict, LinkedPage, LinkedState } from '@crombolo/data'
import type {
  AsAgreed,
  ChangeBundle,
  ChangeBundleFile,
  ChangeBundlePage,
  ChangePageState,
  ChangeRule,
} from '@crombolo/transfer'
import { fileClass } from './adapters/change-recording.ts'
import { ACCESS_FIELD, fieldOf, fieldsOf, liveIn, mergeFieldOf } from './change-transfer.ts'

export const MADE = '@made'
export const DELETED = '@deleted'
export const PUBLISHED = '@published'
export const PLACE = '@place'
export const LIVE = '@live:'

/** A page as this end reads it now, whether its workspace changed it or it is Main's. */
export interface Reading {
  /** Neither in the bin, here or in Main, nor waiting for it. */
  exists: boolean
  /** Whether the workspace waits to bin it, which can be taken back. */
  binned: boolean
  kind: ChangeBundlePage['kind']
  contentTypeKey: string
  contentTypeAlias: string
  /** The page above it, as the workspace has it; and as its node stands until a merge. */
  place: string | null
  standing: string | null
  state: ChangePageState
}

/** One end of a link: what its workspace changed, and how it reads the pages in question. */
export interface End {
  change: ChangeBundle
  state: LinkedState
  read: ReadonlyMap<string, Reading>
  /** A file as the workspace reads it now, by its path; null where there is none. */
  texts: ReadonlyMap<string, string | null>
}

/** A value one side has, or undefined where it did not change it. */
type Held = { value: unknown } | undefined

const heldIn = (page: LinkedPage | undefined, field: string): Held =>
  page && field in page.fields ? { value: page.fields[field] } : undefined
const fileIn = (state: LinkedState, path: string): Held =>
  path in state.files ? { value: state.files[path] } : undefined
const alike = (a: Held, b: Held) => (a && b ? sameValue(a.value, b.value) : !a && !b)

/** A page's fields by the names a merge knows them by; a page in languages has no single name. */
export function pageFields(state: ChangePageState | null): Map<string, unknown> {
  return new Map([...fieldsOf(state)].map(([f, v]) => [mergeFieldOf(f), v] as const))
}

/** What a workspace's change says it changed, as a state. */
export function linkedStateOf(
  change: Pick<ChangeBundle, 'files' | 'pages' | 'rules'>,
): LinkedState {
  const out: LinkedState = { files: {}, pages: {} }
  for (const file of change.files) out.files[file.path] = file.after
  for (const page of change.pages) {
    const fields: Record<string, unknown> = {}
    const before = pageFields(page.before)
    const after = pageFields(page.after)
    if (page.action === 'delete') fields[DELETED] = true
    else if (page.action === 'create') {
      // Live with its publish at either end, so that is nothing to agree on (story 1083).
      fields[MADE] = true
      fields[PLACE] = page.parentKey ? normaliseUuid(page.parentKey) : null
      for (const [field, value] of after) if (!sameValue(value, null)) fields[field] = value
    } else {
      for (const field of new Set([...before.keys(), ...after.keys()]))
        if (!sameValue(before.get(field), after.get(field)))
          fields[field] = after.get(field) ?? null
      if (page.before && page.after && page.before.published !== page.after.published)
        fields[PUBLISHED] = page.after.published
      if (page.beforeParentKey !== undefined)
        fields[PLACE] = page.parentKey ? normaliseUuid(page.parentKey) : null
    }
    if (Object.keys(fields).length > 0)
      out.pages[normaliseUuid(page.key)] = {
        name: page.after?.name || page.before?.name || page.key,
        kind: page.kind,
        fields,
      }
  }
  // Story 1375: who may see a page that is deleted is agreed beside its deletion.
  for (const { page, after } of change.rules ?? []) {
    const key = normaliseUuid(page)
    out.pages[key] ??= { name: key, kind: 'document', fields: {} }
    out.pages[key].fields[ACCESS_FIELD] = after
  }
  return out
}

/** Whether a page is live in the language a field names. */
const isLiveIn = (state: ChangePageState, field: string) =>
  liveIn(state).has(field.slice(LIVE.length).toLowerCase())

/** How this end reads a field its workspace did not change: Main's, shown through. */
export function readAs(reading: Reading | undefined, field: string): unknown {
  if (field === MADE) return reading?.exists === true
  if (field === DELETED) return reading?.exists !== true
  if (!reading?.exists) return undefined
  if (field === PUBLISHED) return reading.state.published
  if (field === PLACE) return reading.place
  if (field.startsWith(LIVE)) return isLiveIn(reading.state, field)
  return pageFields(reading.state).get(field) ?? null
}

/**
 * What stands as agreed though the workspace's own change does not say so: Main here came to
 * hold it, so it is not a change undone. Those are put into `state`, and named.
 */
export function fillAsAgreed(end: End, agreed: LinkedState): AsAgreed[] {
  const out: AsAgreed[] = []
  for (const [path, text] of Object.entries(agreed.files)) {
    if (path in end.state.files || (end.texts.get(path) ?? null) !== text) continue
    end.state.files[path] = text
    out.push({ path })
  }
  for (const [key, page] of Object.entries(agreed.pages)) {
    const mine = end.state.pages[key]
    const reading = end.read.get(key)
    // A page no longer here was deleted, whatever a field of it was but who may see it.
    const gone = reading?.exists !== true
    const deleted = heldIn(mine, DELETED) !== undefined
    for (const [field, value] of Object.entries(page.fields)) {
      const ruled = gone && field === ACCESS_FIELD && reading !== undefined
      if (!ruled && (deleted || (gone && field !== DELETED))) continue
      const now = ruled ? (reading.state.access ?? null) : readAs(reading, field)
      if (heldIn(mine, field) || !sameValue(now, value)) continue
      const into = end.state.pages[key] ?? { name: page.name, kind: page.kind, fields: {} }
      into.fields[field] = value
      end.state.pages[key] = into
      out.push({ page: key, field })
    }
  }
  return out
}

/** A state with each of these as the two sides agreed it, whatever it says of them itself. */
export function standingAsAgreed(
  state: LinkedState,
  standing: readonly AsAgreed[],
  agreed: LinkedState,
): LinkedState {
  const out = structuredClone(state)
  for (const item of standing) {
    if ('path' in item) {
      if (item.path in agreed.files) out.files[item.path] = agreed.files[item.path] ?? null
      else delete out.files[item.path]
      continue
    }
    const was = agreed.pages[item.page]
    if (item.field === undefined) {
      if (was) out.pages[item.page] = structuredClone(was)
      else delete out.pages[item.page]
      continue
    }
    const page = out.pages[item.page]
    const held = heldIn(was, item.field)
    if (held) {
      const into = page ?? {
        name: was?.name ?? item.page,
        kind: was?.kind ?? 'document',
        fields: {},
      }
      into.fields[item.field] = held.value
      out.pages[item.page] = into
    } else if (page) {
      delete page.fields[item.field]
      if (Object.keys(page.fields).length === 0) delete out.pages[item.page]
    }
  }
  return out
}

/** What is still to settle, as items that stand as they were agreed until they are. */
export const unsettled = (conflicts: readonly LinkedConflict[]): AsAgreed[] =>
  conflicts.map((c) =>
    c.kind === 'file'
      ? { path: c.key }
      : c.field === DELETED
        ? { page: c.key }
        : { page: c.key, field: c.field as string },
  )

/** The pages and files a state has that the other end has not agreed: a page or a file each once. */
export function apart(state: LinkedState, agreed: LinkedState): string[] {
  const out: string[] = []
  for (const path of new Set([...Object.keys(state.files), ...Object.keys(agreed.files)]))
    if (!alike(fileIn(state, path), fileIn(agreed, path))) out.push(path)
  for (const key of new Set([...Object.keys(state.pages), ...Object.keys(agreed.pages)])) {
    const [mine, was] = [state.pages[key], agreed.pages[key]]
    const fields = new Set([...Object.keys(mine?.fields ?? {}), ...Object.keys(was?.fields ?? {})])
    if ([...fields].some((f) => !alike(heldIn(mine, f), heldIn(was, f)))) out.push(key)
  }
  return out
}

/** A field taken from the other end: its value, or none where it was undone there. */
export interface Take {
  value: Held
  /** Nothing was agreed of it and this end never changed it, so Main here has a say. */
  first?: { was: unknown }
}

/** A page's state with one field set, or as `without` has it where the value is none. */
function setField(state: ChangePageState, field: string, value: unknown): void {
  if (field === '@name') state.name = String(value ?? '')
  else if (field.startsWith('@name:'))
    state.names = { ...state.names, [field.slice(6)]: String(value ?? '') }
  else if (field === ACCESS_FIELD) state.access = (value ?? null) as ChangePageState['access']
  else {
    const held = state.values.find((v) => mergeFieldOf(fieldOf(v)) === field)
    if (held) held.value = value ?? null
    else {
      const [alias = field, culture, segment, environment] = field.split('|')
      state.values.push({
        alias,
        culture: culture || null,
        segment: segment || null,
        ...(environment ? { environment } : {}),
        value: value ?? null,
      })
    }
  }
}

/**
 * A page this end has, with the fields taken from the other laid over it, as a change staging
 * takes: `before` is the page as it is here now, but for a field Main here has a say in, which
 * is as the other end found it. `began` is the page as the workspace's change of it began.
 */
export function pageTaking(
  key: string,
  reading: Reading,
  began: ChangePageState | null | undefined,
  takes: ReadonlyMap<string, Take>,
  siblings?: string[],
): ChangeBundlePage {
  const before = structuredClone(reading.state)
  const after = structuredClone(reading.state)
  if (!takes.has(ACCESS_FIELD)) {
    delete before.access
    delete after.access
  }
  const beganWith = pageFields(began ?? null)
  let parentKey = reading.standing
  for (const [field, take] of takes) {
    if (field === PUBLISHED) {
      after.published = (take.value ? take.value.value : (began?.published ?? false)) === true
      if (after.published !== before.published) delete after.live
    } else if (field === PLACE) {
      if (take.value) parentKey = (take.value.value as string | null) ?? null
    } else {
      setField(after, field, take.value ? take.value.value : beganWith.get(field))
      if (!take.first) continue
      // A language it was not in has no name there, which is not an empty one.
      if (field.startsWith('@name:') && take.first.was == null)
        delete before.names?.[field.slice(6)]
      else setField(before, field, take.first.was)
    }
  }
  return {
    key,
    kind: reading.kind,
    action: 'update',
    parentKey,
    ...(takes.get(PLACE)?.value ? { beforeParentKey: reading.standing } : {}),
    ...(siblings && takes.get(PLACE)?.value ? { siblings } : {}),
    contentTypeKey: reading.contentTypeKey,
    contentTypeAlias: reading.contentTypeAlias,
    before,
    after,
    lastChange: null,
  }
}

/** A page this end has, deleted as the other end deleted it. */
export const pageDeleted = (key: string, reading: Reading): ChangeBundlePage => {
  const { access: _rule, ...before } = structuredClone(reading.state)
  return {
    key,
    kind: reading.kind,
    action: 'delete',
    parentKey: reading.standing,
    contentTypeKey: reading.contentTypeKey,
    contentTypeAlias: reading.contentTypeAlias,
    before,
    after: null,
    lastChange: null,
  }
}

/** A file this end has, given the text taken from the other, or put back as it began. */
export function fileTaking(path: string, end: End, take: Held): ChangeBundleFile {
  const before = end.texts.get(path) ?? null
  const own = end.change.files.find((f) => f.path === path)
  const after = take ? ((take.value as string | null) ?? null) : (own?.before ?? null)
  return {
    path,
    kind: path.startsWith('schema/') ? 'definition' : 'file',
    class: fileClass(path, before, after),
    before,
    after,
    lastChange: null,
  }
}

/**
 * Who may see a page the other end deletes, as it is staged here, over what this end has where that
 * is what the two agreed; undefined where it is so already, or the page is gone for good.
 */
function ruleTaking(
  rule: ChangeRule,
  was: Held,
  mine: Held,
  reading: Reading | undefined,
): ChangeRule | undefined {
  if (!reading) return undefined
  const now = reading.state.access ?? null
  if (sameValue(now, rule.after)) return undefined
  return was && alike(was, mine) ? { ...rule, before: now } : rule
}

type Decision = 'kept' | 'taken' | 'conflict'

export interface Reconciled {
  /** What to stage here. */
  files: ChangeBundleFile[]
  pages: ChangeBundlePage[]
  /** Who may see pages that are deleted (story 1375). */
  rules: ChangeRule[]
  /** Every conflict to settle here after it, and those this brought. */
  conflicts: LinkedConflict[]
  fresh: LinkedConflict[]
  /** Moves and deletes waiting here that the other end took back. */
  takenBack: Array<{ page: string; kind: 'move' | 'trash' }>
  /** Fields undone, which no longer ask against Main. */
  undone: Array<{ page: string; field: string }>
  /** What became of each file and field the other end changed since the two agreed. */
  decided: Map<string, Decision>
  /** Story 834: what the other side no longer changes and stays, having been edited here. */
  stays: Array<{ kind: 'page' | 'file'; key: string; name: string }>
  /** Story 834: what is taken of a page beside its content: whether it is live, and its times. */
  beside: Array<{ page: string; field: string; take: Take }>
}

/** A decision on a page's field, by the page's key and the field; any other is a file's path. */
const PAGE_FIELD = /^([0-9a-f-]{36})#(.+)$/s
const idOf = (key: string, field?: string) => (field === undefined ? key : `${key}#${field}`)

/** What comes in from the other end, against what the two agreed and what this end has. */
export async function reconcile(input: {
  incoming: ChangeBundle
  /** The incoming change's state, with what stands as agreed put back. */
  theirs: LinkedState
  agreed: LinkedState
  own: End
  conflicts: readonly LinkedConflict[]
  merged(
    path: string,
    base: string | null,
    mine: string | null,
    theirs: string | null,
  ): Promise<{ text: string | null } | undefined>
  /**
   * Story 834: a source staged again. What it no longer changes stays where it was edited here,
   * and `holds` answers whether other work here needs a page, `made` one the source made here.
   */
  source?: { holds(key: string, made: boolean): boolean }
}): Promise<Reconciled> {
  const { incoming, theirs, agreed, own, source } = input
  const out: Reconciled = {
    files: [],
    pages: [],
    rules: [],
    conflicts: [],
    fresh: [],
    takenBack: [],
    undone: [],
    decided: new Map(),
    stays: [],
    beside: [],
  }
  const earlier = new Map(
    input.conflicts.map((c) => [idOf(c.key, c.kind === 'file' ? undefined : c.field), c]),
  )
  const decide = (id: string, decision: Decision) => {
    earlier.delete(id)
    out.decided.set(id, decision)
  }
  const clash = (id: string, conflict: LinkedConflict) => {
    decide(id, 'conflict')
    out.fresh.push(conflict)
  }

  for (const path of new Set([...Object.keys(theirs.files), ...Object.keys(agreed.files)])) {
    const [came, was] = [fileIn(theirs, path), fileIn(agreed, path)]
    if (alike(came, was)) continue
    const before = earlier.get(path)
    const base = before ? ('base' in before ? { value: before.base } : undefined) : was
    const mine = fileIn(own.state, path)
    const file = incoming.files.find((f) => f.path === path)
    const now = own.texts.get(path) ?? null
    if (alike(came, mine) || (came && !mine && came.value === now)) decide(path, 'kept')
    else if (alike(came, base)) decide(path, 'kept')
    else if (alike(mine, base)) {
      out.files.push(!mine && !base && file ? file : fileTaking(path, own, came))
      decide(path, 'taken')
    } else if (source && !came) {
      decide(path, 'kept')
      out.stays.push({ kind: 'file', key: path, name: path })
    } else {
      const from = base ? base.value : (file?.before ?? null)
      const both = came
        ? await input.merged(path, from as string | null, now, came.value as string | null)
        : undefined
      if (both) {
        out.files.push(fileTaking(path, own, { value: both.text }))
        decide(path, 'taken')
      } else
        clash(path, {
          kind: 'file',
          key: path,
          name: path,
          ...(base ? { base: base.value } : {}),
          ...(came ? { theirs: came.value } : {}),
          was: file?.before ?? own.change.files.find((f) => f.path === path)?.before ?? null,
        })
    }
  }

  const incomingPages = new Map(incoming.pages.map((p) => [normaliseUuid(p.key), p]))
  const rulesCame = new Map((incoming.rules ?? []).map((r) => [normaliseUuid(r.page), r]))
  const ownPages = new Map(own.change.pages.map((p) => [normaliseUuid(p.key), p]))
  for (const key of new Set([...Object.keys(theirs.pages), ...Object.keys(agreed.pages)])) {
    const [came, was, mine] = [theirs.pages[key], agreed.pages[key], own.state.pages[key]]
    const fieldsOfAll = new Set([
      ...Object.keys(came?.fields ?? {}),
      ...Object.keys(was?.fields ?? {}),
    ])
    const reading = own.read.get(key)
    const rule = rulesCame.get(key)
    const apartNow = [...fieldsOfAll].filter((f) => !alike(heldIn(came, f), heldIn(was, f)))
    const taken =
      rule && apartNow.includes(ACCESS_FIELD)
        ? ruleTaking(rule, heldIn(was, ACCESS_FIELD), heldIn(mine, ACCESS_FIELD), reading)
        : undefined
    if (rule && apartNow.includes(ACCESS_FIELD)) {
      if (taken) out.rules.push(taken)
      // One that can't be put there isn't agreed, so it is said again until both are the same.
      decide(idOf(key, ACCESS_FIELD), taken ? 'taken' : 'kept')
    }
    const moved = apartNow.filter((f) => !rule || f !== ACCESS_FIELD)
    if (moved.length === 0) continue
    const page = incomingPages.get(key)
    const name = came?.name ?? was?.name ?? key
    const takeAll = () => {
      for (const field of moved) decide(idOf(key, field), 'taken')
    }
    // Neither end agreed anything of it, and this one never touched it: staged as it came.
    const goneThere = heldIn(came, DELETED) !== undefined
    if (!was && !mine && !(goneThere && source?.holds(key, false))) {
      if (page) out.pages.push(page)
      takeAll()
      continue
    }
    const apartHere = [
      ...new Set([...Object.keys(mine?.fields ?? {}), ...Object.keys(was?.fields ?? {})]),
    ].some((f) => !alike(heldIn(mine, f), heldIn(was, f)))
    const unmadeThere = heldIn(was, MADE) !== undefined && heldIn(came, MADE) === undefined
    const goneHere = reading?.exists !== true
    const needed = apartHere || source?.holds(key, unmadeThere) === true
    const keepAll = () => {
      for (const field of moved) decide(idOf(key, field), 'kept')
    }
    const stays = () => out.stays.push({ kind: 'page', key, name })
    if (goneThere || unmadeThere) {
      if (goneHere || !reading) keepAll()
      else if (source && needed && !goneThere) {
        keepAll()
        stays()
      } else if (!needed) {
        out.pages.push(pageDeleted(key, reading))
        takeAll()
      } else {
        for (const field of moved) decide(idOf(key, field), 'conflict')
        // Who may see it waits with its deletion.
        if (taken) out.rules.pop()
        clash(idOf(key, DELETED), {
          kind: 'page',
          pageKind: reading.kind,
          key,
          name,
          field: DELETED,
          base: false,
          theirs: true,
          ...(taken ? { rule: taken } : {}),
        })
      }
      continue
    }
    if (goneHere) {
      // Brought back there, and only waiting to go here.
      if (heldIn(was, DELETED) && !apartHere) {
        if (reading?.binned) out.takenBack.push({ page: key, kind: 'trash' })
        if (page) out.pages.push(page)
        takeAll()
      } else if (source && !came) keepAll()
      else {
        for (const field of moved) decide(idOf(key, field), 'conflict')
        clash(idOf(key, DELETED), {
          kind: 'page',
          pageKind: page?.kind ?? 'document',
          key,
          name,
          field: DELETED,
          base: false,
          theirs: false,
          ...(page ? { page } : {}),
        })
      }
      continue
    }
    const takes = new Map<string, Take>()
    const began = ownPages.get(key)?.before
    const foundThere = pageFields(page?.before ?? null)
    let edited = false
    for (const field of moved) {
      if (field === MADE || field === DELETED) {
        decide(idOf(key, field), 'kept')
        continue
      }
      const id = idOf(key, field)
      const before = earlier.get(id)
      const [l, b, r] = [heldIn(came, field), heldIn(was, field), heldIn(mine, field)]
      const base: Held = before ? ('base' in before ? { value: before.base } : undefined) : b
      const now = readAs(reading, field)
      const wasThere =
        field === PUBLISHED
          ? page?.before?.published
          : field === PLACE
            ? page?.beforeParentKey
            : foundThere.get(field)
      if (alike(l, r) || (l && !r && sameValue(l.value, now)) || alike(l, base)) {
        decide(id, 'kept')
        continue
      }
      if (alike(r, base)) {
        if (l) takes.set(field, { value: l, ...(r || b ? {} : { first: { was: wasThere } }) })
        else {
          takes.set(field, { value: undefined })
          out.undone.push({ page: key, field })
          if (field === PLACE) out.takenBack.push({ page: key, kind: 'move' })
        }
        decide(id, 'taken')
        continue
      }
      const both =
        l && !field.startsWith('@')
          ? mergedField(field.split('|')[1] || null, base ? base.value : wasThere, now, l.value)
          : undefined
      if (both !== undefined) {
        takes.set(field, { value: { value: both } })
        decide(id, 'taken')
        continue
      }
      if (source && !l) {
        decide(id, 'kept')
        edited = true
        continue
      }
      clash(id, {
        kind: 'page',
        pageKind: reading.kind,
        key,
        name,
        field,
        ...(base ? { base: base.value } : {}),
        ...(l ? { theirs: l.value } : {}),
        was: wasThere ?? null,
      })
    }
    if (edited) stays()
    if (source)
      for (const [field, take] of [...takes])
        if (field === PUBLISHED || field.startsWith(LIVE)) {
          out.beside.push({ page: key, field, take })
          takes.delete(field)
        }
    if (takes.size > 0) out.pages.push(pageTaking(key, reading, began, takes, page?.siblings))
  }
  out.conflicts = [...earlier.values(), ...out.fresh]
  return out
}

/**
 * What the two sides agree once an exchange is staged: each thing the other end changed, as it
 * has it, but one this end was to take and could not, which stays as it was agreed before.
 */
export function agreedAfter(input: {
  theirs: LinkedState
  agreed: LinkedState
  decided: ReadonlyMap<string, Decision>
  before: End
  after: End
}): LinkedState {
  const { theirs, decided, before, after } = input
  const out = structuredClone(input.agreed)
  const landed = (now: unknown, then: unknown, wanted: unknown) =>
    sameValue(now, wanted) || !sameValue(now, then)
  for (const [id, decision] of decided) {
    if (PAGE_FIELD.test(id)) continue
    const came = fileIn(theirs, id)
    if (
      decision === 'taken' &&
      !landed(after.texts.get(id) ?? null, before.texts.get(id) ?? null, came?.value ?? null)
    )
      continue
    if (came) out.files[id] = (came.value as string | null) ?? null
    else delete out.files[id]
  }
  for (const [id, decision] of decided) {
    const [, key, field] = PAGE_FIELD.exec(id) ?? []
    if (key === undefined || field === undefined) continue
    const page = theirs.pages[key]
    const came = heldIn(page, field)
    if (field === DELETED && !came && !heldIn(out.pages[key], field)) continue
    if (decision === 'taken') {
      const read = (end: End) =>
        heldIn(end.state.pages[key], field)?.value ?? readAs(end.read.get(key), field)
      const undone = !came && !heldIn(after.state.pages[key], field)
      if (!undone && !landed(read(after), read(before), came?.value)) continue
    }
    const into = out.pages[key] ?? {
      name: page?.name ?? key,
      kind: page?.kind ?? 'document',
      fields: {},
    }
    if (page) into.name = page.name
    if (came) into.fields[field] = came.value
    else delete into.fields[field]
    if (Object.keys(into.fields).length > 0) out.pages[key] = into
    else delete out.pages[key]
  }
  return out
}

/** Why something the other end sent was not taken, in the words staging says it in. */
export const clashSays = (change: string, c: LinkedConflict): string =>
  `"${change}": ${c.kind === 'file' ? c.name : `"${c.name}": ${fieldWords(c.field as string)}`} was changed here since. Choose which to keep in the workspace's conflicts.`
