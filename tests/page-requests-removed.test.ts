/**
 * Story 692: migration 152 deletes a page's own requests, with their stages and history, and
 * leaves a workspace's as they were; while one is still open it refuses, naming each.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { ObjectTypes, type SchemaWorkflow, SystemNodes } from '@crombolo/core'
import {
  ApprovalRepository,
  compositionOrderMigration,
  cromboloPlan,
  type Db,
  entryAnswersMarkedMigration,
  entryWorkMigration,
  formsTablesDroppedMigration,
  formTypesMigration,
  handlerRunsEmptiedMigration,
  jobPlacesMigration,
  linkedWorkspacesMigration,
  migrate,
  NodeRepository,
  openPageRequestSays,
  openPageRequestsRefusal,
  pageRequestsOpen,
  pageRequestsRemovedMigration,
  personPicturesMigration,
  publishRequestsMigration,
  rejectionThreadsMigration,
  scheduledClashesMigration,
  scratchRecordPeopleMigration,
  scratchRecordsMigration,
  userHandlesMigration,
  valuesAsTheyAreMigration,
  WorkspaceRepository,
  WorkspaceRequestRepository,
  webhooksInDatabaseMigration,
  workspaceActionsMigration,
  workspaceHoldsMigration,
  workspaceUntilMigration,
} from '@crombolo/data'
import { dialectUnderTest, migratedDb, undoPageRequestsRemoved } from './support/db.ts'

const dbs: Db[] = []
afterEach(async () => {
  while (dbs.length > 0)
    await dbs
      .pop()
      ?.close()
      .catch(() => {})
})

const SIGN_OFF: SchemaWorkflow = {
  key: '4f0c2a7e-0152-4000-8000-000000000001',
  alias: 'signOff',
  name: 'Sign-off',
  appliesTo: { branches: [], contentTypes: ['policy'] },
  publishersMaySkip: false,
  selfApproval: 'refused',
  comments: 'optional',
  unpublish: false,
  onChange: 'keep',
  stages: [
    {
      alias: 'legal',
      name: 'Legal review',
      approvers: ['legal'],
      required: 'one',
      next: [],
      sendBack: 'editor',
    },
  ],
}
const SENDER = '6f2b1f7e-1b1c-4d8e-9a41-1d2c3b4a0152'

describe('migration 152', () => {
  test('is an expand step in this release, after 151', () => {
    expect(pageRequestsRemovedMigration).toMatchObject({
      name: 'RemoveRequestsForOnePage',
      kind: 'expand',
      release: '0.108.0',
      from: webhooksInDatabaseMigration.to,
    })
  })

  test('says where each open request waits, and what to do', () => {
    const waiting = {
      key: 'a',
      page: 'Terms',
      workflow: 'Sign-off',
      action: 'publish',
      state: 'waiting',
      stages: ['Legal review', 'Brand'],
    }
    const timed = { ...waiting, page: 'Launch', state: 'scheduled', stages: [] }
    expect(openPageRequestSays(waiting)).toBe('"Terms" waits at Legal review and Brand in Sign-off')
    expect(openPageRequestsRefusal([waiting, timed])).toBe(
      `A page's own request is still open: "Terms" waits at Legal review and Brand in Sign-off; "Launch" waits for its time in Sign-off. Approve, send back or withdraw each on the release before, then upgrade.`,
    )
  })
})

describe(`migration 152, before and after (${dialectUnderTest})`, () => {
  /** A migrated site with a page's request, decided or not, and a workspace's part beside it. */
  async function seeded() {
    const db = await migratedDb()
    dbs.push(db)
    const node = await new NodeRepository(db).create({
      key: crypto.randomUUID(),
      parentId: SystemNodes.Root,
      objectType: ObjectTypes.Document,
      text: 'Terms',
    })
    const requests = new ApprovalRepository(db)
    const request = (nodeKey: string | null, workspaceRequestId: number | null = null) =>
      requests.create({
        nodeKey,
        cultures: null,
        action: 'publish',
        eventId: null,
        workflow: SIGN_OFF,
        workflowVersion: 'v1',
        requestedBy: SENDER,
        workspaceRequestId,
      })
    const page = await request(node.key)
    const step = await requests.addStep(page.id, 'legal')
    await requests.record(page.id, { kind: 'sent', stepId: step, comment: 'Ready' })
    const workspace = await new WorkspaceRepository(db).open({
      name: 'Spring sale',
      ownerKey: SENDER,
      quiet: true,
    })
    const sent = await new WorkspaceRequestRepository(db).create({
      workspaceId: workspace.id,
      sentBy: SENDER,
      note: null,
      publishAt: null,
      accepted: [],
    })
    const part = await request(null, sent.id)
    await requests.addStep(part.id, 'legal')
    await requests.record(part.id, { kind: 'sent', stepId: null, comment: null })
    // Back to before 152, as a site on the release before has it.
    await undoPageRequestsRemoved(db)
    await db.exec(
      'UPDATE key_value SET value = ? WHERE value IN (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [
        webhooksInDatabaseMigration.to,
        pageRequestsRemovedMigration.to,
        workspaceActionsMigration.to,
        jobPlacesMigration.to,
        scratchRecordsMigration.to,
        scratchRecordPeopleMigration.to,
        linkedWorkspacesMigration.to,
        formTypesMigration.to,
        entryAnswersMarkedMigration.to,
        handlerRunsEmptiedMigration.to,
        entryWorkMigration.to,
        formsTablesDroppedMigration.to,
        workspaceHoldsMigration.to,
        scheduledClashesMigration.to,
        rejectionThreadsMigration.to,
        personPicturesMigration.to,
        userHandlesMigration.to,
        compositionOrderMigration.to,
        valuesAsTheyAreMigration.to,
        workspaceUntilMigration.to,
        publishRequestsMigration.to,
      ],
    )
    return { db, requests, page, part, step }
  }

  test('refused while a page’s request is open, naming it; nothing is deleted', async () => {
    const { db, requests, page } = await seeded()
    expect((await pageRequestsOpen(db)).map((r) => [r.page, r.stages])).toEqual([
      ['Terms', ['Legal review']],
    ])
    const refused = await migrate(db, cromboloPlan, { by: 'test' }).then(
      () => undefined,
      (error: unknown) => error as Error,
    )
    expect(refused?.message).toContain(
      `A page's own request is still open: "Terms" waits at Legal review in Sign-off.`,
    )
    expect(await requests.byId(page.id)).toBeDefined()
  })

  test('decided, a page’s request goes with its stages and history; a workspace’s stays', async () => {
    const { db, requests, page, part, step } = await seeded()
    await requests.setStepState(step, 'approved')
    await requests.setState(page.id, 'approved')
    expect(await pageRequestsOpen(db)).toEqual([])
    await migrate(db, cromboloPlan, { by: 'test' })

    expect(await requests.byId(page.id)).toBeUndefined()
    const left = (table: 'approval_step' | 'approval_history') =>
      db.q.selectFrom(table).select('request_id').execute()
    expect((await left('approval_step')).map((r) => Number(r.request_id))).toEqual([part.id])
    expect((await left('approval_history')).map((r) => Number(r.request_id))).toEqual([part.id])
    expect(await requests.byId(part.id)).toMatchObject({ state: 'waiting' })
    const ran = await db.q
      .selectFrom('migration_history')
      .select('name')
      .where('name', '=', 'RemoveRequestsForOnePage')
      .execute()
    expect(ran).toHaveLength(1)
  })
})
