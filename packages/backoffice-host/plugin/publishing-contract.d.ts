/** Types for publishing-contract.js, so a site's own tsconfig, without allowJs, checks its code against them. */
export interface PublishingPlace {
  key: string
  name: string
}

export interface PublishedPage {
  key: string
  name: string
  changed: boolean
}

/** It is saved in a workspace, or live as one was published (`to-main`). */
export interface PublishingDone {
  outcome: 'done'
  route: 'to-main' | 'workspace'
  name: string
  pages: PublishedPage[]
  workspace: PublishingPlace | null
  changeId: string | null
  /** Drafts an earlier release left in Main that the publish takes with it. */
  takes: PublishingPlace[]
  warnings: string[]
  dryRun?: true
}

/** The whole workspace goes live at `at` (`publishWorkspace` with a time). */
export interface PublishingScheduled {
  outcome: 'scheduled'
  name: string
  at: string
  workspace: PublishingPlace | null
  pages: PublishedPage[]
  warnings: string[]
  dryRun?: true
}

/** A workflow covers it: it waits in a workspace, sent for approval or, with `send: false`, not. */
export interface PublishingWaits {
  outcome: 'sent' | 'needs-approval'
  name: string
  workflow: { name: string }
  workflows: string[]
  workspace: PublishingPlace | null
  pages: PublishedPage[]
  dryRun?: true
}

/** Nothing reached Main. `keptIn` is the workspace that holds the work, or null. */
export interface PublishingRefused {
  outcome: 'refused'
  reasons: string[]
  keptIn: PublishingPlace | null
  stage?: 'check' | 'work' | 'publish'
  kind?: string
  blocked?: Array<{ name: string; reasons: string[] }>
  dryRun?: true
}

export type PublishingAnswer =
  | PublishingDone
  | PublishingScheduled
  | PublishingWaits
  | PublishingRefused

/** What each call takes for what a workflow covers, and a dry run. */
export interface PublishingOptions {
  /** Send what a workflow covers for approval; default true. */
  send?: boolean
  note?: string
  /** An administrator's reason to publish without approval. */
  withoutApproval?: string
  /** Say what would be done, writing nothing. */
  dryRun?: boolean
}

/** A page as the Management API takes one: its values and names, and for a new page its type. */
export interface PageValues {
  id?: string
  documentType?: { id: string }
  template?: { id: string } | null
  parent?: { id: string } | null
  /** The blueprint a new page is started from: the page is for those who may see what that was made from. */
  blueprint?: { id: string }
  values: Array<{ alias: string; culture: string | null; segment: string | null; value: unknown }>
  variants: Array<{ culture: string | null; segment: string | null; name: string }>
}

export const EDITOR_VALUES: 'crombolo:editor-values'
export const PUBLISHED: 'crombolo:published'
export const PUBLISHING_WORDS: Readonly<Record<'signedOut' | 'noAnswer', string>>

/** Saves the page in the tab's workspace, or `into` one: refused with none. */
export function saveDraft(
  page: string,
  options?: PublishingOptions & {
    values?: PageValues
    into?: { key: string } | { name: string }
  },
): Promise<PublishingAnswer>
/** Refused since 0.118.0: save the page in a workspace, and publish that with `publishWorkspace`. */
export function publish(
  page: string,
  options?: PublishingOptions & { cultures?: string[]; below?: boolean },
): Promise<PublishingAnswer>
/** Refused since 0.118.0: a page has no time of its own. A workspace is what is scheduled. */
export function schedule(
  page: string,
  options?: PublishingOptions & {
    cultures?: string[]
    publishAt?: Date | string
    unpublishAt?: Date | string
  },
): Promise<PublishingAnswer>
export function unpublish(
  page: string,
  options?: PublishingOptions & { cultures?: string[] },
): Promise<PublishingAnswer>
export function bringBack(
  page: string,
  options?: { cultures?: string[]; dryRun?: boolean },
): Promise<PublishingAnswer>
export function publishWorkspace(
  workspace: string,
  options?: PublishingOptions & { at?: Date | string },
): Promise<PublishingAnswer>
