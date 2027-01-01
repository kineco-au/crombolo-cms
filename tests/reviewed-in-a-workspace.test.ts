/** Story 1340: who may not write publishes what others wrote in a workspace, and nothing wider. */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import {
  DocumentPermissions as D,
  ElementPermissions as E,
  MediaPermissions as M,
  SYSTEM_MEDIA_TYPE_KEYS,
} from '@crombolo/core'
import {
  ChangeSourceRepository,
  ContentTypeRepository,
  UserGroupRepository,
  WorkspaceFileRepository,
  WorkspaceRepository,
} from '@crombolo/data'
import {
  othersWrote,
  type PublishedItem,
  writingAsked,
} from '../packages/server/src/written-by-others.ts'
import { dialectUnderTest } from './support/db.ts'
import { type Harness, signInAsGroup, V1 } from './support/harness.ts'
import { make, releaseCall } from './support/releases.ts'
import { publishedAs } from './support/undone.ts'
import { API, closeSites, site, WORKSPACES } from './support/waiting-workspaces.ts'

setDefaultTimeout(120_000)
afterEach(closeSites)

describe('whose writing a workspace holds', () => {
  const save = (userId: number | null) => ({ kind: 'save', userId })
  const published = { kind: 'publish', userId: null }
  for (const [says, versions, userId, others] of [
    ['others’ saves', [save(1), save(2)], 3, true],
    ['others’, published there', [save(1), published], 3, true],
    ['their own', [save(3)], 3, false],
    ['their own among others’', [save(1), save(3), save(2)], 3, false],
    ['their own rollback', [save(1), { kind: 'rollback', userId: 3 }], 3, false],
    ['their own, saved as it was published', [{ kind: 'publish', userId: 3 }], 3, false],
    ['nobody known', [save(1), save(null)], 3, false],
    ['nothing written', [], 3, false],
    ['only a publish', [published], 3, false],
    ['others’, for a group and nobody in it', [save(1)], undefined, true],
    ['nobody known, for who is no user', [save(null)], undefined, false],
  ] as const)
    test(`${says}: ${others ? 'others’' : 'not others’'}`, () =>
      expect(othersWrote(versions, userId)).toBe(others))
})

describe('what publishing an item asks besides Publish and Unpublish', () => {
  const item = (over: Partial<PublishedItem> = {}): PublishedItem => ({
    made: false,
    written: true,
    access: false,
    publishes: true,
    unpublishes: false,
    byOthers: true,
    ...over,
  })
  const both = ['publish', 'unpublish']
  for (const [says, of, holds, asks] of [
    ['others’ edit, with Publish', item(), ['publish'], []],
    ['others’ page made, with Publish', item({ made: true }), ['publish'], []],
    ['their own edit', item({ byOthers: false }), both, ['update']],
    ['their own page made', item({ byOthers: false, made: true }), both, ['create']],
    ['others’ edit, without Publish', item(), [], ['update']],
    ['others’ page made, without Publish', item({ made: true }), ['unpublish'], ['create']],
    ['one that stays down', item({ publishes: false }), both, ['update']],
    ['one taken down', item({ publishes: false, unpublishes: true }), ['unpublish'], []],
    [
      'one taken down, without',
      item({ publishes: false, unpublishes: true }),
      ['publish'],
      ['update'],
    ],
    ['a language up and one down', item({ unpublishes: true }), ['publish'], ['update']],
    ['who may see it', item({ access: true }), both, ['access']],
    ['who may see one made', item({ made: true, access: true }), both, ['access']],
    ['nothing written', item({ written: false, byOthers: false }), [], []],
  ] as const)
    test(says, () =>
      expect(writingAsked(of, (act) => (holds as readonly string[]).includes(act))).toEqual([
        ...asks,
      ]),
    )
})

const PROMO = `import { blockType } from '@crombolo/crombolo/schema'

export const promo = blockType({ name: 'Promo', allowInLibrary: true })
`
const WRITING = [D.Create, D.Update, E.Create, E.Update, M.Update]

/** A site, a reviewer who may not write, and a workspace both are in. */
async function shared(without: readonly string[] = WRITING) {
  const s = await site({ files: { 'components/content-types/promo.type.ts': PROMO } })
  const groups = new UserGroupRepository(s.db)
  const allow = async (gone: readonly string[]) => {
    const { id: _, ...admins } = (await groups.byAlias('admin')) as NonNullable<
      Awaited<ReturnType<typeof groups.byAlias>>
    >
    const held = await groups.byAlias('reviewer')
    const top = { root: true, key: null }
    expect(
      await groups.save({
        ...admins,
        key: held?.key ?? crypto.randomUUID(),
        alias: 'reviewer',
        name: 'Reviewer',
        startNodes: { document: top, media: top, element: top, blueprint: top },
        permissions: admins.permissions.filter((each) => !gone.includes(each)),
      }),
    ).toBe('saved')
  }
  await allow(without)
  const reviewer = await signInAsGroup(s.admin, 'reviewer')
  const opened = async (name: string) => {
    const made = await s.ok(await s.call(s.admin, 'POST', WORKSPACES, { name }), 201)
    const { key } = (await made.json()) as { key: string }
    await s.ok(
      await s.call(s.admin, 'POST', `${WORKSPACES}/${key}/members`, {
        userKey: await s.keyOf(reviewer),
      }),
    )
    return key
  }
  const typeKey = async (alias: string) =>
    (await new ContentTypeRepository(s.db).byAlias(alias))?.key as string
  const add = async (
    who: Harness,
    kind: 'document' | 'element',
    name: string,
    workspace: string,
  ) => {
    const made = await s.ok(
      await s.call(
        who,
        'POST',
        `${V1}/${kind}`,
        {
          documentType: { id: await typeKey(kind === 'document' ? 'note' : 'promo') },
          ...(kind === 'document' ? { template: null } : {}),
          parent: null,
          values: [],
          variants: [{ culture: null, segment: null, name }],
        },
        workspace,
      ),
      201,
    )
    return made.headers.get('umb-generated-resource') as string
  }
  /** What the plan says they may not do, which the publish says too. */
  const refused = async (key: string, who = reviewer) => {
    const plan = await who.json<{ refusals: string[] }>(`${WORKSPACES}/${key}/publish`)
    const answer = await s.merge(who, key)
    const { refusals = [] } = (await answer.json()) as { refusals?: string[] }
    expect({ status: answer.status, refusals }).toEqual({ status: 403, refusals: plan.refusals })
    return refusals
  }
  const published = async (key: string, who = reviewer, body: unknown = {}) => {
    const plan = await who.json<{ refusals: string[]; mayPublish: boolean }>(
      `${WORKSPACES}/${key}/publish`,
    )
    expect(plan).toMatchObject({ refusals: [], mayPublish: true })
    return s.ok(await s.merge(who, key, body))
  }
  const state = async (kind: 'document' | 'element', key: string) => {
    const read = await s.admin.json<{ variants: Array<{ name: string; state: string }> }>(
      `${V1}/${kind}/${key}`,
    )
    const [variant] = read.variants
    return `${variant?.name}: ${variant?.state}`
  }
  const id = async (key: string) =>
    ((await new WorkspaceRepository(s.db).byKey(key)) as { id: number }).id
  return { ...s, allow, reviewer, opened, add, refused, published, state, id }
}
type Shared = Awaited<ReturnType<typeof shared>>

const may = (kind: string, name: string) =>
  `You may not make these changes to the ${kind} "${name}".`

describe(`publishing what others wrote in a workspace (${dialectUnderTest})`, () => {
  test('a page and a Library item, edited and made, by who has Publish alone', async () => {
    const s = await shared()
    const page = await s.page('note', 'Terms')
    const first = await s.opened('First')
    const made = await s.add(s.admin, 'document', 'Made', first)
    const promo = await s.add(s.admin, 'element', 'Promo', first)
    await s.ok(await s.edit(page, 'Edited since', first, s.admin))
    await s.published(first)
    expect(await s.state('document', page)).toBe('Edited: Published')
    expect(await s.state('document', made)).toBe('Made: Published')
    expect(await s.state('element', promo)).toBe('Promo: Published')

    const second = await s.opened('Second')
    await s.ok(
      await s.call(
        s.admin,
        'PUT',
        `${V1}/element/${promo}`,
        { values: [], variants: [{ culture: null, segment: null, name: 'Offer' }] },
        second,
      ),
    )
    await s.published(second)
    expect(await s.state('element', promo)).toBe('Offer: Published')
  })

  test('at a time, and in a release', async () => {
    const s = await shared()
    const page = await s.page('note', 'Terms')
    const timed = await s.opened('Timed')
    await s.ok(await s.edit(page, 'Timed since', timed, s.admin))
    await s.published(timed, s.reviewer, { at: '2090-04-01T09:00:00.000Z' })
    expect((await s.viewOf(timed, s.admin)).goLive?.by.name).toBeTruthy()

    const other = await s.page('note', 'Other')
    const held = await s.opened('Held')
    await s.ok(await s.edit(other, 'Released since', held, s.admin))
    const release = await make(s, s.admin, 'Launch', [held])
    await s.ok(await releaseCall(s, s.reviewer, 'POST', `${release.key}/publish`))
    expect(await s.state('document', other)).toBe('Released: Published')
  })

  test('held once approved: whoever approved it publishes it', async () => {
    const s = await shared()
    const groups = new UserGroupRepository(s.db)
    const legal = (await groups.byAlias('legal')) as NonNullable<
      Awaited<ReturnType<typeof groups.byAlias>>
    >
    const { id: _, ...held } = legal
    expect(await groups.save({ ...held, permissions: [D.Read, D.Publish, D.Unpublish] })).toBe(
      'saved',
    )
    const page = await s.page('policy', 'Terms')
    const key = await s.workspace('Policy', [[page, 'Reviewed since']])
    await s.share(key, s.people.legal)
    await s.send(key)
    await s.approve(s.people.legal, key, { hold: true })
    expect((await s.viewOf(key, s.people.legal)).mayPublish).toBe(true)
    await s.ok(await s.merge(s.people.legal, key))
    expect(await s.state('document', page)).toBe('Reviewed: Published')
  })

  test('without Publish of it, nothing changes: each right is asked', async () => {
    const s = await shared([...WRITING, D.Publish, E.Publish])
    const page = await s.page('note', 'Terms')
    const key = await s.opened('Work')
    await s.ok(await s.edit(page, 'Edited since', key, s.admin))
    await s.add(s.admin, 'element', 'Promo', key)
    expect((await s.refused(key)).sort()).toEqual(
      [
        'You can’t publish Promo or Edited',
        may('Library item', 'Promo'),
        may('page', 'Edited'),
      ].sort(),
    )
  })

  test('their own writing is refused once they may not write', async () => {
    const s = await shared([])
    const page = await s.page('note', 'Terms')
    const key = await s.opened('Work')
    await s.ok(await s.edit(page, 'Theirs since', key, s.reviewer))
    await s.add(s.reviewer, 'document', 'Made', key)
    await s.add(s.reviewer, 'element', 'Promo', key)
    await s.allow(WRITING)
    const said = [may('Library item', 'Promo'), may('page', 'Made'), may('page', 'Theirs')].sort()
    expect((await s.refused(key)).sort()).toEqual(said)
    // Somebody else's save over it doesn't make it another's.
    await s.ok(await s.edit(page, 'Later since', key, s.admin))
    expect(await s.refused(key)).toContain(may('page', 'Later'))
    expect(await s.state('document', page)).toBe('Terms: Published')
  })

  test('no other way of writing is open to them', async () => {
    const s = await shared()
    const page = await s.page('note', 'Terms')
    const before = await s.opened('Before')
    await s.ok(await s.edit(page, 'Main since', before, s.admin))
    await s.published(before)
    const key = await s.opened('Work')
    await s.ok(await s.edit(page, 'Edited since', key, s.admin))
    expect((await s.edit(page, 'Theirs since', key, s.reviewer)).status).toBe(403)
    const versions = await s.admin.json<{ items: Array<{ id: string }> }>(
      `${V1}/document-version?documentId=${page}&skip=0&take=10`,
    )
    const back = await s.call(
      s.reviewer,
      'POST',
      `${V1}/document-version/${versions.items.at(-1)?.id}/rollback`,
      undefined,
      key,
    )
    // Rollback is a right of its own, and what it writes is theirs.
    await s.ok(back)
    expect(await s.refused(key)).toHaveLength(1)
    expect(await s.state('document', page)).toBe('Main: Published')

    const again = await s.opened('Again')
    await s.ok(await s.edit(page, 'Edited since', again, s.admin))
    await s.published(again)
    const change = await publishedAs(s.admin, again)
    const undo = await s.call(s.reviewer, 'POST', `${API}/changes/${change}/revert`, {})
    expect(undo.status, await undo.text()).toBe(403)
    expect(await s.state('document', page)).toBe('Edited: Published')
  })

  const outside: Array<[string, (s: Shared, key: string) => Promise<string[]>, string[]?]> = [
    [
      'a media item',
      async (s, key) => {
        await s.ok(
          await s.call(
            s.admin,
            'POST',
            `${V1}/media`,
            {
              mediaType: { id: SYSTEM_MEDIA_TYPE_KEYS.Folder },
              parent: null,
              values: [],
              variants: [{ culture: null, segment: null, name: 'Pictures' }],
            },
            key,
          ),
          201,
        )
        return [may('media item', 'Pictures')]
      },
    ],
    [
      'a deletion',
      async (s, key) => {
        const page = await s.page('note', 'Terms')
        await s.ok(
          await s.call(s.admin, 'PUT', `${V1}/document/${page}/move-to-recycle-bin`, {}, key),
        )
        return ['You may not trash the page "Terms".']
      },
      [D.Delete],
    ],
    [
      'who may see a page',
      async (s, key) => {
        const page = await s.page('note', 'Terms')
        const [login, error] = [await s.page('note', 'Sign in'), await s.page('note', 'Sorry')]
        await s.ok(await s.call(s.admin, 'POST', `${V1}/member-group`, { name: 'Readers' }), 201)
        await s.ok(
          await s.call(
            s.admin,
            'POST',
            `${V1}/document/${page}/public-access`,
            {
              loginDocument: { id: login },
              errorDocument: { id: error },
              memberGroupNames: ['Readers'],
              memberUserNames: [],
            },
            key,
          ),
          201,
        )
        return [may('page', 'Terms')]
      },
      [D.PublicAccess],
    ],
    [
      'a file',
      async (s, key) => {
        await new WorkspaceFileRepository(s.db).write(await s.id(key), 'site/theme.css', 'body {}')
        return [expect.any(String) as unknown as string]
      },
    ],
    [
      'what an import or an undo brought',
      async (s, key) => {
        const page = await s.page('note', 'Terms')
        await s.ok(await s.edit(page, 'Brought since', key, s.admin))
        await new ChangeSourceRepository(s.db).staged(await s.id(key), 'import:spring', '{}')
        return [may('page', 'Brought')]
      },
    ],
    [
      'a page whose writer is not known',
      async (s, key) => {
        const page = await s.page('note', 'Terms')
        await s.ok(await s.edit(page, 'Unsaid since', key, s.admin))
        await s.db.q
          .updateTable('content_version')
          .set({ user_id: null })
          .where('workspace_id', '=', await s.id(key))
          .execute()
        return [may('page', 'Unsaid')]
      },
    ],
  ]
  for (const [what, hold, lacks = []] of outside)
    test(`asks as before: ${what}`, async () => {
      const s = await shared([...WRITING, ...lacks])
      const key = await s.opened('Work')
      const said = await hold(s, key)
      expect(await s.refused(key)).toEqual(said)
    })

  test('a change with no workspace is theirs only when they are asked to publish it', async () => {
    const s = await shared()
    const page = await s.page('note', 'Terms')
    const key = await s.opened('Work')
    await s.ok(await s.edit(page, 'Edited since', key, s.admin))
    await s.db.q
      .updateTable('workspace')
      .set({ change_only: s.db.dialect.boolValue(true) as boolean })
      .where('id', '=', await s.id(key))
      .execute()
    await s.db.q
      .deleteFrom('workspace_member')
      .where('workspace_id', '=', await s.id(key))
      .execute()
    expect((await s.merge(s.reviewer, key)).status).toBeGreaterThanOrEqual(403)
    expect(await s.state('document', page)).toBe('Terms: Published')
  })
})
