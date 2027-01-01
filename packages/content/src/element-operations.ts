/**
 * Every Library write, once (story 361), as `operations.ts` is for pages and
 * `media-operations.ts` for media: the back office and the command line call
 * these, so a write follows the same rules whoever starts it — the Library
 * verbs a user's groups hold, and one transaction holding the change, its audit
 * entry and the cache instruction.
 *
 * The storage beneath is the elements adapter, which keeps the menu alias rule
 * and appends the cache instruction. The Library has no approvals, so what is
 * decided here is who may, within their Library folder (story 635), and what is
 * recorded.
 */
import {
  type DocumentAggregate,
  type DocumentValidationError,
  type MediaSaved,
  maySharedFields,
  ObjectTypes,
  type RollbackPlan,
  SystemNodes,
} from '@crombolo/core'
import {
  type Db,
  DocumentRepository,
  isOfType,
  Locks,
  NodeRepository,
  nodePlaces,
  type PageMarkers,
  type RollbackScope,
  UnknownLanguageError,
  UnknownPropertyError,
  WorkspaceRefusedError,
  WriteRejectedError,
  withBeforehand,
} from '@crombolo/data'
import { closedInBin, openInBin } from './access-pages.ts'
import { type Actor, actorUserKey } from './actor.ts'
import type { ElementEvent, ElementEventSink, LibraryStood } from './events.ts'
import { type InBinAct, inBinRefusal } from './in-bin.ts'
import { guardedByKind, type KindGate, type KindWriteTable } from './kind-gate.ts'
import {
  type DocumentInput,
  ITEM_LIVE_WITH_WORKSPACE,
  ITEM_MADE_IN_WORKSPACE,
  type Refusal,
  type Result,
} from './operations.ts'
import {
  culturesSaved,
  type LanguageAct,
  type LanguageReads,
  languageRefusal,
  languagesAsked,
  savedInTheirs,
  sharedDenied,
} from './own-languages.ts'
import {
  type ElementWriteKind,
  mayInLibrary,
  mayUseCultures,
  rollbackRefusal,
  SHARED_REFUSAL,
  withinLibrary,
} from './policy.ts'
import type { DeleteFolderAsChange, MadeChange, RestoreAsChange } from './restore-change.ts'

/** An element as a save sends it; it has no template, whatever `componentKey` says. */
export type ElementInput = DocumentInput

/** One being saved, with the languages it leaves as they are (story 887). */
export type ElementSaved = ElementInput & { keeps?: MediaSaved['keeps'] }

/** Whom a version names as its author: a user, by key. */
export type ElementAuthor = { id: string } | null

/** A storage write that did not happen, and why. */
export interface StoreFailure {
  ok: false
  reason: string
  status?: number
  errors?: DocumentValidationError[]
  languages?: string[]
}

/** The writes beneath the operations, on one database handle: the elements adapter. */
export interface ElementStore extends LanguageReads {
  /** Throws where this server may not write now: behind the database, or editing paused. */
  mayWrite(): Promise<void>
  create(
    input: ElementInput,
    author: ElementAuthor,
  ): Promise<{ ok: true; key: string } | StoreFailure>
  update(
    key: string,
    input: ElementSaved,
    author: ElementAuthor,
  ): Promise<{ ok: true } | StoreFailure>
  createAndPublish(
    input: ElementInput,
    cultures: string[] | null,
    author: ElementAuthor,
  ): Promise<{ ok: true; key: string } | StoreFailure>
  updateAndPublish(
    key: string,
    input: ElementSaved,
    cultures: string[] | null,
    author: ElementAuthor,
  ): Promise<{ ok: true } | StoreFailure>
  publish(key: string, cultures: string[] | null): Promise<{ ok: true } | StoreFailure>
  unpublish(key: string, cultures: string[] | null): Promise<{ ok: true } | StoreFailure>
  /** Story 793: one taken down, live again with its workspace. */
  bringBack(key: string, cultures: string[] | null): Promise<{ ok: true } | StoreFailure>
  /** Story 793: whether it was made in the workspace, and goes live with it. */
  madeHere(key: string): Promise<boolean>
  copy(
    key: string,
    targetKey: string | null,
    options: { includeDescendants: boolean; key?: string },
    author: ElementAuthor,
  ): Promise<{ ok: true; key: string } | StoreFailure>
  /** `fromBin`: it came out of the recycle bin; `parentKey`: what it was in before. */
  move(
    key: string,
    targetKey: string | null,
  ): Promise<{ ok: true; fromBin?: boolean; parentKey?: string | null | undefined } | StoreFailure>
  moveToRecycleBin(key: string): Promise<boolean>
  /** Story 440: deleted for good, from the bin. */
  remove(key: string): Promise<boolean>
  /** `binnedFrom`: what it had been in before the bin. */
  restore(
    key: string,
    targetKey: string | null | undefined,
  ): Promise<{ ok: true; binnedFrom?: string | null | undefined } | StoreFailure>
  /** Story 930: a folder out of the bin, with what is in it. */
  restoreFolder(
    key: string,
    targetKey: string | null | undefined,
  ): Promise<{ ok: true; binnedFrom?: string | null | undefined } | StoreFailure>
  /** Story 930: an item, or a folder with all below it, as it stands; none for one in the bin. */
  standing(key: string): Promise<LibraryStood[] | undefined>
  /** Story 440: the bin emptied, or of `only` these, answering every item it deleted by key. */
  emptyRecycleBin(only?: readonly string[]): Promise<string[]>
  /** Story 440: an earlier version brought back, answering the element's key. */
  rollbackElement(versionId: string, scope?: RollbackScope): Promise<string | undefined>
  /** Story 592: the languages a rollback would write, without writing it. */
  rollbackPlan(versionId: string, scope?: RollbackScope): Promise<RollbackPlan | undefined>
  /** Which versions it stands at, for the change of a write that moves them. */
  markers(key: string): Promise<PageMarkers | undefined>
  /** The element as it stands, for what a save changes. */
  byKey(key: string): Promise<DocumentAggregate | undefined>
  moveFolder(
    key: string,
    targetKey: string | null,
  ): Promise<{ ok: true; fromBin?: boolean; parentKey?: string | null | undefined } | StoreFailure>
  folderToRecycleBin(key: string): Promise<boolean>
  /** Story 906: whether any item, Main's or a workspace's, is in the folder or one below it. */
  folderHoldsItems(key: string): Promise<boolean>
  folders: {
    createFolder(input: {
      key?: string
      name: string
      parentKey: string | null
    }): Promise<{ ok: true; key: string } | StoreFailure>
    renameFolder(key: string, name: string): Promise<boolean>
  }
}

export interface ElementOperationsOptions {
  db: Db
  /** The storage on a handle: the operations hand it the change's transaction. */
  store(db: Db): ElementStore
  events: ElementEventSink
  /** Told after every committed change, for a cache held in this process. */
  onChange?(): void | Promise<void>
  /** Story 684: in Main, the gate a workflow covering the Library holds every write to. */
  coveredKind?: KindGate
  /** Story 793: a workspace's, whose items go live with it and are not published in it. */
  inWorkspace?: boolean
  /** Story 890: that workspace, once it is open: a write is checked by where it has an item, and Main. */
  workspace?: number
  /** Story 1151: in Main, restoring makes a change of its own; absent, it is written at once. */
  restoring?: RestoreAsChange
  /** Story 1273: in Main, a folder with items in it is deleted by a change of its own. */
  deletingFolder?: DeleteFolderAsChange
  /** Story 831: every write is made, then undone: it says only whether it would be refused. */
  checkOnly?: boolean
}

/**
 * Story 684: each Library write as a workflow covering the Library reads it. The recycle bin's
 * own is Main's alone, as a page's is (story 669), and so are its folders (story 906): one with
 * items in it is deleted by a change of its own, which asks (story 1273).
 */
const ELEMENT_WRITES: KindWriteTable = {
  create: (input: ElementInput) => ({
    key: input.key || null,
    name: input.variants[0]?.name,
    does: 'make',
  }),
  save: (key: string, input: ElementInput) => ({
    key,
    name: input.variants[0]?.name,
    does: 'change',
  }),
  createAndPublish: (input: ElementInput) => ({
    key: input.key || null,
    name: input.variants[0]?.name,
    does: 'make',
  }),
  saveAndPublish: (key: string, input: ElementInput) => ({
    key,
    name: input.variants[0]?.name,
    does: 'change',
  }),
  publish: (key: string) => ({ key, does: 'change' }),
  unpublish: (key: string) => ({ key, does: 'change' }),
  bringBack: (key: string) => ({ key, does: 'change' }),
  copy: (key: string) => ({ key, does: 'make' }),
  move: (key: string) => ({ key, does: 'move' }),
  trash: (key: string) => ({ key, does: 'delete' }),
  delete: (key: string) => ({ key, does: 'delete' }),
  rollback: () => ({ key: null, does: 'change' }),
}

export type ElementOperations = ReturnType<typeof createElementOperations>

const FORBIDDEN = 'You may not do that in the Library.'
/** Story 906: the folder of items a workspace alone changes. */
export const FOLDER_HOLDS_ITEMS = 'This folder has items in it. Delete them first, in a workspace.'

/** Something was put in it after it was found empty. */
const FOLDER_FILLED = 'Something was put in this folder just now. Try again.'

/** Where a write acts: an item or folder by key, the top level (`null`), or the bin. */
type Place = string | null | 'bin'

const noneInBin = (kind: 'element' | 'folder'): StoreFailure => ({
  ok: false,
  status: 404,
  reason: `The ${kind} is not in the recycle bin.`,
})

const LIBRARY_TYPES: readonly string[] = [ObjectTypes.Element, ObjectTypes.ElementContainer]

/** A storage failure as a refusal, its status kept for the transport. */
function refusalOf(failure: StoreFailure): Refusal {
  const status = failure.status ?? 400
  const kind: Refusal['kind'] = failure.errors
    ? 'validation'
    : status === 404
      ? 'notFound'
      : status === 403
        ? 'forbidden'
        : status === 409
          ? 'conflict'
          : 'invalid'
  return {
    ok: false,
    kind,
    status,
    reason: failure.reason,
    ...(failure.errors ? { errors: failure.errors } : {}),
    ...(failure.languages ? { languages: failure.languages } : {}),
  }
}

/** Thrown inside a write's transaction so a refused write leaves nothing behind. */
class Refused extends Error {
  constructor(readonly refusal: Refusal) {
    super(refusal.reason)
  }
}

/** Thrown inside a write that is only checked, so that nothing of it is kept. */
class CheckedOnly extends Error {}

export function createElementOperations(options: ElementOperationsOptions) {
  const { db, events } = options

  /**
   * Whether the actor may do `kind` in the Library. Only a user is checked: an
   * operator holds the database and the system acts on what was already decided.
   */
  const permits = (actor: Actor, kind: ElementWriteKind): boolean =>
    actor.kind !== 'user' || mayInLibrary(actor.principal, kind)

  /** Whether every place is in the user's Library folder; one not found is left to the write's 404. */
  const within = async (actor: Actor, places: readonly Place[]): Promise<boolean> => {
    if (actor.kind !== 'user') return true
    const nodes = new NodeRepository(db, { workspace: options.workspace })
    for (const place of places) {
      if (place === null || place === 'bin') {
        if (!withinLibrary(actor.principal, place ?? 'root')) return false
        continue
      }
      const node = await nodes.byKey(place)
      if (!node || !LIBRARY_TYPES.some((type) => isOfType(node, type, options.workspace))) continue
      for (const workspace of new Set([undefined, options.workspace])) {
        const at = (await nodePlaces(db, [node], workspace)).get(node.id)
        if (!at || !withinLibrary(actor.principal, at.chain, at.trashed)) return false
      }
    }
    return true
  }

  /** Why one in the recycle bin is left as it is (story 1150); undefined for one that isn't there. */
  const inBinWords = async (
    actor: Actor,
    key: string,
    act?: InBinAct,
    on: Db = db,
    of: readonly string[] = LIBRARY_TYPES,
  ): Promise<string | undefined> => {
    const { workspace } = options
    const repo = new DocumentRepository(on, { kind: 'element', workspace })
    const node = await repo.nodes.byKey(key)
    if (!node || !of.includes(node.objectType ?? '')) return undefined
    const mayName = async (top: string) => {
      if (actor.kind !== 'user') return true
      const at = await repo.nodes.byKey(top)
      const place = at && (await nodePlaces(on, [at], workspace)).get(at.id)
      return place !== undefined && withinLibrary(actor.principal, place.chain, place.trashed)
    }
    return inBinRefusal(repo, [node], mayName, act)
  }
  const inBin = (reason: string): StoreFailure => ({ ok: false, status: 409, reason })
  /** Which bin one is in, as this place has it: its own, or Main's. */
  const isIn = async (key: string, tx: Db): Promise<'here' | 'main' | undefined> => {
    const repo = new DocumentRepository(tx, { kind: 'element', workspace: options.workspace })
    const node = await repo.nodes.byKey(key)
    const place = node && (await repo.placeOf(node))
    if (!place?.binned) return undefined
    return options.workspace === undefined || place.binnedHere ? 'here' : 'main'
  }
  /** Binning one that is there: nothing to do, but where Main binned it and a workspace asks. */
  const alreadyIn = async (actor: Actor, key: string, tx: Db) => {
    const where = await isIn(key, tx)
    if (where === 'here') return { ok: true as const, already: true as const }
    const words = where && (await inBinWords(actor, key, 'change', tx))
    return words ? inBin(words) : undefined
  }
  /** What a deletion for good may take: a workspace nothing that is in a bin. */
  const removing: InBinAct = options.inWorkspace ? 'change' : 'remove'

  const authorOf = (actor: Actor): ElementAuthor => {
    const key = actorUserKey(actor)
    return key ? { id: key } : null
  }

  /**
   * The write, its events and the cache instruction in one transaction: a
   * refused write rolls back whatever it began. What only a running server does
   * follows the commit.
   */
  const commit = <T extends object>(
    actor: Actor,
    kind: ElementWriteKind,
    write: (store: ElementStore, tx: Db) => Promise<({ ok: true } & T) | StoreFailure>,
    announce: (done: { ok: true } & T) => ElementEvent | undefined,
    places: readonly Place[],
    /** What it is done to, refused where that is in the recycle bin. */
    to: { key?: string; act?: InBinAct; of?: string } = {},
  ): Promise<Result<T>> =>
    withBeforehand(
      () => commitOnce(actor, kind, write, announce, places, to),
      (done) => done.ok && !options.checkOnly,
    )
  const commitOnce = async <T extends object>(
    actor: Actor,
    kind: ElementWriteKind,
    write: (store: ElementStore, tx: Db) => Promise<({ ok: true } & T) | StoreFailure>,
    announce: (done: { ok: true } & T) => ElementEvent | undefined,
    places: readonly Place[],
    to: { key?: string; act?: InBinAct; of?: string },
  ): Promise<Result<T>> => {
    if (!permits(actor, kind) || !(await within(actor, places)))
      return { ok: false, kind: 'forbidden', status: 403, reason: FORBIDDEN }
    let event: ElementEvent | undefined
    try {
      // The tree lock before the transaction, as every page and element write takes them.
      const done = await db.locks.withLock(Locks.ContentTree, () =>
        db.transaction(async (tx) => {
          const store = options.store(tx)
          await store.mayWrite()
          const binned =
            to.key && (await inBinWords(actor, to.key, to.act, tx, to.of ? [to.of] : undefined))
          if (binned) throw new Refused(refusalOf(inBin(binned)))
          const result = await write(store, tx)
          if (!result.ok) throw new Refused(refusalOf(result))
          if (options.checkOnly) throw new CheckedOnly()
          event = announce(result)
          if (event) await events.record(tx, event, actor)
          return result
        }),
      )
      if (event) events.afterCommit?.(event, actor)
      await options.onChange?.()
      return done as Result<T>
    } catch (error) {
      if (error instanceof Refused) return error.refusal
      if (error instanceof CheckedOnly) return { ok: true } as Result<T>
      if (error instanceof UnknownPropertyError || error instanceof UnknownLanguageError)
        return { ok: false, kind: 'invalid', status: 400, reason: error.message }
      if (error instanceof WriteRejectedError || error instanceof WorkspaceRefusedError)
        return { ok: false, kind: 'conflict', status: 409, reason: error.message }
      throw error
    }
  }

  const mayUse = (actor: Actor, cultures: readonly string[]) =>
    actor.kind !== 'user' || mayUseCultures(actor.principal, cultures)
  const forbidden: StoreFailure = { ok: false, status: 403, reason: FORBIDDEN }

  /** Why an act that names a language the site lacks is refused (story 897). */
  const namesLacking = async (
    store: ElementStore,
    cultures: readonly string[] | null,
  ): Promise<StoreFailure | undefined> => {
    const lacking = await store.cultureLacking(cultures ?? [])
    return lacking && { ok: false, status: 400, reason: lacking.message }
  }

  /** Why an act is refused for the languages it takes live or down, as a page's is (stories 887, 897). */
  const languagesRefused = async (
    store: ElementStore,
    actor: Actor,
    key: string,
    act: LanguageAct,
    cultures: readonly string[] | null,
  ): Promise<StoreFailure | undefined> => {
    const lacking = await namesLacking(store, cultures)
    if (lacking) return lacking
    if (actor.kind !== 'user' || actor.principal.hasAccessToAllLanguages) return undefined
    const name = (await new NodeRepository(db).byKey(key))?.text ?? key
    const item = { name, ...(await store.languagesOf(key)) }
    const asked = languagesAsked(act, cultures)
    const refused = languageRefusal(actor.principal, item, asked)
    if (!refused) return undefined
    return refused.reason ? { ...forbidden, reason: refused.reason, ...refused } : forbidden
  }

  /** What a save stores for the actor, or why it is refused (stories 277, 887). */
  const savable = async (
    store: ElementStore,
    actor: Actor,
    key: string,
    input: ElementInput,
  ): Promise<{ refused: StoreFailure } | { write: ElementSaved }> => {
    const existing = await store.byKey(key)
    if (!existing) return { write: input }
    const { said, whole, write } = await savedInTheirs(store, actor, key, input, existing)
    if (!mayUse(actor, culturesSaved(said))) return { refused: forbidden }
    const denied = await sharedDenied(store, actor, key, existing, whole.values)
    if (denied === 'words') return { refused: forbidden }
    if (!denied) return { write }
    const reason = `You may not change "${denied.field}": every language shares it.`
    return { refused: { ...forbidden, reason } }
  }
  /** Whether a restore writes what every language shares, for a user who may not. */
  const sharedRestore = async (store: ElementStore, actor: Actor, plan: RollbackPlan | undefined) =>
    actor.kind === 'user' &&
    plan?.shared === true &&
    !maySharedFields(actor.principal.groups) &&
    ((await store.byKey(plan.key))?.variants.some((variant) => variant.culture) ?? false)

  /** Story 930: what a deletion made here takes, for its change; a workspace's is the publish's. */
  const taking = async (store: ElementStore, actor: Actor, key: string) =>
    actor.kind === 'user' && !options.inWorkspace ? store.standing(key) : undefined

  /** A write the storage answers with true or false: false is not found. */
  const found = (done: boolean, reason: string): { ok: true } | StoreFailure =>
    done ? { ok: true } : { ok: false, reason, status: 404 }

  /** Story 793: a publish in a workspace, which publishes nothing. */
  const liveWithIt: StoreFailure | undefined = options.inWorkspace
    ? { ok: false, status: 409, reason: ITEM_LIVE_WITH_WORKSPACE }
    : undefined

  /** Story 1151: restored through a change of its own, where these are Main's. */
  const restoredAsChange = async (
    actor: Actor,
    kind: 'element' | 'folder',
    key: string,
    target: string | null | undefined,
  ): Promise<Result<{ change?: MadeChange }> | undefined> => {
    if (!options.restoring) return undefined
    if (!permits(actor, 'restore') || !(await within(actor, ['bin'])))
      return { ok: false, kind: 'forbidden', status: 403, reason: FORBIDDEN }
    if (await closedInBin(db, actor, key)) return refusalOf(noneInBin(kind))
    const type = kind === 'folder' ? ObjectTypes.ElementContainer : ObjectTypes.Element
    const nested = await inBinWords(actor, key, 'remove', db, [type])
    if (nested) return refusalOf(inBin(nested))
    try {
      const done = await options.restoring(actor, { kind, key, target })
      if (done.ok) await options.onChange?.()
      return done
    } catch (error) {
      if (error instanceof WriteRejectedError || error instanceof WorkspaceRefusedError)
        return { ok: false, kind: 'conflict', status: 409, reason: error.message }
      throw error
    }
  }

  /** Story 1273: a folder with items in it, deleted with them; undefined for one with none. */
  const deletedAsChange = async (actor: Actor, key: string) => {
    if (!options.deletingFolder) return undefined
    if (!permits(actor, 'trashFolder') || !(await within(actor, [key]))) return refusalOf(forbidden)
    if ((await isIn(key, db)) || !(await options.store(db).folderHoldsItems(key))) return undefined
    try {
      const done = await options.deletingFolder(actor, key, { check: options.checkOnly === true })
      if (done.ok) await options.onChange?.()
      return done
    } catch (error) {
      if (error instanceof WriteRejectedError || error instanceof WorkspaceRefusedError)
        return { ok: false, kind: 'conflict', status: 409, reason: error.message } as const
      throw error
    }
  }

  const operations = {
    inBinWords: (actor: Actor, key: string, act?: InBinAct) => inBinWords(actor, key, act),

    /** Why an act would be refused for its languages alone, for a check before it. */
    async languagesRefused(
      actor: Actor,
      key: string,
      act: LanguageAct,
      cultures: readonly string[] | null,
    ): Promise<Refusal | undefined> {
      const refused = await languagesRefused(options.store(db), actor, key, act, cultures)
      return refused && refusalOf(refused)
    },

    create: (actor: Actor, input: ElementInput) =>
      commit(
        actor,
        'create',
        async (store) =>
          mayUse(actor, culturesSaved(input)) ? store.create(input, authorOf(actor)) : forbidden,
        (done) => ({ type: 'created', key: done.key }),
        [input.parentKey ?? null],
      ),

    save: (actor: Actor, key: string, input: ElementInput) =>
      commit(
        actor,
        'save',
        async (store) => {
          const saved = await savable(store, actor, key, input)
          return 'refused' in saved
            ? saved.refused
            : store.update(key, saved.write, authorOf(actor))
        },
        () => ({ type: 'saved', key }),
        [key],
        { key },
      ),

    createAndPublish: (actor: Actor, input: ElementInput, cultures: string[] | null) =>
      commit(
        actor,
        'createAndPublish',
        async (store) =>
          liveWithIt ??
          (mayUse(actor, [...(cultures ?? []), ...culturesSaved(input)])
            ? ((await namesLacking(store, cultures)) ??
              store.createAndPublish(input, cultures, authorOf(actor)))
            : forbidden),
        (done) => ({ type: 'createdAndPublished', key: done.key }),
        [input.parentKey ?? null],
      ),

    saveAndPublish: (actor: Actor, key: string, input: ElementInput, cultures: string[] | null) =>
      commit(
        actor,
        'saveAndPublish',
        async (store) => {
          if (liveWithIt) return liveWithIt
          const saved = await savable(store, actor, key, input)
          if ('refused' in saved) return saved.refused
          return (
            (await languagesRefused(store, actor, key, 'publish', cultures)) ??
            store.updateAndPublish(key, saved.write, cultures, authorOf(actor))
          )
        },
        () => ({ type: 'savedAndPublished', key }),
        [key],
        { key },
      ),

    publish: (actor: Actor, key: string, cultures: string[] | null) =>
      commit(
        actor,
        'publish',
        async (store) =>
          liveWithIt ??
          (await languagesRefused(store, actor, key, 'publish', cultures)) ??
          store.publish(key, cultures),
        () => ({ type: 'published', key }),
        [key],
        { key },
      ),

    unpublish: (actor: Actor, key: string, cultures: string[] | null) =>
      commit(
        actor,
        'unpublish',
        async (store) =>
          options.inWorkspace && (await store.madeHere(key))
            ? { ok: false, status: 409, reason: ITEM_MADE_IN_WORKSPACE }
            : ((await languagesRefused(store, actor, key, 'unpublish', cultures)) ??
              store.unpublish(key, cultures)),
        () => ({ type: 'unpublished', key }),
        [key],
        { key },
      ),

    /** Story 793: one taken down is live again when the workspace is published. */
    bringBack: (actor: Actor, key: string, cultures: string[] | null) =>
      commit(
        actor,
        'publish',
        async (store) =>
          (await languagesRefused(store, actor, key, 'publish', cultures)) ??
          (options.checkOnly ? { ok: true as const } : store.bringBack(key, cultures)),
        () => ({ type: 'broughtBack', key }),
        [key],
        { key },
      ),

    copy: (
      actor: Actor,
      key: string,
      targetKey: string | null,
      copyOptions: { includeDescendants: boolean; key?: string } = { includeDescendants: false },
    ) =>
      commit(
        actor,
        'copy',
        (store) => store.copy(key, targetKey, copyOptions, authorOf(actor)),
        (done) => ({ type: 'copied', key, copyKey: done.key }),
        [key, targetKey],
      ),

    move: (actor: Actor, key: string, targetKey: string | null) =>
      commit(
        actor,
        'move',
        (store) => store.move(key, targetKey),
        ({ fromBin, parentKey }) => ({ type: 'moved', key, fromBin, parentKey }),
        [key, targetKey],
        { key },
      ),

    trash: (actor: Actor, key: string) =>
      commit(
        actor,
        'trash',
        async (store, tx) => {
          const there = await alreadyIn(actor, key, tx)
          if (there) return there
          const was = await taking(store, actor, key)
          const gone = found(await store.moveToRecycleBin(key), 'The element could not be found.')
          return gone.ok ? { ...gone, was } : gone
        },
        (done) => ('already' in done ? undefined : { type: 'trashed', key, was: done.was }),
        [key],
      ),

    /** An element deleted for good where it is, in the Library, as a page's `delete` is. */
    delete: (actor: Actor, key: string) =>
      commit(
        actor,
        'delete',
        async (store) => {
          const name = (await new NodeRepository(db).byKey(key))?.text ?? null
          const was = await taking(store, actor, key)
          const gone = found(await store.remove(key), 'The element could not be found.')
          return gone.ok ? { ...gone, name, was } : gone
        },
        ({ name, was }) => ({ type: 'deleted', key, name, was }),
        [key],
        { key, act: removing },
      ),

    /** Story 440: an element or folder deleted for good, from the bin. */
    remove: (
      actor: Actor,
      key: string,
      /** Asked under the lock, before anything goes: what it throws leaves it. */
      { first }: { first?: (tx: Db, key: string) => Promise<void> } = {},
    ) =>
      commit(
        actor,
        'delete',
        async (store, tx) => {
          if (await store.standing(key))
            return { ok: false, status: 400, reason: 'The item is not in the recycle bin' }
          if (await closedInBin(tx, actor, key))
            return { ok: false, status: 404, reason: 'The item could not be found.' }
          const node = await new NodeRepository(tx).byKey(key)
          const name = node?.text ?? null
          const folder = node?.objectType === ObjectTypes.ElementContainer
          await first?.(tx, key)
          const gone = found(await store.remove(key), 'The item could not be found.')
          return gone.ok ? { ...gone, name, folder } : gone
        },
        ({ name, folder }) => ({ type: 'deleted', key, name, folder }),
        ['bin'],
        { key, act: removing },
      ),

    restore: async (
      actor: Actor,
      key: string,
      targetKey: string | null | undefined,
    ): Promise<Result<{ change?: MadeChange }>> =>
      (await restoredAsChange(actor, 'element', key, targetKey)) ??
      commit(
        actor,
        'restore',
        async (store, tx) => {
          if (await closedInBin(tx, actor, key)) return noneInBin('element')
          const back = await store.restore(key, targetKey)
          return back.ok ? { ...back, came: await taking(store, actor, key) } : back
        },
        ({ came, binnedFrom }) => ({ type: 'restored', key, came, binnedFrom }),
        ['bin'],
        { key, act: 'remove', of: ObjectTypes.Element },
      ),

    restoreFolder: async (
      actor: Actor,
      key: string,
      targetKey: string | null | undefined,
    ): Promise<Result<{ change?: MadeChange }>> =>
      (await restoredAsChange(actor, 'folder', key, targetKey)) ??
      commit(
        actor,
        'restore',
        async (store, tx) => {
          if (await closedInBin(tx, actor, key)) return noneInBin('folder')
          const back = await store.restoreFolder(key, targetKey)
          return back.ok ? { ...back, came: await taking(store, actor, key) } : back
        },
        ({ came, binnedFrom }) => ({ type: 'folderRestored', key, came, binnedFrom }),
        ['bin'],
        { key, act: 'remove', of: ObjectTypes.ElementContainer },
      ),

    /**
     * Story 440: every item in the bin the actor may open deleted, said once with all their keys;
     * `stays` is how many more there are.
     */
    emptyBin: (actor: Actor) =>
      commit(
        actor,
        'emptyBin',
        async (store, tx) => {
          const { items } = await new NodeRepository(tx).childrenOf(
            SystemNodes.ElementRecycleBin,
            LIBRARY_TYPES,
            0,
            Number.MAX_SAFE_INTEGER,
            undefined,
            true,
          )
          const open = await openInBin(tx, actor, items)
          const keys = (await store.emptyRecycleBin(open.map((node) => node.key))) ?? []
          return { ok: true as const, keys, stays: items.length - open.length }
        },
        (done) => ({ type: 'binEmptied', keys: done.keys }),
        ['bin'],
      ),

    /**
     * Story 944: some of what is at the top of the bin deleted, as one; those gone from it since are
     * passed over. `dryRun` says only whether it would be refused. Answers every key deleted.
     */
    deleteFromBin: (
      actor: Actor,
      keys: readonly string[],
      { dryRun = false }: { dryRun?: boolean } = {},
    ) =>
      commit(
        actor,
        'emptyBin',
        async (store, tx): Promise<{ ok: true; keys: string[] } | StoreFailure> => {
          for (const key of keys) {
            const nested = await inBinWords(actor, key, 'remove', tx)
            if (nested) return inBin(nested)
          }
          return { ok: true, keys: dryRun ? [] : await store.emptyRecycleBin(keys) }
        },
        (done) => (dryRun ? undefined : { type: 'binEmptied', keys: done.keys }),
        ['bin'],
      ),

    /** What `rollback` would do, for whoever may do it (story 599). */
    async rollbackPlan(
      actor: Actor,
      versionId: string,
      scope: RollbackScope = {},
    ): Promise<Result<{ plan: RollbackPlan }>> {
      if (!permits(actor, 'rollback'))
        return { ok: false, kind: 'forbidden', status: 403, reason: FORBIDDEN }
      const plan = await options.store(db).rollbackPlan(versionId, scope)
      if (!plan)
        return {
          ok: false,
          kind: 'notFound',
          status: 404,
          reason: 'The version could not be found.',
        }
      if (!(await within(actor, [plan.key])))
        return { ok: false, kind: 'forbidden', status: 403, reason: FORBIDDEN }
      const binned = await inBinWords(actor, plan.key)
      if (binned) return refusalOf(inBin(binned))
      const barred =
        actor.kind === 'user'
          ? plan.cultures.filter((c) => !mayUseCultures(actor.principal, [c]))
          : []
      if (barred.length > 0)
        return { ok: false, kind: 'forbidden', status: 403, reason: rollbackRefusal(barred, scope) }
      return (await sharedRestore(options.store(db), actor, plan))
        ? { ok: false, kind: 'forbidden', status: 403, reason: SHARED_REFUSAL }
        : { ok: true, plan }
    },

    /** Story 592: all of it, some languages, or chosen properties, each language one the actor may edit. */
    rollback: (actor: Actor, versionId: string, scope: RollbackScope = {}) =>
      commit(
        actor,
        'rollback',
        async (
          store,
          tx,
        ): Promise<{ ok: true; key: string; stood: PageMarkers | undefined } | StoreFailure> => {
          const plan = await store.rollbackPlan(versionId, scope)
          const barred =
            actor.kind === 'user'
              ? (plan?.cultures ?? []).filter((c) => !mayUseCultures(actor.principal, [c]))
              : []
          if (barred.length > 0)
            return {
              ok: false as const,
              status: 403,
              reason: rollbackRefusal(barred, scope),
            }
          if (plan && !(await within(actor, [plan.key])))
            return { ok: false as const, status: 403, reason: FORBIDDEN }
          const binned = plan && (await inBinWords(actor, plan.key, 'change', tx))
          if (binned) return inBin(binned)
          if (await sharedRestore(store, actor, plan))
            return { ok: false as const, status: 403, reason: SHARED_REFUSAL }
          const stood = plan && (await store.markers(plan.key))
          const key = await store.rollbackElement(versionId, scope)
          return key
            ? { ok: true as const, key, stood }
            : { ok: false as const, reason: 'The version could not be found.', status: 404 }
        },
        ({ key, stood }) => ({ type: 'rolledBack', key, stood }),
        [],
      ),

    createFolder: (actor: Actor, input: { key?: string; name: string; parentKey: string | null }) =>
      commit(
        actor,
        'createFolder',
        (store) => store.folders.createFolder(input),
        (done) => ({ type: 'folderCreated', key: done.key }),
        [input.parentKey],
      ),

    renameFolder: (actor: Actor, key: string, name: string) =>
      commit(
        actor,
        'renameFolder',
        async (store) =>
          found(await store.folders.renameFolder(key, name), 'The folder could not be found.'),
        () => ({ type: 'folderRenamed', key }),
        [key],
        { key },
      ),

    moveFolder: (actor: Actor, key: string, targetKey: string | null) =>
      commit(
        actor,
        'moveFolder',
        (store) => store.moveFolder(key, targetKey),
        ({ fromBin, parentKey }) => ({ type: 'folderMoved', key, fromBin, parentKey }),
        [key, targetKey],
        { key },
      ),

    async trashFolder(
      actor: Actor,
      key: string,
    ): Promise<Result<{ change?: MadeChange; waits?: true; warnings?: string[] }>> {
      const asChange = await deletedAsChange(actor, key)
      if (asChange) return asChange
      return commit(
        actor,
        'trashFolder',
        async (store, tx) => {
          const there = await alreadyIn(actor, key, tx)
          if (there) return there
          // It goes for every workspace at once, so never from one with items in it.
          if (
            (options.inWorkspace || options.deletingFolder) &&
            (await store.folderHoldsItems(key))
          )
            return inBin(options.inWorkspace ? FOLDER_HOLDS_ITEMS : FOLDER_FILLED)
          const was = await taking(store, actor, key)
          const gone = found(await store.folderToRecycleBin(key), 'The folder could not be found.')
          return gone.ok ? { ...gone, was } : gone
        },
        (done) => ('already' in done ? undefined : { type: 'folderTrashed', key, was: done.was }),
        [key],
      )
    },
  }
  return guardedByKind(operations, ELEMENT_WRITES, options.coveredKind)
}
