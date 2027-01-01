/**
 * Comments on a page (story 583): who may read and write them, who can be mentioned, and who
 * hears of one. Everything that takes or answers a comment goes through here: the back
 * office, the remote protocol and the Inbox. Story 849: so does what is said of an item of a
 * workspace an approver rejected. docs/comments.md.
 */
import { mayChangeAt, mayDocumentAt, type Principal } from '@crombolo/api-management/domain'
import { AuthService, AuthStore } from '@crombolo/auth'
import {
  DocumentPermissions,
  ElementPermissions,
  fallbackPermissions,
  normaliseUuid,
  ObjectTypes,
} from '@crombolo/core'
import {
  ContentNotificationRepository,
  ContentTypeRepository,
  type Db,
  DocumentRepository,
  type DocumentRepositoryOptions,
  describeRefFailure,
  giveHandles,
  handleTyped,
  type Mention,
  type MentionedPerson,
  namesWorkspace,
  type PageComment,
  PageCommentRepository,
  type PageCommentThread,
  type ThreadItem,
  type Told,
  type UserRecord,
  UserRepository,
  type Workspace,
  type WorkspaceMark,
  WorkspaceMarkRepository,
  WorkspaceRepository,
  WorkspaceRequestRepository,
} from '@crombolo/data'
import { createNodeLookup } from './access.ts'
import { MentionRefused, mentionsIn } from './comment-mentions.ts'
import { resolveNamed } from './content-commands/reach.ts'
import { DIGEST_DELAY_MS } from './content-notifications.ts'
import { type MergedThread, mergedThreads } from './page-changes.ts'
import { COMMENT_MENTION, COMMENT_REPLY } from './page-comment-actions.ts'
import { principalOf } from './principal.ts'
import { LOSS_MARK, lossKey } from './workspace-acceptance.ts'
import { approverIn, tookPart } from './workspace-approvers.ts'
import { mayUse, NOT_A_WORKSPACE } from './workspaces.ts'

const MAX_TEXT = 4000
const MAX_PEOPLE = 10
const EXCERPT = 300

export class CommentRefused extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export interface CommentView {
  id: string
  author: { key: string; name: string }
  text: string
  at: string
  editedAt: string | null
  /** The handle is what they have now, and what the text calls them. */
  mentions: MentionedPerson[]
  /** Whether the person asking was told of it and has yet to read it. */
  unread: boolean
  /** What the person asking may do with it. */
  mayEdit: boolean
  mayDelete: boolean
}

export interface ThreadView {
  id: string
  /** What it is on: a page, or story 849, an item of a workspace. */
  item: ThreadItem
  /** Story 849: whether it is about the item's rejection, resolved by accepting it. */
  rejection: boolean
  property: { alias: string; name: string } | null
  culture: string | null
  resolved: { by: { key: string; name: string } | null; at: string } | null
  comments: CommentView[]
}

export interface PageThreads {
  page: { key: string; name: string }
  workspace: { key: string; name: string } | null
  open: number
  threads: ThreadView[]
}

/** Story 849: what is said in a workspace, and what is rejected with nothing said of it. */
export interface WorkspaceThreads {
  workspace: { key: string; name: string }
  /** Whether the person asking may write: it is open, and they take part. */
  mayReply: boolean
  open: number
  threads: ThreadView[]
  rejected: ThreadItem[]
}

export interface UnreadView {
  key: string
  thread: string
  reason: 'mention' | 'reply'
  /** Story 849: the item whose rejection it is about; null for a comment on a page. */
  item: ThreadItem | null
  /** The page, or the item rejected. */
  page: { key: string; name: string }
  workspace: { key: string; name: string } | null
  property: string | null
  culture: string | null
  by: { key: string; name: string }
  text: string
  at: string
  read: boolean
}

export interface PageCommentsOptions {
  db: Db
  repository: DocumentRepositoryOptions
  canSend: () => boolean
  /** Story 849: what a workspace changes or loses now, each as its marks name it. */
  itemsIn?(workspace: Workspace): Promise<Array<ThreadItem & { version: string }>>
}

interface Place {
  /** The page; id 0 for the rejection of anything else. */
  node: { id: number; key: string; name: string }
  item: ThreadItem | null
  workspace: Workspace | undefined
}

export type PageComments = ReturnType<typeof createPageComments>

const idOf = (item: Pick<ThreadItem, 'kind' | 'key'>) => `${item.kind}:${item.key}`

const markedItem = (mark: WorkspaceMark): ThreadItem => ({
  kind: mark.itemKind,
  key: mark.itemKey,
  name: mark.itemName,
})

/** Someone a comment mentions, as a screen shows them. */
export const mentionView = ({ key, name, handle }: MentionedPerson): MentionedPerson => ({
  key,
  name,
  handle,
})

export const excerptOf = (text: string) => {
  const line = text.replace(/\s+/g, ' ').trim()
  return line.length > EXCERPT ? `${line.slice(0, EXCERPT - 1)}…` : line
}

export function createPageComments({ db, repository, canSend, itemsIn }: PageCommentsOptions) {
  const comments = new PageCommentRepository(db)
  const workspaces = new WorkspaceRepository(db)
  const placesIn = (workspace?: Workspace) => createNodeLookup(db, workspace?.id)
  const auth = new AuthService(new AuthStore(db))

  const gone = () => new CommentRefused(404, 'There is no such page.')
  const noThread = () => new CommentRefused(404, 'There is no such comment.')

  async function mayReadPage(
    principal: Principal,
    key: string,
    workspace?: Workspace,
  ): Promise<boolean> {
    const found = (await placesIn(workspace).documents([key])).get(normaliseUuid(key))
    return (
      found !== undefined &&
      // In the recycle bin its comments wait with it, and nobody is told of them.
      !found.trashed &&
      mayDocumentAt(principal, found.chain, [DocumentPermissions.Read])
    )
  }

  /** Whether someone works in the workspace, or approves it while it is sent or sent back. */
  const takesPart = async (workspace: Workspace, principal: Principal): Promise<boolean> =>
    workspace.state === 'open' &&
    (mayUse(workspace, principal) || (await approverIn(db, workspace, principal)))

  /** Whether someone can open the page in the workspace, so read what is said there. */
  const mayOpen = async (
    principal: Principal,
    key: string,
    workspace: Workspace | undefined,
  ): Promise<boolean> =>
    (!workspace || (await takesPart(workspace, principal))) &&
    (await mayReadPage(principal, key, workspace))

  /** Story 849: whether someone may open what was rejected; a type, a file or a loss names itself. */
  async function mayReadItem(
    principal: Principal,
    item: Pick<ThreadItem, 'kind' | 'key'>,
    workspace: Workspace,
  ): Promise<boolean> {
    if (principal.isAdmin) return true
    if (item.kind === 'page') return mayReadPage(principal, item.key, workspace)
    if (item.kind === LOSS_MARK) {
      const page = /:([0-9a-f]{8}-[0-9a-f-]{27})\b/i.exec(item.key)?.[1]
      return page === undefined || mayReadPage(principal, page, workspace)
    }
    const kind = item.kind === 'media' ? 'media' : item.kind === 'library' ? 'element' : undefined
    if (!kind) return true
    const key = normaliseUuid(item.key)
    const places = placesIn(workspace)
    const found = (await (kind === 'media' ? places.media([key]) : places.elements([key]))).get(key)
    return (
      found !== undefined &&
      mayChangeAt(principal, kind, found.chain, [], found.trashed) &&
      (kind === 'media' || fallbackPermissions(principal.groups).has(ElementPermissions.Read))
    )
  }

  /** Whether someone may write where a thread is. */
  const mayWrite = async (principal: Principal, place: Omit<Place, 'node'> & { key: string }) =>
    place.item && place.workspace
      ? (await takesPart(place.workspace, principal)) &&
        (await mayReadItem(principal, place.item, place.workspace))
      : mayOpen(principal, place.key, place.workspace)

  /**
   * Story 849: whether someone reads a workspace's rejections: whoever takes part, an
   * administrator, and once it is published, whoever did.
   */
  const readsRejections = async (workspace: Workspace, principal: Principal): Promise<boolean> =>
    principal.isAdmin ||
    (workspace.state === 'open'
      ? await takesPart(workspace, principal)
      : mayUse(workspace, principal) || (await tookPart(db, workspace, principal)))

  /** The workspace a header names: none for Main. */
  async function workspaceNamed(key: string | undefined): Promise<Workspace | undefined> {
    if (!key || key.toLowerCase() === 'main') return undefined
    const found = /^[0-9a-f-]{36}$/i.test(key) ? await workspaces.asked(key) : undefined
    if (found?.state !== 'open') throw new CommentRefused(404, 'There is no such workspace.')
    return found
  }

  async function placeOf(
    principal: Principal,
    ref: string,
    workspaceKey: string | undefined,
  ): Promise<Place> {
    const workspace = await workspaceNamed(workspaceKey)
    if (workspace && !(await takesPart(workspace, principal)))
      throw new CommentRefused(404, 'There is no such workspace.')
    const resolved = await resolveNamed(db, principal, [ObjectTypes.Document], ref)
    if (!resolved.ok) {
      if (resolved.reason === 'ambiguous')
        throw new CommentRefused(400, describeRefFailure(ref, resolved))
      throw gone()
    }
    const { node } = resolved
    const row = await db.q
      .selectFrom('node')
      .select('workspace_id')
      .where('id', '=', node.id)
      .executeTakeFirst()
    const madeIn = row?.workspace_id ?? null
    if (madeIn !== null && Number(madeIn) !== workspace?.id) throw gone()
    if (!(await mayOpen(principal, node.key, workspace))) throw gone()
    return {
      node: { id: node.id, key: node.key, name: node.text ?? node.key },
      item: null,
      workspace,
    }
  }

  /** Where an item of a workspace is, as a thread on it has it. */
  const placeOfItem = (item: ThreadItem, workspace: Workspace, nodeId = 0): Place => ({
    node: { id: nodeId, key: item.key, name: item.name },
    item,
    workspace,
  })

  /** A thread someone may write in, or with `reading` only read, with where it is. */
  async function openThread(
    principal: Principal,
    thread: PageCommentThread | undefined,
    { reading = false } = {},
  ): Promise<{ thread: PageCommentThread } & Place> {
    if (!thread) throw noThread()
    if (thread.workspaceId !== null && !reading) namesWorkspace(thread.workspaceId)
    if (thread.item) {
      const workspace =
        thread.workspaceId === null ? undefined : await workspaces.byId(thread.workspaceId)
      if (!workspace) throw noThread()
      const place = placeOfItem(thread.item, workspace, thread.nodeId)
      const allowed = reading
        ? (await readsRejections(workspace, principal)) &&
          (await mayReadItem(principal, thread.item, workspace))
        : await mayWrite(principal, { ...place, key: thread.item.key })
      if (!allowed) throw noThread()
      return { thread, ...place }
    }
    const node = await db.q
      .selectFrom('node')
      .select(['id', 'unique_id', 'text'])
      .where('id', '=', thread.nodeId)
      .executeTakeFirst()
    const workspace =
      thread.workspaceId === null ? undefined : await workspaces.byId(thread.workspaceId)
    if (!node || (thread.workspaceId !== null && !workspace)) throw noThread()
    const key = normaliseUuid(String(node.unique_id))
    if (!(await mayOpen(principal, key, workspace))) throw noThread()
    return {
      thread,
      node: { id: Number(node.id), key, name: String(node.text ?? key) },
      item: null,
      workspace,
    }
  }

  async function propertiesOf({ node, workspace }: Omit<Place, 'item'>) {
    const page = await new DocumentRepository(
      db,
      workspace ? { ...repository, workspace: workspace.id } : repository,
    ).byKey(node.key)
    if (!page) return []
    return new ContentTypeRepository(db, {
      nodeState: repository.nodeState,
      ...(workspace ? { workspace } : {}),
    }).resolveProperties(page.contentTypeKey)
  }

  const isAuthor = (principal: Principal, comment: PageComment) =>
    normaliseUuid(principal.id) === comment.author.key

  const commentView = (
    principal: Principal,
    comment: PageComment,
    unread: ReadonlySet<string>,
  ): CommentView => ({
    id: comment.id,
    author: comment.author,
    text: comment.text,
    at: comment.createdAt.toISOString(),
    editedAt: comment.editedAt?.toISOString() ?? null,
    mentions: comment.mentions.map(mentionView),
    unread: unread.has(comment.id),
    mayEdit: isAuthor(principal, comment),
    mayDelete: principal.isAdmin || isAuthor(principal, comment),
  })

  async function viewsOf(
    principal: Principal,
    place: Place,
    threads: readonly PageCommentThread[],
  ): Promise<ThreadView[]> {
    const names = new Map(
      threads.some((t) => t.property)
        ? (await propertiesOf(place)).map((p) => [p.alias, p.name || p.alias])
        : [],
    )
    const unread = await comments.unreadIn(
      principal.id,
      threads.map((t) => t.id),
    )
    return threads.map((t) => ({
      id: t.id,
      item: t.item ?? { kind: 'page', key: place.node.key, name: place.node.name },
      rejection: t.item !== null,
      property: t.property
        ? { alias: t.property, name: names.get(t.property) ?? t.property }
        : null,
      culture: t.culture,
      resolved: t.resolvedAt ? { by: t.resolvedBy, at: t.resolvedAt.toISOString() } : null,
      comments: t.comments.map((c) => commentView(principal, c, unread)),
    }))
  }

  const workspaceView = (workspace: Workspace | undefined) =>
    workspace ? { key: workspace.key, name: workspace.name } : null

  async function principalFor(user: UserRecord): Promise<Principal | undefined> {
    const identity = await auth.identityOf(user.id)
    return identity ? principalOf(db, identity) : undefined
  }

  /** The people among `users` who can open the page where the conversation is. */
  async function whoMayOpen(users: readonly UserRecord[], place: Place, limit = users.length) {
    const found: UserRecord[] = []
    for (const user of users) {
      if (found.length >= limit) break
      const principal = await principalFor(user)
      if (principal && (await mayWrite(principal, { ...place, key: place.node.key })))
        found.push(user)
    }
    return found
  }

  function textOf(said: unknown): string {
    const text = typeof said === 'string' ? said.trim() : ''
    if (!text) throw new CommentRefused(400, 'Write something first.')
    if (text.length > MAX_TEXT)
      throw new CommentRefused(400, `A comment is at most ${MAX_TEXT} characters.`)
    return text
  }

  /** What a comment says and whom it mentions, refusing whoever can't open what it is on. */
  async function wordsOf(
    principal: Principal,
    text: string,
    asked: unknown,
    place: Place,
    before?: PageComment,
  ): Promise<{ text: string; mentions: Mention[] }> {
    const beside = asked ?? undefined
    if (
      beside !== undefined &&
      (!Array.isArray(beside) || beside.length > 50 || beside.some((a) => typeof a !== 'string'))
    )
      throw new CommentRefused(400, 'Mentions are a list of people.')
    try {
      return await mentionsIn(db, {
        text,
        beside: beside as string[] | undefined,
        author: principal.id,
        on: place.item ? 'this' : 'this page',
        ...(before ? { before } : {}),
        mayOpen: async (user) => (await whoMayOpen([user], place)).length > 0,
      })
    } catch (error) {
      if (error instanceof MentionRefused) throw new CommentRefused(400, error.message)
      throw error
    }
  }

  /**
   * Who hears of a comment: those it mentions, everyone else who wrote in the thread, and
   * `also`: whoever rejected the item it is about.
   */
  function toldOf(
    author: string,
    mentions: readonly Mention[],
    thread?: PageCommentThread,
    also: readonly string[] = [],
  ): Told[] {
    const me = normaliseUuid(author)
    const others = new Set([...(thread?.comments.map((c) => c.author.key) ?? []), ...also])
    return [
      ...mentions
        .filter((m) => m.userKey !== me)
        .map((m) => ({ ...m, reason: 'mention' as const })),
      ...[...others]
        .filter((key) => key !== me && !mentions.some((m) => m.userKey === key))
        .map((userKey) => ({ userKey, reason: 'reply' as const })),
    ]
  }

  async function email(
    author: Principal,
    place: Place,
    commentId: string,
    text: string,
    told: readonly Told[],
  ) {
    if (!canSend() || told.length === 0) return
    const wanted = new Set(await comments.emailed(told.map((t) => t.userKey)))
    const now = new Date()
    await new ContentNotificationRepository(db).enqueue(
      told
        .filter((t) => wanted.has(t.userKey))
        .map((t) => ({
          recipientUserKey: t.userKey,
          actionId: t.reason === 'mention' ? COMMENT_MENTION : COMMENT_REPLY,
          nodeKey: place.item && place.workspace ? place.workspace.key : place.node.key,
          nodeName: place.node.name,
          actorUserKey: author.id,
          actorName: author.name,
          detail: excerptOf(text),
          occurredAt: now,
          runAfter: new Date(now.getTime() + DIGEST_DELAY_MS),
          eventId: commentId,
        })),
    )
  }

  async function threadNow(principal: Principal, id: string): Promise<ThreadView> {
    const place = await openThread(principal, await comments.thread(id))
    return (await viewsOf(principal, place, [place.thread]))[0] as ThreadView
  }

  const author = (principal: Principal) => ({ key: principal.id, name: principal.name })

  const marksOf = (workspace: Workspace, item: Pick<ThreadItem, 'kind' | 'key'>) =>
    new WorkspaceMarkRepository(db)
      .forWorkspace(workspace.id)
      .then((marks) => marks.filter((m) => idOf(markedItem(m)) === idOf(item)))

  const rejectersOf = (marks: readonly WorkspaceMark[]) =>
    marks.filter((m) => m.mark === 'rejected').map((m) => m.markedBy)

  /**
   * Story 849: a comment in an item's rejection thread. Everyone in the thread is told, those
   * who can't open it now too, as the Inbox shows it to them only while they can: an approver
   * reads what was answered while the workspace was taken back once it is sent again.
   */
  async function sayOnItem(
    principal: Principal,
    place: Place & { item: ThreadItem; workspace: Workspace },
    text: string,
    mentions: readonly Mention[],
  ): Promise<{ thread: string; comment: string }> {
    const { item, workspace } = place
    const told = toldOf(
      principal.id,
      mentions,
      await comments.ofItem(workspace.id, item),
      rejectersOf(await marksOf(workspace, item)),
    )
    const said = await comments.onRejection({
      workspaceId: workspace.id,
      item,
      author: author(principal),
      text,
      told,
    })
    await email(principal, place, said.comment, text, await reachableOf(told, place))
    return said
  }

  /** Those told who can open the place now. */
  async function reachableOf(told: readonly Told[], place: Place): Promise<Told[]> {
    const users = await new UserRepository(db).byKeys(told.map((t) => t.userKey))
    const open = new Set((await whoMayOpen(users, place)).map((u) => normaliseUuid(u.key)))
    return told.filter((t) => open.has(t.userKey))
  }

  /** Story 849: a workspace by its key or name, published or not, whose rejections this person reads. */
  async function rejectionsIn(principal: Principal, ref: string | undefined): Promise<Workspace> {
    const keyed = ref && /^[0-9a-f-]{36}$/i.test(ref) ? await workspaces.byKey(ref) : undefined
    for (const workspace of keyed ? [keyed] : ref ? await workspaces.allNamed(ref) : [])
      if (await readsRejections(workspace, principal)) {
        namesWorkspace(workspace.id)
        return workspace
      }
    throw new CommentRefused(404, 'There is no such workspace.')
  }

  /** The items of a workspace rejected as it has them now, which this person may open. */
  async function rejectedIn(principal: Principal, workspace: Workspace): Promise<ThreadItem[]> {
    if (workspace.state !== 'open') return []
    const marks = await new WorkspaceMarkRepository(db).forWorkspace(workspace.id)
    const rejected = new Map(
      marks.filter((m) => m.mark === 'rejected').map((m) => [idOf(markedItem(m)), markedItem(m)]),
    )
    if (rejected.size === 0) return []
    const now = await itemsIn?.(workspace).catch(() => undefined)
    const here = now && new Set(now.map(idOf))
    const out: ThreadItem[] = []
    for (const [id, item] of rejected)
      if ((!here || here.has(id)) && (await mayReadItem(principal, item, workspace))) out.push(item)
    return out
  }

  /** Every thread in a workspace this person may read, each as its page or item has it. */
  async function threadsIn(
    principal: Principal,
    workspace: Workspace,
    part: boolean,
  ): Promise<ThreadView[]> {
    const all = await comments.inWorkspace(workspace.id)
    const nodes = new Map<number, { key: string; name: string }>()
    const ids = [...new Set(all.filter((t) => !t.item).map((t) => t.nodeId))]
    if (ids.length > 0)
      for (const row of await db.q
        .selectFrom('node')
        .select(['id', 'unique_id', 'text'])
        .where('id', 'in', ids)
        .execute()) {
        const key = normaliseUuid(String(row.unique_id))
        nodes.set(Number(row.id), { key, name: String(row.text ?? key) })
      }
    const groups = new Map<string, { place: Place; threads: PageCommentThread[] }>()
    for (const thread of all) {
      const node = nodes.get(thread.nodeId)
      const item = thread.item ?? (node && { kind: 'page', ...node })
      // Someone who only reads the request reads what was said of its rejections, no more.
      if (!item || (!thread.item && !part)) continue
      const id = `${thread.item ? 'item' : 'page'}:${idOf(item)}`
      const place = placeOfItem(item, workspace, thread.nodeId)
      const held = groups.get(id) ?? { place, threads: [] }
      held.threads.push(thread)
      groups.set(id, held)
    }
    const views: ThreadView[] = []
    for (const { place, threads } of groups.values())
      if (await mayReadItem(principal, place.item as ThreadItem, workspace))
        views.push(...(await viewsOf(principal, place, threads)))
    const order = new Map(all.map((t, at) => [t.id, at]))
    return views.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0))
  }

  /** The rejected item a name, a key or an id means, among those this person may open. */
  async function itemNamed(
    principal: Principal,
    workspace: Workspace,
    said: { item?: unknown; kind?: unknown },
  ): Promise<ThreadItem> {
    const ref = typeof said.item === 'string' ? said.item.trim() : ''
    if (!ref) throw new CommentRefused(400, 'Name the item.')
    const known = new Map((await rejectedIn(principal, workspace)).map((i) => [idOf(i), i]))
    for (const thread of await comments.inWorkspace(workspace.id))
      if (thread.item && !known.has(idOf(thread.item)))
        if (await mayReadItem(principal, thread.item, workspace))
          known.set(idOf(thread.item), thread.item)
    const all = [...known.values()].filter((i) => !said.kind || i.kind === said.kind)
    const same = (a: string) => a.toLowerCase() === ref.toLowerCase()
    const keyed = all.filter((i) => same(i.key) || i.key === lossKey(ref))
    const found = keyed.length > 0 ? keyed : all.filter((i) => same(i.name))
    // Said alike of nothing, of something never rejected and of a page they can't open.
    if (found.length === 0)
      throw new CommentRefused(404, `Nothing called "${ref}" was rejected in this workspace.`)
    if (found.length > 1)
      throw new CommentRefused(400, `More than one rejected item is called "${ref}": give its key.`)
    return found[0] as ThreadItem
  }

  /** Whether an opened thread's item is one, for the rules a rejection's thread has. */
  const onItem = (place: Place): place is Place & { item: ThreadItem; workspace: Workspace } =>
    place.item !== null && place.workspace !== undefined

  /** Story 849: where a rejection is answered, for a link that opens it. */
  async function opensAt(principal: Principal, workspace: Workspace, changeId: string | null) {
    if (workspace.state !== 'open') return { opens: 'published' as const, change: changeId }
    const [latest] = await new WorkspaceRequestRepository(db).forWorkspace(workspace.id, 1)
    return latest &&
      latest.sentBy !== normaliseUuid(principal.id) &&
      (!mayUse(workspace, principal) || (await approverIn(db, workspace, principal)))
      ? { opens: 'request' as const, request: latest.key }
      : { opens: 'workspace' as const }
  }

  return {
    /**
     * Story 849: what is said in a workspace, oldest first: of its pages, and of what was
     * rejected in it, with what is rejected and nobody has written of.
     */
    async inWorkspace(principal: Principal, key: string | undefined): Promise<WorkspaceThreads> {
      const workspace = await rejectionsIn(principal, key)
      const mayReply = await takesPart(workspace, principal)
      const threads = await threadsIn(principal, workspace, mayReply || workspace.state !== 'open')
      const written = new Set(threads.filter((t) => t.rejection).map((t) => idOf(t.item)))
      return {
        workspace: { key: workspace.key, name: workspace.name },
        mayReply,
        open: threads.filter((t) => !t.resolved).length,
        threads,
        rejected: (await rejectedIn(principal, workspace)).filter((i) => !written.has(idOf(i))),
      }
    },

    /** Story 849: answers a rejected item's thread, or starts it. */
    async onItem(
      principal: Principal,
      key: string | undefined,
      said: { item?: unknown; kind?: unknown; text?: unknown; mentions?: unknown },
    ): Promise<ThreadView> {
      const workspace = await rejectionsIn(principal, key)
      if (!(await takesPart(workspace, principal)))
        throw new CommentRefused(
          403,
          workspace.state === 'open'
            ? 'Only the people in a workspace and its approvers comment on it.'
            : 'This workspace was published already.',
        )
      const item = await itemNamed(principal, workspace, said)
      const place = { ...placeOfItem(item, workspace), item, workspace }
      const words = await wordsOf(principal, textOf(said.text), said.mentions, place)
      const { thread } = await sayOnItem(principal, place, words.text, words.mentions)
      return threadNow(principal, thread)
    },

    /**
     * Story 849: an item rejected with a note, which is the approver's comment in its thread, or
     * with none, which keeps the one they gave of the item as it is. Answers what its marks keep.
     */
    async rejected(
      principal: Principal,
      workspace: Workspace,
      item: ThreadItem,
      written: string | null,
      version: string,
    ): Promise<{ note: string | null; commentId: string | null }> {
      const place = { ...placeOfItem(item, workspace), item, workspace }
      const words = written === null ? null : await wordsOf(principal, written, undefined, place)
      const note = words?.text ?? null
      await comments.adoptNotes(workspace.id)
      const own = (await marksOf(workspace, item)).filter(
        (m) => m.mark === 'rejected' && m.commentId && m.markedBy === normaliseUuid(principal.id),
      )
      const kept = own.find((m) => (note === null ? m.version === version : m.note === note))
      await comments.setItemsResolved(workspace.id, [item], null)
      if (kept) return { note: kept.note, commentId: kept.commentId ?? null }
      if (!words) return { note: null, commentId: null }
      const { comment } = await sayOnItem(principal, place, words.text, words.mentions)
      return { note, commentId: comment }
    },

    /** Story 849: an item's thread closed, once no rejection of it stands. */
    settled: (principal: Principal, workspace: Workspace, item: ThreadItem): Promise<void> =>
      comments.setItemsResolved(workspace.id, [item], principal.id),

    /**
     * Story 849: the threads of what a workspace no longer changes closed, and those of an item
     * changed again to what was rejected opened.
     */
    async settle(principal: Principal, workspace: Workspace): Promise<void> {
      const threads = (await comments.inWorkspace(workspace.id)).filter((t) => t.item)
      if (threads.length === 0) return
      const now = await itemsIn?.(workspace).catch(() => undefined)
      if (!now) return
      const here = new Map(now.map((i) => [idOf(i), i.version]))
      const items = threads.map((t) => t.item as ThreadItem)
      const marks = await new WorkspaceMarkRepository(db).forWorkspace(workspace.id)
      const stands = new Set(
        marks
          .filter((m) => m.mark === 'rejected' && here.get(idOf(markedItem(m))) === m.version)
          .map((m) => idOf(markedItem(m))),
      )
      await comments.setItemsResolved(
        workspace.id,
        items.filter((i) => !here.has(idOf(i))),
        principal.id,
      )
      await comments.setItemsResolved(
        workspace.id,
        items.filter((i) => stands.has(idOf(i))),
        null,
      )
    },

    /** A page's threads where the request works, oldest first. */
    async list(principal: Principal, ref: string, workspace?: string): Promise<PageThreads> {
      const place = await placeOf(principal, ref, workspace)
      const threads = await comments.ofPage(place.node.id, place.workspace?.id ?? null)
      return {
        page: { key: place.node.key, name: place.node.name },
        workspace: workspaceView(place.workspace),
        open: threads.filter((t) => !t.resolvedAt).length,
        threads: await viewsOf(principal, place, threads),
      }
    },

    /**
     * Story 675: the threads merged workspaces left on a page, read only, newest merge first;
     * read by whoever may read the page.
     */
    async merged(
      principal: Principal,
      ref: string,
      { skip = 0, take = 50 }: { skip?: number; take?: number } = {},
    ): Promise<{ page: { key: string; name: string }; total: number; threads: MergedThread[] }> {
      const resolved = await resolveNamed(db, principal, [ObjectTypes.Document], ref)
      if (!resolved.ok) {
        if (resolved.reason === 'ambiguous')
          throw new CommentRefused(400, describeRefFailure(ref, resolved))
        throw gone()
      }
      const { node } = resolved
      if (!(await mayReadPage(principal, node.key))) throw gone()
      const threads = (await mergedThreads(db, node.key)) ?? []
      return {
        page: { key: node.key, name: node.text ?? node.key },
        total: threads.length,
        threads: threads.slice(skip, skip + take),
      }
    },

    /** Story 675: how many comments each page has in a workspace, for whoever takes part. */
    async counts(principal: Principal, workspaceKey: string | undefined) {
      const workspace = await workspaceNamed(workspaceKey)
      if (!workspace || !(await takesPart(workspace, principal)))
        throw new CommentRefused(404, 'There is no such workspace.')
      return Object.fromEntries(await comments.countsIn(workspace.id))
    },

    /** Where a thread is, for a link that opens it. */
    async find(principal: Principal, id: string) {
      const place = await openThread(principal, await comments.thread(id), { reading: true })
      return {
        page: { key: place.node.key, name: place.node.name },
        workspace: workspaceView(place.workspace),
        ...(onItem(place)
          ? await opensAt(principal, place.workspace, place.thread.changeId)
          : { opens: 'page' as const }),
        thread: (await viewsOf(principal, place, [place.thread]))[0] as ThreadView,
      }
    },

    /** People whose handle or name has `query` in it who can be mentioned here. */
    async people(
      principal: Principal,
      at: { page: string } | { item: string; kind?: string },
      workspace: string | undefined,
      query: string,
    ) {
      let place: Place
      if ('page' in at) place = await placeOf(principal, at.page, workspace)
      else {
        const here = await rejectionsIn(principal, workspace)
        if (!(await takesPart(here, principal))) throw noThread()
        place = placeOfItem(await itemNamed(principal, here, at), here)
      }
      const wanted = query.trim().toLowerCase()
      const letters = handleTyped(query)
      await giveHandles(db)
      const users = (await new UserRepository(db).all())
        .filter((u) => normaliseUuid(u.key) !== normaliseUuid(principal.id))
        .filter((u) => u.isApproved && u.kind !== 'Api')
        .filter((u) => u.name.toLowerCase().includes(wanted) || u.handle?.includes(letters))
        // Whose handle starts with what was typed first, as it may be typed in full.
        .sort(
          (a, b) =>
            Number(b.handle?.startsWith(letters)) - Number(a.handle?.startsWith(letters)) ||
            a.name.localeCompare(b.name) ||
            String(a.handle).localeCompare(String(b.handle)),
        )
      return (await whoMayOpen(users, place, MAX_PEOPLE)).map((u) => ({
        key: normaliseUuid(u.key),
        name: u.name,
        handle: u.handle,
      }))
    },

    async start(
      principal: Principal,
      ref: string,
      workspace: string | undefined,
      said: { text?: unknown; property?: unknown; culture?: unknown; mentions?: unknown },
    ): Promise<ThreadView> {
      const place = await placeOf(principal, ref, workspace)
      if (place.workspace?.changeOnly) throw new CommentRefused(409, NOT_A_WORKSPACE)
      const words = textOf(said.text)
      let property: string | null = null
      let languageId: number | null = null
      if (typeof said.property === 'string' && said.property) {
        const found = (await propertiesOf(place)).find((p) => p.alias === said.property)
        if (!found)
          throw new CommentRefused(400, `"${place.node.name}" has no property "${said.property}".`)
        property = found.alias
        if (found.variesByCulture) {
          const language =
            typeof said.culture === 'string'
              ? await db.q
                  .selectFrom('language')
                  .select('id')
                  .where('iso_code', '=', said.culture)
                  .executeTakeFirst()
              : undefined
          if (!language)
            throw new CommentRefused(
              400,
              `"${found.name || found.alias}" has a value in each language: say which one.`,
            )
          languageId = Number(language.id)
        }
      }
      const { text, mentions } = await wordsOf(principal, words, said.mentions, place)
      const told = toldOf(principal.id, mentions)
      const made = await comments.start({
        nodeId: place.node.id,
        workspaceId: place.workspace?.id ?? null,
        property,
        languageId,
        author: author(principal),
        text,
        told,
      })
      await email(principal, place, made.comment, text, told)
      return threadNow(principal, made.thread)
    },

    async reply(
      principal: Principal,
      id: string,
      said: { text?: unknown; mentions?: unknown },
    ): Promise<ThreadView> {
      const place = await openThread(principal, await comments.thread(id))
      const words = textOf(said.text)
      const { text, mentions } = await wordsOf(principal, words, said.mentions, place)
      if (onItem(place)) {
        await sayOnItem(principal, place, text, mentions)
        return threadNow(principal, id)
      }
      const told = toldOf(principal.id, mentions, place.thread)
      // Someone who wrote here and can't open it any more hears nothing of it.
      const hearing = await reachableOf(told, place)
      const comment = await comments.reply(place.thread.id, author(principal), text, hearing)
      await email(principal, place, comment, text, hearing)
      return threadNow(principal, id)
    },

    async edit(
      principal: Principal,
      commentId: string,
      said: { text?: unknown; mentions?: unknown },
    ): Promise<ThreadView> {
      const place = await openThread(principal, await comments.threadOf(commentId))
      const comment = place.thread.comments.find((c) => c.id === commentId.toLowerCase())
      if (!comment) throw noThread()
      if (!isAuthor(principal, comment))
        throw new CommentRefused(403, 'Only its author can change a comment.')
      const words = textOf(said.text)
      const { text, mentions } = await wordsOf(principal, words, said.mentions, place, comment)
      await comments.edit(comment.id, text, mentions)
      const before = new Set(comment.mentions.map((m) => m.key))
      const added = mentions.filter((m) => !before.has(m.userKey))
      await email(
        principal,
        place,
        comment.id,
        text,
        added.map((m) => ({ ...m, reason: 'mention' })),
      )
      return threadNow(principal, place.thread.id)
    },

    async resolve(principal: Principal, id: string, resolved: boolean): Promise<ThreadView> {
      const { thread } = await openThread(principal, await comments.thread(id))
      if (thread.item)
        throw new CommentRefused(409, 'A rejection is resolved by accepting the item.')
      if (Boolean(thread.resolvedAt) !== resolved)
        await comments.setResolved(thread.id, resolved ? principal.id : null)
      return threadNow(principal, id)
    },

    /** Deletes a comment, or a thread whose every comment is theirs; an administrator, any. */
    async remove(principal: Principal, id: string): Promise<void> {
      const thread = await comments.thread(id)
      if (thread) {
        await openThread(principal, thread)
        if (!principal.isAdmin && !thread.comments.every((c) => isAuthor(principal, c)))
          throw new CommentRefused(403, 'Others wrote here: you can delete your own comments.')
        return comments.removeThread(thread.id)
      }
      const place = await openThread(principal, await comments.threadOf(id))
      const comment = place.thread.comments.find((c) => c.id === id.toLowerCase())
      if (!comment) throw noThread()
      if (!principal.isAdmin && !isAuthor(principal, comment))
        throw new CommentRefused(403, 'You can delete your own comments.')
      return comments.removeComment(comment.id)
    },

    /**
     * What mentions someone or answers them, newest first, of the pages they can still open:
     * what they have yet to read, unless `which` asks for what they have, or both.
     */
    async unread(
      principal: Principal,
      which: 'all' | 'read' | 'unread' = 'unread',
    ): Promise<UnreadView[]> {
      const found = await comments.toldTo(principal.id, which)
      const open = new Map<string, boolean>()
      const out: UnreadView[] = []
      for (const item of found) {
        const at = `${item.item ? idOf(item.item) : item.page.key}|${item.workspace?.id ?? ''}`
        if (!open.has(at)) {
          const workspace = item.workspace ? await workspaces.byId(item.workspace.id) : undefined
          open.set(
            at,
            // Its workspace discarded, what was said of it is gone too.
            (!item.item || workspace !== undefined) &&
              (await mayWrite(principal, { item: item.item, workspace, key: item.page.key })),
          )
        }
        if (!open.get(at)) continue
        out.push({
          key: item.id,
          thread: item.threadId,
          reason: item.reason,
          item: item.item,
          page: item.item ? { key: item.item.key, name: item.item.name } : item.page,
          workspace: item.workspace ? { key: item.workspace.key, name: item.workspace.name } : null,
          property: item.property,
          culture: item.culture,
          by: item.author,
          text: excerptOf(item.text),
          at: item.at.toISOString(),
          read: item.read,
        })
      }
      return out
    },

    markRead: (principal: Principal, thread?: string): Promise<number> =>
      comments.markRead(principal.id, thread?.toLowerCase()),

    wantsEmail: async (principal: Principal): Promise<boolean> =>
      (await comments.emailed([principal.id])).length > 0,

    setEmail: (principal: Principal, on: boolean): Promise<void> =>
      comments.setEmailed(principal.id, on),

    /**
     * The thread an e-mail about a comment opens, or why it is not sent: it was deleted or
     * read since, or its reader can't open the page any more.
     */
    async emailing(
      userKey: string,
      commentId: string | null,
    ): Promise<{ thread: string; rejection: boolean } | { skip: string }> {
      const thread = commentId ? await comments.threadOf(commentId) : undefined
      if (!thread) return { skip: 'The comment was deleted.' }
      if (!(await comments.unreadOf(userKey)).some((item) => item.id === commentId))
        return { skip: 'The comment was already read.' }
      const user = await new UserRepository(db).byKey(userKey)
      const principal = user ? await principalFor(user) : undefined
      const opened = principal
        ? await openThread(principal, thread).catch((error) => {
            if (error instanceof CommentRefused) return undefined
            throw error
          })
        : undefined
      return opened
        ? { thread: thread.id, rejection: thread.item !== null }
        : { skip: 'The user can no longer see the page.' }
    },
  }
}
