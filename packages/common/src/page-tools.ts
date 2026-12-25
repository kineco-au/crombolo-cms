/**
 * What Page tools shows someone who edits a page (story 582): its fields by their names, what each
 * part of the page came from, and nothing of how the page is made. docs/rendering.md, "Page tools".
 */

/** Where a click opens the editor: a field, or the whole block or page where it names none. */
export interface PageToolsTarget {
  kind: 'page' | 'element'
  key: string
  culture: string | null
  /** What the page or Library item is called. */
  page: string
  /** The blocks it is in, the outermost first: the id of the field that holds each, and its type's name. */
  blocks: Array<{ field: string; key: string; name: string }>
  /** The field's id; none for a whole block or page. */
  field?: string
  settings?: true
  /** What its outline and its place in a list are called. */
  name: string
}

export interface PageToolsValue {
  name: string
  /** As a person reads it; null for nothing, or for what has no words. */
  text: string | null
  from: 'own' | 'language' | 'ancestor' | 'default' | 'nothing' | 'withheld'
  /** The language it is in, null for all of them. */
  culture?: string | null
  /** The page above that it came from. */
  page?: string
  /** The place in `targets` it is edited at. */
  target?: number
}

export interface PageToolsHeadEntry {
  kind: 'title' | 'description' | 'canonical' | 'language' | 'sharing' | 'structuredData'
  /** A language's `hreflang`, or a sharing tag's `property`. */
  name?: string
  text: string
  target?: number
}

export interface PageTools {
  targets: PageToolsTarget[]
  /** The place in `targets` of each mark in the page, by its number. */
  marks: { [mark: string]: number }
  values: PageToolsValue[]
  /** The language it was drawn in; null on a site with none. */
  language: string | null
  head: {
    missing: Array<{ kind: 'title' | 'description' | 'sharing'; target?: number }>
    entries: PageToolsHeadEntry[]
  }
}
