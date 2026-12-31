/**
 * Story 722: migration 153 gives every open workspace Main's actions. One opened since story 645
 * has none and is given the site's; one opened before has its hidden copy, changed or not,
 * replaced. A merged workspace, and one holding a staged change, keep what they hold.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import {
  compositionOrderMigration,
  cromboloPlan,
  type Db,
  entryAnswersMarkedMigration,
  entryWorkMigration,
  fileHash,
  formsTablesDroppedMigration,
  formTypesMigration,
  handlerRunsEmptiedMigration,
  jobPlacesMigration,
  linkedWorkspacesMigration,
  migrate,
  pageRequestsRemovedMigration,
  personPicturesMigration,
  publishRequestsMigration,
  rejectionThreadsMigration,
  scheduledClashesMigration,
  scratchRecordPeopleMigration,
  scratchRecordsMigration,
  userHandlesMigration,
  valuesAsTheyAreMigration,
  WorkspaceFileRepository,
  WorkspaceRepository,
  workspaceActionsMigration,
  workspaceHoldsMigration,
  workspaceUntilMigration,
} from '@crombolo/data'
import { dialectUnderTest, migratedDb, undoWorkspaceActions } from './support/db.ts'

const dbs: Db[] = []
afterEach(async () => {
  while (dbs.length > 0)
    await dbs
      .pop()
      ?.close()
      .catch(() => {})
})

const OWNER = '6f2b1f7e-1b1c-4d8e-9a41-1d2c3b4a0153'
const CART = 'components/actions/cart.ts'
const PAY = 'components/actions/shop/pay.tsx'
const TYPES = 'components/actions/types.d.ts'
const PART = 'components/parts/header.tsx'
const MAINS = "export function add() {\n  return 'main'\n}\n"
const OLD = "export function add() {\n  return 'old'\n}\n"
const DRAFT = "export function add() {\n  return 'draft'\n}\n"
const PAYS = 'export function pay() {}\n'

describe('migration 153', () => {
  test('is an expand step in this release, after 152', () => {
    expect(workspaceActionsMigration).toMatchObject({
      name: 'GiveWorkspacesMainsActions',
      kind: 'expand',
      release: '0.108.0',
      from: pageRequestsRemovedMigration.to,
    })
  })
})

describe(`migration 153, before and after (${dialectUnderTest})`, () => {
  test('every open workspace holds Main’s actions; a merged or staged one keeps its own', async () => {
    const db = await migratedDb()
    dbs.push(db)
    const blob = async (text: string) => {
      const hash = fileHash(text)
      const had = await db.q
        .selectFrom('file_blob')
        .select('hash')
        .where('hash', '=', hash)
        .execute()
      if (had.length === 0)
        await db.q.insertInto('file_blob').values({ hash, text, size: text.length }).execute()
      return hash
    }
    // The site's list: two action modules, a declaration beside them and a part.
    for (const [path, text] of [
      [CART, MAINS],
      [PAY, PAYS],
      [TYPES, 'export {}\n'],
      [PART, 'export default () => null\n'],
    ] as const)
      await db.q
        .insertInto('site_file')
        .values({ path, hash: await blob(text) })
        .execute()

    const workspaces = new WorkspaceRepository(db)
    const files = new WorkspaceFileRepository(db)
    const open = (name: string) => workspaces.open({ name, ownerKey: OWNER, quiet: true })
    // Opened before story 645: a copy it changed, and one it did not, both hidden since.
    const before = await open('Before')
    await files.snapshot(before.id, new Map([[CART, OLD]]))
    await files.write(before.id, CART, DRAFT, 'none')
    await files.snapshot(before.id, new Map([[PART, 'export default () => <p />\n']]))
    await files.rebase(before.id, 'components/actions/old.ts', OLD, OLD)
    // Opened since: no actions at all.
    const since = await open('Since')
    await files.snapshot(since.id, new Map([[PART, 'export default () => null\n']]))
    const merged = await open('Merged')
    await files.rebase(merged.id, CART, OLD, DRAFT)
    await db.q
      .updateTable('workspace')
      .set({ state: 'merged' })
      .where('id', '=', merged.id)
      .execute()
    const staged = await open('Staged')
    await files.rebase(staged.id, CART, OLD, DRAFT)
    await workspaces.setStaged(staged.id, [])

    // Back to before 153, as a site on the release before has it.
    await undoWorkspaceActions(db)
    await db.exec(
      'UPDATE key_value SET value = ? WHERE value IN (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [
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

    const mains = { base: fileHash(MAINS), now: fileHash(MAINS) }
    const pays = { base: fileHash(PAYS), now: fileHash(PAYS) }
    const actionsOf = async (id: number) =>
      Object.fromEntries(
        [...(await files.hashes(id))].filter(([path]) => path.startsWith('components/actions/')),
      )
    expect(await actionsOf(before.id)).toEqual({ [CART]: mains, [PAY]: pays })
    expect(await actionsOf(since.id)).toEqual({ [CART]: mains, [PAY]: pays })
    // What else they hold is as it was.
    expect((await files.files(before.id)).get(PART)).toBe('export default () => <p />\n')
    expect((await files.changes(since.id)).map((c) => c.path)).toEqual([])
    const draft = { base: fileHash(OLD), now: fileHash(DRAFT) }
    expect(await actionsOf(merged.id)).toEqual({ [CART]: draft })
    expect(await actionsOf(staged.id)).toEqual({ [CART]: draft })
    expect((await files.files(before.id)).get(CART)).toBe(MAINS)
  })
})
