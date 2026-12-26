/**
 * The back office's routes for the handle a person is mentioned by (story 869): the reader's own,
 * or with `user` another person's, read, checked as it is typed and changed. docs/comments.md.
 */
import { hasSection, type Principal, type UserPort } from '@crombolo/api-management/domain'
import { normaliseUuid } from '@crombolo/core'
import { type Db, giveHandles, handleTyped, UserRepository } from '@crombolo/data'

/** What is wrong with a handle, in words for whoever types it; none where it can be had. */
export async function handleProblem(
  db: Db,
  typed: string,
  key: string,
): Promise<string | undefined> {
  const handle = handleTyped(typed)
  if (!/^[a-z]*$/.test(handle)) return 'Use letters only'
  if (handle.length < 2) return 'Use at least 2 letters'
  if (handle.length > 30) return 'Use at most 30 letters'
  const holder = await new UserRepository(db).byHandle(handle)
  return holder && holder.key !== normaliseUuid(key) ? 'Somebody has this one' : undefined
}

export interface HandleApiOptions {
  db: Db
  users(): UserPort | undefined
  /** Records a change made. */
  changed(principal: Principal, request: Request, key: string, name: string): Promise<void>
}

export function createHandleApi({ db, users, changed }: HandleApiOptions) {
  const answer = (body: unknown, status = 200) =>
    Response.json(body, { status, headers: { 'cache-control': 'private, no-store' } })
  const who = (principal: Principal, url: URL) => url.searchParams.get('user') || principal.id
  const mayChange = (principal: Principal, key: string) =>
    principal.isAdmin || normaliseUuid(principal.id) === normaliseUuid(key)

  return {
    async read(principal: Principal, url: URL): Promise<Response> {
      await giveHandles(db)
      const key = who(principal, url)
      const user = await new UserRepository(db).byKey(key)
      if (!user || (!mayChange(principal, key) && !hasSection(principal, 'users')))
        return answer({ title: 'There is no such user.' }, 404)
      return answer({ handle: user.handle, mayChange: mayChange(principal, key) })
    },

    async check(principal: Principal, url: URL): Promise<Response> {
      const problem = await handleProblem(
        db,
        url.searchParams.get('handle') ?? '',
        who(principal, url),
      )
      return answer({ problem: problem ?? null })
    },

    async write(principal: Principal, request: Request, url: URL): Promise<Response> {
      const body = (await request.json().catch(() => undefined)) as { handle?: unknown } | undefined
      const typed = typeof body?.handle === 'string' ? body.handle : ''
      const key = who(principal, url)
      const status = (await users()?.setHandle?.(principal, key, typed)) ?? 'Forbidden'
      if (status === 'UserNotFound') return answer({ title: 'There is no such user.' }, 404)
      if (status === 'InvalidHandle' || status === 'DuplicateHandle')
        return answer({ title: await handleProblem(db, typed, key) }, 400)
      if (status !== 'Success')
        return answer({ title: "Only an administrator can change somebody else's handle." }, 403)
      const user = await new UserRepository(db).byKey(key)
      await changed(principal, request, key, user?.name ?? '')
      return answer({ handle: user?.handle ?? null })
    },
  }
}
