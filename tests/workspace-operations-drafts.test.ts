/**
 * Story 926: every operation a workspace offers on pages and Library items, on ones of Main's that
 * have a draft: never published, live with a newer draft, and taken down with one.
 */
import { CONTENT_TRIES } from './support/workspace-content-tries.ts'
import { tryAll, WITH_A_DRAFT } from './support/workspace-operations.ts'

tryAll('pages', CONTENT_TRIES.pages, WITH_A_DRAFT)
tryAll('library', CONTENT_TRIES.library, WITH_A_DRAFT)
