/**
 * Story 459: which extension owns a page or type, and the line its workspace shows: what
 * an extension ships is edited like the site's own, and lost on its reinstall or upgrade.
 * Shown by `extension-owner-line.js`.
 */

const base = () =>
  (globalThis.document?.querySelector('base')?.getAttribute('href') ?? '/umbraco/').replace(
    /\/$/,
    '',
  )

/** The line to show for an owner as the server answers it; null for an item none owns. */
export const ownerLine = (answer) =>
  typeof answer?.warning === 'string' && answer.warning ? answer.warning : null

const asked = new Map()

/**
 * Who owns an item, or null for the site's own. Asked once for a minute: what an
 * extension owns changes only when one is installed or removed.
 */
export function ownerOf(key, fetcher = fetch) {
  if (!key) return Promise.resolve(null)
  if (!asked.has(key)) {
    asked.set(
      key,
      fetcher(`${base()}/crombolo/api/extensions/owner/${encodeURIComponent(key)}`, {
        credentials: 'include',
        headers: { accept: 'application/json' },
      })
        .then((response) => (response.ok ? response.json() : null))
        .catch(() => null),
    )
    setTimeout(() => asked.delete(key), 60_000)
  }
  return asked.get(key)
}
