/** Story 1087: `docs/places.md` read as its tables, and what is missing from them. Pure. */

/** What is done to an item’s place that is no operation of `operations.ts`. */
export const OTHER_STEPS = [
  'a revert asked for, then published',
  'a revert done at once',
  'the recycle bin clearing itself',
  'a workspace published until a time',
  'a Library folder deleted with what is in it',
  'a change copied to another workspace',
  'a change taken from another site',
] as const

/** How a row of two that meet begins what comes of it. */
export const ANSWERS = ['One stands', 'Both stand', 'Asked', 'To be decided'] as const

export interface PlacesRow {
  /** The heading it is under. */
  under: string
  cells: Record<string, string>
}

export interface Held {
  kept: string[]
  tests: Array<{ file: string; titles: string[] }>
  /** Held by nothing yet, and the row says so. */
  notYet: boolean
  /** Marked as held only by a step straight in Main. */
  straight: boolean
}

const cellsOf = (line: string) =>
  line
    .trim()
    .replace(/^\||\|$/g, '')
    .split('|')
    .map((cell) => cell.trim())

/** The rows of every table whose first column is called `first`. */
export function rowsOf(doc: string, first: string): PlacesRow[] {
  const out: PlacesRow[] = []
  let under = ''
  let heads: string[] | undefined
  for (const line of doc.split('\n')) {
    if (line.startsWith('#')) under = line.replace(/^#+\s*/, '')
    if (!line.startsWith('|')) {
      heads = undefined
      continue
    }
    const cells = cellsOf(line)
    if (!heads) heads = cells
    else if (heads[0] === first && !/^:?-+:?$/.test(cells[0] ?? ''))
      out.push({ under, cells: Object.fromEntries(heads.map((head, n) => [head, cells[n] ?? ''])) })
  }
  return out
}

const quoted = (text: string) => [...text.matchAll(/“([^”]+)”/g)].map((m) => m[1] as string)

/** What a row says holds it: `tests.test.ts` “title”, or kept “sequence”. */
export function heldBy(cell: string): Held {
  const parts = [...cell.matchAll(/(?:`([\w-]+\.test\.ts)`|\b(kept))((?:,? “[^”]+”)*)/g)]
  return {
    kept: parts.flatMap(([, , kept, names]) => (kept ? quoted(names as string) : [])),
    tests: parts.flatMap(([, file, , titles]) =>
      file ? [{ file, titles: quoted(titles as string) }] : [],
    ),
    notYet: cell.includes('Not yet held'),
    straight: cell.includes('†'),
  }
}

/** What people no longer do in Main itself; the rest of a sequence’s steps there are as they were. */
const STRAIGHT = /^Main: (?:make|change|publish|unpublish|move|copy|sort|bin|import) /
export const straightInMain = (steps: readonly string[]) =>
  steps.some((step) => STRAIGHT.test(step))

export interface Known {
  operations: readonly string[]
  /** The steps of each kept sequence, by its name. */
  kept: ReadonlyMap<string, readonly string[]>
  /** The text of a file of tests; undefined where there is none. */
  test(file: string): string | undefined
}

const without = (of: string, cells: Record<string, string>) =>
  Object.entries(cells)
    .filter(([, cell]) => cell === '')
    .map(([head]) => `${of}: nothing under “${head}”`)

function holderProblems(of: string, cell: string, { kept, test }: Known): string[] {
  const held = heldBy(cell)
  const out: string[] = []
  const none = held.kept.length === 0 && held.tests.length === 0
  if (none && !held.notYet) out.push(`${of}: names no test or kept sequence`)
  for (const name of held.kept) if (!kept.has(name)) out.push(`${of}: no kept sequence “${name}”`)
  for (const { file, titles } of held.tests) {
    const text = test(file)
    if (text === undefined) out.push(`${of}: no file ${file}`)
    else
      for (const title of titles)
        if (!text.includes(title)) out.push(`${of}: no test “${title}” in ${file}`)
  }
  const only =
    !none &&
    held.tests.length === 0 &&
    held.kept.every((name) => straightInMain(kept.get(name) ?? []))
  if (only && !held.straight)
    out.push(`${of}: held only by a step straight in Main, and not marked`)
  return out
}

/** What is wrong with the tables, in words; empty where nothing is. */
export function placesProblems(doc: string, known: Known): string[] {
  const out: string[] = []
  const done = rowsOf(doc, 'Done')
  const needed = [...known.operations.map((name) => `\`${name}\``), ...OTHER_STEPS]
  const rows = done.map((row) => row.cells.Done as string)
  for (const name of needed) if (!rows.includes(name)) out.push(`${name}: no row`)
  for (const name of rows) if (!needed.includes(name)) out.push(`${name}: no such operation`)
  for (const { cells } of done) out.push(...without(cells.Done as string, cells))

  const meet = rowsOf(doc, 'Row')
  if (meet.length === 0) out.push('no row of two that meet')
  const seen = new Set<string>()
  for (const { cells } of meet) {
    const id = cells.Row as string
    if (seen.has(id)) out.push(`${id}: two rows`)
    seen.add(id)
    out.push(...without(id, cells))
    if (!ANSWERS.some((answer) => cells['What comes of it']?.startsWith(answer)))
      out.push(`${id}: ends in none of ${ANSWERS.join(', ')}`)
  }
  for (const { cells } of [...done, ...meet])
    out.push(...holderProblems((cells.Row ?? cells.Done) as string, cells['Held by'] ?? '', known))
  return out
}
