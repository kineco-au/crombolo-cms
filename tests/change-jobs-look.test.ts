/**
 * Whoever looks at a job while its publish is under way (story 1257): signed in and refused as at
 * any other time, answered before the publish ends, and what their request writes there afterwards.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { AuthStore, CliTokens } from '@crombolo/auth'
import { CliTokenPermissions } from '@crombolo/core'
import {
  ChangeJobRepository,
  ContentTypeRepository,
  DbDate,
  UserGroupRepository,
} from '@crombolo/data'
import { contentSite } from './support/content-site.ts'
import { dialectUnderTest } from './support/db.ts'
import { ADMIN, BACKOFFICE, ORIGIN, V1 } from './support/harness.ts'
import { meanwhile } from './support/stopped-at.ts'

setDefaultTimeout(120_000)

const API = `${BACKOFFICE}/crombolo/api`
const closing: Array<() => unknown> = []
afterEach(async () => {
  while (closing.length > 0) await closing.pop()?.()
})

async function site() {
  const folder = mkdtempSync(join(tmpdir(), 'job-look-'))
  closing.push(() => rmSync(folder, { recursive: true, force: true }))
  const { h, close } = await contentSite({
    sqliteFile: join(folder, 'site.sqlite'),
    cliTokens: true,
  })
  closing.push(close)
  const { db } = h.server
  const type = (await new ContentTypeRepository(db).byAlias('contentPage'))?.key
  const opened = await h.post(`${API}/workspaces`, { name: 'Spring' })
  const { key } = (await opened.json()) as { key: string }
  const made = await h.call(`${V1}/document`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'crombolo-workspace': key },
    body: JSON.stringify({
      documentType: { id: type },
      parent: null,
      values: [],
      variants: [{ culture: null, segment: null, name: 'Spring' }],
    }),
  })
  expect(made.status, await made.clone().text()).toBe(201)

  const user = await new AuthStore(db).findUserByLogin(ADMIN.username)
  const groups = new UserGroupRepository(db)
  const group = await groups.byAlias('admin')
  if (!group) throw new Error('There is no group of administrators')
  await groups.save({ ...group, permissions: [...group.permissions, CliTokenPermissions.Create] })
  const tokens = new CliTokens(db, { enabled: true, maxDays: 90 })
  const token = async (name: string) => {
    const issued = await tokens.issue(user?.id as number, name)
    if (!issued.ok) throw new Error(issued.message)
    return issued
  }
  const look = async (headers: Record<string, string>) => {
    const answer = await h.server.fetch(new Request(`${ORIGIN}${API}/changes/jobs`, { headers }))
    const { items } = answer.ok ? ((await answer.json()) as { items: unknown[] }) : { items: [] }
    return [answer.status, items.length]
  }
  /** Publishes it as a job and runs `during` before that is committed; what became of the job. */
  const publish = async (during: () => Promise<unknown>, fails = false) => {
    const id = await meanwhile(
      'publish:all-written',
      async () => {
        await during()
        if (fails) throw new Error('It fails')
      },
      async () => {
        const begun = await h.call(`${API}/workspaces/${key}/publish`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', prefer: 'respond-async' },
          body: '{}',
        })
        expect(begun.status, await begun.clone().text()).toBe(202)
        const job = (await begun.json()) as { id: string }
        while (h.server.changesInHand() > 0) await Bun.sleep(20)
        return job.id
      },
    )
    return (await h.json<{ state: string }>(`${API}/changes/jobs/${id}`)).state
  }
  return { h, db, user, tokens, token, look, publish }
}

describe(`a look at a job while it publishes (${dialectUnderTest}, story 1257)`, () => {
  for (const fails of [false, true])
    test(`a token’s use is noted once, though the publish ${fails ? 'fails' : 'is made'}`, async () => {
      const s = await site()
      const { token, issued } = await s.token('deploy')
      const seen: unknown[] = []
      const state = await s.publish(async () => {
        for (let times = 0; times < 3; times++)
          seen.push(await s.look({ authorization: `Bearer ${token}` }))
      }, fails)
      expect(state).toBe(fails ? 'failed' : 'done')
      expect(seen).toEqual([
        [200, 1],
        [200, 1],
        [200, 1],
      ])
      // Written once the loop turns after the answers, and the publish has ended.
      await Bun.sleep(100)
      const [used] = (await s.tokens.list(s.user?.id as number)).filter((t) => t.key === issued.key)
      expect(used?.lastUsedAt).toBeInstanceOf(Date)
      const audited = await s.db.query(
        "SELECT id FROM audit_entry WHERE action = 'FirstUseOfToken'",
      )
      expect(audited).toHaveLength(1)
    })

  test('who may sign in may look, and who may not is refused', async () => {
    const s = await site()
    const store = new AuthStore(s.db)
    const bearer = { authorization: `Bearer ${await s.h.bearer()}` }
    const cookie = { cookie: s.h.cookie() }
    const [revoked, expired] = [await s.token('revoked'), await s.token('expired')]
    await s.tokens.revoke(revoked.issued.key, s.user?.key as string)
    await s.db.exec('UPDATE cli_token SET expires_at = ? WHERE key = ?', [
      DbDate.toDb(new Date(Date.now() - 1000)),
      expired.issued.key,
    ])
    const ended = `Bearer ${await s.h.bearer()}`
    const session = await store.findToken(ended.slice('Bearer '.length), 'access')
    await store.revokeToken(session?.id as number)
    const seen: Record<string, unknown> = {}
    await s.publish(async () => {
      seen.cookie = await s.look(cookie)
      seen.bearer = await s.look(bearer)
      seen.nobody = await s.look({})
      seen.revoked = await s.look({ authorization: `Bearer ${revoked.token}` })
      seen.expired = await s.look({ authorization: `Bearer ${expired.token}` })
      seen.ended = await s.look({ authorization: ended })
    })
    expect(seen).toEqual({
      cookie: [200, 1],
      bearer: [200, 1],
      nobody: [401, 0],
      revoked: [401, 0],
      expired: [401, 0],
      ended: [401, 0],
    })
    // Signed out, and disabled, a moment before.
    await s.db.exec('UPDATE user_account SET is_approved = ? WHERE id = ?', [
      s.db.dialect.boolValue(false),
      s.user?.id as number,
    ])
    expect(await s.look(cookie)).toEqual([401, 0])
    expect(await s.look(bearer)).toEqual([401, 0])
    await s.db.exec('UPDATE user_account SET is_approved = ? WHERE id = ?', [
      s.db.dialect.boolValue(true),
      s.user?.id as number,
    ])
    expect(await s.look(cookie)).toEqual([200, 1])
    await s.db.exec('UPDATE user_login_session SET logged_out_utc = ?', [DbDate.toDb(new Date())])
    expect(await s.look(cookie)).toEqual([401, 0])
    expect(await s.look(bearer)).toEqual([401, 0])
  })

  test('a job whose server stopped is called failed only once that is written', async () => {
    const s = await site()
    const jobs = new ChangeJobRepository(s.db)
    const id = crypto.randomUUID()
    await jobs.create({
      id,
      kind: 'undo',
      environment: 'live',
      requestedBy: s.user?.key as string,
      requestedByName: 'Administrator',
      key: null,
      request: null,
      beatSeconds: 10,
    })
    await s.db.exec('UPDATE remote_job SET heartbeat_at = ? WHERE id = ?', [
      DbDate.toDb(new Date(Date.now() - 600_000)),
      id,
    ])
    const state = async () => (await s.h.json<{ state: string }>(`${API}/changes/jobs/${id}`)).state
    let during: string | undefined
    await s.publish(async () => {
      during = await state()
    })
    // On SQLite the write waits for the publish, and its server might still have been at work.
    expect(during).toBe(dialectUnderTest === 'sqlite' ? 'running' : 'failed')
    expect(await state()).toBe('failed')
  })
})
