/**
 * Story 785: a page open in the tab's editor as the publishing request takes it, the Management
 * API's model of a page. Pure.
 */
import { blueprintAt } from './blueprint-of-page.js'

const same = (a, b) => String(a ?? '').toLowerCase() === String(b ?? '').toLowerCase()

/** Whether an editor shows `page`. */
export const showsPage = (editor, page) => Boolean(page) && same(editor?.getUnique?.(), page)

/**
 * What is typed in an editor, `{ page, values, made }`, `made` for a page not yet saved; or
 * undefined where it holds nothing unsaved. `at` is the editor's address, which names the
 * blueprint a new page is started from.
 *
 * @param {{ data?: any, isNew?: boolean, changed?: boolean, parent?: { unique?: string | null }, at?: string }} editor
 */
export function typedIn({ data, isNew = false, changed = false, parent, at }) {
  if (!data || (!isNew && !changed)) return undefined
  const template = data.template?.unique ?? data.template?.id
  const parentKey = parent?.unique ?? null
  const blueprint = isNew ? blueprintAt(at) : undefined
  return {
    page: String(data.unique),
    made: isNew,
    values: {
      id: String(data.unique),
      documentType: { id: String(data.documentType?.unique ?? data.documentType?.id ?? '') },
      template: template ? { id: String(template) } : null,
      parent: isNew && parentKey ? { id: String(parentKey) } : null,
      ...(blueprint ? { blueprint: { id: blueprint } } : {}),
      values: (data.values ?? []).map((v) => ({
        alias: v.alias,
        culture: v.culture ?? null,
        segment: v.segment ?? null,
        ...(v.environment ? { environment: v.environment } : {}),
        value: v.value,
      })),
      variants: (data.variants ?? []).map((v) => ({
        culture: v.culture ?? null,
        segment: v.segment ?? null,
        name: v.name ?? '',
      })),
    },
  }
}

/** Where a page made by a call opens once saved: its editor's address under the back office. */
export const editedAt = (base, page) =>
  new URL(`section/content/workspace/document/edit/${page}`, base).pathname
