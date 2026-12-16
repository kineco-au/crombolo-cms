/**
 * Counts the statements a job sends to the database (story 607), reads and writes apart, so a
 * test can hold how they grow with a change's pages. Only what the job itself asks is counted,
 * not what an earlier one left running behind it.
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import type { Db } from '@crombolo/data'

export interface QueryCount {
  reads: number
  writes: number
  /** How often each statement was sent, its lists of parameters drawn together. */
  statements: Map<string, number>
  /** The same by the code that asked, when `callers` is set. */
  callers: Map<string, number>
}

type Compiled = { sql: string }
type Connection = { executeQuery(query: Compiled): Promise<unknown> }

const counting = new AsyncLocalStorage<QueryCount>()

/** Runs `work`, counting what it sends through any handle. `db` finds the connection's class. */
export async function countingQueries<T>(
  db: Db,
  work: () => Promise<T>,
  options: {
    callers?: boolean
    /** Asked before each statement is sent; what it throws, the statement fails with. */
    sending?(sql: string): void
  } = {},
): Promise<{ result: T; count: QueryCount }> {
  let connection: Record<string, unknown> | undefined
  await db.q.getExecutor().provideConnection(async (given) => {
    connection = given as unknown as Record<string, unknown>
  })
  while (connection && !Object.hasOwn(connection, 'db') && connection.connection)
    connection = connection.connection as Record<string, unknown>
  const proto = Object.getPrototypeOf(connection) as Connection
  const sent = proto.executeQuery
  const count: QueryCount = { reads: 0, writes: 0, statements: new Map(), callers: new Map() }
  proto.executeQuery = async function (this: Connection, query) {
    if (counting.getStore() !== count) return sent.call(this, query)
    options.sending?.(query.sql)
    if (/^\s*(select|with|pragma)/i.test(query.sql)) count.reads++
    else count.writes++
    const statement = query.sql.replace(/(\?, |\$\d+, )+(\?|\$\d+)/g, '?')
    count.statements.set(statement, (count.statements.get(statement) ?? 0) + 1)
    if (options.callers) {
      const from = (new Error().stack ?? '')
        .split('\n')
        .filter((line) => /packages\/(data|content|server|transfer)\//.test(line))
        .filter((line) => !/data\/src\/query\.ts/.test(line))
        .slice(0, 4)
        .map((line) =>
          line.replace(/^.*?at (?:async )?/, '').replace(/\(.*\/(.*?:\d+):\d+\)/, '$1'),
        )
        .join(' < ')
      const key = `${from} | ${statement.slice(0, 70)}`
      count.callers.set(key, (count.callers.get(key) ?? 0) + 1)
    }
    return sent.call(this, query)
  }
  try {
    return { result: await counting.run(count, work), count }
  } finally {
    proto.executeQuery = sent
  }
}
