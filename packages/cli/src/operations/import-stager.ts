/**
 * Story 700: the stager an import is staged through, for `contentImport`'s `stage`: a server
 * in this process, made only when an import has to be staged, or when the import asks for it
 * to share (story 707).
 */

import type { Principal } from '@crombolo/api-management/domain'
import type {
  CromboloConfig,
  ImportStageOutcome,
  ImportToStage,
  ServerHandle,
} from '@crombolo/server'
import { registerStagerServer } from './stager-server.ts'

/** What an import's workspace is asked to be, and whether it is merged at once. */
export interface ImportStagerOptions {
  /** The workspace by name or key; a new one named after the import when absent. */
  workspace?: string
  /** The user it is staged as, by sign-in; the person signed in, or an administrator, otherwise. */
  owner?: string
  /** Opened to work in at once, rather than locked. */
  editable?: boolean
  /** The extensions' choices for its merge, `{ "<choice>": "<option>" }`. */
  choices?: Readonly<Record<string, string>>
  /** Under Main merge-only, merged at once when nothing in it is covered. */
  merge?: boolean
  /** A server already made for this site, used rather than one made here. */
  server?: ServerHandle
}

/** Stages imports for `contentImport`'s `stage`. Close it when done. */
export function importStager(config: CromboloConfig, asked: ImportStagerOptions = {}) {
  let made: ServerHandle | undefined
  let lent: ServerHandle | undefined
  const serverOf = async (make: boolean): Promise<ServerHandle | undefined> => {
    const given = asked.server ?? lent ?? made
    if (given || !make) return given
    const { createServer } = await import('@crombolo/server')
    made ??= await createServer(
      { ...config, role: 'web' },
      { watchSiteFiles: false, besideSite: true },
    )
    return made
  }
  const stage = async (input: ImportToStage): Promise<ImportStageOutcome> => {
    const server = (await serverOf(true)) as ServerHandle
    const { localPerson, personNamed } = await import('../support/work-site.ts')
    const principal: Principal = asked.owner
      ? await personNamed(server, asked.owner)
      : await localPerson(server)
    return server.importStaging.stager(principal, {
      ...(asked.workspace ? { workspace: asked.workspace } : {}),
      ...(asked.editable ? { editable: true } : {}),
      ...(asked.choices && Object.keys(asked.choices).length > 0
        ? { choices: { ...asked.choices } }
        : {}),
      ...(asked.merge ? { merge: true } : {}),
    })(input)
  }
  registerStagerServer(stage, {
    server: serverOf,
    use: (server) => {
      lent = server
    },
  })
  return {
    stage,
    /** Story 707: the server it stages through, made now if it has none; to pass to `contentImport`. */
    async server(): Promise<ServerHandle> {
      return (await serverOf(true)) as ServerHandle
    },
    /** Closes the server it made, and no other. */
    async close() {
      await made?.close()
      made = undefined
    },
  }
}
