/**
 * Work on hundreds of pages at once leaves as much behind as it holds, and the runtime
 * collects it only as the heap grows (story 819). docs/operations.md, "The memory a site needs".
 */

/** How many pages make it worth the pause. */
export const MANY_PAGES = 500

/** Gives back what the last stage of a large piece of work left, before the next begins. */
export function letGo(pages: number): void {
  if (pages >= MANY_PAGES) Bun.gc(true)
}
