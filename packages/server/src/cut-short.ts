/** What a server or a command was stopped in the middle of, and what to do about it (story 952). */
import type { Db } from '@crombolo/data'
import type { CromboloConfig } from './config.ts'
import { FILLING } from './filling-workspaces.ts'
import { importCutShort, importsCutShort } from './import-finish.ts'
import { placeOf, unfinishedSaid, type WorkKind } from './journal.ts'
import { MAIN_FILES } from './main-files.ts'
import { restoreSaid } from './restoring.ts'
import { revertCutShort, revertsCutShort } from './revert-import.ts'
import { SITE_PACKAGES } from './site-packages.ts'

/** Every kind of work the journal takes. */
const KINDS = [MAIN_FILES as WorkKind, SITE_PACKAGES as WorkKind, FILLING as WorkKind]

export async function cutShort(db: Db, config: CromboloConfig): Promise<string[]> {
  const restoring = await restoreSaid(db, config)
  // What else was stopped is of a site that the restore replaces.
  if (restoring) return [restoring]
  const imports = await importsCutShort(db, config)
  const reverts = await revertsCutShort(db, config)
  return [
    ...(await unfinishedSaid(db, KINDS, placeOf(config.siteDir))),
    ...imports.map(({ run, here }) => importCutShort(run, here)),
    ...reverts.map(({ of, here }) => revertCutShort(of, here)),
  ]
}
