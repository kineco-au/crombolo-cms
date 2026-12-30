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

/** After each test (`isolate.ts`). */
export const settleAboutMain = (): void => {
  story = undefined
}
