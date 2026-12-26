/**
 * Story 855: the columns an owner's anonymise rules name are personal details, hidden on
 * every side from whoever may not see them. Here, what a change or a workspace says of a
 * made-here table's rows, which travel as a file of them, and the audit of what was shown.
 * docs/data-model.md, "Personal details".
 */
import type { Principal } from '@crombolo/api-management/domain'
import { type Db, tableOfRowsFile } from '@crombolo/data'
import { dataAccess, HIDDEN, recordShown, ruleOf, type TablesSource } from './site-tables.ts'
import { LINKED_ITEM } from './workspace-checks.ts'

/** The columns of a rows file that are personal details, and whether its key is one. */
interface Personal {
  owner: string
  table: string
  columns: ReadonlySet<string>
  key: boolean
}

/** The fields a file's text, or some of its lines, is answered under. */
const TEXTS = new Set([
  'before',
  'after',
  'base',
  'mine',
  'theirs',
  'merged',
  'version',
  'current',
  'text',
])

/** Lines of a rows file without its personal details; a line that is no row is hidden whole. Pure. */
export function hiddenLines(text: string, personal: Pick<Personal, 'columns' | 'key'>): string {
  const lines = text.split('\n').map((line) => {
    if (!line.trim()) return line
    try {
      const item = JSON.parse(line) as { key?: unknown; row?: Record<string, unknown> }
      return JSON.stringify({
        key: personal.key ? HIDDEN : item.key,
        row: Object.fromEntries(
          Object.entries(item.row ?? {}).map(([column, value]) => [
            column,
            personal.columns.has(column) ? HIDDEN : value,
          ]),
        ),
      })
    } catch {
      return JSON.stringify(HIDDEN)
    }
  })
  // A file is in the order of its keys, which would tell something of a hidden one.
  if (!personal.key) return lines.join('\n')
  return [...lines.filter(Boolean).sort(), ...lines.filter((line) => !line)].join('\n')
}

const keyOf = (line: string): string => {
  try {
    return String((JSON.parse(line) as { key?: unknown }).key)
  } catch {
    return line
  }
}

export function createPersonalDetails(options: { db: Db; source: TablesSource }) {
  const { db, source } = options

  function personalOf(path: unknown): Personal | undefined {
    if (typeof path !== 'string') return undefined
    const at = tableOfRowsFile(path.startsWith(LINKED_ITEM) ? path.slice(LINKED_ITEM.length) : path)
    const rule = at && ruleOf(source, at.owner, at.table)
    if (!at || !rule || rule === 'keep') return undefined
    const columns = new Set(Object.keys(rule))
    const table = source
      .chains()
      .find((chain) => chain.id === at.owner)
      ?.compiled.schema.tables.get(at.table)
    const key = [...(table?.columns.values() ?? [])].find((column) => column.spec.primaryKey)
    return columns.size > 0
      ? { ...at, columns, key: key !== undefined && columns.has(key.name) }
      : undefined
  }

  /** Every text of a rows file in an answer, given to `each` and replaced by what it returns. */
  function walk(
    value: unknown,
    within: Personal | undefined,
    each: (text: string, personal: Personal) => string,
  ): unknown {
    if (Array.isArray(value)) return value.map((item) => walk(item, within, each))
    if (!value || typeof value !== 'object') return value
    const held = value as Record<string, unknown>
    const named = held.item
    const here =
      personalOf(held.path) ??
      personalOf(held.key) ??
      personalOf(named) ??
      personalOf((named as { path?: unknown } | null | undefined)?.path) ??
      within
    return Object.fromEntries(
      Object.entries(held).map(([name, inner]) => {
        const of = personalOf(name) ?? here
        return [
          name,
          typeof inner === 'string' && of && (TEXTS.has(name) || of !== here)
            ? each(inner, of)
            : walk(inner, of, each),
        ]
      }),
    )
  }

  return {
    /** Whether someone may give a file's text, which they can't where some of it is hidden from them. */
    mayWrite: (principal: Principal, path: string) =>
      dataAccess(principal).sensitive || personalOf(path) === undefined,

    /** An answer about changes as `principal` may see it: personal details hidden, or recorded as shown. */
    async answered(principal: Principal, response: Response): Promise<Response> {
      if (!response.headers.get('content-type')?.includes('json')) return response
      const text = await response.text()
      const as = (body: string) => {
        const headers = new Headers(response.headers)
        headers.delete('content-length')
        return new Response(body, { status: response.status, headers })
      }
      if (!text.includes('.jsonl')) return as(text)
      const body = JSON.parse(text) as unknown
      if (!dataAccess(principal).sensitive)
        return as(JSON.stringify(walk(body, undefined, hiddenLines)))
      const seen = new Map<string, { of: Personal; rows: Set<string> }>()
      walk(body, undefined, (lines, of) => {
        const table = `${of.owner}.${of.table}`
        const held = seen.get(table) ?? { of, rows: new Set<string>() }
        seen.set(table, held)
        for (const line of lines.split('\n')) if (line.trim()) held.rows.add(keyOf(line))
        return lines
      })
      for (const { of, rows } of seen.values())
        if (rows.size > 0)
          await recordShown(db, principal, {
            owner: of.owner,
            table: of.table,
            columns: [...of.columns],
            rows: rows.size,
          })
      return as(text)
    },
  }
}

export type PersonalDetailsGuard = ReturnType<typeof createPersonalDetails>
