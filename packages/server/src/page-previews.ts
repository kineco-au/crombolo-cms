/**
 * Who may see a page's draft in a preview: whoever may open the page, and somebody without Pages
 * while the page is in an open translation job shared with them. docs/translation.md, "Previewing
 * a page you were sent".
 */
import {
  canReadDocumentAt,
  hasSection,
  type Principal,
  readsDocumentAt,
} from '@crombolo/api-management/domain'
import { type Db, TranslationRepository } from '@crombolo/data'
import { createNodeLookup } from './access.ts'

/** Whether a page may be previewed, by its ancestors' keys then its own. */
export type MayPreviewAt = (chain: readonly string[], trashed?: boolean) => boolean

/** What this person may preview in Main, or in a workspace, as things stand now. */
export async function previewsOf(
  db: Db,
  principal: Principal,
  workspace?: { id: number },
): Promise<MayPreviewAt> {
  const shared = hasSection(principal, 'pages')
    ? undefined
    : await new TranslationRepository(db).pagesSharedWith(
        { user: principal.id, groups: principal.groupKeys },
        workspace?.id,
      )
  return (chain, trashed = false) =>
    canReadDocumentAt(principal, chain, trashed) ||
    (!trashed && !!shared?.has(chain.at(-1) ?? '') && readsDocumentAt(principal, chain))
}

/** Whether this person may preview a page, where Main has it or, named, a workspace. */
export async function mayPreview(
  db: Db,
  principal: Principal,
  key: string,
  workspace?: { id: number },
): Promise<boolean> {
  const place = (await createNodeLookup(db, workspace?.id).documents([key])).get(key.toLowerCase())
  return !!place && (await previewsOf(db, principal, workspace))(place.chain, place.trashed)
}
