/**
 * Story 670: the workspace of one's own goes. Migration 147 makes each person's own unnamed
 * workspace holding changes a named workspace of theirs, "<Name>'s changes, <date>", and
 * removes the empty ones; comments written while working in one were Main's and stay so.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { hashPassword, passwordConfigJson } from '@crombolo/auth'
import { ObjectTypes, SystemNodes } from '@crombolo/core'
import {
  analyticsFiguresMigration,
  approvalNoticesMigration,
  compositionOrderMigration,
  cromboloPlan,
  type Db,
  DbDate,
  entryAnswersMarkedMigration,
  entryWorkMigration,
  formsTablesDroppedMigration,
  formTypesMigration,
  handlerRunsEmptiedMigration,
  jobPlacesMigration,
  linkedWorkspacesMigration,
  mergeChoicesMigration,
  migrate,
  NodeRepository,
  ownWorkspaceName,
  ownWorkspacesNamedMigration,
  pageRequestsRemovedMigration,
  personPicturesMigration,
  publishRequestsMigration,
  rejectionThreadsMigration,
  rolledBackToMigration,
  scheduledClashesMigration,
  scratchRecordPeopleMigration,
  scratchRecordsMigration,
  seedIdentity,
  userHandlesMigration,
  valuesAsTheyAreMigration,
  WorkspaceRepository,
  webhooksInDatabaseMigration,
  workspaceActionsMigration,
  workspaceHoldsMigration,
  workspaceUntilMigration,
} from '@crombolo/data'
import { dialectUnderTest, migratedDb, undoOwnWorkspacesNamed } from './support/db.ts'

const dbs: Db[] = []
afterEach(async () => {
  while (dbs.length > 0)
    await dbs
      .pop()
      ?.close()
      .catch(() => {})
})

describe('migration 147', () => {
  test('is an expand step in this release, after 146', () => {
    expect(ownWorkspacesNamedMigration).toMatchObject({
      name: 'NameOwnWorkspaces',
      kind: 'expand',
      release: '0.106.0',
      from: approvalNoticesMigration.to,
    })
  })

  test('names a workspace for its person and the day of the upgrade', () => {
    expect(ownWorkspaceName('Priya Nair', new Date('2026-12-19T23:30:00Z'))).toBe(
      "Priya Nair's changes, 19 Dec 2026",
    )
    expect(ownWorkspaceName('Ada', new Date('2027-01-02T00:00:00Z'))).toBe(
      "Ada's changes, 2 Jan 2027",
    )
  })
})

describe(`migration 147, before and after (${dialectUnderTest})`, () => {
  test('names each own workspace holding changes, removes the empty ones, and leaves Main’s comments', async () => {
    const db = await migratedDb()
    dbs.push(db)
    await seedIdentity(db, {
      admin: {
        name: 'Priya Nair',
        login: 'priya@example.com',
        email: 'priya@example.com',
        password: 'x',
      },
      hashPassword,
      passwordConfig: passwordConfigJson(),
    })
    const priya = String(
      (await db.q.selectFrom('user_account').select('key').executeTakeFirstOrThrow()).key,
    )
    const gone = '00000000-0000-0000-0000-0000000000aa'
    const node = (
      await new NodeRepository(db).create({
        key: crypto.randomUUID(),
        parentId: SystemNodes.Root,
        objectType: ObjectTypes.Document,
        text: 'Home',
      })
    ).id
    const workspaces = new WorkspaceRepository(db)
    const open = (name: string, owner: string) =>
      workspaces.open({ name, ownerKey: owner, quiet: true })
    const pending = await open('Changes by Priya Nair', priya)
    const empty = await open('Changes by Priya Nair', priya)
    const filed = await open('Changes by Grace Hopper', gone)
    const named = await open('Spring sale', priya)
    const now = DbDate.toDb(new Date())
    await db.q
      .insertInto('workspace_pending')
      .values({ workspace_id: pending.id, node_id: node, kind: 'trash', recorded_at: now })
      .execute()
    // An empty one holds the copy of the schema it took as it opened, nothing changed.
    await db.q
      .insertInto('workspace_file')
      .values([
        { workspace_id: empty.id, path: 'schema/schema.ts', base_hash: 'a', hash: 'a' },
        { workspace_id: filed.id, path: 'components/site.css', base_hash: 'a', hash: 'b' },
      ])
      .execute()
    // A thread written while working in one's own workspace was Main's.
    await db.q
      .insertInto('page_comment_thread')
      .values({ id: crypto.randomUUID(), node_id: node, workspace_id: null, created_at: now })
      .execute()

    await undoOwnWorkspacesNamed(db)
    await db.exec(
      'UPDATE key_value SET value = ? WHERE value IN (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [
        approvalNoticesMigration.to,
        ownWorkspacesNamedMigration.to,
        rolledBackToMigration.to,
        analyticsFiguresMigration.to,
        mergeChoicesMigration.to,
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
    await db.q
      .updateTable('workspace')
      .set({ personal: db.dialect.boolValue(true) as boolean })
      .where('id', 'in', [pending.id, empty.id, filed.id])
      .execute()
    const before = new Date()
    await migrate(db, cromboloPlan, { by: 'test' })

    const today = ownWorkspaceName('Priya Nair', before)
    expect((await workspaces.byId(pending.id))?.name).toBe(today)
    expect((await workspaces.byId(filed.id))?.name).toBe(ownWorkspaceName('Grace Hopper', before))
    expect(await workspaces.byId(empty.id)).toBeUndefined()
    expect(
      await db.q
        .selectFrom('workspace_file')
        .select('path')
        .where('workspace_id', '=', empty.id)
        .execute(),
    ).toEqual([])
    expect((await workspaces.byId(named.id))?.name).toBe('Spring sale')
    const stillOwn = await db.q
      .selectFrom('workspace')
      .select('id')
      .where('personal', '=', db.dialect.boolValue(true) as boolean)
      .execute()
    expect(stillOwn).toEqual([])
    // Still theirs, still open, holding what it held.
    expect(await workspaces.byId(pending.id)).toMatchObject({ ownerKey: priya, state: 'open' })
    expect(
      await db.q
        .selectFrom('workspace_pending')
        .select('kind')
        .where('workspace_id', '=', pending.id)
        .execute(),
    ).toEqual([{ kind: 'trash' }])
    // Their list shows it by its new name.
    expect((await workspaces.forUser(priya)).map((w) => w.name).sort()).toEqual(
      [today, 'Spring sale'].sort(),
    )
    const threads = await db.q.selectFrom('page_comment_thread').select('workspace_id').execute()
    expect(threads).toEqual([{ workspace_id: null }])
  })
})
