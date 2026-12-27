/**
 * Story 925: approving a deletion covers what its approver was shown to go with it: more, before
 * they approve or before it is published, is asked again.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { SYSTEM_MEDIA_TYPE_KEYS } from '@crombolo/core'
import { ContentTypeRepository, NodeRepository } from '@crombolo/data'
import { reviewModel } from '../packages/backoffice-host/plugin/workspace-review-model.js'
import {
  approvalAgreed,
  requestInFullLines,
  type ShownRequestInFull,
} from '../packages/cli/src/support/workspace-requests.ts'
import { dialectUnderTest } from './support/db.ts'
import { type Harness, V1 } from './support/harness.ts'
import { make, RELEASES } from './support/releases.ts'
import { API, closeSites, type Site, site, WORKSPACES } from './support/waiting-workspaces.ts'

afterEach(closeSites)

const nested = (
  alias: string,
  name: string,
) => `import { pageType, textarea } from '@crombolo/crombolo/schema'

export const ${alias} = pageType({
  name: '${name}',
  allowAtRoot: true,
  get allowChildren() {
    return [${alias}]
  },
  properties: { body: { type: textarea, name: 'Body' } },
})
`

const covering = (alias: string, name: string, applies: string, stages: string, imports = '') =>
  `import { workflow } from '@crombolo/crombolo/schema'
${imports}
export const ${alias} = workflow({
  name: '${name}',
  appliesTo: ${applies},
  publishersMaySkip: true,
  scheduling: true,
  stages: [${stages}],
})
`
const stage = (group: string, next = '') =>
  `{ alias: '${group}', name: '${group} stage', approvers: ['${group}'], next: [${next}], sendBack: 'editor' }`

const POLICY = `import { policy } from '../../components/content-types/policy.type.ts'\n`

const FILES = {
  'components/content-types/policy.type.ts': nested('policy', 'Policy'),
  'components/workflows/brandReview.ts': covering(
    'brandReview',
    'Brand',
    "{ kinds: ['media', 'library'] }",
    stage('brand'),
  ),
}
/** Pages through two stages: Legal's, then Brand's. */
const TWO_STAGES = {
  ...FILES,
  'components/workflows/legalReview.ts': covering(
    'legalReview',
    'Legal',
    '{ contentTypes: [policy] }',
    `${stage('legal', "'brand'")}, ${stage('brand')}`,
    POLICY,
  ),
}

type Kind = 'document' | 'media'
const APPROVER = { document: 'legal', media: 'brand' } as const
const WORDS = {
  document: ['1 page goes with it', '2 pages go with it'],
  media: ['1 media item goes with it', '2 media items go with it'],
} as const

/** A workspace that deletes an item with one below it, sent for approval. */
async function deleting(
  kind: Kind,
  body: Record<string, unknown> = {},
  files: Record<string, string> = FILES,
  more: (s: Site, workspace: string) => Promise<unknown> = async () => {},
) {
  const s = await site({ files })
  const types = new ContentTypeRepository(s.db)
  const add = async (name: string, parent: string | null) => {
    const made = await s.ok(
      await s.call(s.admin, 'POST', `${V1}/${kind}`, {
        ...(kind === 'media'
          ? { mediaType: { id: SYSTEM_MEDIA_TYPE_KEYS.Folder } }
          : { documentType: { id: (await types.byAlias('policy'))?.key }, template: null }),
        parent: parent ? { id: parent } : null,
        values: [],
        variants: [{ culture: null, segment: null, name }],
      }),
      201,
    )
    return made.headers.get('umb-generated-resource') as string
  }
  const top = await add('Terms', null)
  const below = await add('Below', top)
  const { key } = (await (
    await s.ok(await s.call(s.admin, 'POST', WORKSPACES, { name: 'Tidy' }), 201)
  ).json()) as { key: string }
  await s.ok(await s.call(s.admin, 'PUT', `${V1}/${kind}/${top}/move-to-recycle-bin`, {}, key))
  await more(s, key)
  await s.ok(await s.call(s.admin, 'POST', `${WORKSPACES}/${key}/send`, body), 201)
  const who = s.people[APPROVER[kind]]
  const full = async (as: Harness = who) =>
    (await (
      await s.ok(await s.remote(as, 'GET', `approvals/workspaces/${key}`))
    ).json()) as ShownRequestInFull
  const goes = async (as: Harness = who) => (await full(as)).groups[0]?.items[0]?.goes
  const decide = async (as: Harness, asked: Record<string, unknown> = {}) => {
    const answer = await s.remote(as, 'POST', `approvals/workspaces/${key}/approve`, asked)
    return { status: answer.status, said: await answer.text() }
  }
  const gone = async () => (await new NodeRepository(s.db).byKey(top))?.trashed === true
  const remove = async (item: string) =>
    s.ok(await s.call(s.admin, 'PUT', `${V1}/${kind}/${item}/move-to-recycle-bin`, {}))
  const publish = async (as: Harness = s.admin) => {
    const answer = await s.merge(as, key)
    return { status: answer.status, said: await answer.text() }
  }
  return { ...s, add, top, below, key, who, full, goes, decide, gone, remove, publish }
}

for (const kind of ['document', 'media'] as const)
  describe(`a deletion its workflow decides, ${kind} (${dialectUnderTest}, story 925)`, () => {
    test('says how many go, and an approval of fewer is not kept', async () => {
      const s = await deleting(kind)
      const shown = await s.goes()
      expect(shown?.loses).toBe(WORDS[kind][0])
      await s.add('Added since', s.top)

      const refused = await s.decide(s.who, { accept: [shown?.accept] })
      expect(refused.status).toBe(409)
      expect(JSON.parse(refused.said).title).toBe(
        `"Terms deleted" has changed since you looked. Now ${WORDS[kind][1]}. Approve it again to go on.`,
      )
      expect((await s.request(s.key, s.admin)).request?.state).toBe('waiting')
      expect(await s.gone()).toBe(false)

      const now = await s.goes()
      expect(now?.loses).toBe(WORDS[kind][1])
      expect((await s.decide(s.who, { accept: [now?.accept] })).status).toBe(200)
      expect(await s.gone()).toBe(true)
    })

    test('approved and held, it is not published with more', async () => {
      const s = await deleting(kind)
      expect((await s.decide(s.who, { hold: true })).status).toBe(200)
      const added = await s.add('Added since', s.top)
      const refused = await s.publish()
      expect(refused.status).toBe(409)
      expect(refused.said).toContain('with the 2 ')
      expect(await s.gone()).toBe(false)
      expect((await s.request(s.key, s.admin)).request?.state).toBe('approved')

      await s.remove(added)
      expect((await s.publish()).status).toBe(200)
      expect(await s.gone()).toBe(true)
    })

    test('fewer than were approved goes ahead', async () => {
      const s = await deleting(kind)
      expect((await s.decide(s.who, { hold: true })).status).toBe(200)
      await s.remove(s.below)
      expect((await s.publish()).status).toBe(200)
      expect(await s.gone()).toBe(true)
    })
  })

describe(`a deletion approved, before it is published (${dialectUnderTest}, story 925)`, () => {
  test('with nothing below it, one added since is asked about', async () => {
    const s = await deleting('document')
    await s.remove(s.below)
    const shown = await s.goes()
    expect(shown?.loses).toBeUndefined()
    await s.add('Added since', s.top)
    expect((await s.decide(s.who, { accept: [shown?.accept] })).status).toBe(409)
  })

  test('at a time, it is not published with more', async () => {
    const at = new Date(Date.now() + 3600_000)
    const s = await deleting('document', { at: at.toISOString() })
    expect((await s.decide(s.who)).status).toBe(200)
    await s.add('Added since', s.top)
    await s.admin.server.runScheduledWorkspaces(new Date(at.getTime() + 1000))
    expect(await s.gone()).toBe(false)
    expect((await s.viewOf(s.key, s.admin)).goLive?.reason).toContain('with the 2 pages below it')
  })

  test('in a release, whoever publishes it is asked about the rest', async () => {
    const s = await deleting('document')
    const release = await make(s, s.admin, 'January', [s.key])
    expect((await s.decide(s.who)).status).toBe(200)
    await s.add('Added since', s.top)
    const publish = (accept: string[] = []) =>
      s.call(s.admin, 'POST', `${RELEASES}/${release.key}/publish`, { accept })
    const refused = await publish()
    expect(refused.status).toBe(409)
    expect(await refused.text()).toContain('with the 2 pages below it')
    expect(await s.gone()).toBe(false)
    await s.ok(await publish([`page-deleted:${s.top}@p2.m0.u0.l0`]))
    expect(await s.gone()).toBe(true)
  })

  test('what its sender accepted does not stand for its approver', async () => {
    const s = await deleting('document', { accept: ['page-deleted'] })
    await s.remove(s.below)
    expect((await s.decide(s.who, { hold: true })).status).toBe(200)
    await s.add('Added since', s.top)
    expect((await s.publish()).status).toBe(409)
  })

  test('the last of two stages approves what it was shown', async () => {
    const s = await deleting('document', {}, TWO_STAGES)
    expect((await s.decide(s.people.legal)).status).toBe(200)
    await s.add('Added since', s.top)
    expect((await s.goes(s.people.brand))?.loses).toBe('2 pages go with it')
    expect((await s.decide(s.people.brand, { hold: true })).status).toBe(200)
    expect((await s.publish()).status).toBe(200)
  })

  test('another workflow approving last does not take more than its own approved', async () => {
    const { 'components/content-types/policy.type.ts': policy } = FILES
    const s = await deleting(
      'document',
      {},
      { 'components/content-types/policy.type.ts': policy },
      async (site, workspace) => {
        const notice = await site.page('notice', 'Offers')
        await site.ok(await site.edit(notice, 'Offers new', workspace, site.admin))
      },
    )
    expect((await s.decide(s.people.legal)).status).toBe(200)
    await s.add('Added since', s.top)
    expect((await s.decide(s.people.brand)).status).toBe(200)
    expect(await s.gone()).toBe(false)
    const { past } = await s.request(s.key, s.admin)
    expect(past[0]?.state).toBe('sent-back')
    expect(past[0]?.outcome).toContain('with the 2 pages below it')
  })

  test('approved on 0.115.0, by its name alone, it goes ahead as before', async () => {
    const s = await deleting('document')
    expect((await s.decide(s.who, { hold: true })).status).toBe(200)
    await s.db.q.deleteFrom('workspace_mark').execute()
    // As one approved on 0.115.0 is kept: by its name alone.
    await s.db.q
      .updateTable('workspace_request')
      .set({ accepted: JSON.stringify([`page-deleted:${s.top}`]) })
      .execute()
    await s.add('Added since', s.top)
    expect((await s.publish()).status).toBe(200)
  })
})

describe(`what an approver is shown (${dialectUnderTest}, story 925)`, () => {
  test('in the Inbox, as the review screen sends it, and on the command line', async () => {
    const s = await deleting('document')
    const inbox = `${API}/approvals/workspace/${(await s.request(s.key, s.admin)).request?.key}`
    const shown = await s.who.json<Record<string, unknown>>(inbox)
    const model = reviewModel(shown)
    expect(model.groups[0]?.items[0]?.goes?.loses).toBe('1 page goes with it')
    expect(model.agreed).toEqual([`page-deleted:${s.top}@p1.m0.u0.l0`])

    const full = await s.full()
    expect(requestInFullLines(full).join('\n')).toContain('Terms  Deleted  1 page goes with it')
    expect(approvalAgreed(full)).toEqual(model.agreed)

    await s.add('Added since', s.top)
    const refused = await s.call(s.who, 'POST', `${inbox}/approve`, { accept: model.agreed })
    expect(refused.status).toBe(409)
    expect(await refused.text()).toContain('Now 2 pages go with it.')
    const again = reviewModel(await s.who.json(inbox))
    await s.ok(await s.call(s.who, 'POST', `${inbox}/approve`, { accept: again.agreed }))
    expect(await s.gone()).toBe(true)
  })
})
