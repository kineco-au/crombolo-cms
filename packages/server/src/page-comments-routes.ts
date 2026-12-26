/**
 * Comments on a page (story 583), and in a workspace (story 849), over HTTP: one table, for the
 * back office and the remote protocol.
 */
import type { Principal } from '@crombolo/api-management/domain'
import { CommentRefused, type PageComments } from './page-comments.ts'
import type { RemoteContext } from './remote-context.ts'
import { read, routeTable, write } from './route-table.ts'
import { workspaceHeaderOf } from './workspace-header.ts'

/** The capability a site offers comments under, over the remote protocol. */
export const COMMENTS = 'comments'

/** Story 849: offered beside it where a workspace's threads are listed, its rejections' too. */
export const WORKSPACE_COMMENTS = 'workspace-comments'

/** Story 869: offered beside it where an @handle in a comment, or named beside it, mentions someone. */
export const COMMENT_HANDLES = 'comment-handles'

interface Problem {
  code: string
  title: string
}

export interface PageCommentRouteOptions {
  comments: PageComments
  problem(status: number, body: Problem): Response
  /** A refusal when the site's remote access level takes no changes to content. */
  levelRefusal?(): Response | undefined
}

const CODES: Record<number, string> = {
  400: 'invalid',
  403: 'forbidden',
  404: 'not-found',
  409: 'conflict',
  410: 'gone',
}

export function createPageCommentRoutes(options: PageCommentRouteOptions) {
  const { comments, problem } = options
  type Body = Record<string, unknown>

  const bodyOf = async (request: Request): Promise<Body> => {
    const read = await request.json().catch(() => undefined)
    return read && typeof read === 'object' && !Array.isArray(read) ? (read as Body) : {}
  }

  /** Runs a route for a person; CI writes and reads no comments. */
  const asPerson =
    (
      run: (context: RemoteContext, params: Record<string, string>) => Promise<unknown>,
      { writes = false } = {},
    ) =>
    async (context: RemoteContext, params: Record<string, string>): Promise<Response> => {
      if (context.principal.ci)
        return problem(403, { code: 'needs-person', title: 'Comments need a person' })
      const level = writes ? options.levelRefusal?.() : undefined
      if (level) return level
      try {
        const answer = await run(context, params)
        return answer === undefined
          ? new Response(null, { status: 204 })
          : Response.json(answer, { headers: { 'cache-control': 'no-store' } })
      } catch (error) {
        if (!(error instanceof CommentRefused)) throw error
        return problem(error.status, {
          code: CODES[error.status] ?? 'refused',
          title: error.message,
        })
      }
    }
  const changes = (run: (principal: Principal, id: string, request: Request) => Promise<unknown>) =>
    asPerson(({ principal, request }, { id }) => run(principal, id ?? '', request), {
      writes: true,
    })

  const pageOf = (url: URL) => {
    const page = url.searchParams.get('page')
    if (!page) throw new CommentRefused(400, 'Name the page.')
    return page
  }

  const itemOf = (url: URL) => {
    const item = url.searchParams.get('item')
    const kind = url.searchParams.get('kind')
    return item ? { item, ...(kind ? { kind } : {}) } : undefined
  }

  /** Named in the query, by its name too, or by the header the back office works in it with. */
  const namedIn = (url: URL, request: Request) =>
    url.searchParams.get('workspace')?.trim() || workspaceHeaderOf(request)

  return routeTable<RemoteContext>([
    read(
      'comments',
      asPerson(({ principal, url, request }) =>
        comments.list(principal, pageOf(url), workspaceHeaderOf(request)),
      ),
    ),
    write(
      'POST',
      'comments',
      'allowed',
      asPerson(
        async ({ principal, request }) => {
          const said = await bodyOf(request)
          if (typeof said.page !== 'string') throw new CommentRefused(400, 'Name the page.')
          return comments.start(principal, said.page, workspaceHeaderOf(request), said)
        },
        { writes: true },
      ),
    ),
    read(
      'comments/published',
      asPerson(({ principal, url }) =>
        comments.merged(principal, pageOf(url), {
          skip: Math.max(0, Number(url.searchParams.get('skip')) || 0),
          take: Math.min(500, Math.max(1, Number(url.searchParams.get('take')) || 50)),
        }),
      ),
    ),
    read(
      'comments/merged',
      asPerson(async () => {
        throw new CommentRefused(410, 'This is now comments/published.')
      }),
    ),
    read(
      'comments/counts',
      asPerson(async ({ principal, request }) => ({
        pages: await comments.counts(principal, workspaceHeaderOf(request)),
      })),
    ),
    // Story 849: every thread in the workspace, and one on an item rejected there.
    read(
      'comments/workspace',
      asPerson(({ principal, url, request }) =>
        comments.inWorkspace(principal, namedIn(url, request)),
      ),
    ),
    write(
      'POST',
      'comments/workspace',
      'allowed',
      asPerson(
        async ({ principal, url, request }) =>
          comments.onItem(principal, namedIn(url, request), await bodyOf(request)),
        { writes: true },
      ),
    ),
    read(
      'comments/people',
      asPerson(async ({ principal, url, request }) => ({
        items: await comments.people(
          principal,
          itemOf(url) ?? { page: pageOf(url) },
          workspaceHeaderOf(request),
          url.searchParams.get('q') ?? '',
        ),
      })),
    ),
    read(
      'comments/email',
      asPerson(async ({ principal }) => ({ on: await comments.wantsEmail(principal) })),
    ),
    write(
      'PUT',
      'comments/email',
      'allowed',
      asPerson(async ({ principal, request }) => {
        const { on } = await bodyOf(request)
        if (typeof on !== 'boolean') throw new CommentRefused(400, 'Say on: true or false.')
        await comments.setEmail(principal, on)
        return { on }
      }),
    ),
    write(
      'POST',
      'comments/read',
      'allowed',
      asPerson(async ({ principal, request }) => {
        const { thread } = await bodyOf(request)
        return {
          read: await comments.markRead(principal, typeof thread === 'string' ? thread : undefined),
        }
      }),
    ),
    read(
      'comments/threads/:id',
      asPerson(({ principal }, { id }) => comments.find(principal, id ?? '')),
    ),
    write(
      'POST',
      'comments/threads/:id/reply',
      'allowed',
      changes(async (principal, id, request) =>
        comments.reply(principal, id, await bodyOf(request)),
      ),
    ),
    write(
      'POST',
      'comments/threads/:id/resolve',
      'allowed',
      changes((principal, id) => comments.resolve(principal, id, true)),
    ),
    write(
      'POST',
      'comments/threads/:id/reopen',
      'allowed',
      changes((principal, id) => comments.resolve(principal, id, false)),
    ),
    write(
      'PUT',
      'comments/:id',
      'allowed',
      changes(async (principal, id, request) =>
        comments.edit(principal, id, await bodyOf(request)),
      ),
    ),
    write(
      'DELETE',
      'comments/:id',
      'allowed',
      changes((principal, id) => comments.remove(principal, id)),
    ),
  ])
}
