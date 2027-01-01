/**
 * Story 860: a staging refused because this server may not write now, which is for trying again
 * and is no conflict. docs/changes.md, "A server that may not write now".
 */
import { problemDetails, problemResponse, saidOnce } from '@crombolo/core'
import {
  assertNodeMayWrite,
  BASELINE_NODE_STATE,
  behindSays,
  type Db,
  type NodeSchemaState,
  WorkspacePublishedError,
  WriteRejectedError,
  WritesPausedError,
} from '@crombolo/data'

/** Nothing was staged. `code` and `title`, with `detail`, are what a problem says of it. */
export class StagingUnavailable extends Error {
  readonly status = 503
  constructor(
    readonly code: 'server-behind' | 'editing-paused',
    readonly title: string,
    readonly detail?: string,
    /** This server takes nothing until it is restarted (story 1109). */
    readonly restart = false,
  ) {
    super(saidOnce(title, detail, ': '))
  }
}

/** Beside a refusal, for a client to tell the one from the other. */
export const restartField = (restart: boolean): { restart?: true } =>
  restart ? { restart: true } : {}

/** What is answered to work in a workspace that was published meanwhile; undefined for anything else. */
export function publishedResponse(error: unknown): Response | undefined {
  if (!(error instanceof WorkspacePublishedError)) return undefined
  const { message } = error
  return problemResponse(
    problemDetails({
      title: message,
      status: 409,
      detail: 'Open another to go on working.',
      operationStatus: 'Conflict',
      message,
    }),
  )
}

/** Story 1028: a write refused as this server may not write now, answered as it says itself. */
export function mayNotWriteResponse(error: unknown): Response | undefined {
  if (!(error instanceof WriteRejectedError)) return undefined
  const { message } = error
  return problemResponse(
    problemDetails({
      title: message,
      status: 409,
      detail: message,
      operationStatus: 'Conflict',
      message,
      ...restartField(error.why === 'restart'),
    }),
  )
}

/** What the remote protocol says of it. */
export const problemBody = ({ code, title, detail, restart }: StagingUnavailable) => ({
  code,
  title,
  ...(detail ? { detail } : {}),
  ...restartField(restart),
})

export const stagingProblem = (
  error: StagingUnavailable,
  problem: (status: number, body: ReturnType<typeof problemBody>) => Response,
) => problem(error.status, problemBody(error))

/** A refused write as a staging refused; any other error as it is. */
export function asStagingUnavailable(error: unknown): unknown {
  if (error instanceof WritesPausedError)
    return new StagingUnavailable(
      'editing-paused',
      'Editing is paused, so nothing was changed',
      error.paused.reason || undefined,
    )
  if (error instanceof WriteRejectedError)
    return new StagingUnavailable(
      'server-behind',
      behindSays(error.why),
      undefined,
      error.why === 'restart',
    )
  return error
}

/** Refuses a staging before anything is made, where this server may not write. */
export async function assertMayStage(db: Db, node?: NodeSchemaState): Promise<void> {
  await assertNodeMayWrite(db, node ?? BASELINE_NODE_STATE).catch((error: unknown) => {
    throw asStagingUnavailable(error)
  })
}

/** What an error is, for the log: never its message, which may quote a page's content. */
export function errorKind(error: unknown): { kind: string; where: string } {
  if (!(error instanceof Error)) return { kind: typeof error, where: '' }
  const { code, errno } = error as { code?: unknown; errno?: unknown }
  const known = [code, errno].find((c) => /^[A-Za-z0-9_]{1,40}$/.test(String(c ?? '')))
  const at = (error.stack ?? '').split('\n').filter((line) => /^\s+at .+:\d+:\d+\)?$/.test(line))
  return {
    kind: known === undefined ? error.name : `${error.name} ${known}`,
    where: at
      .slice(0, 5)
      .map((line) => line.trim())
      .join(' '),
  }
}
