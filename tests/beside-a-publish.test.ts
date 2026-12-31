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
  return { s, ask, triedOut }
}

describe(`beside somebody who tries a publish out (${dialectUnderTest}, story 1263)`, () => {
  test('a workspace that was opened is there', async () => {
    const t = await site()
    const lost: string[] = []
    for (let round = 0; round < 10 && lost.length === 0; round++) {
      let trying = true
      const tried = t.triedOut().finally(() => {
        trying = false
      })
      const made: string[] = []
      while (trying) {
        const answer = await t.ask('POST', WORKSPACES, { name: `Work ${round}.${made.length}` })
        expect(answer.status).toBe(201)
        made.push(((await answer.json()) as { key: string }).key)
      }
      await tried
      for (const [at, key] of made.entries())
        if ((await t.ask('GET', `${WORKSPACES}/${key}`)).status !== 200)
          lost.push(`Work ${round}.${at}`)
    }
    expect(lost).toEqual([])
  }, 120_000)

  test.each([
    ['nobody', 0, 5],
    ['two people', 2, 60],
  ])(
    'beside %s, a page renamed and published keeps its old address',
    async (_, beside, rounds) => {
      const t = await site()
      await t.s.make('document', 'Home')
      const lost: string[] = []
      for (let round = 0; round < rounds && lost.length === 0; round++) {
        const page = await t.s.make('document', `Offer ${round}`)
        const work = await t.s.opened(`Rename ${round}`)
        await t.s.change('document', page, `Better offer ${round}`, work)
        await t.s.h.server.poll()
        expect((await t.ask('GET', `/offer-${round}`)).status).toBe(200)
        const tried = Array.from({ length: beside }, t.triedOut)
        const answer = await t.ask('POST', `${WORKSPACES}/${work}/publish`, { accept: [] })
        expect(`${answer.status} ${await answer.text()}`).toMatch(/^200 /)
        await Promise.all(tried)
        await t.s.h.server.poll()
        const old = await t.ask('GET', `/offer-${round}`)
        if (old.status !== 301) lost.push(`/offer-${round}`)
      }
      expect(lost).toEqual([])
    },
    120_000,
  )
})
