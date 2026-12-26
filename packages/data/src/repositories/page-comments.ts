/**
 * Comments on a page (story 583): threads on it or one of its properties, each held by the
 * workspace it was written in, null for Main; and, story 849, on any item of a workspace that an
 * approver rejected, one an item. Who may do what is the caller's to decide. docs/comments.md.
 */
import { normaliseUuid } from '@crombolo/core'
import { inboxChanged } from '../cluster.ts'
import type { Db } from '../database.ts'
import { DbDate } from '../dialect.ts'
import { wordsNow } from '../handles.ts'
import { nodeOfItem, threadNotes } from '../rejection-notes.ts'

export interface CommentPerson {
  key: string
  name: string
}

/** Someone a comment mentions, and what they are mentioned by now. */
export interface MentionedPerson extends CommentPerson {
  handle: string | null
}

export interface PageComment {
  id: string
  author: CommentPerson
  /** With the handles that those it mentions have now. */
  text: string
  createdAt: Date
  editedAt: Date | null
  /** The people it mentions, each with the handle its text did it by when written. */
  mentions: Array<MentionedPerson & { written: string | null }>
}

/** An item of a workspace, as its marks name it. */
export interface ThreadItem {
  kind: string
  key: string
  name: string
}

export interface PageCommentThread {
  id: string
  /** The page it is on; 0 for a rejection of anything else. */
  nodeId: number
  /** Story 849: the item whose rejection it is about; null for a comment on a page. */
  item: ThreadItem | null
  workspaceId: number | null
  /** Null for a thread on the page itself. */
  property: string | null
  /** The language of a property that varies by it. */
  culture: string | null
  createdAt: Date
  resolvedAt: Date | null
  resolvedBy: CommentPerson | null
  /** Story 675: the change its workspace's merge made, once merged; read only from then. */
  changeId: string | null
  /** Oldest first. */
  comments: PageComment[]
}

/** Why someone hears of a comment: it names them, or it answers a thread they wrote in. */
export type ToldReason = 'mention' | 'reply'

export interface Told {
  userKey: string
  reason: ToldReason
  /** The handle its text mentions them by, where it does (story 869). */
  handle?: string | null
}

/** Someone a comment mentions, and the handle its text does it by. */
export type Mention = Pick<Told, 'userKey' | 'handle'>

/** A comment someone has yet to read. */
export interface UnreadComment {
  id: string
  threadId: string
  reason: ToldReason
  author: CommentPerson
  text: string
  at: Date
  /** The page, or the item rejected. */
  page: { key: string; name: string }
  /** Story 849: the item whose rejection it is about. */
  item: ThreadItem | null
  workspace: { id: number; key: string; name: string } | null
  property: string | null
  culture: string | null
  read: boolean
}

const itemOf = (row: Record<string, unknown>): ThreadItem | null =>
  row.item_kind
    ? { kind: String(row.item_kind), key: String(row.item_key), name: String(row.item_name) }
    : null

const same = (a: string, b: string) => normaliseUuid(a) === normaliseUuid(b)

export class PageCommentRepository {
  #db: Db

  constructor(db: Db) {
    this.#db = db
  }

  async #people(keys: readonly string[]): Promise<Map<string, MentionedPerson>> {
    const wanted = [...new Set(keys.map(normaliseUuid))]
    if (wanted.length === 0) return new Map()
    const rows = await this.#db.q
      .selectFrom('user_account')
      .select(['key', 'user_name', 'handle'])
      .where('key', 'in', wanted)
      .execute()
    return new Map(
      rows.map((row) => {
        const key = normaliseUuid(String(row.key))
        return [key, { key, name: String(row.user_name), handle: row.handle ?? null }]
      }),
    )
  }

  async #hydrate(rows: Array<Record<string, unknown>>): Promise<PageCommentThread[]> {
    if (rows.length === 0) return []
    const comments = await this.#db.q
      .selectFrom('page_comment')
      .selectAll()
      .where(
        'thread_id',
        'in',
        rows.map((row) => String(row.id)),
      )
      .orderBy('created_at')
      .orderBy('id')
      .execute()
    const told =
      comments.length > 0
        ? await this.#db.q
            .selectFrom('page_comment_told')
            .select(['comment_id', 'user_key', 'handle'])
            .where('reason', '=', 'mention')
            .where(
              'comment_id',
              'in',
              comments.map((c) => String(c.id)),
            )
            .execute()
        : []
    const words = await wordsNow(
      this.#db,
      comments.map((c) => ({ id: String(c.id), text: String(c.text) })),
    )
    const people = await this.#people([
      ...told.map((t) => String(t.user_key)),
      ...rows.flatMap((row) => (row.resolved_by ? [String(row.resolved_by)] : [])),
    ])
    const person = (key: string): MentionedPerson =>
      people.get(normaliseUuid(key)) ?? { key: normaliseUuid(key), name: 'Someone', handle: null }
    const named = (key: string): CommentPerson => ({
      key: normaliseUuid(key),
      name: person(key).name,
    })
    return rows.map((row) => ({
      id: String(row.id),
      nodeId: Number(row.node_id),
      item: itemOf(row),
      workspaceId: row.workspace_id === null ? null : Number(row.workspace_id),
      property: row.property_alias === null ? null : String(row.property_alias),
      culture: row.iso_code ? String(row.iso_code) : null,
      createdAt: DbDate.fromDb(row.created_at) ?? new Date(0),
      resolvedAt: DbDate.fromDb(row.resolved_at) ?? null,
      resolvedBy: row.resolved_by ? named(String(row.resolved_by)) : null,
      changeId: row.change_id ? String(row.change_id) : null,
      comments: comments
        .filter((c) => String(c.thread_id) === String(row.id))
        .map((c) => ({
          id: String(c.id),
          author: { key: normaliseUuid(String(c.author_key)), name: String(c.author_name) },
          text: words.get(String(c.id)) ?? String(c.text),
          createdAt: DbDate.fromDb(c.created_at) ?? new Date(0),
          editedAt: DbDate.fromDb(c.edited_at) ?? null,
          mentions: told
            .filter((t) => String(t.comment_id) === String(c.id))
            .map((t) => ({ ...person(String(t.user_key)), written: t.handle ?? null })),
        })),
    }))
  }

  #threads() {
    return this.#db.q
      .selectFrom('page_comment_thread as t')
      .leftJoin('language as l', 'l.id', 't.language_id')
      .selectAll('t')
      .select('l.iso_code')
  }

  /** A page's threads in one workspace, or Main, oldest first. */
  async ofPage(nodeId: number, workspaceId: number | null): Promise<PageCommentThread[]> {
    const rows = await this.#threads()
      .where('t.node_id', '=', nodeId)
      .where('t.workspace_id', workspaceId === null ? 'is' : '=', workspaceId)
      .orderBy('t.created_at')
      .orderBy('t.id')
      .execute()
    return this.#hydrate(rows)
  }

  /** Story 849: every thread in a workspace, oldest first. */
  async inWorkspace(workspaceId: number): Promise<PageCommentThread[]> {
    await threadNotes(this.#db, workspaceId)
    const rows = await this.#threads()
      .where('t.workspace_id', '=', workspaceId)
      .orderBy('t.created_at')
      .orderBy('t.id')
      .execute()
    return this.#hydrate(rows)
  }

  /** Story 849: each rejection's note put in its item's thread, where a server before wrote it. */
  adoptNotes = (workspaceId: number): Promise<void> => threadNotes(this.#db, workspaceId)

  /** Story 849: the thread on an item's rejection, if anyone wrote of it. */
  async ofItem(
    workspaceId: number,
    item: Pick<ThreadItem, 'kind' | 'key'>,
  ): Promise<PageCommentThread | undefined> {
    const rows = await this.#threads()
      .where('t.workspace_id', '=', workspaceId)
      .where('t.item_kind', '=', item.kind)
      .where('t.item_key', '=', item.key)
      .execute()
    return (await this.#hydrate(rows))[0]
  }

  async thread(id: string): Promise<PageCommentThread | undefined> {
    const rows = await this.#threads().where('t.id', '=', id.toLowerCase()).execute()
    return (await this.#hydrate(rows))[0]
  }

  /** The thread a comment is in. */
  async threadOf(commentId: string): Promise<PageCommentThread | undefined> {
    const row = await this.#db.q
      .selectFrom('page_comment')
      .select('thread_id')
      .where('id', '=', commentId.toLowerCase())
      .executeTakeFirst()
    return row ? this.thread(String(row.thread_id)) : undefined
  }

  async #add(tx: Db, threadId: string, author: CommentPerson, text: string, told: readonly Told[]) {
    const id = crypto.randomUUID()
    await tx.q
      .insertInto('page_comment')
      .values({
        id,
        thread_id: threadId,
        author_key: normaliseUuid(author.key),
        author_name: author.name.slice(0, 255),
        text,
        created_at: DbDate.toDb(new Date()),
        edited_at: null,
      })
      .execute()
    await this.#tell(tx, id, told)
    return id
  }

  async #tell(tx: Db, commentId: string, told: readonly Told[]) {
    for (const { userKey, reason, handle = null } of told)
      await tx.q
        .insertInto('page_comment_told')
        .values({
          comment_id: commentId,
          user_key: normaliseUuid(userKey),
          reason,
          handle,
          read_at: null,
        })
        .onConflict((oc) => oc.columns(['comment_id', 'user_key']).doUpdateSet({ reason, handle }))
        .execute()
  }

  async start(input: {
    nodeId: number
    workspaceId: number | null
    property: string | null
    languageId: number | null
    author: CommentPerson
    text: string
    told: readonly Told[]
  }): Promise<{ thread: string; comment: string }> {
    const thread = crypto.randomUUID()
    const comment = await this.#db.transaction(async (tx) => {
      await tx.q
        .insertInto('page_comment_thread')
        .values({
          id: thread,
          node_id: input.nodeId,
          workspace_id: input.workspaceId,
          property_alias: input.property,
          language_id: input.languageId,
          created_at: DbDate.toDb(new Date()),
          resolved_at: null,
          resolved_by: null,
        })
        .execute()
      const id = await this.#add(tx, thread, input.author, input.text, input.told)
      await inboxChanged(tx)
      return id
    })
    return { thread, comment }
  }

  /**
   * Story 849: a comment on an item's rejection, in its one thread, started or opened again
   * where it must be. The first a rejecting approver writes is their mark's note.
   */
  async onRejection(input: {
    workspaceId: number
    item: ThreadItem
    author: CommentPerson
    text: string
    told: readonly Told[]
  }): Promise<{ thread: string; comment: string }> {
    const { workspaceId, item } = input
    return this.#db.transaction(async (tx) => {
      await threadNotes(tx, workspaceId)
      await tx.q
        .insertInto('page_comment_thread')
        .values({
          id: crypto.randomUUID(),
          node_id: await nodeOfItem(tx, item, workspaceId),
          workspace_id: workspaceId,
          property_alias: null,
          language_id: null,
          item_kind: item.kind,
          item_key: item.key,
          item_name: item.name.slice(0, 255),
          created_at: DbDate.toDb(new Date()),
          resolved_at: null,
          resolved_by: null,
        })
        .onConflict((oc) => oc.columns(['workspace_id', 'item_kind', 'item_key']).doNothing())
        .execute()
      const own = new PageCommentRepository(tx)
      const thread = (await own.ofItem(workspaceId, item))?.id as string
      const comment = await this.#add(tx, thread, input.author, input.text, input.told)
      await own.#read(input.author.key, thread)
      await noteFrom(tx, workspaceId, item, input.author.key, { id: comment, text: input.text })
      await inboxChanged(tx)
      return { thread, comment }
    })
  }

  /** Story 849: resolves a workspace's rejection threads on these items, or opens them again. */
  async setItemsResolved(
    workspaceId: number,
    items: ReadonlyArray<Pick<ThreadItem, 'kind' | 'key'>>,
    by: string | null,
  ): Promise<void> {
    for (const item of items) {
      const thread = await this.ofItem(workspaceId, item)
      if (thread && !thread.changeId && Boolean(thread.resolvedAt) !== (by !== null))
        await this.setResolved(thread.id, by)
    }
  }

  /** Answers a thread; what its author had yet to read of it is read. */
  async reply(
    threadId: string,
    author: CommentPerson,
    text: string,
    told: readonly Told[],
  ): Promise<string> {
    return this.#db.transaction(async (tx) => {
      const own = new PageCommentRepository(tx)
      const thread = await own.thread(threadId)
      if (thread?.item && thread.workspaceId !== null) await threadNotes(tx, thread.workspaceId)
      const id = await this.#add(tx, threadId, author, text, told)
      if (thread?.item && thread.workspaceId !== null)
        await noteFrom(tx, thread.workspaceId, thread.item, author.key, { id, text })
      await own.#read(author.key, threadId)
      await inboxChanged(tx)
      return id
    })
  }

  /** Changes a comment's words; `mentions` are all it names now, the new ones told. */
  async edit(commentId: string, text: string, mentions: readonly Mention[]): Promise<void> {
    await this.#db.transaction(async (tx) => {
      await tx.q
        .updateTable('page_comment')
        .set({ text, edited_at: DbDate.toDb(new Date()) })
        .where('id', '=', commentId)
        .execute()
      await tx.q
        .updateTable('workspace_mark')
        .set({ note: text })
        .where('comment_id', '=', commentId)
        .execute()
      const before = await tx.q
        .selectFrom('page_comment_told')
        .select('user_key')
        .where('comment_id', '=', commentId)
        .where('reason', '=', 'mention')
        .execute()
      const gone = before
        .map((row) => String(row.user_key))
        .filter((key) => !mentions.some((m) => same(m.userKey, key)))
      if (gone.length > 0)
        await tx.q
          .deleteFrom('page_comment_told')
          .where('comment_id', '=', commentId)
          .where('user_key', 'in', gone)
          .execute()
      await this.#tell(
        tx,
        commentId,
        mentions.map((mention) => ({ ...mention, reason: 'mention' })),
      )
      await inboxChanged(tx)
    })
  }

  /** Deletes a comment, and its thread with the last of them. */
  async removeComment(commentId: string): Promise<void> {
    await this.#db.transaction(async (tx) => {
      const thread = await new PageCommentRepository(tx).threadOf(commentId)
      if (!thread) return
      if (thread.comments.length === 1) await dropThreads(tx, [thread.id])
      else {
        await dropNotes(tx, [commentId])
        await tx.q.deleteFrom('page_comment_told').where('comment_id', '=', commentId).execute()
        await tx.q.deleteFrom('page_comment').where('id', '=', commentId).execute()
      }
      await inboxChanged(tx)
    })
  }

  async removeThread(threadId: string): Promise<void> {
    await this.#db.transaction(async (tx) => {
      await dropThreads(tx, [threadId])
      await inboxChanged(tx)
    })
  }

  /** Resolves a thread, or opens it again when `by` is null. */
  async setResolved(threadId: string, by: string | null): Promise<void> {
    await this.#db.transaction(async (tx) => {
      await tx.q
        .updateTable('page_comment_thread')
        .set({
          resolved_at: by === null ? null : DbDate.toDb(new Date()),
          resolved_by: by === null ? null : normaliseUuid(by),
        })
        .where('id', '=', threadId)
        .execute()
      await inboxChanged(tx)
    })
  }

  /** What someone has yet to read, newest first. */
  async unreadOf(userKey: string): Promise<UnreadComment[]> {
    return this.toldTo(userKey, 'unread')
  }

  /** What someone was told of, newest first: all, or only what they have or have not read. */
  async toldTo(userKey: string, which: 'all' | 'read' | 'unread'): Promise<UnreadComment[]> {
    const rows = await this.#db.q
      .selectFrom('page_comment_told as r')
      .innerJoin('page_comment as c', 'c.id', 'r.comment_id')
      .innerJoin('page_comment_thread as t', 't.id', 'c.thread_id')
      .leftJoin('node as n', 'n.id', 't.node_id')
      .leftJoin('workspace as w', 'w.id', 't.workspace_id')
      .leftJoin('language as l', 'l.id', 't.language_id')
      .select([
        'c.id',
        'c.thread_id',
        'c.author_key',
        'c.author_name',
        'c.text',
        'c.created_at',
        'r.reason',
        'r.read_at',
        'n.unique_id',
        'n.text as page_name',
        't.workspace_id',
        't.property_alias',
        't.item_kind',
        't.item_key',
        't.item_name',
        'w.key as workspace_key',
        'w.name as workspace_name',
        'l.iso_code',
      ])
      .where('r.user_key', '=', normaliseUuid(userKey))
      .where((eb) => eb.or([eb('n.id', 'is not', null), eb('t.item_kind', 'is not', null)]))
      .$if(which === 'unread', (q) => q.where('r.read_at', 'is', null))
      .$if(which === 'read', (q) => q.where('r.read_at', 'is not', null))
      .orderBy('c.created_at', 'desc')
      .orderBy('c.id')
      .execute()
    const words = await wordsNow(
      this.#db,
      rows.map((row) => ({ id: String(row.id), text: String(row.text) })),
    )
    return rows.map((row) => ({
      id: String(row.id),
      threadId: String(row.thread_id),
      reason: String(row.reason) as ToldReason,
      author: { key: normaliseUuid(String(row.author_key)), name: String(row.author_name) },
      text: words.get(String(row.id)) ?? String(row.text),
      at: DbDate.fromDb(row.created_at) ?? new Date(0),
      page: row.unique_id
        ? { key: normaliseUuid(String(row.unique_id)), name: String(row.page_name ?? '') }
        : { key: String(row.item_key), name: String(row.item_name) },
      item: itemOf(row),
      workspace:
        row.workspace_id === null
          ? null
          : {
              id: Number(row.workspace_id),
              key: normaliseUuid(String(row.workspace_key)),
              name: String(row.workspace_name),
            },
      property: row.property_alias === null ? null : String(row.property_alias),
      culture: row.iso_code ? String(row.iso_code) : null,
      read: row.read_at !== null,
    }))
  }

  /** Which comments of these threads someone was told of and has yet to read. */
  async unreadIn(userKey: string, threadIds: readonly string[]): Promise<Set<string>> {
    if (threadIds.length === 0) return new Set()
    const rows = await this.#db.q
      .selectFrom('page_comment_told as r')
      .innerJoin('page_comment as c', 'c.id', 'r.comment_id')
      .select('c.id')
      .where('r.user_key', '=', normaliseUuid(userKey))
      .where('r.read_at', 'is', null)
      .where('c.thread_id', 'in', [...threadIds])
      .execute()
    return new Set(rows.map((row) => String(row.id)))
  }

  async #read(userKey: string, threadId?: string): Promise<number> {
    const rows = await this.#db.q
      .updateTable('page_comment_told')
      .set({ read_at: DbDate.toDb(new Date()) })
      .where('user_key', '=', normaliseUuid(userKey))
      .where('read_at', 'is', null)
      .$if(threadId !== undefined, (q) =>
        q.where('comment_id', 'in', (eb) =>
          eb
            .selectFrom('page_comment')
            .select('id')
            .where('thread_id', '=', threadId as string),
        ),
      )
      .returning('comment_id')
      .execute()
    return rows.length
  }

  /** Marks what someone was told of as read, in one thread or all; answers how many. */
  async markRead(userKey: string, threadId?: string): Promise<number> {
    return this.#db.transaction(async (tx) => {
      const read = await new PageCommentRepository(tx).#read(userKey, threadId)
      if (read > 0) await inboxChanged(tx)
      return read
    })
  }

  /** Story 675: how many comments each page has in a workspace, by the page's key. */
  async countsIn(workspaceId: number): Promise<Map<string, number>> {
    const rows = await this.#db.q
      .selectFrom('page_comment as c')
      .innerJoin('page_comment_thread as t', 't.id', 'c.thread_id')
      .innerJoin('node as n', 'n.id', 't.node_id')
      .select((eb) => ['n.unique_id', eb.fn.countAll().as('comments')])
      .where('t.workspace_id', '=', workspaceId)
      .groupBy('n.unique_id')
      .execute()
    return new Map(rows.map((row) => [normaliseUuid(String(row.unique_id)), Number(row.comments)]))
  }

  /** Story 675: a page's threads kept from the merges into it, each with its change. */
  async mergedOf(nodeId: number, changeIds?: readonly string[]): Promise<PageCommentThread[]> {
    if (changeIds?.length === 0) return []
    const rows = await this.#threads()
      .where('t.node_id', '=', nodeId)
      .where('t.change_id', 'is not', null)
      .$if(changeIds !== undefined, (q) => q.where('t.change_id', 'in', [...(changeIds ?? [])]))
      .orderBy('t.created_at')
      .orderBy('t.id')
      .execute()
    return this.#hydrate(rows)
  }

  /** Story 675: how many threads each of a page's merges kept, by its change. */
  async mergedCounts(nodeId: number): Promise<Map<string, number>> {
    const rows = await this.#db.q
      .selectFrom('page_comment_thread')
      .select((eb) => ['change_id', eb.fn.countAll().as('threads')])
      .where('node_id', '=', nodeId)
      .where('change_id', 'is not', null)
      .groupBy('change_id')
      .execute()
    return new Map(rows.map((row) => [String(row.change_id), Number(row.threads)]))
  }

  /** Those of `userKeys` who asked for an e-mail when they are told of a comment. */
  async emailed(userKeys: readonly string[]): Promise<string[]> {
    if (userKeys.length === 0) return []
    const rows = await this.#db.q
      .selectFrom('page_comment_email')
      .select('user_key')
      .where('user_key', 'in', userKeys.map(normaliseUuid))
      .execute()
    return rows.map((row) => normaliseUuid(String(row.user_key)))
  }

  async setEmailed(userKey: string, on: boolean): Promise<void> {
    const user_key = normaliseUuid(userKey)
    if (on)
      await this.#db.q
        .insertInto('page_comment_email')
        .values({ user_key })
        .onConflict((oc) => oc.column('user_key').doNothing())
        .execute()
    else
      await this.#db.q.deleteFrom('page_comment_email').where('user_key', '=', user_key).execute()
  }
}

/** Story 849: a rejection with no note takes the first comment its approver writes as its note. */
async function noteFrom(
  tx: Db,
  workspaceId: number,
  item: Pick<ThreadItem, 'kind' | 'key'>,
  author: string,
  comment: { id: string; text: string },
): Promise<void> {
  await tx.q
    .updateTable('workspace_mark')
    .set({ note: comment.text, comment_id: comment.id })
    .where('workspace_id', '=', workspaceId)
    .where('item_kind', '=', item.kind)
    .where('item_key', '=', item.key)
    .where('mark', '=', 'rejected')
    .where('marked_by', '=', normaliseUuid(author))
    .where('comment_id', 'is', null)
    .execute()
}

/** Story 849: a rejection's note goes with the comment it is. */
async function dropNotes(tx: Db, commentIds: readonly string[]): Promise<void> {
  if (commentIds.length === 0) return
  await tx.q
    .updateTable('workspace_mark')
    .set({ note: null, comment_id: null })
    .where('comment_id', 'in', [...commentIds])
    .execute()
}

async function dropThreads(tx: Db, ids: readonly string[]): Promise<void> {
  if (ids.length === 0) return
  const comments = () =>
    tx.q
      .selectFrom('page_comment')
      .select('id')
      .where('thread_id', 'in', [...ids])
  await dropNotes(
    tx,
    (await comments().execute()).map((row) => String(row.id)),
  )
  await tx.q.deleteFrom('page_comment_told').where('comment_id', 'in', comments()).execute()
  await tx.q
    .deleteFrom('page_comment')
    .where('thread_id', 'in', [...ids])
    .execute()
  await tx.q
    .deleteFrom('page_comment_thread')
    .where('id', 'in', [...ids])
    .execute()
}

/**
 * Story 675: a merged workspace's threads kept, read only: those still open closed by who
 * merged it, what nobody read of them read, and each named with the change the merge made.
 */
export async function keepMergedComments(
  tx: Db,
  workspaceIds: readonly number[],
  changeId: string,
  by: string | null,
): Promise<void> {
  if (workspaceIds.length === 0) return
  for (const id of workspaceIds) await threadNotes(tx, id)
  const threads = () =>
    tx.q
      .selectFrom('page_comment_thread')
      .select('id')
      .where('workspace_id', 'in', [...workspaceIds])
      .where('change_id', 'is', null)
  const now = DbDate.toDb(new Date())
  await tx.q
    .updateTable('page_comment_told')
    .set({ read_at: now })
    .where('read_at', 'is', null)
    .where('comment_id', 'in', (eb) =>
      eb.selectFrom('page_comment').select('id').where('thread_id', 'in', threads()),
    )
    .execute()
  await tx.q
    .updateTable('page_comment_thread')
    .set({ resolved_at: now, resolved_by: by === null ? null : normaliseUuid(by) })
    .where('workspace_id', 'in', [...workspaceIds])
    .where('change_id', 'is', null)
    .where('resolved_at', 'is', null)
    .execute()
  await tx.q
    .updateTable('page_comment_thread')
    .set({ change_id: changeId })
    .where('workspace_id', 'in', [...workspaceIds])
    .where('change_id', 'is', null)
    .execute()
  await inboxChanged(tx)
}

/** Deletes every comment of a workspace, as it is discarded. */
export async function dropWorkspaceComments(tx: Db, workspaceId: number): Promise<void> {
  const rows = await tx.q
    .selectFrom('page_comment_thread')
    .select('id')
    .where('workspace_id', '=', workspaceId)
    .execute()
  if (rows.length === 0) return
  for (let at = 0; at < rows.length; at += 500)
    await dropThreads(
      tx,
      rows.slice(at, at + 500).map((row) => String(row.id)),
    )
  await inboxChanged(tx)
}

/** Deletes every comment on a field in a language, as the language is deleted. */
export async function dropLanguageComments(tx: Db, languageId: number): Promise<void> {
  const rows = await tx.q
    .selectFrom('page_comment_thread')
    .select('id')
    .where('language_id', '=', languageId)
    .execute()
  if (rows.length === 0) return
  for (let at = 0; at < rows.length; at += 500)
    await dropThreads(
      tx,
      rows.slice(at, at + 500).map((row) => String(row.id)),
    )
  await inboxChanged(tx)
}
