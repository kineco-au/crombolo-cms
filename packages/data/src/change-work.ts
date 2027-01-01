/**
 * The work of making, publishing or undoing a change, as whoever waits for it as a job is told of
 * it (story 1257): that it begins, and that it happened. Where nobody waits for a job, each says
 * nothing. docs/remote-protocol.md, "Jobs for changes".
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import type { Db } from './database.ts'

/** What the work left on the site: the change it was recorded as, or the workspace it filled. */
export interface WorkMade {
  change?: string
  workspace?: string
  /** The request it sent or decided, whose publish may come next (story 1262). */
  request?: number
}

export interface ChangeWork {
  begins(brief: boolean): Promise<void>
  happened(tx: Db, made: WorkMade): Promise<void>
}

const work = new AsyncLocalStorage<ChangeWork>()

export const asChangeWork = <T>(on: ChangeWork, run: () => Promise<T>): Promise<T> =>
  work.run(on, run)

/** The work this chain is part of, where that is waited for as a job. */
export const changeWork = (): ChangeWork | undefined => work.getStore()

/** What can be refused at once has been: from here on it may take long, unless it is `brief`. */
export const workBegins = async (brief = false): Promise<void> => work.getStore()?.begins(brief)

/**
 * The last thing on the work's transaction. It throws where the job was called failed meanwhile,
 * so that the work is rolled back.
 */
export const workHappened = async (tx: Db, made: WorkMade): Promise<void> =>
  work.getStore()?.happened(tx, made)
