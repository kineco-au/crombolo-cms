/** A place somebody may not open, or of another kind, is told of as one that isn't there. */
import { describe, expect, setDefaultTimeout, test } from 'bun:test'
import { DocumentPermissions as D, ElementPermissions as E } from '@crombolo/core'
import { dialectUnderTest } from './support/db.ts'
import { type Harness, V1 } from './support/harness.ts'
import { closeSites, type Kind, workspaceSite } from './support/workspace-site.ts'

setDefaultTimeout(120_000)
closeSites()

const LEAF = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const leaf = pageType({
  name: 'Leaf',
  allowAtRoot: true,
  properties: { body: { type: textstring, name: 'Body' } },
})
`

async function site() {
  const s = await workspaceSite({
    'components/content-types/leaf.type.ts': LEAF,
    'components/content-types/leaf.tsx': 'export default () => <main />\n',
  })
  const leaf = await s.typeKey('leaf')
  const bodyOf = (kind: Kind, parent: string | null) => ({
    ...s.body(kind, 'New', parent),
    ...(kind === 'document' ? { documentType: { id: leaf }, template: null } : {}),
  })
  const page = await s.make('document', 'Closed page', null)
  const media = await s.make('media', 'Closed media', null)
  const home = await s.make('document', 'Home', null)
  const pictures = await s.make('media', 'Pictures', null)
  const own = await s.workspace('Own')
  const made = await s.send(s.h, 'POST', `${V1}/document`, bodyOf('document', null), own)
  expect(made.status, await made.clone().text()).toBe(201)
  const leafPage = made.headers.get('umb-generated-resource') as string

  const ways = {
    'making a media item': (who: Harness, id: string) =>
      s.send(who, 'POST', `${V1}/media`, bodyOf('media', id), own),
    'making a page': (who: Harness, id: string) =>
      s.send(who, 'POST', `${V1}/document`, bodyOf('document', id), own),
    'copying a page': (who: Harness, id: string) =>
      s.send(
        who,
        'POST',
        `${V1}/document/${leafPage}/copy`,
        { target: { id }, relateToOriginal: false, includeDescendants: false },
        own,
      ),
  }
  const more = {
    ...ways,
    'checking a page': (who: Harness, id: string) =>
      s.send(who, 'POST', `${V1}/document/validate`, bodyOf('document', id), own),
    'moving a page': (who: Harness, id: string) =>
      s.send(who, 'PUT', `${V1}/document/${leafPage}/move`, { target: { id } }, own),
  }
  const told = async (way: keyof typeof more, who: Harness, id: string) => {
    const answer = await more[way](who, id)
    return { status: answer.status, text: await answer.text() }
  }
  const onPage = (verbs: string[]) => ({
    permissions: [{ $type: 'DocumentPermissionPresentationModel', document: { id: page }, verbs }],
  })
  const person = (alias: string, group: Record<string, unknown>) => s.person(alias, [own], group)
  return { s, page, media, home, pictures, told, onPage, person }
}

const WAYS = [
  'making a media item',
  'making a page',
  'copying a page',
  'checking a page',
  'moving a page',
] as const

describe(`a place somebody may not open (${dialectUnderTest})`, () => {
  test('is refused as one that isn’t there, and not named (story 1292)', async () => {
    const { s, page, media, home, pictures, told, onPage, person } = await site()
    const people = {
      'refused all of the page': await person('none', onPage([D.Permissions])),
      'refused Read of the page': await person(
        'unread',
        onPage(Object.values(D).filter((verb) => verb !== D.Read)),
      ),
      'starting elsewhere': await person('elsewhere', {
        ...s.startingAt('document', home),
        ...s.startingAt('media', pictures),
      }),
      'without media': await person('nomedia', {
        fallbackPermissions: [...Object.values(D), ...Object.values(E)],
      }),
    }
    const asked: Array<[keyof typeof people, string]> = [
      ['refused all of the page', page],
      ['refused Read of the page', page],
      ['starting elsewhere', page],
      ['starting elsewhere', media],
      ['without media', media],
    ]
    const apart: unknown[] = []
    for (const [who, id] of asked)
      for (const way of WAYS) {
        const [closed, nothing] = [
          await told(way, people[who], id),
          await told(way, people[who], crypto.randomUUID()),
        ]
        // Somebody who may make pages in one they can't open knows that it is there: it isn't named.
        const known = who === 'refused Read of the page'
        const same = known
          ? way === 'checking a page' || closed.status === nothing.status
          : closed.status === nothing.status && closed.text === nothing.text
        if (!same || closed.text.includes('Closed')) apart.push({ who, way, closed, nothing })
      }
    expect(apart).toEqual([])
  })

  test('is named to somebody who may open it, with why it can’t go there', async () => {
    const { s, page, media, told } = await site()
    for (const way of ['making a page', 'copying a page'] as const) {
      const closed = await told(way, s.h, page)
      expect(closed.status).toBe(400)
      expect(closed.text).toContain(`\\"Leaf\\" isn't allowed under \\"Closed page\\".`)
      const other = await told(way, s.h, media)
      expect(other).toEqual(await told(way, s.h, crypto.randomUUID()))
    }
  })
})
