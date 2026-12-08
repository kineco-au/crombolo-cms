/**
 * Story 544: a settings file read and written where the request works. In a workspace, its
 * own copy, read from Shared's until it first changes it, as the dictionary is (story 392).
 * In Shared, the rows, each save by someone recorded as their edit (`EDIT_WINDOW_MS`).
 * docs/changes.md, "Settings in a change".
 */
import { DATABASE_FILE_LIMIT, type Db, WorkspaceFileRepository } from '@crombolo/data'
import { recordEdit } from './adapters/change-recording.ts'
import { afterDatabaseFile, applyDatabaseFile, databaseFileText } from './database-files.ts'
import { currentWorkspace } from './workspaces.ts'

/** Why a settings file would not be saved: it would pass the limit. Pure. */
export const tooLarge = (text: string | null) =>
  text !== null && Buffer.byteLength(text) > DATABASE_FILE_LIMIT
    ? `That would make this site's settings larger than ${DATABASE_FILE_LIMIT / 1024 / 1024} MB, so it was not saved.`
    : undefined

export interface SettingsPlace {
  /** The workspace the request works in, or undefined for Shared. */
  workspaceId: number | undefined
  /** The file as the place holds it. */
  read(): Promise<string | null>
  /**
   * Makes the file `text`: in a workspace, its copy; in Shared, the rows, recorded as `by`'s
   * edit. A refusal's words, or undefined once saved.
   */
  write(text: string | null, by: string | undefined): Promise<string | undefined>
}

/** The settings file at `path`, where the request being answered works. */
export function settingsPlace(db: Db, path: string): SettingsPlace {
  const workspace = currentWorkspace()
  const store = new WorkspaceFileRepository(db)
  const shared = () => databaseFileText(db, path)
  return {
    workspaceId: workspace?.id,
    async read() {
      if (!workspace) return shared()
      const own = await store.held(workspace.id, path)
      return own ? own.text : shared()
    },
    async write(text, by) {
      const refused = tooLarge(text)
      if (refused) return refused
      if (workspace) {
        const own = await store.held(workspace.id, path)
        if (own) await store.write(workspace.id, path, text, 'none')
        else await store.rebase(workspace.id, path, await shared(), text)
        return undefined
      }
      const before = await shared()
      if (before === text) return undefined
      await db.transaction(async (tx) => {
        await applyDatabaseFile(tx, path, text, before)
        await recordEdit(tx, by, path, before, text)
      })
      await afterDatabaseFile(db, path)
      return undefined
    },
  }
}

/**
 * Records a save made straight to Shared's rows by a store's own code as `by`'s edit: the file
 * before and after. For stores whose writes keep their own checks (a media rule's node, a
 * redirect's match).
 */
export async function recordSettingsEdit<T>(
  db: Db,
  path: string,
  by: string | undefined,
  write: () => Promise<T>,
): Promise<T> {
  const before = by ? await databaseFileText(db, path) : null
  const result = await write()
  if (by) {
    const after = await databaseFileText(db, path)
    if (after !== before) await recordEdit(db, by, path, before, after)
  }
  return result
}

/** The operation id a settings request is scoped under (story 544). */
export const SETTINGS_OPERATION = 'CromboloSettings'

/**
 * Where a settings request works: a refusal, a workspace to run it in, or undefined for
 * Shared. A locked site's requests are always Shared's, each route deciding what it takes.
 */
export type SettingsScope = (
  request: Request,
  principal: { id: string; name: string } & Record<string, unknown>,
) => Promise<Response | { run<T>(fn: () => Promise<T>): Promise<T> } | undefined>

/** Runs `answer` where a settings request works. */
export async function inSettingsPlace(
  scope: SettingsScope | undefined,
  request: Request,
  principal: { id: string; name: string } & Record<string, unknown>,
  answer: () => Promise<Response>,
): Promise<Response> {
  const place = scope ? await scope(request, principal) : undefined
  if (place instanceof Response) return place
  return place ? place.run(answer) : answer()
}
