let story: string | undefined

/**
 * Said first in a test about a change made straight to Main, or a draft there, with the number of
 * the story that takes it on: until it ends, what it asks of Main is written there. Listed in
 * `docs/testing.md`, "Tests that write to Main".
 */
export function aboutMain(number: string): void {
  story = number
}

export const isAboutMain = (): boolean => story !== undefined

/** The stories still to take what is written to Main directly; `main-writes.test.ts` counts what is left. */
const STILL_WRITTEN = ['1123', '1124']

/** `mainWritten` of a test's server: written directly for a test or a site one of those takes on. */
export const mainWritten = (site?: string) => (): boolean =>
  [site, story].some((one) => one !== undefined && STILL_WRITTEN.includes(one))

/** After each test (`isolate.ts`). */
export const settleAboutMain = (): void => {
  story = undefined
}
