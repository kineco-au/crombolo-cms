/**
 * Story 892: what a workspace offers on types and data types, tried on definitions made in it
 * and on Main's.
 */
import { DEFINITION_TRIES } from './support/workspace-definition-tries.ts'
import { tryAll } from './support/workspace-operations.ts'

for (const [what, rows] of Object.entries(DEFINITION_TRIES)) tryAll(what, rows)
