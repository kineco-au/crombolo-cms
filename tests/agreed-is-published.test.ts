/** Story 971: what was agreed to is what is published. */
import { afterEach, describe, expect, test } from 'bun:test'
import { DocumentPermissions } from '@crombolo/core'
import {
  DocumentRepository,
  pauseWrites,
  readWorkflows,
  resumeWrites,
  syncWorkflows,
  UserGroupRepository,
  WorkspaceRepository,
} from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import { type Harness, V1 } from './support/harness.ts'
import { make, releaseCall } from './support/releases.ts'
import { closeSites, type Site, site, WORKSPACES } from './support/waiting-workspaces.ts'

afterEach(closeSites)

/** Legal, then a second look by Brand: two stages, so one may approve before the other. */
const TWO_STAGES = `import { workflow } from '@crombolo/crombolo/schema'
import { policy } from '../../components/content-types/policy.type.ts'

export const legalReview = workflow({
  name: 'Legal',
  appliesTo: { contentTypes: [policy] },
  publishersMaySkip: true,
  scheduling: true,
  onChange: 'keep',
  stages: [
    { alias: 'legal', name: 'Legal stage', approvers: ['legal'], next: ['brand'], sendBack: 'editor' },
    { alias: 'brand', name: 'Brand stage', approvers: ['brand'], next: [], sendBack: 'editor' },
  ],
})
`

interface Plan {
  pending: Array<{ id: number; kind: string }>
  conflicts: Array<{ field: string; theirs: unknown; against: string }>
}

const planOf = (s: Site, workspace: string) =>
  s.people.editor.json<Plan>(`${WORKSPACES}/${workspace}/publish`)

const stagesOf = async (s: Site, workspace: string) => {
  const { request } = (await s.request(workspace)) as unknown as {
    request: {
      state: string
      workflows: Array<{
        stages: Array<{ alias: string; state: string }>
        history: Array<{ kind: string; comment: string | null; by: { name: string } | null }>
      }>
    } | null
  }
  return request
}

describe(`what was agreed to is what is published (${dialectUnderTest}, story 971)`, () => {
  describe('dropping a pending change asks what undoing it on its page asks', () => {
    const binned = async (s: Site) => {
      const memo = await s.page('note', 'Memo')
      const key = await s.workspace('Deletes', [])
      await s.ok(
        await s.call(
          s.people.editor,
          'PUT',
          `${V1}/document/${memo}/move-to-recycle-bin`,
          undefined,
          key,
        ),
      )
      const found = await new WorkspaceRepository(s.db).byKey(key)
      const [pending] = (await planOf(s, key)).pending
      return { key, id: pending?.id as number, found }
    }
    const drop = (s: Site, who: Harness, key: string, id: number) =>
      s.call(who, 'DELETE', `${WORKSPACES}/${key}/pending/${id}`)

    test('someone who may not change the page may not', async () => {
      const s = await site()
      const { key, id } = await binned(s)
      await s.share(key, s.people.legal)
      const groups = new UserGroupRepository(s.db)
      const legal = await groups.byAlias('legal')
      if (!legal) throw new Error('no such group')
      expect(await groups.save({ ...legal, permissions: [DocumentPermissions.Read] })).toBe('saved')
      const refused = await drop(s, s.people.legal, key, id)
      expect(refused.status, await refused.clone().text()).toBe(403)
      expect((await planOf(s, key)).pending).toHaveLength(1)
      await s.ok(await drop(s, s.people.editor, key, id), 204)
    })

    test('and of a staged change not opened to work in, nobody', async () => {
      const s = await site()
      const { key, id, found } = await binned(s)
      const workspaces = new WorkspaceRepository(s.db)
      await workspaces.setStaged(
        found?.id as number,
        [{ key: crypto.randomUUID(), name: 'From test', source: 'test' }] as never,
        true,
      )
      const refused = await drop(s, s.people.editor, key, id)
      expect(refused.status).toBe(409)
      expect(await workspaces.pending(found?.id as number)).toHaveLength(1)
    })
  })

  describe('an item marked is to be looked at again', () => {
    /** A time of its own, as a change staged from another site brings one. */
    const timed = async (s: Site, workspace: string, page: string, hours: number) => {
      const id = (await new WorkspaceRepository(s.db).byKey(workspace))?.id as number
      await new DocumentRepository(s.db).inWorkspace(id).setSchedule(page, [
        {
          culture: null,
          publishTime: new Date(Date.UTC(2031, 0, 1) + hours * 3_600_000),
          unpublishTime: null,
        },
      ])
    }
    const marked = async (s: Site, change: (key: string, page: string) => Promise<unknown>) => {
      const terms = await s.page('policy', 'Terms')
      const key = await s.workspace('Legal terms', [[terms, 'Terms new']])
      await timed(s, key, terms, 24)
      await s.send(key)
      await s.ok(
        await s.remote(s.people.legal, 'POST', `approvals/workspaces/${key}/mark`, {
          item: terms,
          mark: 'rejected',
          note: 'Too soon',
        }),
      )
      await s.ok(await s.call(s.people.editor, 'POST', `${WORKSPACES}/${key}/withdraw`))
      await change(key, terms)
      const { review } = await s.people.editor.json<{
        review: { items: Array<{ key: string; mark: { changedSince: boolean } | null }> }
      }>(`${WORKSPACES}/${key}/marks`)
      return review.items.find((i) => i.key === terms)?.mark
    }

    test('once its times change', async () => {
      const s = await site()
      const mark = await marked(s, (workspace, page) => timed(s, workspace, page, 48))
      expect(mark).toMatchObject({ changedSince: true })
    })

    test('and not where nothing of it did', async () => {
      const s = await site()
      expect(await marked(s, async () => {})).toMatchObject({ changedSince: false })
    })

    test('once a page made there is somewhere else', async () => {
      const s = await site()
      const { coverageOf } = await import('../packages/server/src/workspace-requests.ts')
      const [one, two] = [await s.page('note', 'One'), await s.page('note', 'Two')]
      const page = crypto.randomUUID()
      const at = async (parentKey: string, sortOrder?: number) => {
        const { uncovered } = await coverageOf(
          s.db,
          {
            pages:
              sortOrder === undefined
                ? [
                    {
                      page: {
                        key: page,
                        kind: 'document',
                        made: true,
                        fields: [],
                        parentKey,
                        contentTypeKey: one,
                        nodeId: 0,
                      },
                      name: 'New',
                      take: [],
                    },
                  ]
                : [],
            pending:
              sortOrder === undefined
                ? []
                : [
                    {
                      pending: {
                        key: two,
                        kind: 'sort',
                        nodeId: 0,
                        name: 'Two',
                        targetParentId: null,
                        sortOrder,
                      },
                    },
                  ],
          } as never,
          { files: [] },
        )
        return uncovered[0]?.version
      }
      expect(await at(one)).toBe((await at(one)) as string)
      expect(await at(one)).not.toBe((await at(two)) as string)
      expect(await at(one, 1)).not.toBe((await at(one, 2)) as string)
    })
  })

  describe('an answer to a conflict', () => {
    const clash = async (s: Site) => {
      const home = await s.page('note', 'Home')
      const key = await s.workspace('Sale', [[home, 'Home sale']])
      await s.ok(await s.edit(home, 'Home first change'))
      const [conflict] = (await planOf(s, key)).conflicts.filter((c) => c.field.startsWith('body'))
      return { home, key, conflict: conflict as Plan['conflicts'][number] }
    }
    const answer = (s: Site, key: string, page: string, field: string, against?: string) =>
      s.call(s.people.editor, 'POST', `${WORKSPACES}/${key}/conflicts`, {
        page,
        answers: { [field]: 'mine' },
        ...(against ? { against: { [field]: against } } : {}),
      })

    test('given over a value that has changed since is asked again', async () => {
      const s = await site()
      const { home, key, conflict } = await clash(s)
      await s.ok(await s.edit(home, 'Home second change'))
      const refused = await answer(s, key, home, conflict.field, conflict.against)
      expect(refused.status).toBe(409)
      expect(await refused.text()).toContain('changed again')
      const [now] = (await planOf(s, key)).conflicts.filter((c) => c.field === conflict.field)
      expect(now?.theirs).toBe('Home second change')
      await s.ok(await answer(s, key, home, conflict.field, now?.against))
      expect((await planOf(s, key)).conflicts.map((c) => c.field)).not.toContain(conflict.field)
    })

    test('and not where another field of the page did', async () => {
      const s = await site()
      const { home, key, conflict } = await clash(s)
      await s.ok(
        await s.call(s.people.editor, 'PUT', `${V1}/document/${home}`, {
          template: null,
          values: [
            { alias: 'body', culture: null, segment: null, value: 'Home first change' },
            { alias: 'more', culture: null, segment: null, value: 'More' },
          ],
          variants: [{ culture: null, segment: null, name: 'Home' }],
        }),
      )
      await s.ok(await answer(s, key, home, conflict.field, conflict.against))
    })

    test('is refused while editing is paused', async () => {
      const s = await site()
      const { home, key, conflict } = await clash(s)
      await pauseWrites(s.db, { reason: 'a restore' })
      expect((await answer(s, key, home, conflict.field, conflict.against)).status).toBe(409)
      await resumeWrites(s.db)
      await s.ok(await answer(s, key, home, conflict.field, conflict.against))
    })

    test('with Update from Main too', async () => {
      const s = await site()
      const { home, key, conflict } = await clash(s)
      const { clashes } = await s.people.editor.json<{
        clashes: Array<{ id: string; against: string }>
      }>(`${WORKSPACES}/${key}/changes/diff?page=${home}`)
      const against = Object.fromEntries(clashes.map((c) => [c.id, c.against]))
      await s.ok(await s.edit(home, 'Home second change'))
      const update = (carried: Record<string, string>) =>
        s.call(s.people.editor, 'POST', `${WORKSPACES}/${key}/changes/update`, {
          page: home,
          keep: 'mine',
          against: carried,
        })
      const refused = await update(against)
      expect(refused.status).toBe(409)
      expect(await refused.json()).toMatchObject({
        clashes: [{ id: conflict.field, theirs: 'Home second change' }],
      })
    })
  })

  test('a workspace waiting is asked about again once settling a release changes it', async () => {
    const s = await site({ files: { 'components/workflows/legalReview.ts': TWO_STAGES } })
    const home = await s.page('policy', 'Home')
    const spring = await s.workspace('Spring sale', [[home, 'Home spring']])
    const pricing = await s.workspace('New pricing', [[home, 'Home pricing']])
    const made = await make(s, s.people.editor, 'January launch', [spring, pricing])
    await s.send(pricing)
    await s.approve(s.people.legal, pricing)
    expect((await stagesOf(s, pricing))?.workflows[0]?.stages).toMatchObject([
      { alias: 'legal', state: 'approved' },
      { alias: 'brand', state: 'waiting' },
    ])
    s.emails.length = 0
    await s.ok(
      await releaseCall(s, s.people.editor, 'POST', `${made.key}/settle`, {
        settle: { [made.conflicts[0]?.id as string]: spring },
      }),
    )
    const now = await stagesOf(s, pricing)
    expect(now?.state).toBe('waiting')
    expect(now?.workflows[0]?.stages[0]).toMatchObject({ alias: 'legal', state: 'waiting' })
    expect(now?.workflows[0]?.stages[1]?.state).not.toBe('waiting')
    expect(now?.workflows[0]?.history.at(-1)).toMatchObject({ kind: 'restarted' })
    const told = s.emails.flatMap((e) => e.to.map((t) => `${t.email}: ${e.subject}`)).join('\n')
    expect(told).toContain('legal@example.com: Waiting for your approval again: New pricing')
    expect(told).toContain('editor@example.com: Needs approval again: New pricing')
    expect((await s.events()).filter((e) => e.alias === 'StageReached').length).toBe(3)
    // Approved again, what the approvers saw is what waits.
    await s.approve(s.people.legal, pricing)
    await s.approve(s.people.brand, pricing)
    expect((await s.viewOf(pricing)).approvedAt).not.toBeNull()
  })

  test('the last approval publishes by the workflow that approved it', async () => {
    const s = await site({ files: { 'components/workflows/legalReview.ts': TWO_STAGES } })
    const terms = await s.page('policy', 'Terms')
    const legal = await s.workspace('Legal terms', [[terms, 'Terms new']])
    await s.share(legal, s.people.writer)
    // Sent by someone who may not publish it: the workflow's approval stands in for the right.
    const { findings } = await s.people.writer.json<{ findings: Array<{ id: string }> }>(
      `${WORKSPACES}/${legal}/publish`,
    )
    await s.ok(
      await s.call(s.people.writer, 'POST', `${WORKSPACES}/${legal}/send`, {
        accept: findings.map((f) => f.id),
      }),
      201,
    )
    await s.approve(s.people.legal, legal)
    // It covers another type from now on, and leaves what waits as it is.
    await syncWorkflows(
      s.db,
      (await readWorkflows(s.db)).map(({ workflow }) => ({
        workflow: {
          ...workflow,
          onChange: 'keep',
          appliesTo: { branches: [], contentTypes: ['notice'] },
        },
        version: 'later',
      })),
    )
    await s.approve(s.people.brand, legal)
    expect((await s.inMain(terms)).body).toBe('Terms new')
  })
})
