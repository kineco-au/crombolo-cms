/**
 * Comments on a page (story 583): who may read and write them, who can be mentioned, and who
 * hears of one. Everything that takes or answers a comment goes through here: the back
 * office, the remote protocol and the Inbox. docs/comments.md.
 */
import { hasSection, type Principal } from '@crombolo/api-management/domain'
import { AuthService, AuthStore } from '@crombolo/auth'
import { hasPathAccess, normaliseUuid, ObjectTypes, permissionsForPath } from '@crombolo/core'
import {
  ContentNotificationRepository,
  ContentTypeRepository,
  type Db,
  DocumentRepository,
  type DocumentRepositoryOptions,
  describeRefFailure,
  type PageComment,
  PageCommentRepository,
  type PageCommentThread,
  resolveNodeRef,
  type Told,
  type UserRecord,
  UserRepository,
  type Workspace,
  WorkspaceRepository,
} from '@crombolo/data'
import { createNodeLookup } from './access.ts'
import { DIGEST_DELAY_MS } from './content-notifications.ts'
import { type MergedThread, mergedThreads } from './page-changes.ts'
import { COMMENT_MENTION, COMMENT_REPLY } from './page-comment-actions.ts'
import { principalOf } from './principal.ts'
import { approverIn } from './workspace-approvers.ts'
import { mayUse } from './workspaces.ts'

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
  mentions: Array<{ key: string; name: string }>
  /** What the person asking may do with it. */
  mayEdit: boolean
  mayDelete: boolean
}

export interface ThreadView {
  id: string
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

export interface UnreadView {
  key: string
  thread: string
  reason: 'mention' | 'reply'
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
}

interface Place {
  node: { id: number; key: string; name: string }
  workspace: Workspace | undefined
}

export type PageComments = ReturnType<typeof createPageComments>

export const excerptOf = (text: string) => {
  const line = text.replace(/\s+/g, ' ').trim()
  return line.length > EXCERPT ? `${line.slice(0, EXCERPT - 1)}…` : line
}

export function createPageComments({ db, repository, canSend }: PageCommentsOptions) {
  const comments = new PageCommentRepository(db)
  const workspaces = new WorkspaceRepository(db)
  const lookup = createNodeLookup(db)
  const auth = new AuthService(new AuthStore(db))

  const gone = () => new CommentRefused(404, 'There is no such page.')
  const noThread = () => new CommentRefused(404, 'There is no such comment.')

  async function mayReadPage(principal: Principal, key: string): Promise<boolean> {
    if (!hasSection(principal, 'site')) return false
    const found = (await lookup.documents([key])).get(normaliseUuid(key))
    return (
      found !== undefined &&
      // In the recycle bin its comments wait with it, and nobody is told of them.
      !found.trashed &&
      hasPathAccess(principal.startNodes.document, found.chain, false) &&
      permissionsForPath(principal.groups, found.chain).has('Umb.Document.Read')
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
    (!workspace || (await takesPart(workspace, principal))) && (await mayReadPage(principal, key))

  /** The workspace a header names: none for Main, and for a person's own, which only they see. */
  async function workspaceNamed(key: string | undefined): Promise<Workspace | undefined> {
    if (!key || key.toLowerCase() === 'mine' || key.toLowerCase() === 'main') return undefined
    const found = /^[0-9a-f-]{36}$/i.test(key) ? await workspaces.byKey(key) : undefined
    if (found?.state !== 'open') throw new CommentRefused(404, 'There is no such workspace.')
    return found.personal ? undefined : found
  }

  async function placeOf(
    principal: Principal,
    ref: string,
    workspaceKey: string | undefined,
  ): Promise<Place> {
    const workspace = await workspaceNamed(workspaceKey)
    if (workspace && !(await takesPart(workspace, principal)))
      throw new CommentRefused(404, 'There is no such workspace.')
    const resolved = await resolveNodeRef(db, [ObjectTypes.Document], ref)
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
    return { node: { id: node.id, key: node.key, name: node.text ?? node.key }, workspace }
  }

  /** A thread someone may open, with where it is. */
  async function openThread(
    principal: Principal,
    thread: PageCommentThread | undefined,
  ): Promise<{ thread: PageCommentThread } & Place> {
    if (!thread) throw noThread()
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
      workspace,
    }
  }

  async function propertiesOf({ node, workspace }: Place) {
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

  const commentView = (principal: Principal, comment: PageComment): CommentView => ({
    id: comment.id,
    author: comment.author,
    text: comment.text,
    at: comment.createdAt.toISOString(),
    editedAt: comment.editedAt?.toISOString() ?? null,
    mentions: comment.mentions,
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
    return threads.map((t) => ({
      id: t.id,
      property: t.property
        ? { alias: t.property, name: names.get(t.property) ?? t.property }
        : null,
      culture: t.culture,
      resolved: t.resolvedAt ? { by: t.resolvedBy, at: t.resolvedAt.toISOString() } : null,
      comments: t.comments.map((c) => commentView(principal, c)),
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
      if (principal && (await mayOpen(principal, place.node.key, place.workspace))) found.push(user)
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

  /** The keys of those mentioned, each by key, sign-in name or e-mail; refuses who can't open it. */
  async function mentioned(asked: unknown, place: Place): Promise<string[]> {
    if (asked === undefined || asked === null) return []
    if (!Array.isArray(asked) || asked.length > 50 || asked.some((a) => typeof a !== 'string'))
      throw new CommentRefused(400, 'Mentions are a list of people.')
    if (asked.length === 0) return []
    const users = new UserRepository(db)
    const found = new Map<string, UserRecord>()
    for (const ref of asked as string[]) {
      const user = /^[0-9a-f-]{36}$/i.test(ref)
        ? await users.byKey(ref)
        : ((await users.byUserName(ref)) ?? (await users.byEmail(ref)))
      // Said alike of nobody and of someone who can't open it, so neither is revealed.
      if (!user || (await whoMayOpen([user], place)).length === 0)
        throw new CommentRefused(400, `"${ref}" can't open this page here, so can't be mentioned.`)
      found.set(normaliseUuid(user.key), user)
    }
    return [...found.keys()]
  }

  /** Who hears of a comment: those it mentions, and everyone else who wrote in the thread. */
  function toldOf(author: string, mentions: readonly string[], thread?: PageCommentThread): Told[] {
    const me = normaliseUuid(author)
    const others = new Set(thread?.comments.map((c) => c.author.key) ?? [])
    return [
      ...mentions
        .filter((key) => key !== me)
        .map((userKey) => ({ userKey, reason: 'mention' as const })),
      ...[...others]
        .filter((key) => key !== me && !mentions.includes(key))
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
          nodeKey: place.node.key,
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

  return {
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
      const resolved = await resolveNodeRef(db, [ObjectTypes.Document], ref)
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
      const place = await openThread(principal, await comments.thread(id))
      return {
        page: { key: place.node.key, name: place.node.name },
        workspace: workspaceView(place.workspace),
        thread: (await viewsOf(principal, place, [place.thread]))[0] as ThreadView,
      }
    },

    /** People whose name has `query` in it who can be mentioned here. */
    async people(principal: Principal, ref: string, workspace: string | undefined, query: string) {
      const place = await placeOf(principal, ref, workspace)
      const wanted = query.trim().toLowerCase()
      const users = (await new UserRepository(db).all())
        .filter((u) => normaliseUuid(u.key) !== normaliseUuid(principal.id))
        .filter((u) => u.isApproved && u.name.toLowerCase().includes(wanted))
        .sort((a, b) => a.name.localeCompare(b.name))
      return (await whoMayOpen(users, place, MAX_PEOPLE)).map((u) => ({
        key: normaliseUuid(u.key),
        name: u.name,
      }))
    },

    async start(
      principal: Principal,
      ref: string,
      workspace: string | undefined,
      said: { text?: unknown; property?: unknown; culture?: unknown; mentions?: unknown },
    ): Promise<ThreadView> {
      const place = await placeOf(principal, ref, workspace)
      const text = textOf(said.text)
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
      const told = toldOf(principal.id, await mentioned(said.mentions, place))
      const made = await comments.start({
        nodeId: place.node.id,
        workspaceId: place.workspace?.id ?? null,
        property,
        languageId,
        author: { key: principal.id, name: principal.name },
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
      const text = textOf(said.text)
      const told = toldOf(principal.id, await mentioned(said.mentions, place), place.thread)
      // Someone who wrote here and can't open it any more hears nothing of it.
      const reachable = new Set(
        (
          await whoMayOpen(await new UserRepository(db).byKeys(told.map((t) => t.userKey)), place)
        ).map((u) => normaliseUuid(u.key)),
      )
      const hearing = told.filter((t) => reachable.has(t.userKey))
      const author = { key: principal.id, name: principal.name }
      const comment = await comments.reply(place.thread.id, author, text, hearing)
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
      const text = textOf(said.text)
      const before = comment.mentions.map((m) => m.key)
      const mentions =
        said.mentions === undefined
          ? before
          : (await mentioned(said.mentions, place)).filter((k) => k !== normaliseUuid(principal.id))
      await comments.edit(comment.id, text, mentions)
      const added = mentions.filter((m) => !before.includes(m))
      await email(
        principal,
        place,
        comment.id,
        text,
        added.map((userKey) => ({ userKey, reason: 'mention' })),
      )
      return threadNow(principal, place.thread.id)
    },

    async resolve(principal: Principal, id: string, resolved: boolean): Promise<ThreadView> {
      const { thread } = await openThread(principal, await comments.thread(id))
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
        const at = `${item.page.key}|${item.workspace?.id ?? ''}`
        if (!open.has(at)) {
          const workspace = item.workspace ? await workspaces.byId(item.workspace.id) : undefined
          open.set(at, await mayOpen(principal, item.page.key, workspace))
        }
        if (!open.get(at)) continue
        out.push({
          key: item.id,
          thread: item.threadId,
          reason: item.reason,
          page: item.page,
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
    ): Promise<{ thread: string } | { skip: string }> {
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
      return opened ? { thread: thread.id } : { skip: 'The user can no longer see the page.' }
    },
  }
}
