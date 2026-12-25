/**
 * What a page and a preview's posts logged (story 803): the site's own lines with Crombolo's
 * warnings and errors, and Crombolo's information lines, each to a limit of its own.
 * docs/logging.md, "What a preview logged".
 */
import type { ReportText } from './developer-activity.ts'

/** How many of the site's lines are kept, and how many of Crombolo's information lines. */
export const LINES_KEPT = 200

export interface ReportLine {
  /** Its number among the lines of its page or post, which no other of them has. */
  n: number
  /** When it was written, as an ISO date. */
  at: string
  level: 'info' | 'warning' | 'error'
  text: ReportText
  /** Whether the site's code wrote it, or Crombolo. */
  from: 'site' | 'crombolo'
  /** The number of the drawing whose code was running. */
  drawing?: number
  /** The middleware whose code was running. */
  middleware?: string
}

export interface ReportLogs {
  /** Those kept, newest first. */
  lines: ReportLine[]
  /** How many there were: the site's with Crombolo's warnings and errors, and its information lines. */
  site: number
  information: number
  /** What `after()` was given has not all been run yet. */
  waiting?: true
}

/** Crombolo's information lines, shown only where everything is asked for. */
export const isInformation = ({ from, level }: Pick<ReportLine, 'from' | 'level'>): boolean =>
  from === 'crombolo' && level === 'info'
