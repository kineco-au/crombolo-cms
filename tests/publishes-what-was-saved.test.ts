/**
 * Story 992: a field with a permission of its own, and one every language shares, are asked about
 * as they are saved. Whoever publishes the workspace needs no right to them.
 */
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { ContentTypeRepository } from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, signIn, V1 } from './support/harness.ts'
import { type HostedContent, hostedContent } from './support/hosted-content.ts'
import { ask } from './support/items-by-id.ts'

setDefaultTimeout(300_000)

const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`
const VERBS = ['Read', 'Create', 'Update', 'Publish', 'PropertyValue.Read', 'PropertyValue.Write']

describe(`publishing what somebody else might change (${dialectUnderTest})`, () => {
  let site: HostedContent
  let publisher: Harness
  let page: string
  let type: string

  const values = (title: string, summary: string) => ({
    template: null,
    values: [
      { alias: 'title', culture: 'en-US', segment: null, value: title },
      { alias: 'summary', culture: null, segment: null, value: summary },
    ],
    variants: [{ culture: 'en-US', segment: null, name: 'News' }],
  })
  const send = (who: Harness, method: string, path: string, body?: unknown, workspace?: string) =>
    ask(who, method, path, body, workspace ? { 'crombolo-workspace': workspace } : {})
  /** The page saved as somebody who has just read it. */
  const save = async (who: Harness, body: unknown, workspace?: string) => {
    const place: Record<string, string> = workspace ? { 'crombolo-workspace': workspace } : {}
    const read = await who.call(`${V1}/document/${page}`, { headers: place })
    return ask(who, 'PUT', `${V1}/document/${page}`, body, {
      ...place,
      'if-match': read.headers.get('etag') ?? '',
    })
  }
  const summaryNow = async () => {
    const { said } = await send(site.h, 'GET', `${V1}/document/${page}/published`)
    return (JSON.parse(said) as { values: Array<{ alias: string; value: unknown }> }).values.find(
      (v) => v.alias === 'summary',
    )?.value
  }
  /** Someone in a group of their own that may publish pages. */
  const person = async (name: string, over: object) => {
    const group = await site.h.post(`${V1}/user-group`, {
      ...{ name, alias: name, description: null, icon: null, languages: [] },
      sections: ['Umb.Section.Content', 'Crombolo.Section.Pages'],
      ...{ hasAccessToAllLanguages: true, hasAccessToInvariantForVariant: true },
      ...{ documentRootAccess: true, documentStartNode: null },
      ...{ mediaRootAccess: false, mediaStartNode: null },
      ...{ elementRootAccess: false, elementStartNode: null },
      ...{ documentBlueprintRootAccess: false, documentBlueprintStartNode: null },
      fallbackPermissions: VERBS.map((verb) => `Umb.Document.${verb}`),
      permissions: [],
      ...over,
    })
    expect(group.status, await group.clone().text()).toBe(201)
    const email = `${name}@example.com`
    const made = await site.h.post(`${V1}/user`, {
      ...{ kind: 'Default', email, userName: email, name },
      userGroupIds: [{ id: group.headers.get('umb-generated-resource') }],
    })
    expect(made.status, await made.clone().text()).toBe(201)
    const { resetPassword } = await site.h.json<{ resetPassword: string }>(
      `${V1}/user/${made.headers.get('umb-generated-resource')}/reset-password`,
      { method: 'POST' },
    )
    return signIn(site.h.server, { username: email, password: resetPassword })
  }

  beforeAll(async () => {
    site = await hostedContent()
    type = (await new ContentTypeRepository(site.db).byAlias('news'))?.key as string
    const made = await site.h.post(`${V1}/document`, {
      ...{ documentType: { id: type }, parent: null },
      ...values('Told', 'As it was'),
    })
    expect(made.status, await made.clone().text()).toBe(201)
    page = made.headers.get('umb-generated-resource') as string
    const live = await send(site.h, 'PUT', `${V1}/document/${page}/publish`, {
      publishSchedules: [{ culture: 'en-US' }],
    })
    expect(live.status, live.said).toBe(200)
  })
  afterAll(() => site?.close())

  const kinds = {
    'with a permission of its own': async () => {
      const { said } = await send(site.h, 'GET', `${V1}/document-type/${type}`)
      const { properties } = JSON.parse(said) as {
        properties: Array<{ id: string; alias: string }>
      }
      return {
        permissions: [
          {
            $type: 'DocumentPropertyValuePermissionPresentationModel',
            documentType: { id: type },
            propertyType: { id: properties.find((p) => p.alias === 'summary')?.id },
            verbs: ['Umb.Document.PropertyValue.Read'],
          },
        ],
      }
    },
    'every language shares': async () => ({ hasAccessToInvariantForVariant: false }),
  }
  for (const [n, [what, over]] of Object.entries(kinds).entries())
    test(`a field ${what} is asked about as it is saved, and not again at the publish`, async () => {
      const name = `publisher${n}`
      publisher = await person(name, await over())
      const opened = await send(site.h, 'POST', WORKSPACES, { name: `Spring ${n}` })
      expect(opened.status, opened.said).toBe(201)
      const { key } = JSON.parse(opened.said) as { key: string }
      const shared = await send(site.h, 'POST', `${WORKSPACES}/${key}/members`, {
        email: `${name}@example.com`,
      })
      expect(shared.status, shared.said).toBe(200)
      const now = String(await summaryNow())

      // Their own change of it is refused, in the workspace and in Main; one beside it isn't.
      for (const place of [key, undefined]) {
        const refused = await save(publisher, values('Told', `Theirs ${n}`), place)
        expect(refused.status, refused.said).toBe(403)
        expect(refused.said.toLowerCase()).toContain('summary')
      }
      const beside = await save(publisher, values(`Told ${n}`, now), key)
      expect(beside.status, beside.said).toBe(200)

      const saved = await save(site.h, values(`Told ${n}`, `Agreed ${n}`), key)
      expect(saved.status, saved.said).toBe(200)
      const plan = await send(publisher, 'GET', `${WORKSPACES}/${key}/publish`)
      expect(JSON.parse(plan.said)).toMatchObject({ mayPublish: true, refusals: [] })
      const published = await send(publisher, 'POST', `${WORKSPACES}/${key}/publish`, {})
      expect(published.status, published.said).toBe(200)
      expect(await summaryNow()).toBe(`Agreed ${n}`)
    })
})
