/**
 * What keeps an import that would publish itself waiting instead (story 1119), and what is said
 * of a language it writes in that the site lacks. docs/content-transfer.md, "A deploy that is not all there". Pure.
 */
import type { Finding } from '@crombolo/data'
import type { ContentSet, NodePlan } from '@crombolo/transfer'

/** What stops an import straight to Main and not its staging: it is named with the change instead. */
const HOLDS: ReadonlySet<string> = new Set([
  'missing-dependency',
  'unresolved-reference',
  'missing-blob',
  'local-trashed',
  'invalid-blocks',
])

export const holdsAnImport = (code: string): boolean => HOLDS.has(code)

/**
 * What of a check has to be settled before the import is published: what nobody has answered.
 * `types`: it brings types, so its blocks are checked against them once it is staged.
 */
export function heldFor(
  findings: ReadonlyArray<Pick<Finding, 'code' | 'kind' | 'message'>>,
  { types }: { types: boolean },
): string[] {
  const held = findings.filter(
    (f) => holdsAnImport(f.code) && f.kind !== 'auto' && !(types && f.code === 'invalid-blocks'),
  )
  return [...new Set(held.map((f) => f.message))]
}

export const HELD_WORDS = 'It is not published, as this has to be settled first.'

/** The languages an import writes in that the site lacks, but for what is left out of it. */
export function languagesLacked(
  set: Pick<ContentSet, 'nodes'>,
  here: readonly string[],
  plan: readonly NodePlan[] = [],
): string[] {
  const has = new Set(here.map((iso) => iso.toLowerCase()))
  const skipped = new Set(plan.flatMap((p) => (p.action === 'skip' ? [p.key] : [])))
  const lacked = new Map<string, string>()
  for (const node of set.nodes) {
    if (skipped.has(node.key)) continue
    for (const { culture } of node.variants)
      if (culture && !has.has(culture.toLowerCase())) lacked.set(culture.toLowerCase(), culture)
  }
  return [...lacked.values()].sort((a, b) => a.localeCompare(b))
}

const listed = new Intl.ListFormat('en-GB', { type: 'conjunction' })

/** Why such an import is refused, with the way round. */
export function languagesFirst(isos: readonly string[]): string {
  const one = isos.length === 1
  const commands = isos.map((iso) => `\`crombolo languages add ${iso}\``)
  return `This has content in ${listed.format(isos)}, ${one ? 'a language' : 'languages'} this site does not have. Add ${one ? 'it' : 'them'} first, in Settings → Languages or with ${listed.format(commands)}, then import again.`
}
