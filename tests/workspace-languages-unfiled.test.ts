/**
 * Story 861: a workspace's languages are compared with Main's where Main has no
 * `schema/languages.ts`, so one it removes is listed and accepted before it is published.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ContentTypeRepository, LanguageRepository } from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import { V1 } from './support/harness.ts'
import { make, releaseCall } from './support/releases.ts'
import { closeSites, type Site, site, WORKSPACES } from './support/waiting-workspaces.ts'

afterEach(closeSites)

const DANISH = 'language-values-dropped:da-DK'

const GUIDE = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const guide = pageType({
  name: 'Guide',
  allowAtRoot: true,
  variesByCulture: true,
  properties: { title: { type: textstring, name: 'Title', variesByCulture: true } },
})
`

const language = (isoCode: string, name: string) => ({
  isoCode,
  name,
  isDefault: isoCode === 'en-US',
  isMandatory: false,
  fallbackIsoCode: null,
})

interface Item {
  id: string
  says: string
  title?: string
  loses?: string
  accept: boolean
}

/** English and Danish set in the database alone, a guide in both and a policy. */
async function unfiled() {
  const s = await site({ files: { 'components/content-types/guide.type.ts': GUIDE } })
  await new LanguageRepository(s.db).save({
    isoCode: 'da-DK',
    cultureName: 'Danish',
    isDefault: false,
    isMandatory: false,
    fallbackIsoCode: 'en-US',
  })
  expect(existsSync(join(s.root, 'schema/languages.ts'))).toBe(false)
  const policy = await s.page('policy', 'Terms')
  const guide = async (name: string) => {
    const made = await s.call(s.admin, 'POST', `${V1}/document`, {
      documentType: { id: (await new ContentTypeRepository(s.db).byAlias('guide'))?.key },
      template: null,
      parent: null,
      values: [{ alias: 'title', culture: 'da-DK', segment: null, value: name }],
      variants: ['en-US', 'da-DK'].map((culture) => ({ culture, segment: null, name })),
    })
    await s.ok(made, 201)
    return made.headers.get('umb-generated-resource') as string
  }
  await guide('Guide')
  const opened = async (name: string) => {
    const made = await s.ok(await s.call(s.admin, 'POST', WORKSPACES, { name }), 201)
    return ((await made.json()) as { key: string }).key
  }
  const removing = async (name: string) => {
    const key = await opened(name)
    await s.ok(await s.call(s.admin, 'DELETE', `${V1}/language/da-DK`, undefined, key))
    return key
  }
  const planOf = (key: string) =>
    s.admin.json<{ files: { items: Item[] }; toAccept: Item[] }>(`${WORKSPACES}/${key}/publish`)
  const post = (key: string, path: string, body: unknown = {}) =>
    s.call(s.admin, 'POST', `${WORKSPACES}/${key}/${path}`, body)
  return { ...s, policy, guide, opened, removing, planOf, post }
}

const decide = (s: Site, who: keyof Site['people'], key: string, verb: string, body = {}) =>
  s.remote(s.people[who], 'POST', `approvals/workspaces/${key}/${verb}`, body)

const refused = async (response: Response) => {
  const said = await response.text()
  expect(response.status, said).toBe(409)
  return said
}

describe(`languages Main has no file of (${dialectUnderTest}, story 861)`, () => {
  test('one a workspace removes is listed, and refused until it is accepted', async () => {
    const s = await unfiled()
    const key = await s.removing('No Danish')
    const plan = await s.planOf(key)
    expect(plan.files.items.map((i) => i.id)).toEqual([DANISH])
    expect(plan.toAccept).toMatchObject([
      { id: DANISH, title: 'The language Danish removed', loses: '1 page loses Danish' },
    ])
    expect(await refused(await s.post(key, 'publish'))).toContain(DANISH)
    expect(existsSync(join(s.root, 'schema/languages.ts'))).toBe(false)
    await s.ok(await s.post(key, 'publish', { accept: [DANISH] }))
    expect(readFileSync(join(s.root, 'schema/languages.ts'), 'utf8')).not.toContain('da-DK')
  }, 30_000)

  test('one nothing is held in is listed, with nothing to accept', async () => {
    const s = await unfiled()
    await new LanguageRepository(s.db).save({
      isoCode: 'fr-FR',
      cultureName: 'French',
      isDefault: false,
      isMandatory: false,
      fallbackIsoCode: null,
    })
    const key = await s.opened('No French')
    await s.ok(await s.call(s.admin, 'DELETE', `${V1}/language/fr-FR`, undefined, key))
    const plan = await s.planOf(key)
    expect(plan.files.items.map((i) => i.id)).toEqual(['language-removed:fr-FR'])
    expect(plan.toAccept).toEqual([])
    await s.ok(await s.post(key, 'publish'))
  }, 30_000)

  test('one added, or changed, is all that is said', async () => {
    const s = await unfiled()
    const key = await s.opened('French')
    await s.ok(
      await s.call(s.admin, 'POST', `${V1}/language`, language('fr-FR', 'French'), key),
      201,
    )
    expect((await s.planOf(key)).files.items.map((i) => i.says)).toEqual([
      'The language "French" is added.',
    ])
    const danish = { ...language('da-DK', 'Dansk'), fallbackIsoCode: 'en-US' }
    await s.ok(await s.call(s.admin, 'PUT', `${V1}/language/da-DK`, danish, key))
    expect((await s.planOf(key)).files.items.map((i) => i.id).sort()).toEqual([
      'language-added:fr-FR',
      'language-changed:da-DK',
    ])
    // Put back as Main has them, nothing is said to change.
    await s.ok(await s.call(s.admin, 'DELETE', `${V1}/language/fr-FR`, undefined, key))
    await s.ok(
      await s.call(s.admin, 'PUT', `${V1}/language/da-DK`, { ...danish, name: 'Danish' }, key),
    )
    expect((await s.planOf(key)).files.items).toEqual([])
  }, 30_000)

  test('it is an approver’s to accept', async () => {
    const s = await unfiled()
    const key = await s.removing('No Danish')
    await s.ok(await s.edit(s.policy, 'Terms new', key, s.admin))
    await s.ok(await s.post(key, 'send'), 201)
    const shown = await s.remote(s.people.legal, 'GET', `approvals/workspaces/${key}`)
    expect(await (await s.ok(shown)).json()).toMatchObject({
      stillToAccept: 1,
      toAccept: [{ id: DANISH, loses: '1 page loses Danish', accepted: null }],
    })
    expect(await refused(await decide(s, 'legal', key, 'approve'))).toContain('1 still to accept')
    const done = await s.approve(s.people.legal, key, { accept: [DANISH] })
    expect(done.state).toBe('published')
  }, 30_000)

  test('at a set time it goes live on what was accepted, and not where more would go', async () => {
    const s = await unfiled()
    const key = await s.removing('No Danish')
    const at = new Date(Date.now() + 3 * 3600_000)
    const schedule = (accept: string[]) => s.post(key, 'publish', { at: at.toISOString(), accept })
    await refused(await schedule([]))
    await s.ok(await schedule([DANISH]))
    const more = await s.guide('Another')
    const run = () => s.admin.server.runScheduledWorkspaces(new Date(at.getTime() + 1000))
    const stopped = await run()
    expect(stopped.published).toEqual([])
    expect((await s.viewOf(key, s.admin)).goLive?.state).toBe('not-published')
    await s.ok(await s.call(s.admin, 'DELETE', `${V1}/document/${more}`))
    await s.ok(await schedule([DANISH]))
    expect((await run()).published).toEqual([key])
  }, 30_000)

  test('in a release it is published on what was accepted, and refused where more would go', async () => {
    const s = await unfiled()
    const key = await s.removing('No Danish')
    await s.ok(await s.edit(s.policy, 'Terms new', key, s.admin))
    await s.ok(await s.post(key, 'send', { hold: true }), 201)
    await s.ok(await decide(s, 'legal', key, 'approve', { accept: [DANISH] }))
    const release = await make(s, s.admin, 'January launch', [key])
    const more = await s.guide('Another')
    const publish = () => releaseCall(s, s.admin, 'POST', `${release.key}/publish`, {})
    await refused(await publish())
    await s.ok(await s.call(s.admin, 'DELETE', `${V1}/document/${more}`))
    await s.ok(await publish())
  }, 30_000)
})
