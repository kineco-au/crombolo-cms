/**
 * Story 599: stored values read as a property varies by language now, when they were
 * written while it varied otherwise. docs/data-model.md, "When a type changes".
 */

export interface LanguageRowLike {
  eventId: number
  propertyTypeId: number
  languageId: number | null
  segment: string | null
  environment?: string | null
  raw: unknown
}

const COLUMNS = ['int_value', 'decimal_value', 'date_value', 'varchar_value', 'text_value'] as const

export const holdsValue = (row: { raw: unknown }): boolean =>
  COLUMNS.some((column) => {
    const held = (row.raw as Record<string, unknown>)[column]
    return held !== null && held !== undefined
  })

export const sameStored = (a: { raw: unknown }, b: { raw: unknown }): boolean =>
  COLUMNS.every((column) => {
    const [x, y] = [a, b].map((r) => (r.raw as Record<string, unknown>)[column] ?? null)
    return x instanceof Date && y instanceof Date ? x.getTime() === y.getTime() : x === y
  })

export interface ReadOptions {
  /** The languages shared text is given to. */
  languageIds: readonly number[]
  defaultLanguageId: number | undefined
  /**
   * A value now shared is the default language's or none. Without it, where the default
   * language has none, the first language with one is used, so a page never goes blank.
   */
  defaultOnly?: boolean
}

/** A property whose values were written the other way, and what became of them. */
export interface Reread<R> {
  propertyTypeId: number
  /** The values as they were written. */
  written: R[]
  /** The one now shared, when the property no longer varies. */
  chosen?: R
}

/**
 * The rows of one moment, at most one for each property and language, as each property
 * varies now. One whose latest rows were written the other way is read across: shared text
 * goes to every language, and text by language gives the default language's. Pure.
 */
export function rowsAsTypesAre<R extends LanguageRowLike>(
  rows: readonly R[],
  varies: (propertyTypeId: number) => boolean | undefined,
  options: ReadOptions,
): { rows: R[]; reread: Array<Reread<R>> } {
  const otherWay = (row: R) => {
    const now = varies(row.propertyTypeId)
    return now !== undefined && now === (row.languageId === null)
  }
  if (!rows.some(otherWay)) return { rows: [...rows], reread: [] }
  const groups = new Map<string, R[]>()
  for (const row of rows) {
    const id = `${row.propertyTypeId}\u0000${row.segment ?? ''}\u0000${row.environment ?? ''}`
    groups.set(id, [...(groups.get(id) ?? []), row])
  }
  const out: R[] = []
  const reread: Array<Reread<R>> = []
  const latest = (list: readonly R[]) => Math.max(...list.map((r) => r.eventId))
  for (const group of groups.values()) {
    const other = group.filter(otherWay)
    const own = group.filter((r) => !otherWay(r))
    const ownWins =
      other.length === 0 ||
      (own.length > 0 &&
        (latest(own) > latest(other) ||
          (latest(own) === latest(other) && (own.some(holdsValue) || !other.some(holdsValue)))))
    if (ownWins) {
      out.push(...own)
      continue
    }
    const first = other[0] as R
    if (first.languageId === null) {
      reread.push({ propertyTypeId: first.propertyTypeId, written: other })
      out.push(...options.languageIds.map((languageId) => ({ ...first, languageId })))
      continue
    }
    const chosen = sharedFrom(other, options)
    reread.push({
      propertyTypeId: first.propertyTypeId,
      written: other,
      ...(chosen ? { chosen } : {}),
    })
    if (chosen) out.push({ ...chosen, languageId: null })
  }
  return { rows: out, reread }
}

/** Which language's row a value becomes shared from. */
export function sharedFrom<R extends LanguageRowLike>(
  rows: readonly R[],
  options: Pick<ReadOptions, 'defaultLanguageId' | 'defaultOnly'>,
): R | undefined {
  const own = rows.find((r) => r.languageId === options.defaultLanguageId)
  if (own && holdsValue(own)) return own
  if (options.defaultOnly) return undefined
  return (
    [...rows]
      .sort((a, b) => Number(a.languageId) - Number(b.languageId))
      .find((r) => holdsValue(r)) ?? own
  )
}

/**
 * A property's history, in id order, without the rows a change of language setting wrote
 * again: each of those repeats a row of the other setting, at its version or an earlier one.
 */
export function writtenRows<R extends LanguageRowLike>(history: readonly R[]): R[] {
  return history.filter(
    (row, at) =>
      !history.some(
        (from, before) =>
          before < at &&
          from.eventId >= row.eventId &&
          from.propertyTypeId === row.propertyTypeId &&
          (from.languageId === null) !== (row.languageId === null) &&
          from.segment === row.segment &&
          (from.environment ?? null) === (row.environment ?? null) &&
          sameStored(from, row),
      ),
  )
}
