/**
 * Story 892: what a workspace offers on templates, code files, forms, languages, the dictionary
 * and settings, tried on what was made in it and on Main's.
 */
import { FILE_TRIES } from './support/workspace-file-tries.ts'
import { tryAll } from './support/workspace-operations.ts'

for (const [what, rows] of Object.entries(FILE_TRIES)) tryAll(what, rows)
