/**
 * A workspace linked to its copy on another site (story 730): one push or pull after another
 * updates the one workspace at the other end, three ways from what the two last agreed. Each
 * end keeps the link, and this reads and writes this end's: what it would send, what comes
 * in and what is settled here. Nothing here merges into Main. docs/workspaces.md.
 */
import type { Principal } from '@crombolo/api-management/domain'
import { normaliseUuid } from '@crombolo/core'
import {
  type Db,
  DocumentRepository,
  type DocumentRepositoryOptions,
  isDatabaseFile,
  isWorkspaceMember,
  type LinkedConflict,
  type LinkedSite,
  type LinkedState,
  type LinkedWorkspace,
  LinkedWorkspaceRepository,
  NOTHING_AGREED,
  UserRepository,
  type Workspace,
  WorkspaceFileRepository,
  WorkspaceRepository,
  WorkspaceRequestRepository,
} from '@crombolo/data'
import type { AsAgreed, ChangeBundle, ChangeBundlePage } from '@crombolo/transfer'
import {
  type ChangeTransfer,
  carriedFilesIn,
  carriedKey,
  PAGE_KINDS,
  type StageOutcome,
  stagedName,
  stateOf,
} from './change-transfer.ts'
import {
  agreedAfter,
  apart,
  clashSays,
  DELETED,
  type End,
  fileTaking,
  fillAsAgreed,
  linkedStateOf,
  PLACE,
  pageDeleted,
  pageTaking,
  type Reading,
  reconcile,
  standingAsAgreed,
  type Take,
  unsettled,
} from './linked-state.ts'
import type { MediaFileStore } from './media-files.ts'
import { holdStaged } from './staged-media.ts'

type Received = { change: ChangeBundle; media: Map<string, Uint8Array> }

/** What the other end says of itself as it sends: its workspace, its site, and where it goes. */
export interface LinkAsked {
  workspace: string
  name: string
  site: LinkedSite
  /** The workspace here it is linked to; absent as the first push or pull makes the link. */
  to?: string
  /** What it takes the two to have agreed last. */
  revision?: number
}

/** A link as its routes answer it. */
export interface LinkView {
  site: LinkedSite
  /** The workspace at the other end, by its key there. */
  workspace: string
  name: string
  revision: number
  /** How many pages and files this end changed that the other has not got. */
  toSend: number
  /** How many the other had that this one lacked, at the last push or pull. */
  toBring: number
  /** How many things both changed apart, to settle here. */
  conflicts: number
  agreedAt: string
}

/** What an exchange left here, for the other end to keep too. */
export interface LinkAnswer {
  revision: number
  agreed: LinkedState
  toSend: number
  toBring: number
}

/** What a change coming in from the other end would do, or did. */
export interface LinkedOutcome extends StageOutcome {
  pages: Array<{ key: string; name: string; action: string }>
  files: Array<{ path: string; class: string }>
  /** Each file staged, with its text before and after, for its actions to be named. */
  staged: ReadonlyArray<{ path: string; before: string | null; after: string | null }>
  link?: LinkAnswer
}

/** Why nothing was taken, as the routes answer it. */
export class LinkRefused extends Error {
  constructor(
    readonly status: 400 | 404 | 409,
    readonly code: string,
    message: string,
    /** Waiting for approval: who sent it, and whether that is the person asking. */
    readonly sentBy?: { name: string; you: boolean },
  ) {
    super(message)
  }
}

const text = (value: unknown, most = 255): string | undefined =>
  typeof value === 'string' && value.trim() !== '' && value.length <= most ? value : undefined
const KEY = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** The other end's site as it names itself; undefined where it does not. */
export function siteAsked(value: unknown): LinkedSite | undefined {
  const site = (value ?? {}) as Record<string, unknown>
  const name = text(site.name)
  return name
    ? {
        name,
        address: text(site.address, 512) ?? null,
        environment: text(site.environment, 64) ?? null,
      }
    : undefined
}

/** What the other end says of itself, from a request; undefined where it is not a link's. */
export function linkAsked(value: unknown): LinkAsked | undefined {
  const asked = (value ?? {}) as Record<string, unknown>
  const site = siteAsked(asked.site)
  const name = text(asked.name)
  if (!site || !name || typeof asked.workspace !== 'string' || !KEY.test(asked.workspace))
    return undefined
  if (asked.to !== undefined && (typeof asked.to !== 'string' || !KEY.test(asked.to)))
    return undefined
  return {
    workspace: normaliseUuid(asked.workspace),
    name,
    site,
    ...(typeof asked.to === 'string' ? { to: normaliseUuid(asked.to) } : {}),
    ...(Number.isInteger(asked.revision) ? { revision: Number(asked.revision) } : {}),
  }
}

/** Whether what a site says the two agreed can be read as that. */
export const isLinkedState = (value: unknown): value is LinkedState => {
  const state = value as LinkedState | null | undefined
  const record = (v: unknown) => typeof v === 'object' && v !== null && !Array.isArray(v)
  return (
    record(state) &&
    record(state?.files) &&
    record(state?.pages) &&
    Object.values((state as LinkedState).files).every((t) => t === null || typeof t === 'string') &&
    Object.values((state as LinkedState).pages).every((p) => record(p) && record(p.fields))
  )
}

export function createLinkedWorkspaces(options: {
  db: Db
  repository: DocumentRepositoryOptions
  changes: () => ChangeTransfer | undefined
  media: MediaFileStore
  schema: () =>
    | {
        textNow(key: string): Promise<string | null>
        merged(
          key: string,
          base: string | null,
          mine: string | null,
          theirs: string | null,
        ): Promise<{ text: string | null } | undefined>
      }
    | undefined
}) {
  const { db } = options
  const links = new LinkedWorkspaceRepository(db)
  const workspaces = new WorkspaceRepository(db)
  const transfer = () => {
    const changes = options.changes()
    if (!changes) throw new Error('Workspaces are not turned on for this site.')
    return changes
  }
  const pagesIn = (kind: ChangeBundlePage['kind'], workspace: Workspace) =>
    new DocumentRepository(db, { ...options.repository, workspace: workspace.id }).ofKind(kind)

  /** A page as the workspace reads it now. */
  async function readingOf(
    workspace: Workspace,
    key: string,
    kind: string | undefined,
    own: ChangeBundlePage | undefined,
    binned: ReadonlySet<string>,
  ): Promise<Reading | undefined> {
    for (const one of PAGE_KINDS) {
      if (kind && kind !== one) continue
      const pages = pagesIn(one, workspace)
      const doc = await pages.byKey(key)
      if (!doc) continue
      const node = await pages.nodes.byKey(key)
      const waits = binned.has(key)
      return {
        exists: !waits && node?.trashed !== true,
        binned: waits,
        kind: one,
        contentTypeKey: doc.contentTypeKey,
        contentTypeAlias: doc.contentTypeAlias,
        place: own ? own.parentKey : doc.parentKey,
        standing: doc.parentKey,
        state: {
          ...stateOf(doc),
          ...(one === 'document' ? { access: await transfer().accessIn(workspace, key) } : {}),
        },
      }
    }
    return undefined
  }

  /** This end as it stands: what its workspace changed, and how it reads what `also` names. */
  async function endOf(
    workspace: Workspace,
    ...also: LinkedState[]
  ): Promise<End & { media: Map<string, Uint8Array> }> {
    const { change, media } = await transfer().exportWorkspace(workspace)
    // Story 616: what waits in no folder until the merge makes it stands in that folder.
    for (const filed of (workspace.stagedChanges ?? []).flatMap((c) => c.filed ?? [])) {
      const page = change.pages.find((p) => normaliseUuid(p.key) === filed.key)
      const folder = filed.folders.at(-1)
      if (page && folder && (page.parentKey ?? null) === filed.from) page.parentKey = folder.key
    }
    const state = linkedStateOf(change)
    const binned = new Set(
      (await workspaces.pending(workspace.id)).flatMap((p) =>
        (p.kind === 'trash' || p.kind === 'delete') && p.key ? [normaliseUuid(p.key)] : [],
      ),
    )
    const kinds = new Map<string, string>()
    for (const one of [state, ...also])
      for (const [key, page] of Object.entries(one.pages)) kinds.set(key, page.kind)
    const read = new Map<string, Reading>()
    for (const [key, kind] of kinds) {
      const own = change.pages.find((p) => normaliseUuid(p.key) === key)
      const reading = await readingOf(workspace, key, kind, own, binned)
      if (reading) read.set(key, reading)
    }
    const store = new WorkspaceFileRepository(db)
    const texts = new Map<string, string | null>()
    for (const path of new Set([state, ...also].flatMap((one) => Object.keys(one.files)))) {
      const held = await store.held(workspace.id, path)
      texts.set(
        path,
        held
          ? held.text
          : isDatabaseFile(path)
            ? ((await options.schema()?.textNow(path)) ?? null)
            : null,
      )
    }
    return { change, state, read, texts, media }
  }

  /** What this end would send: its own, with what is unsettled as it was agreed. */
  async function sending(workspace: Workspace, link: LinkedWorkspace | undefined) {
    const agreed = link?.agreed ?? NOTHING_AGREED
    const end = await endOf(workspace, agreed)
    const standing: AsAgreed[] = [
      ...fillAsAgreed(end, agreed),
      ...unsettled(await conflictsLeft(workspace, link)),
    ]
    return { end, standing, state: standingAsAgreed(end.state, standing, agreed) }
  }

  /** The link's conflicts still to settle: one since made the same on this end is gone. */
  async function conflictsLeft(
    workspace: Workspace,
    link: LinkedWorkspace | undefined,
  ): Promise<LinkedConflict[]> {
    if (!link || link.conflicts.length === 0) return []
    const live = new Set(
      (await transfer().linkedConflicts(workspace)).map((c) => `${c.key}#${c.field ?? ''}`),
    )
    return link.conflicts.filter((c) => live.has(`${c.key}#${c.field ?? ''}`))
  }

  const linkOf = async (workspace: Workspace): Promise<LinkedWorkspace | undefined> => {
    const link = await links.of(workspace.key)
    return link && !link.ended ? link : undefined
  }

  /** The workspace here a change is for: this person's, open, linked to the one that sends it. */
  async function linkedHere(asked: LinkAsked, principal: Principal) {
    const found = await workspaces.byKey(asked.to as string)
    if (
      found?.state !== 'open' ||
      !isWorkspaceMember(found, principal.id, principal.groupKeys ?? [])
    )
      throw new LinkRefused(404, 'not-found', 'There is no such open workspace here')
    const link = await linkOf(found)
    if (!link || link.otherKey !== asked.workspace)
      throw new LinkRefused(409, 'not-linked', `"${found.name}" is not linked to that workspace`)
    if (found.sent) {
      const request = await new WorkspaceRequestRepository(db).waitingFor(found.id)
      const by = request?.sentBy ?? found.ownerKey
      const sender = await new UserRepository(db).byKey(by)
      throw new LinkRefused(
        409,
        'waiting-for-approval',
        `"${found.name}" is waiting for approval`,
        {
          name: sender?.name ?? 'someone',
          you: normaliseUuid(principal.id) === normaliseUuid(by),
        },
      )
    }
    if (asked.revision !== undefined && asked.revision !== link.revision)
      throw new LinkRefused(
        409,
        'link-moved',
        `"${found.name}" was pushed to or pulled from meanwhile: try again`,
      )
    return { found, link }
  }

  /** What an exchange stages, as lists to show. */
  const listed = (change: Pick<ChangeBundle, 'pages' | 'files'>) => ({
    pages: change.pages.map((p) => ({
      key: p.key,
      name: p.after?.name ?? p.before?.name ?? p.key,
      action: p.action,
    })),
    files: change.files.map((f) => ({ path: f.path, class: f.class })),
    staged: change.files,
  })

  async function plan(received: Received, link: LinkedWorkspace, found: Workspace) {
    const theirs = standingAsAgreed(
      linkedStateOf(received.change),
      received.change.asAgreed ?? [],
      link.agreed,
    )
    const own = await endOf(found, link.agreed, theirs)
    fillAsAgreed(own, link.agreed)
    const conflicts = await conflictsLeft(found, link)
    const schema = options.schema()
    const reconciled = await reconcile({
      incoming: received.change,
      theirs,
      agreed: link.agreed,
      own,
      conflicts,
      merged: async (path, base, mine, came) => schema?.merged(path, base, mine, came),
    })
    const change: ChangeBundle = {
      ...received.change,
      files: reconciled.files,
      pages: reconciled.pages,
      depends: [],
    }
    return { theirs, own, reconciled, change }
  }

  const said = (change: ChangeBundle, conflicts: readonly LinkedConflict[]) =>
    conflicts.map((c) => ({
      change: change.key,
      item: c.kind === 'file' ? c.key : `"${c.name}"`,
      says: clashSays(change.name ?? change.key, c),
    }))

  /** Story 659: the media among these pages, of the files that came. */
  const mediaOf = (media: ReadonlyMap<string, Uint8Array>, states: Iterable<unknown>) => {
    const named = new Set([...states].flatMap((s) => [...carriedFilesIn(s as never)]))
    return new Map(
      [...media].filter(([url]) => named.has(url) || named.has(url.replace(/^\/media\//, ''))),
    )
  }

  /** Stages what an exchange, or an answer to a conflict, takes into a linked workspace. */
  async function take(
    found: Workspace,
    change: ChangeBundle,
    media: Map<string, Uint8Array>,
    principal: Principal,
    reconciled: Pick<Awaited<ReturnType<typeof reconcile>>, 'takenBack' | 'undone'>,
  ): Promise<StageOutcome> {
    for (const { page, kind } of reconciled.takenBack) {
      const waiting = (await workspaces.pending(found.id)).filter(
        (p) => p.key && normaliseUuid(p.key) === page,
      )
      for (const p of waiting)
        await workspaces.dropPending(
          found.id,
          p.nodeId,
          kind === 'move' ? ['move'] : ['trash', 'delete'],
        )
    }
    const fresh = (await workspaces.byId(found.id)) ?? found
    const nothing = change.pages.length === 0 && change.files.length === 0
    const outcome: StageOutcome = nothing
      ? { workspace: fresh, skipped: [], conflicts: [] }
      : await transfer().stage([{ change, media }], principal, fresh, false, false, false, true)
    // Undone, a field no longer asks against what the change found of Main here.
    const staged = outcome.workspace?.stagedChanges
    if (staged && reconciled.undone.length > 0) {
      for (const one of staged)
        for (const { page, field } of reconciled.undone) delete one.bases?.[page]?.[field]
      await workspaces.setStaged(found.id, staged, outcome.workspace?.stagedAsCame === true)
    }
    return outcome
  }

  async function answerOf(workspace: Workspace, link: LinkedWorkspace, theirs: LinkedState) {
    const { state } = await sending(workspace, link)
    return {
      revision: link.revision,
      agreed: link.agreed,
      toSend: apart(state, link.agreed).length,
      toBring: apart(theirs, link.agreed).length,
    }
  }

  return {
    /** The link of an open workspace; undefined where it has none. */
    linkOf,

    /** A link as this end shows it, counting what it changed since the two agreed. */
    async view(workspace: Workspace): Promise<LinkView | undefined> {
      const link = await linkOf(workspace)
      if (!link) return undefined
      const { state } = await sending(workspace, link)
      return {
        site: link.site,
        workspace: link.otherKey,
        name: link.otherName,
        revision: link.revision,
        toSend: apart(state, link.agreed).length,
        toBring: link.toBring,
        conflicts: (await conflictsLeft(workspace, link)).length,
        agreedAt: link.agreedAt.toISOString(),
      }
    },

    /** An open workspace as the change the other end takes, naming what stands as agreed. */
    async send(workspace: Workspace) {
      const { end, standing } = await sending(workspace, await linkOf(workspace))
      return {
        change: { ...end.change, ...(standing.length > 0 ? { asAgreed: standing } : {}) },
        media: end.media,
      }
    },

    /** What a change from the other end would do here, staging nothing. */
    async check(
      received: Received,
      asked: LinkAsked,
      principal: Principal,
    ): Promise<LinkedOutcome> {
      const { found, link } = await linkedHere(asked, principal)
      const { reconciled, change } = await plan(received, link, found)
      return {
        workspace: found,
        skipped: [],
        conflicts: said(received.change, reconciled.fresh),
        ...listed(change),
      }
    },

    /**
     * A change from the other end taken: into the workspace it is linked to, or as the first,
     * into one it opens under its own name. Never merged, and never skipped as held.
     */
    async receive(
      received: Received,
      asked: LinkAsked,
      principal: Principal,
    ): Promise<LinkedOutcome> {
      if (asked.to === undefined) {
        const theirs = linkedStateOf(received.change)
        const outcome = await transfer().stage(
          [received],
          principal,
          undefined,
          false,
          false,
          true,
          true,
        )
        if (outcome.refused || !outcome.workspace) return { ...outcome, ...listed(received.change) }
        const now = await endOf(outcome.workspace, theirs)
        // Before it, the workspace was Main as it is: nothing it changed, everything read so.
        const before: End = {
          ...now,
          state: NOTHING_AGREED,
          read: new Map(),
          texts: new Map(received.change.files.map((f) => [f.path, f.before])),
        }
        const decided = new Map<string, 'taken'>()
        for (const path of Object.keys(theirs.files)) decided.set(path, 'taken')
        for (const [key, page] of Object.entries(theirs.pages)) {
          for (const field of Object.keys(page.fields)) decided.set(`${key}#${field}`, 'taken')
          const found = received.change.pages.find((p) => normaliseUuid(p.key) === key)
          const reading = now.read.get(key)
          if (found?.before && reading)
            (before.read as Map<string, Reading>).set(key, {
              ...reading,
              exists: true,
              place: found.beforeParentKey ?? found.parentKey,
              state: found.before,
            })
        }
        const link: LinkedWorkspace = {
          workspaceKey: outcome.workspace.key,
          workspaceId: outcome.workspace.id,
          site: asked.site,
          otherKey: asked.workspace,
          otherName: asked.name,
          revision: 1,
          agreed: agreedAfter({ theirs, agreed: NOTHING_AGREED, decided, before, after: now }),
          conflicts: [],
          toBring: 0,
          linkedAt: new Date(),
          agreedAt: new Date(),
        }
        const answer = await answerOf(outcome.workspace, link, theirs)
        await links.save({ ...link, workspace: outcome.workspace, toBring: answer.toBring })
        return { ...outcome, ...listed(received.change), link: answer }
      }

      const { found, link } = await linkedHere(asked, principal)
      const { theirs, own, reconciled, change } = await plan(received, link, found)
      const outcome = await take(
        found,
        change,
        mediaOf(
          received.media,
          change.pages.map((p) => p.after),
        ),
        principal,
        reconciled,
      )
      if (outcome.refused) return { ...outcome, ...listed(change) }
      // What a conflict names is held with the workspace too, for when it is settled so.
      const named = reconciled.fresh.map((c) => {
        const page = c.page as ChangeBundlePage | undefined
        return page?.after ?? { values: [{ value: c.theirs }] }
      })
      for (const [url, bytes] of mediaOf(received.media, named)) {
        const key = carriedKey(options.media, url)
        if (key) await holdStaged(options.media.store, found.key, key, bytes)
      }
      const now = (await workspaces.byId(found.id)) ?? found
      const next: LinkedWorkspace = {
        ...link,
        site: asked.site,
        otherName: asked.name,
        revision: link.revision + 1,
        agreed: agreedAfter({
          theirs,
          agreed: link.agreed,
          decided: reconciled.decided,
          before: own,
          after: await endOf(now, link.agreed, theirs),
        }),
        conflicts: reconciled.conflicts,
      }
      await links.save({ ...next, workspace: now })
      const answer = await answerOf(now, next, theirs)
      await links.save({ ...next, workspace: now, toBring: answer.toBring })
      return {
        ...outcome,
        workspace: now,
        conflicts: [...outcome.conflicts, ...said(received.change, reconciled.fresh)],
        ...listed(change),
        link: answer,
      }
    },

    /** This end keeps what the other answered, or catches up with an exchange it missed. */
    async record(
      workspace: Workspace,
      asked: LinkAsked & { revision: number; agreed: LinkedState; toBring: number },
    ): Promise<void> {
      const link = await linkOf(workspace)
      if (link && link.otherKey !== asked.workspace)
        throw new LinkRefused(
          409,
          'linked-elsewhere',
          `"${workspace.name}" is linked to "${link.otherName}" on ${link.site.name}`,
        )
      if (link && link.revision > asked.revision)
        throw new LinkRefused(409, 'link-moved', `"${workspace.name}" has agreed more since`)
      await links.save({
        workspace,
        site: asked.site,
        otherKey: asked.workspace,
        otherName: asked.name,
        revision: asked.revision,
        agreed: asked.agreed,
        conflicts: link?.conflicts ?? [],
        toBring: asked.toBring,
      })
    },

    /** The links that ended here untold, of the workspaces this person was in. */
    async ended(principal: Principal): Promise<LinkedWorkspace[]> {
      return (await links.ended()).filter(
        (l) =>
          l.ended && isWorkspaceMember(l.ended.people, principal.id, principal.groupKeys ?? []),
      )
    },

    /** Whether a workspace is here, or was and its link says how it ended. */
    known: async (key: string): Promise<boolean> =>
      (await workspaces.byKey(key)) !== undefined || (await links.of(key)) !== undefined,

    remove: (workspaceKey: string) => links.remove(workspaceKey),

    /** Settles fields of a page both ends changed: this end's kept, or the other's taken. */
    async settlePage(
      workspace: Workspace,
      page: string,
      answers: Readonly<Record<string, 'mine' | 'theirs'>>,
      principal: Principal,
    ): Promise<StageOutcome | undefined> {
      const link = await linkOf(workspace)
      const key = normaliseUuid(page)
      const chosen = (link?.conflicts ?? []).filter(
        (c) => c.kind === 'page' && c.key === key && answers[c.field as string] !== undefined,
      )
      if (!link || chosen.length === 0) return undefined
      const taken = chosen.filter((c) => answers[c.field as string] === 'theirs')
      let outcome: StageOutcome = { workspace, skipped: [], conflicts: [] }
      if (taken.length > 0) {
        const own = await endOf(workspace, link.agreed, {
          files: {},
          pages: {
            [key]: { name: taken[0]?.name ?? key, kind: taken[0]?.pageKind ?? '', fields: {} },
          },
        })
        const reading = own.read.get(key)
        const gone = taken.find((c) => c.field === DELETED)
        const pages: ChangeBundlePage[] = []
        const takenBack: Array<{ page: string; kind: 'move' | 'trash' }> = []
        const undone: Array<{ page: string; field: string }> = []
        if (gone) {
          if (gone.theirs === true) {
            if (reading?.exists) pages.push(pageDeleted(key, reading))
          } else {
            if (reading?.binned) takenBack.push({ page: key, kind: 'trash' })
            if (gone.page) pages.push(gone.page as ChangeBundlePage)
          }
        } else if (reading) {
          const takes = new Map<string, Take>()
          for (const c of taken) {
            const field = c.field as string
            takes.set(field, { value: 'theirs' in c ? { value: c.theirs } : undefined })
            if ('theirs' in c) continue
            undone.push({ page: key, field })
            if (field === PLACE) takenBack.push({ page: key, kind: 'move' })
          }
          const began = own.change.pages.find((p) => normaliseUuid(p.key) === key)?.before
          pages.push(pageTaking(key, reading, began, takes))
        }
        outcome = await take(
          workspace,
          settling(workspace, link, { pages, files: [] }),
          new Map(),
          principal,
          { takenBack, undone },
        )
        if (outcome.refused || outcome.conflicts.length > 0) return outcome
      }
      await links.setConflicts(
        workspace.key,
        link.conflicts.filter((c) => !chosen.includes(c)),
      )
      return outcome
    },

    /** Settles a file both ends changed: this end's, the other's, or a text written for it. */
    async settleFile(
      workspace: Workspace,
      path: string,
      answer: { side: 'mine' | 'theirs' } | { text: string },
      principal: Principal,
    ): Promise<StageOutcome | undefined> {
      const link = await linkOf(workspace)
      const found = link?.conflicts.find((c) => c.kind === 'file' && c.key === path)
      if (!link || !found) return undefined
      let outcome: StageOutcome = { workspace, skipped: [], conflicts: [] }
      if ('text' in answer || answer.side === 'theirs') {
        const own = await endOf(workspace, { files: { [path]: null }, pages: {} })
        const value =
          'text' in answer
            ? { value: answer.text }
            : 'theirs' in found
              ? { value: found.theirs }
              : undefined
        const file = fileTaking(path, own, value)
        outcome = await take(
          workspace,
          settling(workspace, link, { pages: [], files: file.before === file.after ? [] : [file] }),
          new Map(),
          principal,
          { takenBack: [], undone: [] },
        )
        if (outcome.refused || outcome.conflicts.length > 0) return outcome
      }
      await links.setConflicts(
        workspace.key,
        link.conflicts.filter((c) => c !== found),
      )
      return outcome
    },

    /** Whether a file is in conflict with the other end. */
    async fileInConflict(workspace: Workspace, path: string): Promise<boolean> {
      const link = await linkOf(workspace)
      return link?.conflicts.some((c) => c.kind === 'file' && c.key === path) === true
    },
  }

  /** An answer to a conflict, as the change staging takes: the other end's, under its own key. */
  function settling(
    workspace: Workspace,
    link: LinkedWorkspace,
    items: Pick<ChangeBundle, 'pages' | 'files'>,
  ): ChangeBundle {
    const name = stagedName([{ key: link.otherKey, name: link.otherName }])
    return {
      key: link.otherKey,
      name,
      kind: 'workspace',
      madeBy: workspace.ownerKey,
      createdAt: new Date().toISOString(),
      source: link.site.name,
      depends: [],
      media: [],
      ...items,
    }
  }
}

export type LinkedWorkspaces = ReturnType<typeof createLinkedWorkspaces>
