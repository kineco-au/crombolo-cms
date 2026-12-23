/** The tests of forms as they were before 0.109.0, which a site no longer starts with (story 751). */
import { afterAll, beforeAll } from 'bun:test'

/** Whether sites may have them, those of a command or a server started from here among them. */
export function allowFormsBefore(allow: boolean): void {
  if (allow) process.env.CROMBOLO_FORMS_BEFORE = 'allowed'
  else delete process.env.CROMBOLO_FORMS_BEFORE
}

/** Lets this file's sites have them; story 752 removes what it is for, and this with it. */
export function withFormsBefore(): void {
  beforeAll(() => allowFormsBefore(true))
  afterAll(() => allowFormsBefore(false))
}
