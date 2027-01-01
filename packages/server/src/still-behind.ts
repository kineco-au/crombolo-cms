/** Whether a server is still behind a version another raised, once that was read (story 1297). */
import { compareStates, type NodeSchemaState } from '@crombolo/data'

/**
 * `was`: where it was as it began to read; `now`: where it is since; `raised`: how far the
 * database was read to go. Behind no longer where it raised that itself meanwhile, and not told
 * by this read where it went to an earlier version since. Pure.
 */
export const stillBehind = (
  was: NodeSchemaState,
  now: NodeSchemaState,
  raised: NodeSchemaState,
): boolean => compareStates(now, was) >= 0 && compareStates(now, raised) < 0
