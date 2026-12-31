/** What an import sent to this site asks for, in `Crombolo-Options` (docs/remote-protocol.md). */

export type ImportOptions = { asked: Record<string, unknown> } | { refused: string }

/** The options as sent, none where there is no header; `refused` says why they can't be read. */
export function importOptions(header: string | null): ImportOptions {
  if (header === null) return { asked: {} }
  let asked: unknown
  try {
    asked = JSON.parse(header)
  } catch {
    return { refused: 'Crombolo-Options is not JSON' }
  }
  if (!asked || typeof asked !== 'object' || Array.isArray(asked))
    return { refused: 'Crombolo-Options is not a JSON object' }
  return { asked: asked as Record<string, unknown> }
}
