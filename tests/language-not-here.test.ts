/**
 * Story 897: what is written in a language that the site lacks, or that only the workspace has, is
 * refused with nothing saved, and never dropped. An empty version in one is left out.
 */

import { afterEach, describe, expect, test } from 'bun:test'
import { SYSTEM_MEDIA_TYPE_KEYS } from '@crombolo/core'
import { aboutMain } from './support/about-main.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, V1 } from './support/harness.ts'
import { DA, EN, languageSite } from './support/language-site.ts'

const open: Array<{ close(): Promise<void> }> = []
afterEach(async () => {
  while (open.length > 0) await open.pop()?.close()
})

const FR = 'fr-FR'
const ADDED = `${FR} is only in this workspace. You can write in it once the workspace is published.`
const LACKS = 'The site has no language "de-DE".'

type Words = Record<string, string>

/** English and Danish in Main, and a workspace that adds French. */
async function site() {
  const s = await languageSite({ varies: true, workspaces: true })
  open.push(s)
  const { h } = s
  const typeKeys = { document: s.typeKey, 'document-blueprint': s.typeKey, element: s.elementKey }
  await s.vary(true, true, s.elementKey)
  const made = await h.post(`${BACKOFFICE}/crombolo/api/workspaces`, { name: 'French' })
  const { key } = (await made.json()) as { key: string }
  const there = { 'crombolo-workspace': key }
  const send = (method: string, path: string, body: object, headers = {}) =>
    h.call(`${V1}/${path}`, {
      method,
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
    })
  const added = await send(
    'POST',
    'language',
    { isoCode: FR, name: 'French', isDefault: false, isMandatory: false, fallbackIsoCode: null },
    there,
  )
  expect(added.status, await added.clone().text()).toBe(201)

  type Kind = keyof typeof typeKeys
  const body = (names: Words, titles: Words) => ({
    variants: Object.entries(names).map(([culture, name]) => ({ culture, segment: null, name })),
    values: Object.entries(titles).map(([culture, value]) => ({
      alias: 'title',
      culture,
      segment: null,
      value,
    })),
  })
  const make = (kind: Kind, names: Words, titles: Words, headers = {}) =>
    send(
      'POST',
      kind,
      { documentType: { id: typeKeys[kind] }, parent: null, ...body(names, titles) },
      headers,
    )
  const save = (kind: Kind, id: string, names: Words, titles: Words, headers = {}) =>
    send('PUT', `${kind}/${id}`, body(names, titles), headers)
  const read = async (kind: Kind, id: string, headers = {}) => {
    const item = (await (await h.call(`${V1}/${kind}/${id}`, { headers })).json()) as {
      variants: Array<{ culture: string; name: string }>
      values: Array<{ alias: string; culture: string; value: string }>
    }
    return {
      names: Object.fromEntries(
        item.variants.filter((v) => v.name).map((v) => [v.culture, v.name] as const),
      ),
      titles: Object.fromEntries(
        item.values.filter((v) => v.alias === 'title').map((v) => [v.culture, v.value] as const),
      ),
    }
  }
  const total = async (headers = {}) =>
    Promise.all(
      Object.keys(typeKeys).map(async (kind) => {
        const root = await h.call(`${V1}/tree/${kind}/root?skip=0&take=100`, { headers })
        return ((await root.json()) as { total: number }).total
      }),
    )
  return { ...s, there, send, make, save, read, total }
}

const idOf = async (response: Response): Promise<string> => {
  expect(response.status, await response.clone().text()).toBe(201)
  return response.headers.get('umb-generated-resource') as string
}

const refused = async (response: Response, words: string) => {
  const said = await response.text()
  expect(response.status, said).toBe(400)
  expect(said).toContain(JSON.stringify(words).slice(1, -1))
}

const PLACES = [
  ['one the workspace added', FR, true, ADDED],
  ['one nobody has, in a workspace', 'de-DE', true, LACKS],
  ['one nobody has, in Main', 'de-DE', false, LACKS],
  ['one a workspace added, in Main', FR, false, `The site has no language "${FR}".`],
] as const

describe(`a language the site lacks (${dialectUnderTest})`, () => {
  for (const kind of ['document', 'element', 'document-blueprint'] as const)
    for (const [what, iso, inWorkspace, words] of PLACES)
      test(`${kind}: ${what} is refused, and nothing is saved`, async () => {
        const s = await site()
        const at = inWorkspace ? s.there : {}
        const id = await idOf(await s.make(kind, { [EN]: 'Home' }, { [EN]: 'Hello' }, at))
        const before = await s.total(at)
        await refused(
          await s.make(kind, { [EN]: 'Two', [iso]: 'Deux' }, { [EN]: 'Hi', [iso]: 'Salut' }, at),
          words,
        )
        await refused(await s.make(kind, { [EN]: 'Two' }, { [iso]: 'Salut' }, at), words)
        expect(await s.total(at)).toEqual(before)

        await refused(
          await s.save(kind, id, { [EN]: 'Changed', [iso]: 'Accueil' }, { [EN]: 'Changed' }, at),
          words,
        )
        await refused(
          await s.save(kind, id, { [EN]: 'Changed' }, { [EN]: 'Changed', [iso]: 'Salut' }, at),
          words,
        )
        expect(await s.read(kind, id, at)).toEqual({
          names: { [EN]: 'Home' },
          titles: { [EN]: 'Hello' },
        })
      })

  test('an empty version in one is left out, and the others are saved', async () => {
    const s = await site()
    for (const at of [s.there, {}]) {
      const names = { [EN]: 'Home', [FR]: '' }
      const id = await idOf(await s.make('document', names, { [EN]: 'Hello', [FR]: '' }, at))
      const saved = await s.save(
        'document',
        id,
        { [EN]: 'House', [DA]: 'Hus', [FR]: ' ' },
        { [EN]: 'Hi', [DA]: 'Hej', [FR]: '' },
        at,
      )
      expect(saved.status, await saved.clone().text()).toBe(200)
      expect(await s.read('document', id, at)).toEqual({
        names: { [EN]: 'House', [DA]: 'Hus' },
        titles: { [EN]: 'Hi', [DA]: 'Hej' },
      })
    }
  })

  for (const kind of ['document', 'element'] as const)
    for (const [what, iso, inWorkspace, words] of PLACES)
      test(`${kind}: a publish, unpublish or schedule naming ${what} is refused`, async () => {
        aboutMain('1119')
        const s = await site()
        const id = await idOf(await s.make(kind, { [EN]: 'Home' }, { [EN]: 'Hello' }))
        const at = inWorkspace ? s.there : {}
        const act = (does: string, body: object) => s.send('PUT', `${kind}/${id}/${does}`, body, at)
        const live = async () =>
          (
            (await (await s.h.call(`${V1}/${kind}/${id}`)).json()) as {
              variants: Array<{ culture: string; state: string; scheduledPublishDate: unknown }>
            }
          ).variants.map((v) => [v.culture, v.state, v.scheduledPublishDate])
        const publishes = (schedule?: object) => ({
          publishSchedules: [{ culture: EN }, { culture: iso, ...(schedule ? { schedule } : {}) }],
        })
        const later = new Date(Date.now() + 86_400_000).toISOString()
        const before = await live()
        // A workspace publishes and schedules nothing alone, in whichever language.
        for (const body of [publishes(), publishes({ publishTime: later })]) {
          const answer = await act('publish', body)
          if (inWorkspace) expect(answer.status).toBe(409)
          else await refused(answer, words)
        }
        expect(await live()).toEqual(before)

        const published = await s.send('PUT', `${kind}/${id}/publish`, {
          publishSchedules: [{ culture: EN }],
        })
        expect(published.status, await published.clone().text()).toBe(200)
        const shown = await live()
        await refused(await act('unpublish', { cultures: [iso] }), words)
        if (kind === 'document' && !inWorkspace)
          await refused(
            await act('publish-with-descendants', {
              cultures: [iso],
              includeUnpublishedDescendants: true,
            }),
            words,
          )
        expect(await live()).toEqual(shown)
      })

  test('media says the same', async () => {
    const s = await site()
    const image = SYSTEM_MEDIA_TYPE_KEYS.Image
    const type = await s.h.json<object>(`${V1}/media-type/${image}`)
    const varied = await s.h.put(`${V1}/media-type/${image}`, { ...type, variesByCulture: true })
    expect(varied.status, await varied.clone().text()).toBe(200)
    const make = (names: Words, at: object) =>
      s.h.call(`${V1}/media`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...at },
        body: JSON.stringify({
          mediaType: { id: image },
          parent: null,
          values: [],
          variants: Object.entries(names).map(([culture, name]) => ({
            culture,
            segment: null,
            name,
          })),
        }),
      })
    await refused(await make({ [EN]: 'Cove', [FR]: 'Crique' }, s.there), ADDED)
    await refused(await make({ [EN]: 'Cove', 'de-DE': 'Bucht' }, s.there), LACKS)
    await refused(await make({ [EN]: 'Cove', 'de-DE': 'Bucht' }, {}), LACKS)
  })

  test('a language is written in once the workspace that added it is published', async () => {
    const s = await site()
    const key = s.there['crombolo-workspace']
    const published = await s.h.post(`${BACKOFFICE}/crombolo/api/workspaces/${key}/publish`, {
      accept: [],
    })
    expect(published.status, await published.clone().text()).toBe(200)
    const id = await idOf(await s.make('document', { [FR]: 'Accueil' }, { [FR]: 'Salut' }))
    expect(await s.read('document', id)).toEqual({
      names: { [FR]: 'Accueil' },
      titles: { [FR]: 'Salut' },
    })
  })
})
