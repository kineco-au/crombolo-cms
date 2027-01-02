/**
 * A workspace linked to its copy on another site (story 730): one push or pull after another
 * updates the one workspace at the other end, three ways from what the two last agreed. Each
 * end keeps the link, and this reads and writes this end's: what it would send, what comes
 * in and what is settled here. Nothing here merges into Main. docs/workspaces.md.
 */
import { isDeepStrictEqual } from 'node:util'
import type { Principal } from '@crombolo/api-management/domain'
import { normaliseUuid, sameValue } from '@crombolo/core'
import {
  AnswerOutdatedError,
  type Db,
  type DocumentRepositoryOptions,
  isWorkspaceMember,
  keepFromBin,
  type LinkedConflict,
  type LinkedSite,
  type LinkedState,
  type LinkedWorkspace,
  LinkedWorkspaceRepository,
  Locks,
  NOTHING_AGREED,
  noEdit,
  shownAs,
  UserRepository,
  type Workspace,
  WorkspaceFileRepository,
  WorkspaceRepository,
  WorkspaceRequestRepository,
} from '@crombolo/data'
import type { AsAgreed, ChangeBundle, ChangeBundlePage, ChangeRule } from '@crombolo/transfer'
import {
  type ChangeTransfer,
  carriedFilesIn,
  carriedKey,
  type StageOutcome,
  stagedName,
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
import { atMainsVersion } from './mains-version.ts'
import type { MediaFileStore } from './media-files.ts'
import { holdStaged } from './staged-media.ts'
import { asStagingUnavailable } from './staging-unavailable.ts'
import { createEnds } from './workspace-end.ts'
import { sentWords, takeRefused } from './workspaces.ts'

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
    readonly status: 400 | 403 | 404 | 409,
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
  /** Story 902: what a workspace holds that this person may not open, by name. */
  closedTo(principal: Principal, workspace: Workspace): Promise<string[]>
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
  const { endOf } = createEnds({
    db,
    repository: options.repository,
    transfer,
    textNow: async (key) => (await options.schema()?.textNow(key)) ?? null,
  })

  /** Story 927: a `schema.ts` from the other end, or as the two agreed it, at this site's version. */
  const atVersion = () => atMainsVersion(options.schema()?.textNow)
  const receivedHere = async (received: Received): Promise<Received> => ({
    ...received,
    change: {
      ...received.change,
      files: (await atVersion()).files(received.change.files),
    },
  })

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
    if (!link || link.ended) return undefined
    const versioned = await atVersion()
    versioned.record(link.agreed.files)
    for (const c of link.conflicts)
      if (c.kind === 'file' && 'theirs' in c)
        c.theirs = versioned.text(c.key, c.theirs as string | null)
    return link
  }

  /** The workspace here a change is for: this person's, open, linked to the one that sends it. */
  async function linkedHere(asked: LinkAsked, principal: Principal) {
    const found = await workspaces.asked(asked.to as string)
    if (
      found?.state !== 'open' ||
      !isWorkspaceMember(found, principal.id, principal.groupKeys ?? [])
    )
      throw new LinkRefused(404, 'not-found', 'There is no such open workspace here')
    // What both ends agreed goes back with the answer.
    const closed = await options.closedTo(principal, found)
    if (closed.length > 0) {
      const { detail } = takeRefused(`"${found.name}"`, closed)
      throw new LinkRefused(
        403,
        'forbidden',
        `You may not bring changes into "${found.name}". ${detail}`,
      )
    }
    const link = await linkOf(found)
    if (!link || link.otherKey !== asked.workspace)
      throw new LinkRefused(409, 'not-linked', `"${found.name}" is not linked to that workspace`)
    if (found.sent) {
      const request = found.asks ?? (await new WorkspaceRequestRepository(db).openFor(found.id))
      const by = request?.sentBy ?? found.ownerKey
      const sender = await new UserRepository(db).byKey(by)
      throw new LinkRefused(409, 'waiting-for-approval', sentWords(found), {
        name: sender?.name ?? 'someone',
        you: normaliseUuid(principal.id) === normaliseUuid(by),
      })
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
      rules: reconciled.rules,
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

  /** Stages what an exchange, or an answer to a conflict, takes into a linked workspace, whole. */
  async function take(
    found: Workspace,
    change: ChangeBundle,
    media: Map<string, Uint8Array>,
    principal: Principal,
    reconciled: Pick<Awaited<ReturnType<typeof reconcile>>, 'takenBack' | 'undone'>,
  ): Promise<StageOutcome> {
    await transfer().assertWritable()
    return transfer().wholly(
      async (stages, tx) => {
        const workspaces = new WorkspaceRepository(tx)
        const takenBack = new Set<number>()
        for (const { page, kind } of reconciled.takenBack) {
          const waiting = (await workspaces.pending(found.id)).filter(
            (p) => p.key && normaliseUuid(p.key) === page,
          )
          for (const { nodeId } of waiting) {
            takenBack.add(nodeId)
            await workspaces.takeOut(
              found.id,
              nodeId,
              kind === 'move' ? ['move'] : ['trash', 'delete'],
            )
          }
        }
        const fresh = (await workspaces.byId(found.id)) ?? found
        const nothing = [change.pages, change.files, change.rules ?? []].every(
          (l) => l.length === 0,
        )
        const outcome: StageOutcome = nothing
          ? { workspace: fresh, skipped: [], conflicts: [] }
          : await stages.stage([{ change, media }], principal, fresh, false, false, false, true)
        // Story 1163: what was made in what Main has in the bin does not go there with it.
        for (const id of takenBack) await keepFromBin(tx, { id })
        // Undone, a field no longer asks against what the change found of Main here.
        const staged = outcome.workspace?.stagedChanges
        if (staged && reconciled.undone.length > 0) {
          for (const one of staged)
            for (const { page, field } of reconciled.undone) delete one.bases?.[page]?.[field]
          await workspaces.setStaged(found.id, staged, outcome.workspace?.stagedAsCame === true)
        }
        return outcome
      },
      { bundles: [{ change, media }], into: found },
    )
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
      await transfer().assertWritable()
      const { found, link } = await linkedHere(asked, principal)
      const { reconciled, change } = await plan(await receivedHere(received), link, found)
      const elsewhere = transfer().heldElsewhere([change])
      return {
        workspace: found,
        skipped: [],
        ...(elsewhere.length > 0
          ? { refused: true, conflicts: elsewhere }
          : { conflicts: said(received.change, reconciled.fresh) }),
        ...listed(change),
      }
    },

    /**
     * A change from the other end taken: into the workspace it is linked to, or as the first,
     * into one it opens under its own name. Never merged, and never skipped as held.
     */
    async receive(sent: Received, asked: LinkAsked, principal: Principal): Promise<LinkedOutcome> {
      await transfer().assertWritable()
      const received = await receivedHere(sent)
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
        // Another push may have opened one of this name as this one was: the later goes.
        const opened = outcome.workspace
        const taken = await alone(async () => {
          const named = await db.q
            .selectFrom('workspace')
            .select('name')
            .where('state', '=', 'open')
            .where('name', '=', opened.name)
            .where('id', '!=', opened.id)
            .executeTakeFirst()
          if (!named) return undefined
          await new WorkspaceFileRepository(db).discard(opened.id)
          await workspaces.discard(opened.id, principal.id, { quiet: true })
          return String(named.name)
        })
        if (taken) {
          return {
            workspace: undefined,
            skipped: [],
            refused: true,
            nameTaken: taken,
            conflicts: [
              {
                change: received.change.key,
                item: 'workspace',
                says: `An open workspace here is called "${taken}" already, so nothing was staged.`,
              },
            ],
            ...listed(received.change),
          }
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

      return alone(() => receiveInto(received, asked, principal))
    },

    /** This end keeps what the other answered, or catches up with an exchange it missed. */
    async record(
      workspace: Workspace,
      asked: LinkAsked & { revision: number; agreed: LinkedState; toBring: number },
    ): Promise<void> {
      // Its locks only keep it from an exchange under way: nothing the workspace holds changes.
      noEdit()
      const agreed = structuredClone(asked.agreed)
      ;(await atVersion()).record(agreed.files)
      await alone(async () => {
        const link = await linkOf(workspace)
        if (link && link.otherKey !== asked.workspace)
          throw new LinkRefused(
            409,
            'linked-elsewhere',
            `"${workspace.name}" is linked to "${link.otherName}" on ${link.site.name}`,
          )
        const crossed = link?.revision === asked.revision && !isDeepStrictEqual(link.agreed, agreed)
        if (link && (link.revision > asked.revision || crossed))
          throw new LinkRefused(409, 'link-moved', `"${workspace.name}" has agreed more since`)
        await links.save({
          workspace,
          site: asked.site,
          otherKey: asked.workspace,
          otherName: asked.name,
          revision: asked.revision,
          agreed,
          conflicts: link?.conflicts ?? [],
          toBring: asked.toBring,
        })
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
      /** What each was shown with (story 999). */
      against: Readonly<Record<string, unknown>> = {},
    ): Promise<StageOutcome | undefined> {
      await transfer().assertWritable()
      return alone(async () => {
        const link = await linkOf(workspace)
        const key = normaliseUuid(page)
        const chosen = (link?.conflicts ?? []).filter(
          (c) => c.kind === 'page' && c.key === key && answers[c.field as string] !== undefined,
        )
        if (!link || chosen.length === 0) return undefined
        await stillAsShown(workspace, chosen, (c) => against[c.field as string])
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
          const rules: ChangeRule[] = []
          const takenBack: Array<{ page: string; kind: 'move' | 'trash' }> = []
          const undone: Array<{ page: string; field: string }> = []
          if (gone) {
            if (gone.theirs === true) {
              if (reading?.exists) pages.push(pageDeleted(key, reading))
              const rule = gone.rule as ChangeRule | undefined
              // One given here since stays, and the next exchange says so.
              if (rule && sameValue(rule.before, reading?.state.access ?? null)) rules.push(rule)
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
            settling(workspace, link, { pages, files: [], rules }),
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
      })
    },

    /** Settles a file both ends changed: this end's, the other's, or a text written for it. */
    async settleFile(
      workspace: Workspace,
      path: string,
      answer: { side: 'mine' | 'theirs' } | { text: string },
      principal: Principal,
      against?: string,
    ): Promise<StageOutcome | undefined> {
      await transfer().assertWritable()
      return alone(async () => {
        const link = await linkOf(workspace)
        const found = link?.conflicts.find((c) => c.kind === 'file' && c.key === path)
        if (!link || !found) return undefined
        await stillAsShown(workspace, [found], () => against)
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
            settling(workspace, link, {
              pages: [],
              files: file.before === file.after ? [] : [file],
            }),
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
      })
    },

    /** Whether a file is in conflict with the other end. */
    async fileInConflict(workspace: Workspace, path: string): Promise<boolean> {
      const link = await linkOf(workspace)
      return link?.conflicts.some((c) => c.kind === 'file' && c.key === path) === true
    },
  }

  /** A change taken into the workspace it is linked to, as both stand once nothing else writes. */
  async function receiveInto(
    received: Received,
    asked: LinkAsked,
    principal: Principal,
  ): Promise<LinkedOutcome> {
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
  }

  /**
   * Holds off everything that saves here or publishes, so what is read is what is written over
   * (story 999).
   */
  function alone<T>(work: () => Promise<T>): Promise<T> {
    return db.locks
      .withLock(Locks.Schema, () =>
        db.locks.withLock(Locks.MediaTree, () => db.locks.withLock(Locks.ContentTree, work)),
      )
      .catch((error: unknown) => {
        throw asStagingUnavailable(error)
      })
  }

  /** Refuses an answer over a conflict that is another than the one it was shown. */
  async function stillAsShown(
    workspace: Workspace,
    chosen: readonly LinkedConflict[],
    against: (conflict: LinkedConflict) => unknown,
  ): Promise<void> {
    if (chosen.every((c) => against(c) === undefined)) return
    const live = new Map(
      (await transfer().linkedConflicts(workspace)).map((c) => [
        `${c.key}#${c.field ?? ''}`,
        shownAs(c.mine, c.theirs),
      ]),
    )
    const outdated = chosen.filter((c) => {
      const given = against(c)
      return given !== undefined && given !== live.get(`${c.key}#${c.field ?? ''}`)
    })
    if (outdated.length > 0) throw new AnswerOutdatedError(outdated.map((c) => c.field ?? c.key))
  }

  /** An answer to a conflict, as the change staging takes: the other end's, under its own key. */
  function settling(
    workspace: Workspace,
    link: LinkedWorkspace,
    items: Pick<ChangeBundle, 'pages' | 'files' | 'rules'>,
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
