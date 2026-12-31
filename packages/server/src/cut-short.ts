/** What a server or a command was stopped in the middle of, and what to do about it (story 952). */
import type { Db } from '@crombolo/data'
import type { CromboloConfig } from './config.ts'
import { FILLING } from './filling-workspaces.ts'
import { importsCutShort } from './import-finish.ts'
import { placeOf, unfinishedSaid, type WorkKind } from './journal.ts'
import { MAIN_FILES } from './main-files.ts'
import { restoreSaid } from './restoring.ts'
import { revertsCutShort } from './revert-import.ts'
import { SITE_PACKAGES } from './site-packages.ts'

/** Every kind of work the journal takes. */
const KINDS = [MAIN_FILES as WorkKind, SITE_PACKAGES as WorkKind, FILLING as WorkKind]

const todo = (here: boolean, id: string) =>
  here
    ? 'The site finishes it within a minute, or when it is next started.'
    : `Start the server that has the folder .crombolo/transfer/${id}, which finishes it.`

export async function cutShort(db: Db, config: CromboloConfig): Promise<string[]> {
  const restoring = await restoreSaid(db, config)
  // What else was stopped is of a site that the restore replaces.
  if (restoring) return [restoring]
  const imports = await importsCutShort(db, config)
  const reverts = await revertsCutShort(db, config)
  return [
    ...(await unfinishedSaid(db, KINDS, placeOf(config.siteDir))),
    ...imports.map(
      ({ run, here }) =>
        `The import ${run} was cut short: its content is in, and not all of its files. ${todo(here, run)}`,
    ),
    ...reverts.map(
      ({ of, here }) =>
        `Undoing the import ${of} was cut short: its content is back, and not all of its files. ${todo(here, of)}`,
    ),
  ]
}
