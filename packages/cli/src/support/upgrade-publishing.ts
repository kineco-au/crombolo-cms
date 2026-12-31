/**
 * Story 1119: `publish` and `schedule` of `@crombolo/crombolo/publishing` are refused, as a page
 * goes live with its workspace. `crombolo upgrade check` names each of the site's files that
 * imports one, and changes nothing. docs/rendering.md, "Publishing".
 */
const REFUSED = ['publish', 'schedule'] as const
const IMPORT =
  /\bimport\s+(?:\*\s*as\s+([\w$]+)|\{([^}]*)\})\s*from\s*(['"])@crombolo\/crombolo\/publishing\3/g

/** A file of the site's that imports calls Main no longer takes. */
export interface RefusedPublishing {
  file: string
  calls: string[]
}

/** The refused calls one file imports by name, or makes through the whole module. Pure. */
export function refusedCallsIn(text: string): string[] {
  const found = new Set<string>()
  for (const [, all, named] of text.matchAll(IMPORT)) {
    const names = new Set((named ?? '').split(',').map((one) => one.trim().split(/\s+as\s+/)[0]))
    for (const call of REFUSED)
      if (names.has(call) || (all && text.includes(`${all}.${call}(`))) found.add(call)
  }
  return REFUSED.filter((call) => found.has(call))
}

export const refusedPublishing = (code: ReadonlyMap<string, string>): RefusedPublishing[] =>
  [...code].flatMap(([file, text]) => {
    const calls = refusedCallsIn(text)
    return calls.length > 0 ? [{ file, calls }] : []
  })

/** The line `upgrade check` says for one. Pure. */
export const refusedPublishingLine = ({ file, calls }: RefusedPublishing): string =>
  `  publishing  ${file} calls ${calls.join(' and ')}, now refused: save the page with saveDraft into a workspace, then publish that with publishWorkspace`
