/**
 * Story 1027: a release asks about what its workspaces do to each other, keeps what is agreed to
 * till its time, and publishes blocks changed in different languages of one field together.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { ContentTypeRepository, DocumentRepository, LanguageRepository } from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import { type Harness, V1 } from './support/harness.ts'
import { timeHeldInWorkspace } from './support/page-times.ts'
import { make, releaseCall, show } from './support/releases.ts'
import { BULLETIN, bulletinInput, DE, EN, quote } from './support/two-languages.ts'
import { closeSites, type Site, site, WORKSPACES } from './support/waiting-workspaces.ts'

afterEach(closeSites)

const HOUR = 3_600_000
const inHours = (n: number) => new Date(Date.now() + n * HOUR)

/** Pages that go under one another. */
const NESTING = `import { pageType, textarea } from '@crombolo/crombolo/schema'

export const note = pageType({
  name: 'Note',
  allowAtRoot: true,
  get allowChildren() {
    return [note]
  },
  properties: { body: { type: textarea, name: 'Body' }, more: { type: textarea, name: 'More' } },
})
`

interface Answer {
  message?: string
  blockers?: string[]
  warnings?: string[]
  toAccept?: Array<{ id: string; title: string; accept: string; workspace?: string }>
}

const publish = async (s: Site, key: string, asked: object, who: Harness = s.people.editor) => {
  const response = await releaseCall(s, who, 'POST', `${key}/publish`, asked)
  const text = await response.text()
  return { status: response.status, body: JSON.parse(text) as Answer }
}
const send = async (s: Site, method: string, path: string, body: unknown, workspace?: string) =>
  s.ok(await s.call(s.people.editor, method, `${V1}${path}`, body, workspace))
/** What publishing it now asks and says, changing nothing. */
const tried = (s: Site, key: string, accept: string[] = []) =>
  publish(s, key, { rehearse: true, accept })
const timesOf = async (s: Site, page: string) =>
  (await new DocumentRepository(s.db).scheduleEntries(page)).length

/** Two workspaces with a time each for one page. */
async function twoTimes(s: Site) {
  const memo = await s.page('note', 'Memo')
  const [spring, sale] = [await s.workspace('Spring', []), await s.workspace('Sale', [])]
  await timeHeldInWorkspace(s.db, spring, memo, inHours(50), null, 'unpublish')
  await timeHeldInWorkspace(s.db, sale, memo, inHours(60), null, 'unpublish')
  const { key } = await make(s, s.people.editor, 'Launch', [spring, sale])
  return { memo, spring, sale, key }
}

const order = (s: Site, pages: string[], workspace?: string) =>
  send(
    s,
    'PUT',
    '/document/sort',
    { parent: null, sorting: pages.map((id, sortOrder) => ({ id, sortOrder })) },
    workspace,
  )

describe(`what the workspaces of a release do to each other (${dialectUnderTest}, story 1027)`, () => {
  test('two times for one page are in its list to accept, naming both, and accepted there', async () => {
    const s = await site()
    const { memo, sale, key } = await twoTimes(s)
    const { status, body } = await tried(s, key)
    expect(status, JSON.stringify(body)).toBe(409)
    expect(body.blockers).toHaveLength(1)
    expect(body.toAccept).toMatchObject([
      { id: 'schedule-changed', accept: 'schedule-changed', workspace: sale },
    ])
    const title = body.toAccept?.[0]?.title ?? ''
    for (const name of ['Sale', 'Spring', 'Memo']) expect(title).toContain(name)

    // Agreed to, it goes; not agreed to, nothing does.
    expect((await publish(s, key, {})).status).toBe(409)
    expect(await timesOf(s, memo)).toBe(0)
    expect((await tried(s, key, ['schedule-changed'])).status).toBe(200)
    const done = await publish(s, key, { accept: ['schedule-changed'] })
    expect(done.status, JSON.stringify(done.body)).toBe(200)
    expect(await timesOf(s, memo)).toBe(1)
  })

  test('agreed to as it is scheduled, it holds at its time', async () => {
    const s = await site()
    const { memo, key } = await twoTimes(s)
    const at = inHours(3)
    const refused = await publish(s, key, { at: at.toISOString() })
    expect(refused.status).toBe(409)
    expect(refused.body.toAccept?.map((l) => l.id)).toEqual(['schedule-changed'])
    const set = await publish(s, key, { at: at.toISOString(), accept: ['schedule-changed'] })
    expect(set.status, JSON.stringify(set.body)).toBe(200)
    const ran = await s.admin.server.runScheduledWorkspaces(new Date(at.getTime() + 1000))
    expect(ran.published).toEqual([key])
    expect(await show(s, s.people.editor, key)).toMatchObject({ state: 'published' })
    expect(await timesOf(s, memo)).toBe(1)
  })

  test('so it does for workspaces approved before', async () => {
    const s = await site()
    const terms = await s.page('policy', 'Terms')
    const spring = await s.workspace('Spring', [[terms, 'Terms new']])
    const sale = await s.workspace('Sale', [])
    await timeHeldInWorkspace(s.db, spring, terms, inHours(50), null, 'unpublish')
    await timeHeldInWorkspace(s.db, sale, terms, inHours(60), null, 'unpublish')
    // In the release first, so that neither is published by its approval.
    const { key } = await make(s, s.people.editor, 'Launch', [spring, sale])
    for (const each of [spring, sale]) {
      await s.send(each)
      await s.approve(s.people.legal, each)
    }
    const at = inHours(3)
    const set = await publish(s, key, { at: at.toISOString(), accept: ['schedule-changed'] })
    expect(set.status, JSON.stringify(set.body)).toBe(200)
    const ran = await s.admin.server.runScheduledWorkspaces(new Date(at.getTime() + 1000))
    expect(ran.published).toEqual([key])
  })

  test('all of it is asked at once, what each asks by itself and what comes of the others', async () => {
    const s = await site({ files: { 'components/content-types/note.type.ts': NESTING } })
    const { memo, spring, sale, key } = await twoTimes(s)
    const home = await s.page('note', 'Home')
    const type = (await new ContentTypeRepository(s.db).byAlias('note'))?.key
    await s.ok(
      await s.call(
        ...([s.people.editor, 'POST', `${V1}/document`] as const),
        {
          ...{ documentType: { id: type }, parent: { id: home }, template: null, values: [] },
          variants: [{ culture: null, segment: null, name: 'Below' }],
        },
        spring,
      ),
      201,
    )
    await send(s, 'DELETE', `/document/${home}`, undefined, sale)
    const { status, body } = await tried(s, key)
    expect(status).toBe(409)
    const plans = await Promise.all(
      [spring, sale].map((one) => s.people.editor.json<Answer>(`${WORKSPACES}/${one}/publish`)),
    )
    const own = plans.flatMap((p) => p.toAccept ?? []).map((l) => l.accept)
    const more = (body.toAccept ?? []).map((l) => l.accept)
    expect(own).toHaveLength(1)
    expect(more).toHaveLength(2)
    expect((await tried(s, key, own)).status).toBe(409)
    const whole = await publish(s, key, { accept: [...own, ...more] })
    expect(whole.status, JSON.stringify([own, more, whole.body])).toBe(200)
    expect(await timesOf(s, memo)).toBe(1)
  })

  test('blocks changed in different languages of one field are published together', async () => {
    const s = await site({ files: BULLETIN })
    await new LanguageRepository(s.db).save({
      ...{ isoCode: DE, cultureName: 'German', fallbackIsoCode: null },
      ...{ isDefault: false, isMandatory: false },
    })
    const type = (await new ContentTypeRepository(s.db).byAlias('bulletin'))?.key as string
    const input = await bulletinInput(s.db)
    const body = (words: Record<string, string>) => {
      const { values, variants } = input({ en: 'Hello', de: 'Hallo' }, { all: quote('all', words) })
      return { template: null, values, variants }
    }
    const first = { [EN]: 'One', [DE]: 'Eins' }
    const made = await s.ok(
      await s.call(s.admin, 'POST', `${V1}/document`, {
        ...{ documentType: { id: type }, parent: null },
        ...body(first),
      }),
      201,
    )
    const page = made.headers.get('umb-generated-resource') as string
    await s.ok(
      await s.call(s.admin, 'PUT', `${V1}/document/${page}/publish`, {
        publishSchedules: [{ culture: EN }, { culture: DE }],
      }),
    )
    const [english, german] = [await s.workspace('English', []), await s.workspace('German', [])]
    await send(s, 'PUT', `/document/${page}`, body({ ...first, [EN]: 'Two' }), english)
    await send(s, 'PUT', `/document/${page}`, body({ ...first, [DE]: 'Zwei' }), german)
    const release = await make(s, s.people.editor, 'Launch', [english, german])
    expect(release.conflicts).toEqual([])
    const done = await publish(s, release.key, {})
    expect(done.status, JSON.stringify(done.body)).toBe(200)
    const { values } = await s.admin.json<{ values: Array<{ alias: string; value: unknown }> }>(
      `${V1}/document/${page}/published`,
    )
    const all = values.find((v) => v.alias === 'all')?.value as
      | { contentData: Array<{ values: Array<{ culture: string; value: unknown }> }> }
      | undefined
    expect(
      Object.fromEntries(all?.contentData[0]?.values.map((v) => [v.culture, v.value]) ?? []),
    ).toEqual({ [EN]: 'Two', [DE]: 'Zwei' })
  })

  test('the same words changed in both are still settled first', async () => {
    const s = await site()
    const memo = await s.page('note', 'Memo')
    const spring = await s.workspace('Spring', [[memo, 'Memo one']])
    const sale = await s.workspace('Sale', [[memo, 'Memo two']])
    const release = await make(s, s.people.editor, 'Launch', [spring, sale])
    expect(release.conflicts.length).toBeGreaterThan(0)
    const { status, body } = await tried(s, release.key)
    expect(status).toBe(409)
    expect(body.toAccept ?? []).toEqual([])
  })

  test('an order replaced is said before it is published, together and one after the other', async () => {
    const s = await site()
    const pages = [await s.page('note', 'A'), await s.page('note', 'B'), await s.page('note', 'C')]
    const [a, b, c] = pages as [string, string, string]
    const spring = await s.workspace('Spring', [])
    const sale = await s.workspace('Sale', [])
    await order(s, [c, a, b], spring)
    await order(s, [b, a, c], sale)
    const release = await make(s, s.people.editor, 'Launch', [spring, sale])
    const { status, body } = await tried(s, release.key)
    expect(status, JSON.stringify(body)).toBe(200)
    expect(body.warnings).toHaveLength(1)
    for (const word of ['Sale', 'Spring', 'order']) expect(body.warnings?.[0]).toContain(word)

    // One after the other.
    await s.ok(await releaseCall(s, s.people.editor, 'DELETE', release.key), 204)
    const notes = async (workspace: string) =>
      (
        await s.people.editor.json<{ notes?: Array<{ says: string }> }>(
          `${WORKSPACES}/${workspace}/publish`,
        )
      ).notes ?? []
    expect(await notes(sale)).toEqual([])
    await s.ok(await s.merge(s.people.editor, spring))
    expect((await notes(sale)).map((n) => n.says)).toEqual([expect.stringContaining('order')])
    const alone = (await (
      await s.ok(await s.merge(s.people.editor, sale, { rehearse: true }))
    ).json()) as Answer
    expect(alone.warnings).toEqual([expect.stringContaining('order')])
    await s.ok(await s.merge(s.people.editor, sale))
  })

  test('nothing is said of an order Main has not changed, or has as the workspace does', async () => {
    const s = await site()
    const pages = [await s.page('note', 'A'), await s.page('note', 'B')]
    const [a, b] = pages as [string, string]
    const spring = await s.workspace('Spring', [])
    await order(s, [b, a], spring)
    const says = async () => {
      const tried = await s.ok(await s.merge(s.people.editor, spring, { rehearse: true }))
      return ((await tried.json()) as Answer).warnings ?? []
    }
    expect(await says()).toEqual([])
    await order(s, [b, a])
    expect(await says()).toEqual([])
  })
})
