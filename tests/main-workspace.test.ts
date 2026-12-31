/**
 * Story 642: the site's own workspace is Main, with the key `main`. Its old name and key,
 * Shared and `shared`, name nothing now; no other workspace may be called Main, and the upgrade
 * renames one that was, and moves Main's page errors to its new key.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import {
  agentSignInMigration,
  analyticsFiguresMigration,
  approvalNoticesMigration,
  areaNamesMigration,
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
  MAIN_WORKSPACE_KEY,
  mainWorkspaceMigration,
  mergeChoicesMigration,
  mergedCommentsMigration,
  migrate,
  ownWorkspacesNamedMigration,
  pageRequestsRemovedMigration,
  personPicturesMigration,
  publishRequestsMigration,
  rejectionThreadsMigration,
  remoteTrustGroupsMigration,
  rolledBackToMigration,
  scheduledClashesMigration,
  scratchRecordPeopleMigration,
  scratchRecordsMigration,
  translationServiceMigration,
  userHandlesMigration,
  valuesAsTheyAreMigration,
  WorkspaceRepository,
  webhooksInDatabaseMigration,
  workflowsInMainMigration,
  workspaceActionsMigration,
  workspaceHandoversMigration,
  workspaceHoldsMigration,
  workspaceMarksMigration,
  workspaceRequestsMigration,
  workspaceUntilMigration,
} from '@crombolo/data'
import { dialectUnderTest, migratedDb, undoMainWorkspace } from './support/db.ts'
import { BACKOFFICE, type Harness, signedInServer, V1 } from './support/harness.ts'

const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`

const open: Harness[] = []
const dbs: Db[] = []
afterEach(async () => {
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
  while (dbs.length > 0)
    await dbs
      .pop()
      ?.close()
      .catch(() => {})
})

async function site() {
  const h = await signedInServer({ config: { workspaces: true } })
  open.push(h)
  const send = (method: string, path: string, body?: unknown, headers: HeadersInit = {}) =>
    h.call(path, {
      method,
      headers: { 'content-type': 'application/json', ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const says = async (status: number, answer: Promise<Response>) => {
    const response = await answer
    const text = await response.text()
    expect(response.status, text).toBe(status)
    return (JSON.parse(text) as { message: string }).message
  }
  return { h, send, says }
}

describe(`Main (${dialectUnderTest})`, () => {
  test('is listed first as Main, with the key main and no shared flag', async () => {
    const { h } = await site()
    const listed = await h.json<{ items: Array<Record<string, unknown>> }>(WORKSPACES)
    expect(MAIN_WORKSPACE_KEY).toBe('main')
    expect(listed.items[0]).toMatchObject({ key: 'main', name: 'Main', main: true })
    expect(listed.items[0]).not.toHaveProperty('shared')
    expect(await h.json(`${WORKSPACES}/main`)).toMatchObject({ key: 'main', name: 'Main' })
  })

  test('the old key names no workspace', async () => {
    const { h, send } = await site()
    expect((await h.call(`${WORKSPACES}/shared`)).status).toBe(404)
    const asOld = await send('GET', `${V1}/tree/document/root`, undefined, {
      'crombolo-workspace': 'shared',
    })
    expect(asOld.status).not.toBe(200)
    const asMain = await send('GET', `${V1}/tree/document/root`, undefined, {
      'crombolo-workspace': 'main',
    })
    expect(asMain.status).toBe(200)
  })

  test('a workspace is compared against main or base, and nothing else', async () => {
    const { send, says } = await site()
    const opened = (await (await send('POST', WORKSPACES, { name: 'Spring sale' })).json()) as {
      key: string
    }
    for (const against of ['main', 'base']) {
      const diff = await send('GET', `${WORKSPACES}/${opened.key}/diff?against=${against}`)
      expect(diff.status, await diff.clone().text()).toBe(200)
    }
    expect(await says(400, send('GET', `${WORKSPACES}/${opened.key}/diff?against=shared`))).toBe(
      'A workspace is compared against main or base.',
    )
  })

  test('no workspace may be opened or renamed as Main, in any case', async () => {
    const { send, says } = await site()
    const refusal = "Main is the site's own workspace: choose another name."
    for (const name of ['Main', 'main', ' MAIN '])
      expect(await says(400, send('POST', WORKSPACES, { name }))).toBe(refusal)
    const opened = (await (await send('POST', WORKSPACES, { name: 'Spring sale' })).json()) as {
      key: string
    }
    expect(await says(400, send('PATCH', `${WORKSPACES}/${opened.key}`, { name: 'main' }))).toBe(
      refusal,
    )
    // The old name is a name like any other.
    const old = await send('POST', WORKSPACES, { name: 'Shared' })
    expect(old.status).toBe(201)
  })
})

describe(`migration 137 (${dialectUnderTest})`, () => {
  test('is an expand step in this release', () => {
    expect(mainWorkspaceMigration).toMatchObject({
      name: 'RenameWorkspacesCalledMain',
      kind: 'expand',
      release: '0.104.0',
      from: translationServiceMigration.to,
    })
  })

  test('renames a workspace called Main and moves Main’s page errors to its key', async () => {
    const db = await migratedDb()
    dbs.push(db)
    const workspaces = new WorkspaceRepository(db)
    const owner = '00000000-0000-0000-0000-000000000001'
    const first = await workspaces.open({ name: 'Main', ownerKey: owner, quiet: true })
    const taken = await workspaces.open({ name: 'Main (2)', ownerKey: owner, quiet: true })
    const second = await workspaces.open({ name: ' main ', ownerKey: owner, quiet: true })
    const other = await workspaces.open({ name: 'Spring sale', ownerKey: owner, quiet: true })
    await db.q
      .insertInto('workspace_error')
      .values({
        workspace_key: 'shared',
        node_id: 'n',
        page: '/nowhere',
        says: 'Nothing was found at its address.',
        noted_at: DbDate.toDb(new Date()),
      })
      .execute()

    await undoMainWorkspace(db)
    // Undoing 137 undoes what came after it too.
    await db.exec(
      'UPDATE key_value SET value = ? WHERE value IN (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [
        mainWorkspaceMigration.from,
        mainWorkspaceMigration.to,
        agentSignInMigration.to,
        remoteTrustGroupsMigration.to,
        areaNamesMigration.to,
        workspaceRequestsMigration.to,
        workspaceMarksMigration.to,
        mergedCommentsMigration.to,
        workspaceHandoversMigration.to,
        workflowsInMainMigration.to,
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
    await migrate(db, cromboloPlan, { by: 'test' })

    const name = async (key: string) => (await workspaces.byKey(key))?.name
    expect(await name(first.key)).toBe('Main (3)')
    expect(await name(taken.key)).toBe('Main (2)')
    expect(await name(second.key)).toBe('Main (4)')
    expect(await name(other.key)).toBe('Spring sale')
    const errors = await db.q.selectFrom('workspace_error').select('workspace_key').execute()
    expect(errors.map((row) => row.workspace_key)).toEqual(['main'])
  })
})
