/**
 * Story 787: an approved workspace can wait to be merged. Its sender or an approver holds it, or
 * its time passed before it was approved; then the last approval leaves it approved and read
 * only, whoever may merge it merges it as its sender, and opening it takes its approvals away.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import {
  ApprovalNoticeRepository,
  ChangeRepository,
  cromboloPlan,
  DbDate,
  keptPlacesMigration,
  migrate,
  WorkspaceRepository,
  WorkspaceRequestRepository,
  workspaceHoldsMigration,
} from '@crombolo/data'
import { webhookPayload } from '../packages/server/src/webhooks.ts'
import { dialectUnderTest, undoWorkspaceHolds } from './support/db.ts'
import { allWaitingOnLocks, holdRow } from './support/held-row.ts'
import {
  API,
  closeSites,
  type Shown,
  type Site,
  site,
  WORKSPACES,
} from './support/waiting-workspaces.ts'

afterEach(closeSites)

/** "Launch", which changes Privacy, sent held and approved by Legal. */
async function approved(s: Site, body: Record<string, unknown> = { hold: true }) {
  const privacy = await s.page('policy', 'Privacy')
  const key = await s.workspace('Launch', [[privacy, 'Privacy new']])
  await s.send(key, body)
  const shown = await s.approve(s.people.legal, key)
  return { privacy, key, shown }
}

describe(`an approved workspace held (${dialectUnderTest}, story 787)`, () => {
  test('sent without a hold, the last approval merges it, and nobody is told it is ready', async () => {
    const s = await site()
    const { privacy, key, shown } = await approved(s, {})
    expect(shown.state).toBe('published')
    expect([shown.heldBy, shown.approvedAt]).toEqual([null, null])
    expect(await s.inMain(privacy)).toEqual({ body: 'Privacy new', state: 'Published' })
    expect((await s.viewOf(key)).state).toBe('published')
    expect(await s.ready(s.people.editor)).toEqual([])
    expect((await s.events()).map((e) => e.alias)).not.toContain('Ready')
  })

  test('held by its sender, it is approved, read only and not in Main, and says since when', async () => {
    const s = await site()
    const { privacy, key, shown } = await approved(s)
    expect(shown).toMatchObject({ state: 'approved', heldBy: { name: 'editor@example.com' } })
    expect(shown.approvedAt).toBeTruthy()
    expect((await s.inMain(privacy)).body).toBe('Privacy first')
    expect(await s.viewOf(key)).toMatchObject({
      state: 'open',
      sent: true,
      mayPublish: true,
      approvedAt: shown.approvedAt,
    })
    expect(
      await s.people.editor.json<{ sent: boolean; approved: boolean }>(
        `${WORKSPACES}/${key}/marks`,
      ),
    ).toMatchObject({ sent: true, approved: true })
    const { items } = await s.people.editor.json<{
      items: Array<{ key: string; owner?: string; changes?: number }>
    }>(WORKSPACES)
    expect(items.find((w) => w.key === key)).toMatchObject({
      owner: 'editor@example.com',
      changes: 1,
    })
    const refused = await s.edit(privacy, 'Privacy later', key)
    expect(refused.status).toBe(409)
    expect(await refused.text()).toContain("Approved, so it can't be changed.")
    // Decided: nothing more of it to approve, send again or discard.
    const again = await s.remote(s.people.legal, 'POST', `approvals/workspaces/${key}/approve`, {})
    expect([again.status, await again.text()]).toEqual([
      409,
      expect.stringContaining('This workspace is already approved.'),
    ])
    expect((await s.call(s.people.editor, 'POST', `${WORKSPACES}/${key}/send`, {})).status).toBe(
      409,
    )
    expect((await s.call(s.people.editor, 'DELETE', `${WORKSPACES}/${key}`)).status).toBe(409)
    const listed = (await (await s.remote(s.people.editor, 'GET', 'approvals')).json()) as {
      workspaces: Shown[]
    }
    expect(listed.workspaces.map((w) => w.state)).toEqual(['approved'])
  })

  test('an approver holds it at any stage, and the first who did is kept', async () => {
    const s = await site()
    const privacy = await s.page('policy', 'Privacy')
    const banner = await s.page('notice', 'Banner')
    const key = await s.workspace('Both', [
      [privacy, 'Privacy new'],
      [banner, 'Banner new'],
    ])
    await s.send(key)
    const first = await s.approve(s.people.legal, key, { hold: true })
    expect(first).toMatchObject({ state: 'waiting', heldBy: { name: 'legal@example.com' } })
    // The back office's own route, as the Inbox decides it.
    await s.ok(
      await s.call(s.people.brand, 'POST', `${API}/approvals/workspace/${first.key}/approve`, {
        hold: true,
      }),
    )
    expect((await s.request(key)).request).toMatchObject({
      state: 'approved',
      heldBy: { name: 'legal@example.com' },
    })
    expect((await s.inMain(privacy)).body).toBe('Privacy first')
  })

  test('its sender and whoever held it are told once each, and once where they are both', async () => {
    const s = await site()
    const { key } = await approved(s)
    expect(await s.ready(s.people.editor)).toEqual([key])
    expect(await s.ready(s.people.legal)).toEqual([])
    const [told] = (await s.events()).filter((e) => e.alias === 'Ready')
    expect(told?.said).toMatchObject({
      heldBy: { name: 'editor@example.com' },
      by: { name: 'legal@example.com' },
    })
    expect(
      webhookPayload(JSON.parse(told?.facts as string).webhook, 'default' as never),
    ).toMatchObject({
      Approval: {
        Workspace: { Name: 'Launch' },
        HeldBy: { Name: 'editor@example.com' },
        By: { Name: 'legal@example.com' },
      },
    })

    const other = await s.page('policy', 'Terms')
    const second = await s.workspace('Second', [[other, 'Terms new']])
    await s.send(second)
    await s.approve(s.people.legal, second, { hold: true })
    expect((await s.ready(s.people.editor)).sort()).toEqual([key, second].sort())
    expect(await s.ready(s.people.legal)).toEqual([second])
    // Merged, it is ready for nobody.
    await s.ok(await s.merge(s.people.editor, second))
    expect(await s.ready(s.people.editor)).toEqual([key])
    expect(await s.ready(s.people.legal)).toEqual([])
  })

  test('each is e-mailed once, with a link to it', async () => {
    const s = await site()
    const { key } = await approved(s)
    const told = () =>
      s.emails.filter((m) => m.subject === 'Launch is approved and ready to publish')
    expect(told().map((m) => m.to)).toEqual([[{ email: 'editor@example.com' }]])
    expect(told()[0]?.text).toContain(`/section/content/workspaces?workspace=${key}`)

    const terms = await s.page('policy', 'Terms')
    const second = await s.workspace('Second', [[terms, 'Terms new']])
    await s.send(second)
    await s.approve(s.people.legal, second, { hold: true })
    const both = s.emails.filter((m) => m.subject === 'Second is approved and ready to publish')
    expect(both.flatMap((m) => m.to.map((t) => t.email)).sort()).toEqual([
      'editor@example.com',
      'legal@example.com',
    ])
  })
})

describe(`merging a held workspace by hand (${dialectUnderTest}, story 787)`, () => {
  test('someone working in it merges it, written as its sender, the change saying who approved', async () => {
    const s = await site()
    const { privacy, key } = await approved(s)
    await s.share(key, s.people.other)
    // Rehearsed, it says it would and changes nothing.
    await s.ok(await s.merge(s.people.other, key, { rehearse: true }))
    expect((await s.request(key)).request?.state).toBe('approved')
    const done = (await (await s.ok(await s.merge(s.people.other, key))).json()) as {
      changeId: string
    }
    expect(await s.inMain(privacy)).toEqual({ body: 'Privacy new', state: 'Published' })
    expect((await new WorkspaceRepository(s.db).byKey(key))?.mergedBy).toBe(
      await s.keyOf(s.people.editor),
    )
    const change = await new ChangeRepository(s.db).byId(done.changeId)
    expect(change?.approvals?.map((a) => [a.workflow, a.approvedBy.map((p) => p.name)])).toEqual([
      ['Legal', ['legal@example.com']],
    ])
    expect((await s.request(key)).past[0]).toMatchObject({
      state: 'published',
      changeKey: change?.key,
    })
    const finished = (await s.events()).filter((e) => e.alias === 'Finished')
    expect(finished.map((e) => e.said.by?.name)).toEqual(['other@example.com'])
  })

  test('an administrator not in it merges it; an approver, or an editor, not in it may not', async () => {
    const s = await site()
    const { privacy, key } = await approved(s)
    for (const who of [s.people.legal, s.people.other])
      expect([403, 404]).toContain((await s.merge(who, key)).status)
    expect((await s.request(key)).request?.state).toBe('approved')
    expect((await s.inMain(privacy)).body).toBe('Privacy first')
    await s.ok(await s.merge(s.admin, key))
    expect((await s.inMain(privacy)).body).toBe('Privacy new')
  })

  test('someone in it who may not make every change it holds is refused, naming them', async () => {
    const s = await site()
    const privacy = await s.page('policy', 'Privacy')
    // Under no workflow, so publishing it is its merger's own to do.
    const note = await s.page('note', 'Note')
    const key = await s.workspace('Mixed', [
      [privacy, 'Privacy new'],
      [note, 'Note new'],
    ])
    await s.send(key, { hold: true })
    await s.approve(s.people.legal, key)
    await s.share(key, s.people.writer)
    const refused = await s.merge(s.people.writer, key)
    expect(refused.status).toBe(403)
    expect(await refused.text()).toContain('Note')
    expect((await s.inMain(note)).body).toBe('Note first')
    expect((await s.request(key)).request?.state).toBe('approved')
    await s.ok(await s.merge(s.people.editor, key))
    expect((await s.inMain(note)).body).toBe('Note new')
  })

  test('a sender who can no longer sign in: refused, and it stays approved', async () => {
    const s = await site()
    const { privacy, key } = await approved(s)
    await s.db.q
      .updateTable('user_account')
      .set({ is_approved: s.db.dialect.boolValue(false) as boolean })
      .where('key', '=', await s.keyOf(s.people.editor))
      .execute()
    const refused = await s.merge(s.admin, key)
    expect(refused.status).toBe(409)
    expect(await refused.text()).toContain('can no longer sign in')
    expect((await s.inMain(privacy)).body).toBe('Privacy first')
  })

  test('Main changed the same since: nothing is written, it says what, and stays approved', async () => {
    const s = await site()
    const { privacy, key } = await approved(s)
    await s.ok(await s.edit(privacy, 'Privacy elsewhere', undefined, s.admin))
    expect((await s.request(key)).request?.changedInMain).toEqual(['Privacy'])
    const refused = await s.merge(s.people.editor, key)
    expect(refused.status).toBe(409)
    const said = (await refused.json()) as { message: string; blockers: string[] }
    expect(said.message).toBe('It cannot be published as it is.')
    expect(said.blockers.join(' ')).toContain('Privacy')
    expect((await s.inMain(privacy)).body).toBe('Privacy elsewhere')
    expect(await s.viewOf(key)).toMatchObject({ state: 'open', sent: true })
    expect((await s.request(key)).request?.state).toBe('approved')
  })

  test('several together: one approved is merged on its own, and nothing is written', async () => {
    const s = await site()
    const { privacy, key } = await approved(s)
    const note = await s.page('note', 'Note')
    const plain = await s.workspace('Plain', [[note, 'Note new']])
    const refused = await s.call(s.people.editor, 'POST', `${WORKSPACES}/publish`, {
      workspaces: [key, plain],
    })
    expect(refused.status).toBe(409)
    expect(await refused.text()).toContain('is approved: publish it on its own')
    expect((await s.inMain(privacy)).body).toBe('Privacy first')
    expect((await s.inMain(note)).body).toBe('Note first')
  })

  test('workflows turned off since, it is asked nothing, and merges on the approvals it has', async () => {
    const s = await site()
    const privacy = await s.page('policy', 'Privacy')
    const key = await s.workspace('Launch', [[privacy, 'Privacy new']])
    await s.send(key, { hold: true })
    await s.approve(s.people.legal, key)
    await s.ok(
      await s.call(s.admin, 'POST', `${API}/approvals/switch`, {
        on: false,
        configuration: 'keep',
      }),
    )
    await s.ok(await s.merge(s.people.editor, key))
    expect((await s.inMain(privacy)).body).toBe('Privacy new')
  })
})

describe(`opening, withdrawing and handing over (${dialectUnderTest}, story 787)`, () => {
  test('opened to change, its approvals go, and it is approved from the start again', async () => {
    const s = await site()
    const { privacy, key } = await approved(s)
    // Only someone working in it opens it.
    expect(
      (await s.call(s.people.legal, 'POST', `${WORKSPACES}/${key}/reopen`)).status,
    ).toBeGreaterThanOrEqual(403)
    const opened = (await (
      await s.ok(await s.call(s.people.editor, 'POST', `${WORKSPACES}/${key}/reopen`))
    ).json()) as Shown
    expect(opened).toMatchObject({
      state: 'withdrawn',
      outcome: 'Opened to change by editor@example.com.',
    })
    expect(await s.viewOf(key)).toMatchObject({ sent: false, approvedAt: null })
    expect(await s.ready(s.people.editor)).toEqual([])
    await s.ok(await s.edit(privacy, 'Privacy newer', key))
    // Merged by hand only on approvals it has now: none.
    expect((await s.merge(s.people.editor, key)).status).toBe(409)
    await s.send(key)
    expect((await s.request(key)).request).toMatchObject({ state: 'waiting', heldBy: null })
    expect((await s.approve(s.people.legal, key)).state).toBe('published')
  })

  test('one still waiting is not opened', async () => {
    const s = await site()
    const privacy = await s.page('policy', 'Privacy')
    const key = await s.workspace('Launch', [[privacy, 'Privacy new']])
    await s.send(key, { hold: true })
    expect((await s.call(s.people.editor, 'POST', `${WORKSPACES}/${key}/reopen`)).status).toBe(409)
    expect((await s.request(key)).request?.state).toBe('waiting')
  })

  test('its sender withdraws it; nobody else does', async () => {
    const s = await site()
    const { key } = await approved(s)
    expect((await s.call(s.admin, 'POST', `${WORKSPACES}/${key}/withdraw`)).status).not.toBe(200)
    await s.ok(await s.call(s.people.editor, 'POST', `${WORKSPACES}/${key}/withdraw`))
    expect((await s.request(key)).past[0]?.state).toBe('withdrawn')
    await s.ok(await s.call(s.people.editor, 'DELETE', `${WORKSPACES}/${key}`), 204)
  })

  test('an administrator’s merge without approval is as it is, held or not, but not once approved', async () => {
    const s = await site()
    const banner = await s.page('notice', 'Banner')
    const waiting = await s.workspace('Waiting', [[banner, 'Banner new']])
    await s.send(waiting, { hold: true })
    const without = (key: string) =>
      s.call(s.admin, 'POST', `${WORKSPACES}/${key}/without-approval`, { reason: 'Recall' })
    await s.ok(await without(waiting))
    expect((await s.inMain(banner)).body).toBe('Banner new')
    const { key } = await approved(s)
    const refused = await without(key)
    expect([refused.status, await refused.text()]).toEqual([
      409,
      expect.stringContaining('already approved'),
    ])
  })
})

describe(`a time that passed before the last approval (${dialectUnderTest}, story 787)`, () => {
  test('the time is removed, and it is approved and waiting, held by nobody', async () => {
    const s = await site()
    const privacy = await s.page('policy', 'Privacy')
    const key = await s.workspace('Launch', [[privacy, 'Privacy new']])
    await s.send(key, { at: new Date(Date.now() + 3600_000).toISOString() })
    const past = new Date(Date.now() - 60_000)
    await s.db.q
      .updateTable('workspace_request')
      .set({ publish_at: DbDate.toDb(past) })
      .execute()
    const shown = await s.approve(s.people.legal, key)
    expect(shown).toMatchObject({ state: 'approved', publishAt: null, heldBy: null })
    expect(Math.abs(Date.parse(shown.passedAt as string) - past.getTime())).toBeLessThan(1000)
    expect((await s.inMain(privacy)).body).toBe('Privacy first')
    expect(await s.ready(s.people.editor)).toEqual([key])
    expect((await s.events()).find((e) => e.alias === 'Ready')?.said.publishAt).toBeUndefined()
    // Merged by hand, it goes live at the merge.
    await s.ok(await s.merge(s.people.editor, key))
    expect(await s.inMain(privacy)).toEqual({ body: 'Privacy new', state: 'Published' })
  })

  test('approved before its time without a hold, the workspace is scheduled (story 788)', async () => {
    const s = await site()
    const at = new Date(Date.now() + 3600_000).toISOString()
    const { privacy, key, shown } = await approved(s, { at })
    expect(shown.state).toBe('approved')
    expect(await s.viewOf(key)).toMatchObject({ goLive: { at, state: 'scheduled' } })
    expect((await s.inMain(privacy)).body).toBe('Privacy first')
  })

  test('held with a time to come, its publish by hand is of all of it, now (story 788)', async () => {
    const s = await site()
    const at = new Date(Date.now() + 3600_000).toISOString()
    const { privacy, key, shown } = await approved(s, { hold: true, at })
    expect(shown.state).toBe('approved')
    expect(shown.publishAt?.slice(0, 16)).toBe(at.slice(0, 16))
    expect(await s.viewOf(key)).not.toHaveProperty('goLive')
    await s.ok(await s.merge(s.people.editor, key))
    expect(await s.inMain(privacy)).toEqual({ body: 'Privacy new', state: 'Published' })
  })
})

describe(`at the same moment (${dialectUnderTest}, story 787)`, () => {
  test.skipIf(dialectUnderTest !== 'postgres')(
    'a merge by hand and an opening: one wins, merged or opened and never both',
    async () => {
      const s = await site()
      const { privacy, key } = await approved(s)
      const hold = await holdRow(
        "SELECT id FROM workspace_request WHERE state = 'approved' FOR NO KEY UPDATE",
        [],
      )
      let waited = false
      let started: Promise<Response>[] = []
      try {
        started = [
          s.merge(s.people.editor, key),
          s.call(s.people.editor, 'POST', `${WORKSPACES}/${key}/reopen`),
        ]
        waited = await allWaitingOnLocks(s.db, started)
      } finally {
        await hold.letGo()
      }
      const [merged, opened] = await Promise.all(started)
      expect(waited).toBe(true)
      expect([merged?.status, opened?.status].sort()).toEqual([200, 409])
      const won = merged?.status === 200 ? 'merged' : 'withdrawn'
      expect((await s.request(key)).past.map((r) => r.state)).toEqual([won])
      expect((await s.inMain(privacy)).body).toBe(
        won === 'merged' ? 'Privacy new' : 'Privacy first',
      )
    },
  )
})

describe(`migration 163 (${dialectUnderTest}, story 787)`, () => {
  test('a request waiting at the upgrade is decided as it was sent, and held by nobody', async () => {
    const s = await site()
    const privacy = await s.page('policy', 'Privacy')
    const key = await s.workspace('Launch', [[privacy, 'Privacy new']])
    await s.send(key)
    await undoWorkspaceHolds(s.db)
    await s.db.exec('UPDATE key_value SET value = ? WHERE value = ?', [
      workspaceHoldsMigration.from,
      keptPlacesMigration.to,
    ])
    expect((await migrate(s.db, cromboloPlan, { by: 'test' })).applied).toEqual([
      'AddWorkspaceHolds',
      'AddWorkspaceNowLive',
      'AddPublishedNames',
      'AddWorkspaceGoLive',
      'AddScheduledClashes',
      'AddWorkspaceReleases',
      'AddDeveloperReports',
      'AddSessionSignedInWith',
      'AddExtensionJobs',
      'AddMediaLanguages',
      'AddCustomTablesNames',
      'AddRejectionThreads',
      'AddPersonPictures',
      'AddUserHandles',
      'AddKeptBases',
      'RestoredAsDrafts',
      'AddFoldersInBin',
      'AddCompositionOrder',
      'KeepValuesAsTheyAre',
      'AddChangesOnly',
      'AddWorkspaceUntil',
      'AddMovedFromMain',
      'AddPublishRequests',
      'AddUnfinishedWork',
      'AddServerPlace',
      'AddPublicBlobs',
      'AddChangeJobs',
      'AddKeptPlaces',
    ])
    const [waiting] = await new WorkspaceRequestRepository(s.db).waiting()
    expect(waiting).toMatchObject({ heldBy: null, approvedAt: null, passedAt: null })
    expect(
      await new ApprovalNoticeRepository(s.db).toldTo(waiting?.sentBy as string, 'all'),
    ).toEqual([])
    expect((await s.approve(s.people.legal, key)).state).toBe('published')
  })
})
