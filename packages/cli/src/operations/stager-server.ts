/** Story 707: the server behind an import stager's `stage`, so the import and its stager share one. */

import type { ImportStageOutcome, ImportToStage, ServerHandle } from '@crombolo/server'

type Stage = (input: ImportToStage) => Promise<ImportStageOutcome>

export interface StagerServer {
  /** The server it stages through: made now when `make` and it has none. */
  server(make: boolean): Promise<ServerHandle | undefined>
  /** Stages through `server` from now on, rather than one of its own. */
  use(server: ServerHandle): void
}

const servers = new WeakMap<Stage, StagerServer>()

export function registerStagerServer(stage: Stage, server: StagerServer): void {
  servers.set(stage, server)
}

export function stagerServerOf(stage: Stage | undefined): StagerServer | undefined {
  return stage ? servers.get(stage) : undefined
}
