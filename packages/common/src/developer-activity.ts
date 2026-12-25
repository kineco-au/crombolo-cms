/**
 * What a preview's posts did (story 802), as whoever made them reads it: what each form or action
 * was sent, what it answered, and what became of what it asked for.
 * docs/actions.md, "What a preview's posts did".
 */
import type { ReportLogs } from './developer-logs.ts'
import type { ReportNote } from './developer-report.ts'

/** Text as a report holds it: cut to a size, or withheld. */
export type ReportText = string | Extract<ReportNote, { $: 'withheld' | 'text' | 'large' }>

/** An upload, by its name and its size in bytes. */
export interface ReportFile {
  $: 'file'
  name: string
  size: number
}

/** A post's operation that was intercepted, and not performed. */
export interface ReportIntercepted {
  does: ReportText
  shows?: ReportText
  /** The e-mail it is, which its visit can open. */
  email?: { id: string; to: string; subject: string }
}

export interface ReportPost {
  id: string
  /** When it was sent, as an ISO date. */
  at: string
  /** The form's component, or the action's id for any other. */
  name: string
  action: string
  /** The key of the page it was sent from, where that could be told. */
  page: string | null
  answer: 'accepted' | 'refused' | 'threw'
  status: number
  /** Where it sent the visitor on to. */
  location?: ReportText
  /** What it said, refusing or throwing. */
  message?: ReportText
  errors: Array<{ field: string; message: ReportText }>
  /** By field, as they were sent. A password is not among them. */
  sent: Array<{ name: string; values: Array<ReportText | ReportFile> }>
  intercepted: ReportIntercepted[]
  /** The temporary records it made or changed. */
  made: Array<{ kind: string; name: ReportText }>
  /** The names of the jobs it queued. */
  queued: string[]
  /** What it logged, and what it gave `after()` did (story 803). */
  logs?: ReportLogs
}
