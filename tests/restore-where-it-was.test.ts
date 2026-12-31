/** Restoring a page to where it was asks what restoring it to a place that is named asks. */
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { DocumentPermissions as D } from '@crombolo/core'
import { dialectUnderTest } from './support/db.ts'
import { signInAsGroup, V1 } from './support/harness.ts'
import { type HostedContent, hostedContent } from './support/hosted-content.ts'
import { ask } from './support/items-by-id.ts'

setDefaultTimeout(120_000)

describe(`restoring to where it was (${dialectUnderTest})`, () => {
  let site: HostedContent
  beforeAll(async () => {
    site = await hostedContent()
  })
  afterAll(() => site?.close())

  const page = async (path: string) =>
    (
      await site.done<{ key: string }>('content-changes/new', {
        path,
        type: 'contentPage',
        sets: [],
      })
    ).key
  let count = 0
  const kept = async (from: Record<string, readonly string[]>) => {
    const alias = `where-${++count}`
    const token = await site.person(alias, {
      granular: Object.entries(from).flatMap(([key, verbs]) =>
        verbs.map((permission) => ({ key, permission, context: 'Document' })),
      ),
    } as never)
    return { token, h: await signInAsGroup(site.h, alias, `${alias}-2@example.com`) }
  }
  type Person = Awaited<ReturnType<typeof kept>>
  const WAYS = {
    'the back office': (who: Person, key: string) =>
      ask(who.h, 'PUT', `${V1}/recycle-bin/document/${key}/restore`, { target: null }),
    'the Management API': (who: Person, key: string) =>
      ask(who.h, 'PUT', `${V1}/recycle-bin/document/${key}/restore`, {}),
    'the command line': async (who: Person, key: string) => {
      const answer = await site.ask('POST', `recycle-bin/${key}/restore`, {}, who.token)
      return { status: answer.status, said: await answer.text() }
    },
  }

  for (const [name, restore] of Object.entries(WAYS))
    test(`${name}: is refused where the person may not put a page, and done where they may`, async () => {
      const closed = await page(`/Closed ${name}`)
      await page(`/Open ${name}`)
      const who = await kept({ [closed]: [D.Read] })
      const inClosed = await page(`/Closed ${name}/Within`)
      const inOpen = await page(`/Open ${name}/Within`)
      for (const key of [inClosed, inOpen])
        expect((await site.h.put(`${V1}/document/${key}/move-to-recycle-bin`, {})).status).toBe(200)
      const refused = await restore(who, inClosed)
      expect(refused.status, refused.said).toBe(403)
      expect((await site.h.put(`${V1}/recycle-bin/document/${inClosed}/restore`, {})).status).toBe(
        200,
      )
      const done = await restore(who, inOpen)
      expect(done.status, done.said).toBe(200)
    })
})
