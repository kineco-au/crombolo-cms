/**
 * Story 708: a webhook belongs to the environment it is on. The upgrade step (151) and the
 * move of each `schema/webhooks/*.ts` into the database after it; a file left behind is
 * ignored and named; nothing the site carries holds one.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import {
  compositionOrderMigration,
  cromboloPlan,
  type Db,
  entryAnswersMarkedMigration,
  entryWorkMigration,
  formsTablesDroppedMigration,
  formTypesMigration,
  handlerRunsEmptiedMigration,
  isListedSiteFile,
  jobPlacesMigration,
  linkedWorkspacesMigration,
  mergeChoicesMigration,
  migrate,
  pageRequestsRemovedMigration,
  personPicturesMigration,
  publishRequestsMigration,
  readKeyValue,
  rejectionThreadsMigration,
  scheduledClashesMigration,
  scratchRecordPeopleMigration,
  scratchRecordsMigration,
  userHandlesMigration,
  valuesAsTheyAreMigration,
  WEBHOOK_FILES_TO_MOVE,
  WebhookRepository,
  WorkspaceFileRepository,
  WorkspaceRepository,
  webhookChangesInWorkspaces,
  webhooksInDatabaseMigration,
  workspaceActionsMigration,
  workspaceHoldsMigration,
  workspaceUntilMigration,
} from '@crombolo/data'
import {
  moveWebhookFiles,
  schemaPathOf,
  webhookFileLeftSays,
  webhookFilesLeft,
  webhookKeyFor,
} from '@crombolo/server'
import { migratedDb, undoWebhooksInDatabase } from './support/db.ts'

/** Undoes 151 and puts the schema's state back where 150 left it, so the next migrate runs 151. */
async function before151(db: Db): Promise<void> {
  await undoWebhooksInDatabase(db)
  await db.exec(
    'UPDATE key_value SET value = ? WHERE value IN (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [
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
}

import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const dbs: Db[] = []
const dirs: string[] = []
afterEach(async () => {
  while (dbs.length > 0) await dbs.pop()?.close()
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

const SEARCH = `import { webhook } from '@crombolo/crombolo/schema'
import { article } from '../../components/content-types/article.type.ts'

export const searchIndex = webhook({
  url: 'https://search.example/hook',
  events: ['Crombolo.ContentPublish', 'Crombolo.ContentUnpublish'],
  contentTypes: [article],
  headers: { Authorization: 'env:CROMBOLO_WEBHOOK_SEARCH' },
  payload: 'crombolo',
  workflows: ['signOff'],
})
`

const ARTICLE = `import { pageType } from '@crombolo/crombolo/schema'

export const article = pageType({ name: 'Article' })
`

/** A site's files with a webhook file in them, and a database the step asks to move them into. */
async function upgraded(files: Record<string, string> = {}) {
  const root = mkdtempSync(join(process.cwd(), 'output', 'webhooks-in-database-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/article.type.ts': ARTICLE,
    'schema/webhooks/searchIndex.ts': SEARCH,
    ...files,
  })
  const db = await migratedDb()
  dbs.push(db)
  await before151(db)
  await migrate(db, cromboloPlan, { by: 'test' })
  const dirsOf = { schemaDir: join(root, 'schema'), componentsDir: join(root, 'components') }
  return { db, root, dirs: dirsOf }
}

describe('the upgrade moves each webhook file into the database', () => {
  test('as it is: its key, events, content types, workflows, payload and env headers', async () => {
    const { db, dirs } = await upgraded()
    expect(await readKeyValue(db, WEBHOOK_FILES_TO_MOVE)).toBe('1')
    expect(await moveWebhookFiles(db, dirs)).toEqual(['schema/webhooks/searchIndex.ts'])
    const [row, ...rest] = await new WebhookRepository(db).all()
    expect(rest).toEqual([])
    expect(row).toMatchObject({
      key: webhookKeyFor('searchIndex'),
      name: 'searchIndex',
      url: 'https://search.example/hook',
      enabled: true,
      events: ['Crombolo.ContentPublish', 'Crombolo.ContentUnpublish'],
      workflows: ['signOff'],
      payload: 'crombolo',
      headerReferences: { Authorization: 'env:CROMBOLO_WEBHOOK_SEARCH' },
      sealedHeaders: null,
    })
    expect(row?.contentTypeKeys).toHaveLength(1)
    expect(row?.contentTypeKeys[0]).not.toContain('unknown:')
    // Once: the word to move them is gone.
    expect(await readKeyValue(db, WEBHOOK_FILES_TO_MOVE)).toBeUndefined()
    expect(await moveWebhookFiles(db, dirs)).toEqual([])
  })

  test('one the database has already under its key is left as the database has it', async () => {
    const { db, dirs } = await upgraded()
    const rows = new WebhookRepository(db)
    await rows.save({
      key: webhookKeyFor('searchIndex'),
      name: 'Kept',
      description: null,
      url: 'https://kept.example/hook',
      enabled: false,
      events: ['Crombolo.ContentPublish'],
      contentTypeKeys: [],
      workflows: [],
      payload: null,
      headerReferences: {},
      sealedHeaders: null,
    })
    expect(await moveWebhookFiles(db, dirs)).toEqual([])
    expect((await rows.all()).map((w) => w.name)).toEqual(['Kept'])
  })

  test('a file that does not read is left, and the rest are moved', async () => {
    const { db, dirs } = await upgraded({
      'schema/webhooks/broken.ts': `import { webhook } from '@crombolo/crombolo/schema'

export const broken = webhook({ colour: 1 })
`,
    })
    expect(await moveWebhookFiles(db, dirs)).toEqual(['schema/webhooks/searchIndex.ts'])
  })

  test('a file left afterwards is named, saying to delete it from the repository', async () => {
    const { db, dirs } = await upgraded()
    await moveWebhookFiles(db, dirs)
    expect(webhookFilesLeft(dirs.schemaDir)).toEqual(['schema/webhooks/searchIndex.ts'])
    expect(webhookFileLeftSays('schema/webhooks/searchIndex.ts')).toBe(
      "schema/webhooks/searchIndex.ts is no longer read: webhooks are kept in each environment's database, where the upgrade put it. Delete the file from the repository.",
    )
  })

  test("an open workspace's change to a webhook file is named first, and taken out", async () => {
    const db = await migratedDb()
    dbs.push(db)
    await before151(db)
    const workspace = await new WorkspaceRepository(db).open({
      name: 'Hooks',
      ownerKey: crypto.randomUUID(),
    })
    const files = new WorkspaceFileRepository(db)
    await files.write(workspace.id, 'schema/webhooks/searchIndex.ts', SEARCH)
    await files.write(workspace.id, 'schema/languages.ts', 'export const x = 1\n')
    expect(await webhookChangesInWorkspaces(db)).toEqual([
      { workspace: 'Hooks', files: ['schema/webhooks/searchIndex.ts'] },
    ])
    await migrate(db, cromboloPlan, { by: 'test' })
    expect(await webhookChangesInWorkspaces(db)).toEqual([])
    expect([...(await files.files(workspace.id)).keys()]).toEqual(['schema/languages.ts'])
  })
})

describe('nothing the site carries holds a webhook', () => {
  test('its files are not listed, so no change, workspace, push or pull carries them', () => {
    expect(isListedSiteFile('schema/webhooks/searchIndex.ts', SEARCH)).toBe(false)
    expect(isListedSiteFile('schema/schema.ts', SCHEMA_TS)).toBe(true)
  })

  test('no schema import or export takes one', () => {
    expect(schemaPathOf('webhooks/searchIndex.ts')).toBeUndefined()
    expect(schemaPathOf('schema/webhooks/searchIndex.ts')).toBeUndefined()
  })
})
