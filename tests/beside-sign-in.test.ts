/**
 * Two people at work on one site, each over HTTP, with nothing held and nothing slowed (story
 * 1263): what one is answered as saved is there, whatever becomes of what the other does. Trying a
 * publish out does all of it in a transaction and takes it back, so what strays into it is lost.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { dialectUnderTest } from './support/db.ts'
import { ADMIN, BACKOFFICE, signIn, signInAsGroup, V1 } from './support/harness.ts'
import { PAGE, property } from './support/workspace-definition-tries.ts'
import { operationsSite, WORKSPACES } from './support/workspace-operations.ts'

const ends: Array<() => unknown> = []
afterEach(async () => {
  while (ends.length > 0) await ends.pop()?.()
})

/** A site on a file, served over HTTP, with a workspace that takes a field from the page type. */
async function site() {
  const folder = mkdtempSync(join(tmpdir(), 'beside-a-publish-'))
  ends.push(() => rmSync(folder, { recursive: true }))
  const s = await operationsSite({
    config: {
      sqliteFile: join(folder, 'site.sqlite'),
      cliTokens: true,
    },
  })
  ends.push(() => s.close())
  const server = Bun.serve({ ...s.h.server.serveOptions, port: 0 })
  ends.push(() => server.stop(true))
  const cookie = s.h.cookie()
  const ask = (method: string, path: string, body?: unknown, workspace?: string) =>
    fetch(`http://localhost:${server.port}${path}`, {
      method,
      redirect: 'manual',
      headers: {
        cookie,
        'content-type': 'application/json',
        ...(workspace ? { 'crombolo-workspace': workspace } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const type = `/${PAGE.path}/${s.pageType}`
  const was = await s.read<{ properties: unknown[] }>(type)
  await s.ok('PUT', type, { ...was, properties: [...was.properties, property('note', 'Note')] })
  const now = await s.read<{ properties: Array<{ alias: string }> }>(type)
  const shorter = await s.opened('Shorter pages')
  await s.ok(
    'PUT',
    type,
    { ...now, properties: now.properties.filter(({ alias }) => alias !== 'note') },
    shorter,
  )
  const triedOut = async () => {
    const answer = await ask('POST', `${WORKSPACES}/${shorter}/publish`, {
      rehearse: true,
      accept: ['property-retired'],
    })
    expect(`${answer.status} ${await answer.text()}`).toMatch(/^200 /)
  }
  return { s, ask, triedOut, at: `http://localhost:${server.port}` }
}

describe(`beside somebody who tries a publish out (${dialectUnderTest}, story 1263)`, () => {
  type Site = Awaited<ReturnType<typeof site>>
  const as = (t: Site, headers: Record<string, string>) =>
    fetch(`${t.at}${V1}/user/current`, { headers })

  /** `act` on one after another while a publish is tried out; what `open` says of each afterwards. */
  async function left<T>(
    t: Site,
    rounds: number,
    make: (name: string) => Promise<T>,
    act: (one: T) => Promise<number>,
    open: (one: T) => Promise<string | false>,
  ): Promise<string[]> {
    const wrong: string[] = []
    for (let round = 0; round < rounds && wrong.length === 0; round++) {
      const all: T[] = []
      for (let at = 0; at < 10; at++) all.push(await make(`${round}-${at}`))
      const done: T[] = []
      let trying = true
      const tried = t.triedOut().finally(() => {
        trying = false
      })
      for (const one of all) {
        if (!trying) break
        expect(await act(one)).toBeLessThan(400)
        done.push(one)
      }
      await tried
      for (const [at, one] of done.entries()) {
        const said = await open(one)
        if (said) wrong.push(`${round}-${at}: ${said}`)
      }
    }
    return wrong
  }

  test('somebody who signed out is signed out', async () => {
    const t = await site()
    const wrong = await left(
      t,
      8,
      async () => (await signIn(t.s.h.server, ADMIN)).cookie(),
      async (cookie) =>
        (
          await fetch(`${t.at}${V1}/security/back-office/signout`, {
            redirect: 'manual',
            headers: { cookie },
          })
        ).status,
      async (cookie) => (await as(t, { cookie })).status !== 401 && 'still signed in',
    )
    expect(wrong).toEqual([])
  }, 120_000)

  test('an account that was disabled is, and its session is refused', async () => {
    const t = await site()
    const wrong = await left(
      t,
      8,
      async (name) => {
        const person = await signInAsGroup(t.s.h, 'editor', `${name}@example.com`)
        const { id } = await person.json<{ id: string }>(`${V1}/user/current`)
        return { id, cookie: person.cookie() }
      },
      async ({ id }) => (await t.ask('POST', `${V1}/user/disable`, { userIds: [{ id }] })).status,
      async ({ id, cookie }) => {
        const { state } = (await (await t.ask('GET', `${V1}/user/${id}`)).json()) as {
          state: string
        }
        const answered = (await as(t, { cookie })).status !== 401
        return (
          (state !== 'Disabled' || answered) &&
          `${state}, its session ${answered ? 'answered' : 'refused'}`
        )
      },
    )
    expect(wrong).toEqual([])
  }, 120_000)

  test('a command-line token that was revoked is refused', async () => {
    const t = await site()
    const tokens = `${BACKOFFICE}/crombolo/api/cli-tokens`
    const wrong = await left(
      t,
      8,
      async (name) => {
        const made = await t.ask('POST', tokens, { name })
        expect(made.status).toBe(201)
        return (await made.json()) as { key: string; token: string }
      },
      async ({ key }) => (await t.ask('DELETE', `${tokens}/${key}`)).status,
      async ({ token }) =>
        (await as(t, { authorization: `Bearer ${token}` })).status !== 401 && 'still answers',
    )
    expect(wrong).toEqual([])
  }, 120_000)
})
