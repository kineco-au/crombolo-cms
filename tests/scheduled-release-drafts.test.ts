/**
 * Story 969: an agreement to publish a draft of Main's, given as a release or a workspace is
 * scheduled or approved, holds at its time for the draft it was given for, and for no later one.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { dialectUnderTest } from './support/db.ts'
import { V1 } from './support/harness.ts'
import { make, releaseCall, show } from './support/releases.ts'
import { closeSites, type Site, site, type, WORKSPACES } from './support/waiting-workspaces.ts'

afterEach(closeSites)

const DRAFT = 'publishes-shared-draft'
const at = () => new Date(Date.now() + 30 * 3600_000)
const after = (time: Date) => new Date(time.getTime() + 1000)

const until = async (check: () => Promise<boolean>) => {
  for (let i = 0; i < 100; i++) {
    if (await check()) return
    await Bun.sleep(50)
  }
  throw new Error('It never came.')
}

describe(`a draft of Main's agreed to and scheduled (${dialectUnderTest}, story 969)`, () => {
  /** A page changed in a workspace, and drafts of its other field in Main. */
  const changed = async (type: 'note' | 'policy') => {
    const s = await site({ writesMain: '1123' })
    const page = await s.page(type, 'Home')
    const key = await s.workspace('Spring', [[page, 'Home sale']])
    const draft = async (more: string) =>
      s.ok(
        await s.admin.call(`${V1}/document/${page}`, {
          method: 'PUT',
          headers: { 'content-type': 'application/json', 'crombolo-accept': 'scheduled' },
          body: JSON.stringify({
            template: null,
            values: Object.entries({ body: 'Home first', more }).map(([alias, value]) => ({
              alias,
              culture: null,
              segment: null,
              value,
            })),
            variants: [{ culture: null, segment: null, name: 'Home' }],
          }),
        }),
      )
    const more = async () =>
      (
        await s.admin.json<{ values: Array<{ alias: string; value: unknown }> }>(
          `${V1}/document/${page}`,
        )
      ).values.find((v) => v.alias === 'more')?.value
    return { s, page, key, draft, more }
  }

  const approved = async (accept: string[], draftFirst?: string) => {
    const all = await changed('policy')
    if (draftFirst) await all.draft(draftFirst)
    await all.s.send(all.key, { hold: true })
    await all.s.approve(all.s.people.legal, all.key, { accept })
    return all
  }

  const inRelease = async (s: Site, key: string, time: Date, accept: string[] = []) => {
    const release = await make(s, s.people.editor, 'Launch', [key])
    return { release: release.key, answer: await schedule(s, release.key, time, accept) }
  }
  const schedule = (s: Site, release: string, time: Date, accept: string[]) =>
    releaseCall(s, s.people.editor, 'POST', `${release}/publish`, {
      at: time.toISOString(),
      accept,
    })
  const alone = (s: Site, key: string, time: Date, accept: string[] = []) =>
    s.merge(s.people.editor, key, { at: time.toISOString(), accept })
  const run = (s: Site, time: Date) => s.admin.server.runScheduledWorkspaces(after(time))

  for (const accept of ['its kind', 'the page'])
    test(`by ${accept}, for a release: it is published at its time, the draft with it`, async () => {
      const { s, page, key, draft, more } = await changed('note')
      await draft('Drafted')
      const time = at()
      const { release, answer } = await inRelease(s, key, time)
      expect(answer.status).toBe(409)
      expect(await answer.text()).toContain('were not published')
      const asked = accept === 'its kind' ? DRAFT : `${DRAFT}:${page}`
      await s.ok(await schedule(s, release, time, [asked]))
      expect((await show(s, s.people.editor, release)).goLive).toMatchObject({ reason: null })
      expect((await run(s, time)).published).toEqual([release])
      expect(await s.inMain(page)).toEqual({ body: 'Home sale', state: 'Published' })
      expect(await more()).toBe('Drafted')
    })

  test('for a release, and edited since: said and not published, till it is scheduled again', async () => {
    const { s, page, key, draft, more } = await changed('note')
    await draft('Drafted')
    const time = at()
    const { release, answer } = await inRelease(s, key, time, [DRAFT])
    await s.ok(answer)
    await draft('Half writ')
    const reason = async () => (await show(s, s.people.editor, release)).goLive?.reason
    await until(async () => (await reason()) !== null)
    expect(await reason()).toContain('were not published')
    // Given another time without agreeing again, it is refused.
    expect((await schedule(s, release, time, [])).status).toBe(409)
    expect(await s.inMain(page)).toMatchObject({ body: 'Home first' })
    await s.ok(await schedule(s, release, time, [DRAFT]))
    expect((await run(s, time)).published).toEqual([release])
    expect(await more()).toBe('Half writ')
  })

  test('for a release, and edited since: at its time it is not published', async () => {
    const { s, page, key, draft, more } = await changed('note')
    await draft('Drafted')
    const time = at()
    const { release, answer } = await inRelease(s, key, time, [DRAFT])
    await s.ok(answer)
    await draft('Half writ')
    expect((await run(s, time)).published).toEqual([])
    expect((await show(s, s.people.editor, release)).state).toBe('not-published')
    expect(await s.inMain(page)).toMatchObject({ body: 'Home first' })
    expect(await more()).toBe('Half writ')
  })

  test('by the approver of one in a release: it is published at its time', async () => {
    const { s, key, more } = await approved([DRAFT], 'Drafted')
    const time = at()
    const { release, answer } = await inRelease(s, key, time)
    await s.ok(answer)
    expect((await run(s, time)).published).toEqual([release])
    expect(await more()).toBe('Drafted')
  })

  test('as a release is scheduled, of a member approved before the draft: it is published at its time', async () => {
    const { s, key, draft, more } = await approved([])
    await draft('Drafted')
    const time = at()
    const { release, answer } = await inRelease(s, key, time)
    expect(answer.status).toBe(409)
    await s.ok(await schedule(s, release, time, [DRAFT]))
    expect((await run(s, time)).published).toEqual([release])
    expect(await more()).toBe('Drafted')
  })

  test('as a release is scheduled, of an approved member, and edited since: not published', async () => {
    const { s, page, key, draft } = await approved([])
    await draft('Drafted')
    const time = at()
    const { answer } = await inRelease(s, key, time, [DRAFT])
    await s.ok(answer)
    await draft('Half writ')
    expect((await run(s, time)).published).toEqual([])
    expect(await s.inMain(page)).toMatchObject({ body: 'Home first' })
  })

  test('by the approver of one scheduled alone: it is published at its time', async () => {
    const { s, key, more } = await approved([DRAFT], 'Drafted')
    const time = at()
    await s.ok(await alone(s, key, time))
    // Given another time, it still holds.
    const later = new Date(time.getTime() + 3600_000)
    await s.ok(await alone(s, key, later))
    expect((await run(s, later)).published).toEqual([key])
    expect(await more()).toBe('Drafted')
  })

  test('by the approver of one scheduled alone, and edited since: not published', async () => {
    const { s, page, key, draft } = await approved([DRAFT], 'Drafted')
    const time = at()
    await s.ok(await alone(s, key, time))
    await draft('Half writ')
    expect((await run(s, time)).published).toEqual([])
    expect(await s.inMain(page)).toMatchObject({ body: 'Home first' })
    expect((await s.call(s.people.editor, 'GET', `${WORKSPACES}/${key}`)).status).toBe(200)
  })

  test('what a deletion takes that grew since its approval, agreed to as the release is scheduled', async () => {
    const s = await site({
      writesMain: '1123',
      files: {
        'components/content-types/policy.type.ts': type('policy', 'Policy').replace(
          'allowAtRoot: true,',
          'allowAtRoot: true,\n  get allowChildren() {\n    return [policy]\n  },',
        ),
      },
    })
    const page = await s.page('policy', 'Terms')
    const below = await s.page('policy', 'Below')
    const key = await s.workspace('Tidy', [])
    await s.ok(await s.call(s.people.editor, 'DELETE', `${V1}/document/${page}`, undefined, key))
    await s.send(key, { hold: true })
    await s.approve(s.people.legal, key)
    await s.ok(
      await s.call(s.admin, 'PUT', `${V1}/document/${below}/move`, {
        target: { id: page },
      }),
    )
    const time = at()
    const { release, answer } = await inRelease(s, key, time)
    expect(answer.status).toBe(409)
    await s.ok(await schedule(s, release, time, ['page-deleted']))
    expect((await run(s, time)).published).toEqual([release])
    for (const gone of [page, below])
      expect((await s.admin.call(`${V1}/document/${gone}`)).status).toBe(404)
  })
})
