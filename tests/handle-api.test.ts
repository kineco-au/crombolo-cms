/**
 * Story 869: a person reads, checks and changes their own handle in their profile, and an
 * administrator anyone's on the Users screens.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { UserRepository } from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, signedInServer, signInAsGroup, V1 } from './support/harness.ts'

const HANDLE = `${BACKOFFICE}/crombolo/api/handle`

const open: Harness[] = []
afterEach(async () => {
  while (open.length > 0) await open.pop()?.db.close()
})

async function site() {
  const admin = await signedInServer()
  open.push(admin)
  const users = new UserRepository(admin.server.db)
  const sam = await signInAsGroup(admin, 'writer', 'sam@example.com')
  await signInAsGroup(admin, 'writer', 'kit@example.com')
  const key = async (login: string) => (await users.byUserName(login))?.key as string
  return { admin, users, sam, key }
}

describe(`a person's handle in the back office (${dialectUnderTest})`, () => {
  test('is their own to change, and told what is wrong with it', async () => {
    const { sam } = await site()
    expect(await sam.json<object>(HANDLE)).toEqual({ handle: 'sam', mayChange: true })
    for (const [handle, problem] of [
      ['sam', null],
      ['SamLee', null],
      ['kit', 'Somebody has this one'],
      ['sam2', 'Use letters only'],
      ['s', 'Use at least 2 letters'],
      ['s'.repeat(31), 'Use at most 30 letters'],
    ] as const) {
      const asked = `${HANDLE}/check?handle=${handle}`
      expect(await sam.json<object>(asked), handle).toEqual({ problem })
      if (!problem) continue
      const refused = await sam.put(HANDLE, { handle })
      expect(refused.status).toBe(400)
      expect(await refused.json()).toEqual({ title: problem })
    }
    expect(await (await sam.put(HANDLE, { handle: '@SamLee' })).json()).toEqual({
      handle: 'samlee',
    })
    expect(await sam.json<object>(HANDLE)).toMatchObject({ handle: 'samlee' })
  })

  test('is an administrator’s to change for anyone, and nobody else’s', async () => {
    const { admin, sam, users, key } = await site()
    const kit = await key('kit@example.com')
    const path = `${HANDLE}?user=${kit}`
    expect((await sam.call(path)).status).toBe(404)
    expect((await sam.put(path, { handle: 'mine' })).status).toBe(403)
    expect(await admin.json<object>(path)).toEqual({ handle: 'kit', mayChange: true })
    // Theirs already is no problem to say of it.
    expect(await admin.json<object>(`${HANDLE}/check?handle=kit&user=${kit}`)).toEqual({
      problem: null,
    })
    expect((await admin.put(path, { handle: 'kitmarlowe' })).status).toBe(200)
    expect((await users.byKey(kit))?.handle).toBe('kitmarlowe')
    const audited = await admin.server.db.q
      .selectFrom('audit_entry')
      .select(['action', 'entity_key'])
      .where('action', '=', 'SetHandle')
      .execute()
    expect(audited.map((a) => String(a.entity_key).toLowerCase())).toEqual([kit])
  })

  test('is found by the search on the Users screen', async () => {
    const { admin, users, key } = await site()
    await users.setHandle(await key('kit@example.com'), 'marlowe')
    const found = await admin.json<{ items: Array<{ email: string }> }>(
      `${V1}/filter/user?filter=%40marlo`,
    )
    expect(found.items.map((u) => u.email)).toEqual(['kit@example.com'])
  })

  test('is given to an account that an older server made', async () => {
    const { admin, sam } = await site()
    await admin.server.db.exec('UPDATE user_account SET handle = NULL')
    expect(await sam.json<object>(HANDLE)).toMatchObject({ handle: 'sam' })
  })
})
