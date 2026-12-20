/**
 * Story 684: `fetch` for the routes that write types and code or settings, through the covered
 * prompt (`covered-prompt.js`), loaded when first used.
 */
export async function coveredFetch(input, init) {
  const { coveredFetch: prompted } = await import('./covered-prompt.js')
  return prompted(input, init)
}
