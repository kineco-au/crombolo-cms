/** What the harness asked again in a workspace, or published, for a test that didn't. docs/testing.md, "Tests that write to Main". */
import { appendFileSync } from 'node:fs'

/** The test file a call came from, by its stack. Pure. */
export const testFileIn = (stack: string): string | undefined =>
  [...stack.matchAll(/tests\/((?:integration\/)?[\w-]+\.(?:test|integration)\.tsx?)/g)].at(-1)?.[1]

/** Adds a line to the file `CROMBOLO_COUNT_SECOND_ASKS` names, where a run counts them. */
export function countSecondAsk(what: string, into = Bun.env.CROMBOLO_COUNT_SECOND_ASKS): void {
  if (!into) return
  const file = testFileIn(new Error().stack ?? '') ?? testFileIn(Bun.main) ?? 'unknown'
  appendFileSync(into, `${file}\t${what}\n`)
}
