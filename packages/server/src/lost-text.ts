/** A file whose text is lost, answered with which it is and what to do (story 924). */
import { problemDetails, problemResponse } from '@crombolo/core'
import { LostTextError } from '@crombolo/data/store'

/** The response for a lost text; undefined for any other error. */
export function lostTextResponse(error: unknown): Response | undefined {
  if (!(error instanceof LostTextError)) return undefined
  return problemResponse(
    problemDetails({
      title: "This file's text is lost",
      status: 409,
      detail: error.message,
      operationStatus: 'TextLost',
      message: error.message,
    }),
  )
}

/** An error as a page's check tells it: a lost text in its own words. */
export const errorSaid = (error: unknown): string =>
  error instanceof LostTextError ? error.message : String(error)
