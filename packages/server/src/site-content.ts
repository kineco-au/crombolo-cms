/**
 * `site().content` (story 298): the site's own code reading and writing pages,
 * through the document operations the Management API uses, as the API user the
 * config's `content.actAs` names. Its permissions, start nodes, languages and the
 * approval workflows bound what this may do, and the audit names the route,
 * action, job or event that made each change. docs/rendering.md, "Writing content".
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import type { Principal } from '@crombolo/api-management'
import { canReadDocument } from '@crombolo/api-management'
import { AuthStore } from '@crombolo/auth'
import type { DocumentOperations, Refusal } from '@crombolo/content'
import { LIVE_NOT_CHANGED, userActor } from '@crombolo/content'
import { type DocumentValue, normaliseUuid, Outcome, ok, toSectionAliases } from '@crombolo/core'
import {
  ContentTypeRepository,
  DataTypeRepository,
  type Db,
  DocumentRepository,
  type DocumentRepositoryOptions,
  keepScratchRecord,
  nameIn,
  type ScratchPlace,
  scratchRecord,
  scratchRecords,
  UserRepository,
  type Workspace,
  WorkspaceRepository,
} from '@crombolo/data'
import { inScratch, recordIntercepted, type SiteContent, type SiteDocument } from '@crombolo/render'
import { createNodeLookup, loadAccess } from './access.ts'
import { temporaryIn, temporaryRefusal } from './scratch-refusals.ts'
import {
  documentName,
  fromDocumentValues,
  toDocumentValues,
  type ValueProperty,
} from './site-content-values.ts'
import { editedWhere, STAGED_READ_ONLY, sentReadOnly } from './workspaces.ts'

/** Where site code may write from, and what it is: `route POST /api/listings`, `job imports.nightly`. */
interface WriteScope {
  via: string
  source: 'request' | 'job'
  /** Story 743: the page an action was posted from, for an entry to record. */
  sent?: SentFrom
}

/** What the site's code is told where the site names nobody for it to act as. */
export const CODE_CHANGES_NO_CONTENT =
  "This site's code cannot change content: name an API user in the config's content.actAs."

/** The page a post came from, by its address. */
export interface SentFrom {
  url: string
}

const writes = new AsyncLocalStorage<WriteScope>()

/**
 * Runs site code that may write content: a route, an action, a job or an event
 * handler, named for the audit. A page render runs outside any, and only reads.
 */
export function withSiteWrites<T>(scope: WriteScope, run: () => T): T {
  return writes.run(scope, run)
}

/** What site code is running, when it is one that may write; undefined in a page render. */
export const siteWriteScope = (): Readonly<WriteScope> | undefined => writes.getStore()

const drafted = new AsyncLocalStorage<Workspace>()

/**
 * Story 724: runs a workspace's own action, whose `site().content` reads and writes the
 * workspace's pages, as the workspace's changes. Everything else it reaches stays Main's.
 */
export function withWorkspaceContent<T>(workspace: Workspace, run: () => T): T {
  return drafted.run(workspace, run)
}

/** The workspace whose own action is running; undefined for Main's, and for a page. */
export const workspaceInScope = (): Workspace | undefined => drafted.getStore()

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export interface SiteContentDeps {
  db: Db
  documents: DocumentOperations
  /** The node's schema state, as every document read on it is given. */
  nodeState?: DocumentRepositoryOptions['nodeState']
  nodeId?: string
  /** The API user's client id, from `content.actAs`. */
  actAs?: string
  /** Who it acts as instead: the signed-in user on a staff screen's route (story 431). */
  as?: Principal
  /** Story 543: why writes are refused, while the site's content is locked; else undefined. */
  locked?: () => string | undefined
  /** Story 724: the document operations in a workspace, for a workspace's own action. */
  documentsIn?: (workspace: Workspace) => DocumentOperations
  /** Story 726: where a wrapped action's writes go off the live site, and how each is checked. */
  scratch?: ScratchContent
}

/** What a wrapped action's page writes need: the visit's place, and the checks the real ones make. */
export interface ScratchContent {
  here(start: boolean): ScratchPlace | undefined
  /** Story 733: the visit, for code wrapped or not. */
  visiting?(): ScratchPlace | undefined
  checks: DocumentOperations
  checksIn(workspace: Workspace): DocumentOperations
}

/** A page as a visit's scratch store holds it (story 726). */
export interface ScratchPage {
  /** The store made it: there is no live page of this key. */
  made: boolean
  published: boolean
  deleted: boolean
  contentType: string
  contentTypeKey: string
  parent: string | null
  variants: { culture: string | null; segment: string | null; name: string }[]
  /** As stored, each with its editor, so the page can be drawn from them. */
  values: DocumentValue[]
  /** The live page's revision it was made from. */
  revision?: string
  /** Nothing in it was changed, so publishing it asks only what a publish does. */
  unchanged?: true
}

/** Kept until a visit holds a store: no write off the live site may reach the live tables. */
export const NO_VISIT =
  "This action's changes are kept for a tester's visit, and this request has none."

/** What a page write in a wrapped action does, as the page lists it. */
export const SCRATCH_WORDS = {
  create: 'Make a page',
  update: 'Change a page',
  publish: 'Publish a page',
  unpublish: 'Unpublish a page',
  delete: 'Delete a page',
} as const

const touched = new WeakMap<Db, Map<string, number>>()
const HOUR = 60 * 60 * 1000

/**
 * The API user a client id names, as the Management API would see it signed in; undefined
 * when none. With `used`, the site's code is acting as it, which moves its last use (story 433).
 */
export async function apiUserPrincipal(
  db: Db,
  clientId: string,
  options: { used?: boolean } = {},
): Promise<Principal | undefined> {
  const repository = new UserRepository(db)
  const owner = await repository.clientCredentialOwner(clientId)
  if (!owner) return undefined
  const principal = await userPrincipal(db, owner.userId)
  const seen = touched.get(db) ?? new Map<string, number>()
  touched.set(db, seen)
  if (principal && options.used && Date.now() - (seen.get(clientId) ?? 0) > HOUR) {
    seen.set(clientId, Date.now())
    await repository.touchClientCredential(clientId).catch(() => {})
  }
  return principal
}

/** A back-office user, by key, as the Management API would see them signed in; undefined when none (story 308). */
export async function userPrincipalByKey(db: Db, key: string): Promise<Principal | undefined> {
  const user = await new UserRepository(db).byKey(key)
  return user ? userPrincipal(db, user.id) : undefined
}

async function userPrincipal(db: Db, userId: number): Promise<Principal | undefined> {
  const store = new AuthStore(db)
  const user = await store.findUserById(userId)
  if (!user || user.isLockedOut || !user.isApproved) return undefined
  const authorization = await store.loadAuthorization(user.id)
  return {
    id: user.key,
    userName: user.login,
    name: user.userName,
    email: user.email,
    isAdmin: authorization.isAdmin,
    languageIsoCode: user.language ?? undefined,
    avatarUrls: [],
    allowedSections: toSectionAliases(authorization.appAliases),
    permissions: authorization.permissions,
    groupKeys: authorization.groupKeys,
    hasAccessToAllLanguages: authorization.hasAccessToAllLanguages,
    ...(await loadAccess(db, user.id)),
  } as unknown as Principal
}

/** An operation's refusal as an `Outcome` site code matches on. */
function outcomeOf(refusal: Refusal) {
  switch (refusal.kind) {
    case 'notFound':
      return Outcome.notFound(refusal.reason)
    case 'forbidden':
      return Outcome.forbidden(refusal.reason)
    case 'needsApproval':
      return Outcome.badRequest(`This needs approval before it is published: ${refusal.reason}`)
    case 'validation':
    case 'blocked':
      if (refusal.kind === 'blocked' && !refusal.errors?.length)
        return Outcome.badRequest(refusal.reason)
      return Outcome.unprocessableContent(
        (refusal.errors ?? []).flatMap((error) =>
          error.messages.map((message) => ({
            field: error.culture ? `${error.alias}.${error.culture}` : error.alias,
            message,
          })),
        ),
        refusal.reason,
      )
    default:
      return Outcome.badRequest(refusal.reason)
  }
}

export function createSiteContent(deps: SiteContentDeps): SiteContent {
  const { db } = deps
  const mainRepo = new DocumentRepository(db, { nodeState: deps.nodeState, nodeId: deps.nodeId })
  // Story 724: in a workspace's own action, its pages; anywhere else, Main's.
  const at = () => {
    const workspace = deps.documentsIn ? drafted.getStore() : undefined
    return workspace
      ? {
          workspace,
          documents: deps.documentsIn?.(workspace) as DocumentOperations,
          repo: mainRepo.inWorkspace(workspace.id),
        }
      : { workspace: undefined, documents: deps.documents, repo: mainRepo }
  }
  const types = new ContentTypeRepository(db)
  /** Where pages are, as the place an action runs in has them. */
  const places = () => createNodeLookup(db, at().workspace?.id)

  const notActing = () => Outcome.forbidden(CODE_CHANGES_NO_CONTENT)

  const principal = async () =>
    deps.as ??
    (deps.actAs
      ? apiUserPrincipal(db, deps.actAs, { used: !deps.scratch?.here(false)?.held })
      : undefined)

  /**
   * Who a write is, inside a route, an action, a job or an event; a refusal elsewhere. A
   * scratch write leaves the workspace as it is, so its state does not refuse one.
   */
  const writer = async (scratch = false) => {
    const locked = deps.locked?.()
    if (locked) return Outcome.forbidden(locked)
    const workspace = at().workspace
    if (workspace && !scratch) {
      const now = await new WorkspaceRepository(db).byKey(workspace.key)
      if (now?.sent) return Outcome.forbidden(sentReadOnly(now))
      if (now?.state !== 'open') return Outcome.forbidden(STAGED_READ_ONLY)
      if (now.stagedReadOnly) return Outcome.forbidden(editedWhere(now))
    }
    const scope = writes.getStore()
    if (!scope)
      return Outcome.forbidden(
        'A page render reads content and never changes it: write from an action, a route, a job or an event.',
      )
    const who = await principal()
    if (!who) return notActing()
    return userActor(who, { via: scope.via, source: scope.source } as never, { siteCode: true })
  }

  const properties = async (typeKey: string): Promise<ValueProperty[]> =>
    (await types.resolveProperties(typeKey)).map((p) => ({
      alias: p.alias,
      variesByCulture: p.variesByCulture,
    }))

  const read = async (key: string): Promise<SiteDocument | undefined> => {
    const document = await at().repo.byKey(key)
    if (!document || document.isTrashed) return undefined
    return {
      key: document.key,
      contentType: document.contentTypeAlias,
      parent: document.parentKey,
      name: documentName(document),
      values: fromDocumentValues(document.values, await properties(document.contentTypeKey)),
      published: document.published,
    }
  }

  const done = (key: string) => ok({ key })

  // Story 726: a wrapped action's writes off the live site, kept in the visit's store.
  const NOWHERE: ScratchPlace = { visit: '', workspace: '' }
  const dataTypes = new DataTypeRepository(db)
  const scratching = () => (deps.scratch && inScratch() ? deps.scratch : undefined)
  /** Story 733: the visit an action, wrapped or not, runs in; a page's render reads the live site. */
  const visiting = () => (writes.getStore() ? deps.scratch?.visiting?.() : undefined)
  /** The store a page is in, for a write that is not a wrapped action's: as the visit sees it. */
  const holding = async (key: string) => {
    const wrapped = scratching()
    if (wrapped) return wrapped
    const place = UUID.test(key) ? visiting() : undefined
    return place && (await stored(place, key)) ? deps.scratch : undefined
  }
  /** A real page is refused what only the visit's store has: what it would refer to, by name. */
  const temporary = async (
    given: Readonly<Record<string, unknown>> | undefined,
    parent?: string | null,
  ) => {
    const place = visiting()
    if (!place) return undefined
    for (const [field, value] of [
      ...(parent ? [['parent', parent] as const] : []),
      ...Object.entries(given ?? {}),
    ]) {
      const name = await temporaryIn(db, place, value)
      if (!name) continue
      const message = temporaryRefusal(name)
      return Outcome.unprocessableContent([{ field, message }], message)
    }
    return undefined
  }
  const checksNow = (scratch: ScratchContent) => {
    const workspace = at().workspace
    return workspace ? scratch.checksIn(workspace) : scratch.checks
  }
  const stored = async (place: ScratchPlace, key: string) =>
    (await scratchRecord<ScratchPage>(db, place, 'page', normaliseUuid(key)))?.data
  const withEditors = async (typeKey: string, values: readonly DocumentValue[]) => {
    const byAlias = new Map<string, string>()
    for (const p of await types.resolveProperties(typeKey)) {
      const editor = (await dataTypes.byKey(p.dataTypeKey))?.editorAlias
      if (editor) byAlias.set(p.alias, editor)
    }
    return values.map((v) => ({ ...v, editorAlias: byAlias.get(v.alias) ?? v.editorAlias }))
  }
  const shownPage = async (key: string, page: ScratchPage): Promise<SiteDocument> => ({
    key,
    contentType: page.contentType,
    parent: page.parent,
    name: documentName(page),
    values: fromDocumentValues(page.values, await properties(page.contentTypeKey)),
    published: page.published,
  })
  /** The page as the store has it, else as the live site has it, for a scratch write. */
  const baseOf = async (place: ScratchPlace, key: string): Promise<ScratchPage | undefined> => {
    const held = await stored(place, key)
    if (held) return held.deleted ? undefined : held
    const live = await at().repo.byKey(key)
    if (!live || live.isTrashed) return undefined
    return {
      made: false,
      published: live.published,
      deleted: false,
      contentType: live.contentTypeAlias,
      contentTypeKey: live.contentTypeKey,
      parent: live.parentKey,
      variants: live.variants
        .filter((v) => !v.segment)
        .map((v) => ({ culture: v.culture, segment: null, name: v.name })),
      values: live.values.map((v) => ({ ...v })),
      revision: live.revision,
      unchanged: true,
    }
  }
  const keep = async (
    place: ScratchPlace,
    key: string,
    page: ScratchPage,
    does: keyof typeof SCRATCH_WORDS,
  ) => {
    await keepScratchRecord(db, place, { kind: 'page', key: normaliseUuid(key), data: page })
    const name = documentName(page)
    recordIntercepted({
      does: SCRATCH_WORDS[does],
      shows: typeof name === 'string' ? name : Object.values(name).join(', '),
    })
    return done(key)
  }
  /**
   * Story 739: a scratch page's names as the real write would save them: each it is given, free
   * beside the live pages there as the visit has them, and beside those the visit made.
   */
  const freeNames = async (
    place: ScratchPlace,
    key: string,
    parent: string | null,
    variants: ScratchPage['variants'],
    before: ScratchPage['variants'] = [],
  ): Promise<ScratchPage['variants']> => {
    const held = await scratchRecords<ScratchPage>(db, place, 'page')
    const above = parent === null ? null : normaliseUuid(parent)
    const own = normaliseUuid(key)
    const { names } = await at().repo.namesArriving(
      [
        ...held
          .filter((r) => r.key !== own && !r.data.deleted && r.data.parent === above)
          .map((r) => ({
            key: r.key,
            parentKey: above,
            names: r.data.variants,
            gave: () => false,
          })),
        {
          key: own,
          parentKey: above,
          names: variants,
          gave: (n) => nameIn(before, n.culture) !== n.name,
        },
      ],
      { without: new Set(held.map((r) => r.key)) },
    )
    const free = names.get(own)
    return free
      ? variants.map((v) => ({ ...v, name: nameIn(free, v.culture) ?? v.name }))
      : variants
  }
  const inputOf = (key: string, page: ScratchPage) => ({
    key,
    contentTypeKey: page.contentTypeKey,
    parentKey: page.parent,
    values: page.values,
    variants: page.variants,
  })
  async function scratchUpdate(
    scratch: ScratchContent,
    key: string,
    change: Parameters<SiteContent['update']>[1],
  ) {
    const found = await scratchBase(scratch, key)
    if (found instanceof Outcome) return found
    const { actor, base } = found
    if (base.published && !at().workspace) return Outcome.badRequest(LIVE_NOT_CHANGED)
    const converted = toDocumentValues(change.values ?? {}, await properties(base.contentTypeKey), {
      culture: change.culture,
      existing: base.values,
    })
    if ('errors' in converted)
      return Outcome.unprocessableContent(converted.errors, 'Some values could not be placed.')
    const variants = base.variants.map((v) => ({
      culture: v.culture,
      segment: null,
      name:
        change.name !== undefined && (change.culture ?? null) === (v.culture ?? null)
          ? change.name
          : v.name,
    }))
    if (
      change.name !== undefined &&
      change.culture &&
      !variants.some((v) => v.culture === change.culture)
    )
      variants.push({ culture: change.culture, segment: null, name: change.name })
    const { unchanged: _, ...held } = base
    const next: ScratchPage = {
      ...held,
      variants,
      values: await withEditors(base.contentTypeKey, converted.values),
    }
    const checks = checksNow(scratch)
    const checked = base.made
      ? await checks.create(actor, inputOf(key, next))
      : await checks.save(actor, key, inputOf(key, next), { expectedRevision: base.revision })
    if (!checked.ok) return outcomeOf(checked)
    const into = scratch.here(true)
    if (!into) return Outcome.forbidden(NO_VISIT)
    next.variants = await freeNames(into, key, base.parent, variants, base.variants)
    return keep(into, key, next, 'update')
  }

  /** Story 726: the page a scratch write is about, after the real checks of who may write. */
  async function scratchBase(scratch: ScratchContent, key: string) {
    const actor = await writer(true)
    if (actor instanceof Outcome) return actor
    if (!UUID.test(key)) return Outcome.notFound()
    const base = await baseOf(scratch.here(false) ?? NOWHERE, key)
    if (!base) return Outcome.notFound()
    return { actor, base }
  }

  async function scratchPublish(scratch: ScratchContent, key: string, cultures: string[] | null) {
    const found = await scratchBase(scratch, key)
    if (found instanceof Outcome) return found
    const { actor, base } = found
    const checks = checksNow(scratch)
    const checked = base.made
      ? await checks.createAndPublish(actor, inputOf(key, base), cultures)
      : base.unchanged
        ? await checks.publish(actor, key, { cultures })
        : await checks.saveAndPublish(actor, key, inputOf(key, base), cultures, {
            expectedRevision: base.revision,
          })
    if (!checked.ok) return outcomeOf(checked)
    const into = scratch.here(true)
    if (!into) return Outcome.forbidden(NO_VISIT)
    return keep(into, key, { ...base, published: true }, 'publish')
  }

  async function scratchUnpublish(scratch: ScratchContent, key: string, cultures: string[] | null) {
    const found = await scratchBase(scratch, key)
    if (found instanceof Outcome) return found
    const { actor, base } = found
    if (!base.made) {
      const checked = await checksNow(scratch).unpublish(actor, key, cultures)
      if (!checked.ok) return outcomeOf(checked)
    }
    const into = scratch.here(true)
    if (!into) return Outcome.forbidden(NO_VISIT)
    return keep(into, key, { ...base, published: false }, 'unpublish')
  }

  async function scratchDelete(scratch: ScratchContent, key: string) {
    const found = await scratchBase(scratch, key)
    if (found instanceof Outcome) return found
    const { actor, base } = found
    if (!base.made) {
      const checked = await checksNow(scratch).trash(actor, key)
      if (!checked.ok) return outcomeOf(checked)
    }
    const into = scratch.here(true)
    if (!into) return Outcome.forbidden(NO_VISIT)
    return keep(into, key, { ...base, deleted: true, published: false }, 'delete')
  }

  return {
    async get(key) {
      const who = await principal()
      if (!who) return notActing()
      const place = scratching()?.here(false) ?? visiting()
      if (place && UUID.test(key)) {
        const held = await stored(place, key)
        if (held?.deleted) return Outcome.notFound()
        if (held?.made) return ok(await shownPage(normaliseUuid(key), held))
        if (held && (await canReadDocument(who, key, places())))
          return ok(await shownPage(normaliseUuid(key), held))
      }
      if (!UUID.test(key) || !(await canReadDocument(who, key, places()))) return Outcome.notFound()
      const found = await read(key)
      return found ? ok(found) : Outcome.notFound()
    },

    async children(key) {
      const who = await principal()
      if (!who) return notActing()
      if (key !== null && (!UUID.test(key) || !(await canReadDocument(who, key, places()))))
        return Outcome.notFound()
      const page = await at().repo.children(key, 0, 10_000)
      const out: SiteDocument[] = []
      for (const row of page.items) {
        const childKey = normaliseUuid(row.key)
        if (!(await canReadDocument(who, childKey, places()))) continue
        const found = await read(childKey)
        if (found) out.push(found)
      }
      return ok(out)
    },

    async create(input) {
      const scratch = scratching()
      const actor = await writer(scratch !== undefined)
      if (actor instanceof Outcome) return actor
      const type = await types.byAlias(input.contentType)
      if (!type)
        return Outcome.unprocessableContent(
          [{ field: 'contentType', message: `There is no content type "${input.contentType}".` }],
          `There is no content type "${input.contentType}".`,
        )
      const converted = toDocumentValues(input.values ?? {}, await properties(type.key), {
        culture: input.culture,
      })
      if ('errors' in converted)
        return Outcome.unprocessableContent(converted.errors, 'Some values could not be placed.')
      const refused = scratch ? undefined : await temporary(input.values, input.parent)
      if (refused) return refused
      const key = crypto.randomUUID()
      const made = {
        key,
        contentTypeKey: type.key,
        parentKey: input.parent,
        values: converted.values,
        variants: [
          {
            culture: type.variesByCulture ? (input.culture ?? null) : null,
            segment: null,
            name: input.name,
          },
        ],
      }
      if (scratch) {
        const checked = await checksNow(scratch).create(actor, made)
        if (!checked.ok) return outcomeOf(checked)
        const place = scratch.here(true)
        if (!place) return Outcome.forbidden(NO_VISIT)
        return keep(
          place,
          key,
          {
            made: true,
            published: false,
            deleted: false,
            contentType: type.alias,
            contentTypeKey: type.key,
            parent: input.parent ? normaliseUuid(input.parent) : null,
            variants: await freeNames(place, key, input.parent, made.variants),
            values: await withEditors(type.key, converted.values),
          },
          'create',
        )
      }
      const result = await at().documents.create(actor, made)
      return result.ok ? done(result.key) : outcomeOf(result)
    },

    async update(key, change) {
      const scratch = await holding(key)
      if (scratch) return scratchUpdate(scratch, key, change)
      const actor = await writer()
      if (actor instanceof Outcome) return actor
      const existing = UUID.test(key) ? await at().repo.byKey(key) : undefined
      if (!existing) return Outcome.notFound()
      if (existing.published && !at().workspace) return Outcome.badRequest(LIVE_NOT_CHANGED)
      const refused = await temporary(change.values)
      if (refused) return refused
      const converted = toDocumentValues(
        change.values ?? {},
        await properties(existing.contentTypeKey),
        { culture: change.culture, existing: existing.values },
      )
      if ('errors' in converted)
        return Outcome.unprocessableContent(converted.errors, 'Some values could not be placed.')
      const variants = existing.variants
        .filter((v) => !v.segment)
        .map((v) => ({
          culture: v.culture,
          segment: null,
          name:
            change.name !== undefined && (change.culture ?? null) === (v.culture ?? null)
              ? change.name
              : v.name,
        }))
      if (
        change.name !== undefined &&
        change.culture &&
        !variants.some((v) => v.culture === change.culture)
      )
        variants.push({ culture: change.culture, segment: null, name: change.name })
      const result = await at().documents.save(
        actor,
        existing.key,
        {
          key: existing.key,
          contentTypeKey: existing.contentTypeKey,
          parentKey: existing.parentKey,
          values: converted.values,
          variants,
        },
        { expectedRevision: existing.revision },
      )
      return result.ok ? done(existing.key) : outcomeOf(result)
    },

    async publish(key, options = {}) {
      const scratch = await holding(key)
      if (scratch) return scratchPublish(scratch, key, options.cultures ?? null)
      const actor = await writer()
      if (actor instanceof Outcome) return actor
      if (!UUID.test(key)) return Outcome.notFound()
      const cultures = options.cultures ?? null
      const result = await at().documents.publish(actor, key, { cultures })
      return result.ok ? done(key) : outcomeOf(result)
    },

    async unpublish(key, options = {}) {
      const scratch = await holding(key)
      if (scratch) return scratchUnpublish(scratch, key, options.cultures ?? null)
      const actor = await writer()
      if (actor instanceof Outcome) return actor
      if (!UUID.test(key)) return Outcome.notFound()
      const result = await at().documents.unpublish(actor, key, options.cultures ?? null)
      return result.ok ? done(key) : outcomeOf(result)
    },

    async delete(key) {
      const scratch = await holding(key)
      if (scratch) return scratchDelete(scratch, key)
      const actor = await writer()
      if (actor instanceof Outcome) return actor
      if (!UUID.test(key)) return Outcome.notFound()
      const result = await at().documents.trash(actor, key)
      return result.ok ? done(key) : outcomeOf(result)
    },
  }
}
