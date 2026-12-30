/**
 * Story 989: beside the reads by id, a change or a plan asks what the back office asks before it
 * does it, and counts what its reader may not open, naming none of it.
 */

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { DocumentPermissions as D } from '@crombolo/core'
import { DocumentRepository, UserGroupRepository } from '@crombolo/data'
import { aboutMain } from './support/about-main.ts'
import { dialectUnderTest } from './support/db.ts'
import { signInAsGroup, V1 } from './support/harness.ts'
import { type HostedContent, hostedContent } from './support/hosted-content.ts'
import { ask, itemsCalled } from './support/items-by-id.ts'

setDefaultTimeout(120_000)

const FILES = {
  'components/media-types/photo.type.ts': `import { contentPicker, mediaType } from '@crombolo/crombolo/schema'
export const photo = mediaType({ name: 'Photo', allowAtRoot: true, properties: { about: { type: contentPicker, name: 'About' } } })
`,
}

describe(`what may not be opened (${dialectUnderTest})`, () => {
  let site: HostedContent
  beforeAll(async () => {
    site = await hostedContent({}, { files: FILES })
  })
  afterAll(() => site?.close())

  const page = async (path: string) => {
    const made = await site.done<{ key: string }>('content-changes/new', {
      path,
      type: 'contentPage',
      sets: [],
    })
    return made.key
  }
  let count = 0
  /** Someone who may do all an administrator may, but for what is set on these pages. */
  const kept = async (from: Record<string, readonly string[]>) => {
    const alias = `kept-${++count}`
    const token = await site.person(alias, {
      granular: Object.entries(from).flatMap(([key, verbs]) =>
        verbs.map((permission) => ({ key, permission, context: 'Document' })),
      ),
    } as never)
    return { token, h: await signInAsGroup(site.h, alias, `${alias}-2@example.com`) }
  }
  const trashed = async (key: string) =>
    (await site.h.put(`${V1}/document/${key}/move-to-recycle-bin`, {})).status

  test('restoring to a chosen place asks Create there', async () => {
    const place = await page('/Place')
    const { h, token } = await kept({ [place]: [D.Read] })
    for (const [name, restore] of [
      [
        'Back office',
        (key: string) =>
          ask(h, 'PUT', `${V1}/recycle-bin/document/${key}/restore`, { target: { id: place } }),
      ],
      [
        'Command',
        async (key: string) => {
          const answer = await site.ask(
            'POST',
            `recycle-bin/${key}/restore`,
            { target: place },
            token,
          )
          return { status: answer.status, said: await answer.text() }
        },
      ],
    ] as const) {
      const key = await page(`/${name}`)
      expect(await trashed(key)).toBe(200)
      const answer = await restore(key)
      expect([name, answer.status, answer.said]).toEqual([name, 403, expect.any(String)])
      const home = await ask(h, 'PUT', `${V1}/recycle-bin/document/${key}/restore`, {
        target: null,
      })
      expect(home.status, home.said).toBe(200)
    }
  })

  test('keeping a version asks what changing the page asks', async () => {
    const key = await page('/Versions')
    const [version] = await new DocumentRepository(site.db).versions(key)
    const { token } = await kept({ [key]: [D.Read] })
    const keep = (as: string) =>
      site.ask('PUT', `content/versions/${version?.id}/keep`, { keep: true }, as)
    expect((await keep(token)).status).toBe(403)
    expect((await keep(site.token)).status).toBe(200)
  })

  test('a blueprint made from a page asks Read of the page', async () => {
    const key = await page('/Drafted')
    const make = async (verbs: string[]) => {
      const { h } = await kept({ [key]: verbs })
      return ask(h, 'POST', `${V1}/document-blueprint/from-document`, {
        document: { id: key },
        name: `From it ${count}`,
        parent: null,
      })
    }
    expect((await make([D.Create])).status).toBe(403)
    const made = await make([D.Create, D.Read])
    expect(made.status, made.said).toBe(201)
  })

  test('taking times off a branch counts the pages that may not be opened', async () => {
    aboutMain('1122')
    const top = await page('/Timed')
    const secret = await page('/Timed/Salaries')
    for (const key of [top, secret]) {
      const set = await site.h.put(`${V1}/document/${key}/publish`, {
        publishSchedules: [{ culture: null, schedule: { publishTime: '2035-01-01T09:00:00Z' } }],
      })
      expect(set.status, await set.text()).toBe(200)
    }
    const { token } = await kept({ [secret]: [D.Permissions] })
    for (const dryRun of [true, false]) {
      const answer = await site.ask(
        'POST',
        'content-changes/unschedule',
        { ref: '/Timed', descendants: true, cultures: [], dryRun },
        token,
      )
      const said = await answer.text()
      expect(said).not.toContain('Salaries')
      expect(said).not.toContain(secret)
      expect(said).toContain('1 page below it that you may not open')
      expect(answer.status).toBe(409)
    }
    const all = await site.done<{ pages: unknown[] }>('content-changes/unschedule', {
      ref: '/Timed',
      descendants: true,
      cultures: [],
      dryRun: true,
    })
    expect(all.pages).toHaveLength(2)
  })

  test('a field of media set to a path says no more of a hidden page than of none', async () => {
    const secret = await page('/Hidden')
    const photo = await site.h.server.db.q
      .selectFrom('content_type as t')
      .innerJoin('node as n', 'n.id', 't.node_id')
      .select('n.unique_id')
      .where('t.alias', '=', 'photo')
      .executeTakeFirstOrThrow()
    const made = await site.h.post(`${V1}/media`, {
      mediaType: { id: String(photo.unique_id) },
      parent: null,
      values: [],
      variants: [{ culture: null, segment: null, name: 'Portrait' }],
    })
    expect(made.status, await made.text()).toBe(201)
    const key = made.headers.get('umb-generated-resource') as string
    const { token } = await kept({ [secret]: [D.Permissions] })
    const set = async (to: string, as = token) => {
      const answer = await site.ask(
        'PATCH',
        `media-items/${key}`,
        { set: { about: to }, dryRun: true },
        as,
      )
      return { status: answer.status, said: (await answer.text()).replaceAll(to, 'IT') }
    }
    expect((await set('/Hidden', site.token)).status).toBe(200)
    expect(await set('/Hidden')).toEqual(await set('/Nowhere'))
    expect(await set(secret)).toEqual(await set(crypto.randomUUID()))
  })

  test('the plan for emptying the bin counts them, and they stay', async () => {
    const [plain, secret] = [await page('/Leaflet'), await page('/Payroll')]
    for (const key of [plain, secret]) expect(await trashed(key)).toBe(200)
    const { token } = await kept({ [secret]: [D.Permissions] })
    const answer = await site.ask('POST', 'recycle-bin/plan-empty', { kinds: ['content'] }, token)
    const said = await answer.text()
    expect(answer.status, said).toBe(200)
    expect(said).not.toContain('Payroll')
    expect(said).not.toContain(secret)
    expect(JSON.parse(said)).toMatchObject({ items: [{ name: 'Leaflet' }], hidden: 1 })
    // Someone who may not delete is not told what there is either.
    const admins = await new UserGroupRepository(site.db).byAlias('admin')
    const reader = await site.person('bin-reader', {
      permissions: (admins?.permissions ?? []).filter((p) => p !== D.Delete),
      granular: [{ key: secret, permission: D.Permissions, context: 'Document' }],
    } as never)
    const no = await site.ask('POST', 'recycle-bin/plan-empty', { kinds: ['content'] }, reader)
    expect(no.status).toBe(409)
    expect(await no.text()).not.toContain('Payroll')
  })

  test('a blueprint outside the start folder is not offered for a new page', async () => {
    const [theirs, ours] = [await itemsCalled(site, 'Theirs'), await itemsCalled(site, 'Ours')]
    await site.person('offered', { start: { blueprint: ours.blueprints } })
    const h = await signInAsGroup(site.h, 'offered', 'offered-2@example.com')
    const held = (await (await site.h.call(`${V1}/document/${theirs.page}`)).json()) as {
      documentType: { id: string }
    }
    const offered = async (who: typeof h) =>
      (
        await ask(
          who,
          'GET',
          `${V1}/document-type/${held.documentType.id}/blueprint?skip=0&take=100`,
        )
      ).said
    expect(await offered(h)).toContain('Ours')
    expect(await offered(h)).not.toContain('Theirs')
    // One with no folder of their own starts a page from any.
    await site.person('anyone', {})
    const group = await new UserGroupRepository(site.db).byAlias('anyone')
    if (!group) throw new Error('no group')
    const { id: _, ...rest } = group
    await new UserGroupRepository(site.db).save({
      ...rest,
      startNodes: { ...rest.startNodes, blueprint: { root: false, key: null } },
    } as never)
    const any = await signInAsGroup(site.h, 'anyone', 'anyone-3@example.com')
    expect(await offered(any)).toContain('Theirs')
    expect(
      (await ask(any, 'GET', `${V1}/document-blueprint/${theirs.blueprint}/scaffold`)).status,
    ).toBe(200)
  })
})
