/** What a page's head says (story 807), as a developer report holds it. docs/rendering.md, "What a page's head says". */
import type { ReportValue } from './developer-report.ts'

/** Something the head says, as the page sent it; what says nothing is not here. */
export interface ReportHeadEntry {
  kind: 'title' | 'description' | 'canonical' | 'language' | 'sharing' | 'structuredData'
  /** A language's `hreflang`, or a sharing tag's `property`. */
  name?: string
  /** Its text or address; for structured data, the types it is of. */
  value: ReportValue
  /** The number of the drawing that wrote it; null where it could not be told. */
  by: number | null
}

export type ReportHeadMissing =
  | { kind: 'title' | 'description' | 'canonical' }
  /** A language the page is published in, with no link to it. `name` is what the site calls it. */
  | { kind: 'language'; culture: string; name?: string }
  /** Structured data that does not parse, and where in it reading stops, each counted from 1. */
  | { kind: 'structuredData'; line: number; column: number; by: number | null }

export interface ReportHead {
  missing: ReportHeadMissing[]
  entries: ReportHeadEntry[]
}
