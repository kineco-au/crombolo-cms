/**
 * Story 926: a page in languages with a draft in Main, and a workspace that changes it: a draft in
 * the language it changes, in another, in what they share and in one never published; on a page
 * that varied from the start, on one whose field started to vary, and on one whose field stopped.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, V1 } from './support/harness.ts'
import { DA, EN, languageSite, type Words } from './support/language-site.ts'
import { expectUndamaged } from './support/undamaged.ts'

const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`
const DRAFT = 'publishes-shared-draft'
const NAMES: Record<string, string> = { [EN]: 'Home', [DA]: 'Hjem' }
const TITLES = { [EN]: 'Welcome', [DA]: 'Velkommen' }
const BOTH = [EN, DA]

const open: Array<Awaited<ReturnType<typeof languageSite>>> = []
afterEach(async () => {
  const left = open.splice(0)
  try {
    for (const { h } of left) await expectUndamaged(h)
  } finally {
    for (const each of left) await each.close()
  }
})

/** A title as `title()` and the footer, by language. */
const words = (en: string, da: string, footer = 'Footer') => ({
  [`title@${EN}`]: en,
  [`title@${DA}`]: da,
  footer,
})

async function site(varies: boolean) {
  const s = await languageSite({ writesMain: '1123', varies, workspaces: true })
  open.push(s)
  const send = (method: string, path: string, body?: unknown, workspace?: string) =>
    s.h.call(path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(workspace ? { 'crombolo-workspace': workspace } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const ok = async (response: Response) => {
    expect(response.status, await response.clone().text()).toBeLessThan(300)
    return response
  }
  const opened = async () =>
    (
      (await (await ok(await send('POST', WORKSPACES, { name: 'Spring' }))).json()) as {
        key: string
      }
    ).key
  /** The page's words saved in a workspace. */
  const edit = async (key: string, workspace: string, titles: Words, footer = 'Footer') => {
    const {
      key: _k,
      contentTypeKey: _t,
      parentKey: _p,
      ...body
    } = s.input(
      key,
      typeof titles === 'string'
        ? 'Home'
        : Object.fromEntries(Object.keys(titles).map((iso) => [iso, NAMES[iso] as string])),
      titles,
    )
    const values = body.values.map((v) => (v.alias === 'footer' ? { ...v, value: footer } : v))
    await ok(await send('PUT', `${V1}/document/${key}`, { ...body, values }, workspace))
  }
  const take = (workspace: string, accept: string[] = []) =>
    send('POST', `${WORKSPACES}/${workspace}/publish`, { accept })
  /** Published, refused first where the draft is asked about; Main untouched until then. */
  const goes = async (key: string, workspace: string, asked: boolean) => {
    const before = [await s.draft(key), await s.live(key)]
    const first = await take(workspace)
    const said = await first.text()
    expect(first.status, said).toBe(asked ? 409 : 200)
    if (!asked) return
    expect(said).toContain('were not published')
    expect([await s.draft(key), await s.live(key)]).toEqual(before)
    await ok(await take(workspace, [DRAFT]))
  }
  return { ...s, opened, edit, goes, take, ok }
}
type Site = Awaited<ReturnType<typeof site>>

/** Home, live in English and in Danish where asked, written in both. */
const HOMES: Array<[string, (danish: boolean) => Promise<{ s: Site; home: string }>]> = [
  [
    'varied from the start',
    async (danish) => {
      const s = await site(true)
      const home = await s.create(NAMES, TITLES)
      await s.publish(home, danish ? BOTH : [EN])
      return { s, home }
    },
  ],
  [
    'whose field started to vary',
    async (danish) => {
      const s = await site(false)
      const home = await s.create('Home', 'Welcome')
      await s.publish(home)
      await s.vary(true)
      await s.save(home, NAMES, TITLES)
      if (danish) await s.publish(home, [DA])
      return { s, home }
    },
  ],
]

for (const [which, begin] of HOMES)
  describe(`a page ${which}, with a draft in Main (${dialectUnderTest}, story 926)`, () => {
    for (const when of ['before', 'after'] as const) {
      const tried = async (
        danish: boolean,
        draft: (s: Site, home: string) => Promise<unknown>,
        change: (s: Site, home: string, here: string) => Promise<unknown>,
      ) => {
        const { s, home } = await begin(danish)
        if (when === 'before') await draft(s, home)
        const here = await s.opened()
        await change(s, home, here)
        if (when === 'after') await draft(s, home)
        return { s, home, here }
      }
      const said = `saved ${when} the change there`
      /** What the workspace has of a language it leaves alone, by when the draft was saved. */
      const left = (drafted: string, was: string) => (when === 'before' ? drafted : was)

      test(`a draft in the language it changes, ${said}: a conflict, or replaced once accepted`, async () => {
        const { s, home, here } = await tried(
          true,
          (s, home) => s.save(home, NAMES, { ...TITLES, [EN]: 'Drafted' }),
          (s, home, here) => s.edit(home, here, { ...TITLES, [EN]: 'There' }),
        )
        if (when === 'after') {
          const refused = await s.take(here, [DRAFT])
          expect(refused.status).toBe(409)
          expect(await refused.text()).toContain('title')
          expect(await s.live(home)).toEqual(words('Welcome', 'Velkommen'))
          expect(await s.draft(home)).toEqual(words('Drafted', 'Velkommen'))
          return
        }
        await s.goes(home, here, true)
        expect(await s.live(home)).toEqual(words('There', 'Velkommen'))
        expect(await s.draft(home)).toEqual(words('There', 'Velkommen'))
      })

      test(`a draft in another language, ${said}: left as it is, unasked`, async () => {
        const { s, home, here } = await tried(
          true,
          (s, home) => s.save(home, NAMES, { ...TITLES, [DA]: 'Udkast' }),
          (s, home, here) =>
            s.edit(home, here, { [EN]: 'There', [DA]: left('Udkast', 'Velkommen') }),
        )
        await s.goes(home, here, false)
        expect(await s.live(home)).toEqual(words('There', 'Velkommen'))
        expect(await s.draft(home)).toEqual(words('There', 'Udkast'))
      })

      test(`a draft of what they share, ${said}: asked about, then live`, async () => {
        const { s, home, here } = await tried(
          true,
          (s, home) => s.save(home, NAMES, TITLES, 'Drafted'),
          (s, home, here) =>
            s.edit(home, here, { ...TITLES, [EN]: 'There' }, left('Drafted', 'Footer')),
        )
        await s.goes(home, here, true)
        expect(await s.live(home)).toEqual(words('There', 'Velkommen', 'Drafted'))
        expect(await s.draft(home)).toEqual(words('There', 'Velkommen', 'Drafted'))
      })

      test(`a draft in one language, ${said}, of what they share: asked about, then live`, async () => {
        const { s, home, here } = await tried(
          true,
          (s, home) => s.save(home, NAMES, { ...TITLES, [DA]: 'Udkast' }),
          (s, home, here) =>
            s.edit(home, here, { ...TITLES, [DA]: left('Udkast', 'Velkommen') }, 'There'),
        )
        await s.goes(home, here, true)
        expect(await s.live(home)).toEqual(words('Welcome', 'Udkast', 'There'))
      })

      test(`a draft in a language never published, ${said} of another and of what they share: stays a draft, unasked`, async () => {
        const { s, home, here } = await tried(
          false,
          (s, home) => s.save(home, NAMES, { ...TITLES, [DA]: 'Udkast' }),
          (s, home, here) =>
            s.edit(home, here, { [EN]: 'There', [DA]: left('Udkast', 'Velkommen') }, 'There'),
        )
        await s.goes(home, here, false)
        expect(await s.live(home)).toEqual({ [`title@${EN}`]: 'There', footer: 'There' })
        expect(await s.draft(home)).toEqual(words('There', 'Udkast', 'There'))
      })

      test(`a language never published changed there, a draft in the live one ${said}: neither goes live, unasked`, async () => {
        const { s, home, here } = await tried(
          false,
          (s, home) => s.save(home, NAMES, { ...TITLES, [EN]: 'Drafted' }),
          (s, home, here) => s.edit(home, here, { [EN]: left('Drafted', 'Welcome'), [DA]: 'Der' }),
        )
        await s.goes(home, here, false)
        expect(await s.live(home)).toEqual({ [`title@${EN}`]: 'Welcome', footer: 'Footer' })
        expect(await s.draft(home)).toEqual(words('Drafted', 'Der'))
      })
    }
  })

describe(`a field that starts or stops varying around a draft (${dialectUnderTest}, story 926)`, () => {
  test('started with a draft: another language changed there leaves the draft, and what is live', async () => {
    const s = await site(false)
    const home = await s.create('Home', 'Welcome')
    await s.publish(home)
    await s.save(home, 'Home', 'Drafted')
    await s.vary(true)
    const here = await s.opened()
    await s.edit(home, here, { [EN]: 'Drafted', [DA]: 'Der' })
    expect(await s.live(home)).toEqual({ [`title@${EN}`]: 'Welcome', footer: 'Footer' })
    await s.goes(home, here, false)
    expect(await s.live(home)).toEqual(words('Welcome', 'Der'))
    expect(await s.draft(home)).toEqual(words('Drafted', 'Der'))
  })

  test('started with a draft, changed there before: the draft is asked about', async () => {
    const s = await site(false)
    const home = await s.create('Home', 'Welcome')
    await s.publish(home)
    const here = await s.opened()
    await s.edit(home, here, 'There')
    await s.save(home, 'Home', 'Welcome', 'Drafted')
    await s.vary(true)
    await s.goes(home, here, true)
    const now = { [`title@${EN}`]: 'There', footer: 'Drafted' }
    expect(await s.live(home)).toMatchObject(now)
    expect(await s.draft(home)).toMatchObject(now)
    expect(Object.keys(await s.languages(home))).toEqual([EN])
  })

  test('stopped with a draft in the default language: asked about, then live', async () => {
    const s = await site(true)
    const home = await s.create(NAMES, TITLES)
    await s.publish(home, BOTH)
    await s.save(home, NAMES, { ...TITLES, [EN]: 'Drafted' })
    await s.vary(false)
    expect(await s.live(home)).toMatchObject({ title: 'Welcome', footer: 'Footer' })
    const here = await s.opened()
    await s.edit(home, here, 'Drafted', 'There')
    await s.goes(home, here, true)
    expect(await s.live(home)).toEqual({ title: 'Drafted', footer: 'There' })
  })

  test('stopped with a draft, changed there before: the draft is asked about', async () => {
    const s = await site(true)
    const home = await s.create(NAMES, TITLES)
    await s.publish(home, BOTH)
    const here = await s.opened()
    await s.edit(home, here, { ...TITLES, [EN]: 'There' })
    await s.save(home, NAMES, TITLES, 'Drafted')
    await s.vary(false)
    await s.goes(home, here, true)
    expect(await s.live(home)).toEqual({ title: 'There', footer: 'Drafted' })
    expect(await s.draft(home)).toEqual({ title: 'There', footer: 'Drafted' })
  })
})
