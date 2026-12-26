/** Story 892: every operation a workspace offers on pages, media, Library items and blueprints. */
import { CONTENT_TRIES } from './support/workspace-content-tries.ts'
import { tryAll } from './support/workspace-operations.ts'

for (const [what, rows] of Object.entries(CONTENT_TRIES)) tryAll(what, rows)
