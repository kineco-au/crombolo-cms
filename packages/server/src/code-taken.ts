/** Whether this site, with the servers it has running, takes a change's own code (story 1220). */
import { compareVersions, type Db, serverPlaces } from '@crombolo/data'
import { type CromboloConfig, VERSION } from './config.ts'
import { placeOf } from './journal.ts'
import {
  codeRefused,
  foldersRefused,
  type PublishedCode,
  type TakesCode,
} from './published-code.ts'

/** Seen within this long, a server counts as running. */
const RUNNING_MS = 60_000

/** Why it can't be published or undone here, or undefined. */
export async function codeNotTaken(
  db: Db,
  code: PublishedCode,
  config: TakesCode & Pick<CromboloConfig, 'siteDir' | 'nodeId'>,
): Promise<string | undefined> {
  const refused = codeRefused(code, config)
  if (refused || code.restarts.length === 0) return refused
  const servers = await serverPlaces(db, { seenWithinMs: RUNNING_MS })
  return foldersRefused(
    code,
    placeOf(config.siteDir),
    servers
      // This one is recorded first before its folder has an id.
      .filter(({ nodeId, place }) => nodeId !== config.nodeId || place !== null)
      .map(({ place, cromboloVersion }) => ({
        place,
        older:
          place === null && (!cromboloVersion || compareVersions(cromboloVersion, VERSION) < 0),
      })),
  )
}
