/** Whether this site, with the servers it has running, takes a change's own code (story 1220). */
import { compareVersions, type Db, serverPlaces } from '@crombolo/data'
import { type CromboloConfig, VERSION } from './config.ts'
import { placeOf } from './journal.ts'
import {
  type CodeLeftOut,
  type CodeServer,
  codeRefused,
  folderShared,
  foldersRefused,
  type PublishedCode,
  type TakesCode,
} from './published-code.ts'

/** Seen within this long, a server counts as running. */
const RUNNING_MS = 60_000

type CodeSite = TakesCode & Pick<CromboloConfig, 'siteDir' | 'nodeId'>

/** The other servers running, and this one where it has recorded its folder. */
async function running(db: Db, config: CodeSite): Promise<CodeServer[]> {
  const servers = await serverPlaces(db, { seenWithinMs: RUNNING_MS })
  return (
    servers
      // This one is recorded first before its folder has an id.
      .filter(({ nodeId, place }) => nodeId !== config.nodeId || place !== null)
      .map(({ place, cromboloVersion }) => ({
        place,
        older:
          place === null && (!cromboloVersion || compareVersions(cromboloVersion, VERSION) < 0),
      }))
  )
}

/** Why an import leaves the site's own code out here, or undefined where it takes it. */
export async function codeLeftOut(db: Db, config: CodeSite): Promise<CodeLeftOut | undefined> {
  if (config.codeFromHost) return 'host'
  const shared = folderShared(placeOf(config.siteDir), await running(db, config))
  return shared === 'apart' ? 'apart' : undefined
}

/** The site's config, as one whose code comes from its host where an import leaves it out. */
export async function importingConfig(db: Db, config: CromboloConfig): Promise<CromboloConfig> {
  if (config.codeFromHost || !(await codeLeftOut(db, config))) return config
  return { ...config, codeFromHost: true }
}

/** Why it can't be published or undone here, or undefined. */
export async function codeNotTaken(
  db: Db,
  code: PublishedCode,
  config: CodeSite,
): Promise<string | undefined> {
  const refused = codeRefused(code, config)
  if (refused || code.restarts.length === 0) return refused
  return foldersRefused(code, placeOf(config.siteDir), await running(db, config))
}
