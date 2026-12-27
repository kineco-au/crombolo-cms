/**
 * Story 915: children are sorted by the name they have in the language asked for, in that
 * language's own order, in Main and in a workspace; pages and media alike.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, V1 } from './support/harness.ts'
import { DA, EN, languageSite } from './support/language-site.ts'
import { DE, mediaLanguageSite, picture } from './support/media-languages.ts'

const open: Array<{ close(): unknown }> = []
afterEach(async () => {
  while (open.length > 0) await open.pop()?.close()
})

type Asked = { field?: string; direction?: string; culture?: string | null }
const asks = (asked: Asked) => JSON.stringify({ field: 'Name', direction: 'Ascending', ...asked })
const headers = (workspace?: string) => ({
  'content-type': 'application/json',
  ...(workspace ? { 'crombolo-workspace': workspace } : {}),
})

/** Three pages under Home in both languages, and one in English alone. */
async function pages() {
  const s = await languageSite({ varies: true, workspaces: true })
  open.push(s)
  const both = (en: string, da: string) => ({ [EN]: en, [DA]: da })
  const home = await s.create(both('Home', 'Hjem'), both('Home', 'Hjem'))
  const named: Record<string, string> = {}
  for (const [en, da] of [
    ['cherry', 'Ærter'],
    ['Apple', 'Ål'],
    ['Banana', 'Ørred'],
  ] as const)
    named[await s.create(both(en, da), both(en, da), home)] = en
  named[await s.create({ [EN]: 'Date' }, { [EN]: 'Date' }, home)] = 'Date'
  const sort = (asked: Asked, workspace?: string, at = home) =>
    s.h.call(`${V1}/document/${at}/sort-children`, {
      method: 'PUT',
      headers: headers(workspace),
      body: asks(asked),
    })
  /** The pages by their English names, in the order they stand in. */
  const order = async (workspace?: string) => {
    const listed = await s.h.call(`${V1}/tree/document/children?parentId=${home}&take=100`, {
      headers: headers(workspace),
    })
    const { items } = (await listed.json()) as { items: Array<{ id: string }> }
    return items.map((item) => named[item.id])
  }
  const sorted = async (asked: Asked, workspace?: string) => {
    const done = await sort(asked, workspace)
    expect(done.status, await done.clone().text()).toBe(200)
    return order(workspace)
  }
  const keyOf = (name: string) => Object.entries(named).find(([, n]) => n === name)?.[0] as string
  const opened = async (name: string) => {
    const made = await s.h.post(`${BACKOFFICE}/crombolo/api/workspaces`, { name })
    expect(made.status, await made.clone().text()).toBe(201)
    return ((await made.json()) as { key: string }).key
  }
  return { ...s, home, sort, order, sorted, keyOf, opened, both }
}

describe(`children sorted in a language (${dialectUnderTest}, story 915)`, () => {
  test('pages go by their names in it, one without by the name it is shown under', async () => {
    const s = await pages()
    expect(await s.sorted({ culture: EN })).toEqual(['Apple', 'Banana', 'cherry', 'Date'])
    // Danish ends æ, ø, å.
    const danish = ['Date', 'cherry', 'Banana', 'Apple']
    expect(await s.sorted({ culture: DA })).toEqual(danish)
    expect(await s.sorted({ culture: 'DA-dk', direction: 'Descending' })).toEqual(
      danish.toReversed(),
    )
    for (const none of [{}, { culture: null }, { culture: '' }]) {
      await s.sorted({ culture: DA })
      expect(await s.sorted(none)).toEqual(['Apple', 'Banana', 'cherry', 'Date'])
    }
  })

  test('with no language they go by the site’s default, whichever was made first', async () => {
    const s = await pages()
    for (const [iso, name, isDefault] of [
      [DA, 'Danish', true],
      [EN, 'English', false],
    ] as const)
      await s.h.put(`${V1}/language/${iso}`, {
        name,
        isDefault,
        isMandatory: false,
        fallbackIsoCode: null,
      })
    expect(await s.sorted({})).toEqual(['Date', 'cherry', 'Banana', 'Apple'])
  })

  test('by the day changed, they go by the date the list shows in that language', async () => {
    const s = await pages()
    await Bun.sleep(1100)
    await s.save(s.keyOf('cherry'), s.both('cherry', 'Ærter'), s.both('cherry', 'Nye ærter'))
    for (const culture of [EN, DA])
      expect((await s.sorted({ field: 'UpdateDate', direction: 'Descending', culture }))[0]).toBe(
        'cherry',
      )
  })

  test('a language the site lacks is refused, and nothing moves', async () => {
    const s = await pages()
    const before = await s.order()
    for (const asked of [{ culture: 'fr-FR' }, { culture: 'fr-FR', field: 'CreateDate' }]) {
      const refused = await s.sort(asked)
      expect(refused.status).toBe(400)
      expect(await refused.text()).toContain('fr-FR')
    }
    expect(await s.order()).toEqual(before)
  })

  test('in a workspace they go by the names it has there', async () => {
    const s = await pages()
    const before = await s.order()
    const work = await s.opened('Names')
    const page = s.keyOf('Apple')
    const saved = await s.h.call(`${V1}/document/${page}`, {
      method: 'PUT',
      headers: headers(work),
      body: JSON.stringify(s.input(page, s.both('Apple', 'Abe'), s.both('Apple', 'Abe'))),
    })
    expect(saved.status, await saved.clone().text()).toBe(200)
    expect((await s.sort({ culture: 'fr-FR' }, work)).status).toBe(400)
    expect((await s.sort({ culture: DA }, work)).status).toBe(200)
    // Its order waits for the publish, as every reorder there does.
    expect(await s.order()).toEqual(before)
    const published = await s.h.post(`${BACKOFFICE}/crombolo/api/workspaces/${work}/publish`, {})
    expect(published.status, await published.clone().text()).toBe(200)
    expect(await s.order()).toEqual(['Apple', 'Date', 'cherry', 'Banana'])
  })

  test('media goes by its names in the language too', async () => {
    const s = await mediaLanguageSite({ type: { varies: true } })
    open.push(s)
    const named: Record<string, string> = {}
    for (const [en, de] of [
      ['Oil', 'Öl'],
      ['Apple', 'Zebra'],
      ['Pear', 'Birne'],
    ] as const)
      named[
        await s.create({ [EN]: en, [DE]: de }, [await s.file(EN, `${en}.png`, { body: picture() })])
      ] = en
    const sorted = async (asked: Asked, workspace?: string) => {
      const done = await s.h.call(`${V1}/media/root/sort-children`, {
        method: 'PUT',
        headers: headers(workspace),
        body: asks(asked),
      })
      expect(done.status, await done.clone().text()).toBe(200)
      const listed = await s.h.call(`${V1}/tree/media/root?take=100`, {
        headers: headers(workspace),
      })
      const { items } = (await listed.json()) as { items: Array<{ id: string }> }
      return items.flatMap((item) => named[item.id] ?? [])
    }
    expect(await sorted({ culture: DE })).toEqual(['Pear', 'Oil', 'Apple'])
    expect(await sorted({ culture: EN })).toEqual(['Apple', 'Oil', 'Pear'])
    await sorted({ culture: DE })
    expect(await sorted({})).toEqual(['Apple', 'Oil', 'Pear'])
    const refused = await s.h.put(
      `${V1}/media/root/sort-children`,
      JSON.parse(asks({ culture: DA })),
    )
    expect(refused.status).toBe(400)
    expect(await refused.text()).toContain(DA)
  })
})
