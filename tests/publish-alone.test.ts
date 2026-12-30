/**
 * Story 993: publishing asks for Publish; writing and publishing at once asks for what writing
 * asks as well, wherever it is asked from.
 */

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { randomUUID } from 'node:crypto'
import { DocumentPermissions as D, ElementPermissions as E } from '@crombolo/core'
import { UserGroupRepository } from '@crombolo/data'
import { aboutMain } from './support/about-main.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, signInAsGroup, V1 } from './support/harness.ts'
import { type HostedContent, hostedContent } from './support/hosted-content.ts'
import { type Items, itemsCalled } from './support/items-by-id.ts'

setDefaultTimeout(600_000)

const NOW = { publishSchedules: [{ culture: null, schedule: null }] }
type Held = Record<string, unknown> & { variants: Array<Record<string, unknown>> }

describe(`who may write and publish at once (${dialectUnderTest})`, () => {
  let site: HostedContent
  let items: Items
  let space: string
  const people: Record<'publisher' | 'corrector' | 'maker', { who: Harness; token: string }> =
    {} as never

  const person = async (name: keyof typeof people, without: string[]) => {
    const admins = await new UserGroupRepository(site.db).byAlias('admin')
    const token = await site.person(name, {
      permissions: (admins?.permissions ?? []).filter((p) => !without.includes(p)),
    })
    people[name] = { token, who: await signInAsGroup(site.h, name, `${name}-2@example.com`) }
  }

  beforeAll(async () => {
    site = await hostedContent()
    items = await itemsCalled(site, 'Notice')
    await person('publisher', [D.Create, D.Update, E.Create, E.Update])
    await person('corrector', [D.Create, E.Create])
    await person('maker', [D.Update, E.Update])
    const opened = await site.h.post(`${BACKOFFICE}/crombolo/api/workspaces`, {
      name: 'Shared',
      visibility: 'members',
    })
    expect(opened.status).toBe(201)
    space = ((await opened.json()) as { key: string }).key
    for (const name of Object.keys(people)) {
      const added = await site.h.post(`${BACKOFFICE}/crombolo/api/workspaces/${space}/members`, {
        email: `${name}-2@example.com`,
      })
      expect(added.status, await added.text()).toBeLessThan(300)
    }
  })
  afterAll(() => site.close())

  const places = (): Record<string, string>[] => [{}, { 'crombolo-workspace': space }]
  const at = (kind: 'document' | 'element') =>
    `${V1}/${kind}/${kind === 'document' ? items.page : items.element}`
  const read = async (path: string) => (await (await site.h.call(path)).json()) as Held
  const nameOf = async (path: string) => (await read(path)).variants[0]?.name

  const written = async (kind: 'document' | 'element', name: string) => {
    const held = await read(at(kind))
    return { ...held, variants: [{ culture: null, segment: null, name }] }
  }
  const made = async (kind: 'document' | 'element', name: string) => {
    const { documentType, values } = await read(at(kind))
    return {
      id: randomUUID(),
      documentType: { id: (documentType as { id: string }).id },
      values,
      template: null,
      parent: null,
      variants: [{ culture: null, segment: null, name }],
      cultures: [],
    }
  }
  const send = async (
    who: Harness,
    method: string,
    path: string,
    body: unknown,
    headers: Record<string, string> = {},
  ) => {
    const answer = await who.call(path, {
      method,
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
    })
    return { status: answer.status, said: await answer.text() }
  }

  for (const kind of ['document', 'element'] as const) {
    test(`a ${kind} is saved and published only by who may save it`, async () => {
      const before = await nameOf(at(kind))
      for (const name of ['publisher', 'maker'] as const) {
        const body = { ...(await written(kind, `By ${name}`)), cultures: [] }
        for (const headers of places()) {
          const answer = await send(
            people[name].who,
            'PUT',
            `${at(kind)}/update-and-publish`,
            body,
            headers,
          )
          expect({ name, headers, status: answer.status }).toEqual({ name, headers, status: 403 })
        }
        expect(await nameOf(at(kind))).toBe(before)
      }
      const body = { ...(await written(kind, 'By the corrector')), cultures: [] }
      const answer = await send(people.corrector.who, 'PUT', `${at(kind)}/update-and-publish`, body)
      expect(answer.status, answer.said).toBe(200)
      expect(await nameOf(at(kind))).toBe('By the corrector')
    })

    test(`a ${kind} is made and published only by who may make one`, async () => {
      for (const name of ['publisher', 'corrector'] as const)
        for (const headers of places()) {
          const body = await made(kind, `By ${name}`)
          const answer = await send(
            people[name].who,
            'POST',
            `${V1}/${kind}/create-and-publish`,
            body,
            headers,
          )
          expect({ name, headers, status: answer.status }).toEqual({ name, headers, status: 403 })
          expect((await site.h.call(`${V1}/${kind}/${body.id}`)).status).toBe(404)
        }
      const answer = await send(
        people.maker.who,
        'POST',
        `${V1}/${kind}/create-and-publish`,
        await made(kind, 'By the maker'),
      )
      expect(answer.status, answer.said).toBe(201)
    })
  }

  test('the back office’s one request, and the command line’s, ask the same', async () => {
    const before = await nameOf(at('document'))
    const said = []
    for (const body of [
      { page: items.page, values: await written('document', 'Written') },
      { values: await made('document', 'Made') },
    ]) {
      const answer = await send(
        people.publisher.who,
        'POST',
        `${BACKOFFICE}/crombolo/api/publishing/publish`,
        body,
      )
      const { outcome, kind } = JSON.parse(answer.said) as { outcome: string; kind: string }
      said.push([outcome, kind])
    }
    expect(said).toEqual([
      ['refused', 'forbidden'],
      ['refused', 'forbidden'],
    ])
    const runs = [
      ['content', 'update', `/${before}`, '--name', 'Written', '--publish'],
      ['content', 'new', '/Made', '--type', 'contentPage', '--set', 'title=Made', '--publish'],
      ['content', 'update', items.element, '--name', 'Written', '--publish'],
      ['content', 'new', 'library:/Made', '--type', 'highlight', '--publish'],
    ]
    for (const args of runs) {
      const ran = await site.runAs(people.publisher.token, ...args)
      expect({ args, code: ran.code !== 0, out: ran.err }).toEqual({
        args,
        code: true,
        out: expect.stringContaining('may not'),
      })
    }
    expect(await nameOf(at('document'))).toBe(before as string)
  })

  test('Publish alone publishes, schedules and takes down what others saved', async () => {
    aboutMain('1122')
    const { who, token } = people.publisher
    for (const kind of ['document', 'element'] as const) {
      const saved = await send(site.h, 'PUT', at(kind), await written(kind, 'Saved'))
      expect(saved.status, saved.said).toBe(200)
      const later = new Date(Date.now() + 86_400_000).toISOString()
      const time = {
        publishSchedules: [
          { culture: null, schedule: { publishTime: null, unpublishTime: later } },
        ],
      }
      for (const [does, body] of [
        ['publish', NOW],
        ['publish', time],
        ['unpublish', { cultures: null }],
        ['publish', NOW],
      ] as const) {
        const answer = await send(who, 'PUT', `${at(kind)}/${does}`, body)
        expect({ kind, does, status: answer.status, said: answer.said }).toMatchObject({
          status: 200,
        })
      }
    }
    const branch = await send(who, 'PUT', `${at('document')}/publish-with-descendants`, {
      cultures: [],
      includeUnpublishedDescendants: true,
    })
    expect(branch.status, branch.said).toBeLessThan(300)
    const one = await send(who, 'POST', `${BACKOFFICE}/crombolo/api/publishing/publish`, {
      page: items.page,
    })
    expect(JSON.parse(one.said)).toMatchObject({ outcome: 'done' })
    const ran = await site.runAs(token, 'content', 'publish', '/Saved')
    expect(ran.code, ran.err).toBe(0)
  })
})
