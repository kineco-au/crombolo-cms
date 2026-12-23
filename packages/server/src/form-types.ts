/**
 * What a form's file's field and handler types are, and what a site's own handler is given
 * (story 503). They are the built-in ones: what a bundle adds to forms is `bundle-fields.ts`'s.
 */
import { BUILT_IN_FORM_TYPES, type FormTypes } from '@crombolo/core'
import type { EmailMessage, EmailResult } from './email.ts'

/** What a site's handler is given: the submission and narrow capabilities, no database. */
export interface FormHandlerRunContext {
  form: { key: string; alias: string; name: string }
  entryId: string | null
  /** Which attempt this is, from 1; the queue makes up to five. */
  attempt: number
  /** Aborted with `signal` unless the call passes its own. */
  fetch(input: string | URL | Request, init?: RequestInit): Promise<Response>
  /** Answers `ok: false` when the site has no e-mail configured. */
  sendEmail(message: EmailMessage): Promise<EmailResult>
  log: {
    info(message: string, properties?: Record<string, unknown>): void
    warn(message: string, properties?: Record<string, unknown>): void
    error(message: string, properties?: Record<string, unknown>): void
  }
  /** Aborted when the run has taken too long. */
  signal: AbortSignal
}

/** Done, or failed: `retry` false gives up at once. A throw counts as worth trying again. */
export type FormHandlerRunResult =
  | { ok: true; detail?: string }
  | { ok: false; error: string; retry: boolean }

/** The types a form's file may use; the same on every site. */
export const formTypesFor = (_config?: unknown): FormTypes => BUILT_IN_FORM_TYPES

/** The types as the designer reads them: what each is called, stores, and which settings it edits. */
export function describeFormTypes(types: FormTypes) {
  return {
    fields: [...types.fields.values()].map((info) => ({
      type: info.type,
      label: info.label,
      stores: info.stores,
      choices: info.choices,
      presentational: info.presentational,
      settings: info.declared,
      builtIn: info.bundle === undefined,
    })),
    handlers: [...types.handlers.values()].map((info) => ({
      type: info.type,
      label: info.label,
      settings: info.declared,
      builtIn: info.bundle === undefined,
    })),
  }
}
