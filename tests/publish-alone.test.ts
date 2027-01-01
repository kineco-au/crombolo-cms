/**
 * Story 993: publishing asks for Publish; writing and publishing at once asks for what writing
 * asks as well, wherever it is asked from.
 */

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { randomUUID } from 'node:crypto'
import { DocumentPermissions as D, ElementPermissions as E } from '@crombolo/core'
import { UserGroupRepository } from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, signInAsGroup, V1 } from './support/harness.ts'
import { type HostedContent, hostedContent } from './support/hosted-content.ts'
import { type Items, itemsCalled } from './support/items-by-id.ts'

setDefaultTimeout(600_000)

const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`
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
    const opened = await site.h.post(WORKSPACES, {
      name: 'Shared',
      visibility: 'members',
    })
    expect(opened.status).toBe(201)
    space = ((await opened.json()) as { key: string }).key
    for (const name of Object.keys(people)) {
      const added = await site.h.post(`${WORKSPACES}/${space}/members`, {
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
    ])
      for (const headers of places()) {
        const answer = await send(
          people.publisher.who,
          'POST',
          `${BACKOFFICE}/crombolo/api/publishing/save-draft`,
          { ...body, ...('crombolo-workspace' in headers ? {} : { into: { name: 'New' } }) },
          headers,
        )
        const { outcome, kind } = JSON.parse(answer.said) as { outcome: string; kind: string }
        said.push([outcome, kind])
      }
    expect(said).toEqual(Array.from({ length: 4 }, () => ['refused', 'forbidden']))
    const runs = [
      ['content', 'update', `/${before}`, '--name', 'Written'],
      ['content', 'new', '/Made', '--type', 'contentPage', '--set', 'title=Made'],
      ['content', 'update', items.element, '--name', 'Written'],
      ['content', 'new', 'library:/Made', '--type', 'highlight'],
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

  test('Publish alone publishes and takes down what others saved', async () => {
    const { who } = people.publisher
    const opened = await site.h.post(WORKSPACES, { name: 'Saved', visibility: 'members' })
    const { key } = (await opened.json()) as { key: string }
    const inside = { 'crombolo-workspace': key }
    await site.h.post(`${WORKSPACES}/${key}/members`, { email: 'publisher-2@example.com' })
    for (const kind of ['document', 'element'] as const) {
      const saved = await send(site.h, 'PUT', at(kind), await written(kind, 'Saved'), inside)
      expect(saved.status, saved.said).toBe(200)
    }
    const live = await send(who, 'POST', `${WORKSPACES}/${key}/publish`, { accept: [] })
    expect(live.status, live.said).toBe(200)
    for (const kind of ['document', 'element'] as const)
      expect(await nameOf(at(kind))).toBe('Saved')

    const typed = await site.h.post(WORKSPACES, { name: 'Typed', visibility: 'members' })
    const { key: second } = (await typed.json()) as { key: string }
    await site.h.post(`${WORKSPACES}/${second}/members`, { email: 'publisher-2@example.com' })
    await site.h.post(`${WORKSPACES}/${second}/members`, { email: 'publisher@example.com' })
    for (const kind of ['document', 'element'] as const) {
      const body = await written(kind, 'By the command')
      const saved = await send(site.h, 'PUT', at(kind), body, { 'crombolo-workspace': second })
      expect(saved.status, saved.said).toBe(200)
    }
    for (const more of [['--dry-run'], ['--yes']]) {
      const ran = await site.runAs(
        people.publisher.token,
        ...['workspace', 'publish', 'Typed', ...more],
      )
      expect(ran.code, `${ran.out}${ran.err}`).toBe(0)
    }
    for (const kind of ['document', 'element'] as const)
      expect(await nameOf(at(kind))).toBe('By the command')

    const down = await who.post(WORKSPACES, { name: 'Down' })
    const { key: own } = (await down.json()) as { key: string }
    for (const kind of ['document', 'element'] as const) {
      const answer = await send(
        who,
        'PUT',
        `${at(kind)}/unpublish`,
        { cultures: null },
        { 'crombolo-workspace': own },
      )
      expect({ kind, ...answer }).toMatchObject({ status: 200 })
    }
    const gone = await send(who, 'POST', `${WORKSPACES}/${own}/publish`, { accept: [] })
    expect(gone.status, gone.said).toBe(200)
  })
})
