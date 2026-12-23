/**
 * The form handler queue. `docs/forms.md`.
 *
 * Claimed with `UPDATE … WHERE state = 'pending' … RETURNING`, which is atomic
 * on both dialects: on a multi-node Postgres site every node polls, and exactly
 * one of them wins each row. Without that, two nodes would send the same email.
 */
import { randomUUID } from 'node:crypto'
import type { Db } from '../database.ts'
import { DbDate } from '../dialect.ts'
import { sql } from '../query.ts'

export type FormHandlerState = 'pending' | 'running' | 'done' | 'failed'

export interface FormHandlerRun {
  id: string
  formKey: string
  formAlias: string
  handlerName: string
  handlerType: string
  runOn: string
  /** The entry this came from; absent for a form that stores none. */
  entryId: string | null
  /** The submitted values, as the handler needs them. */
  payload: { fieldAlias: string; values: string[]; labels?: string[]; sensitive?: boolean }[]
  /**
   * Who to e-mail in place of a send-e-mail handler's `to`: a Library form's
   * recipients when it was queued (story 239). Kept in the payload's column.
   */
  recipients?: string[]
  state: FormHandlerState
  attempts: number
  lastError: string | null
  runAfter: Date
  createDate: Date
  updateDate: Date
}

export type FormHandlerEnqueue = Pick<
  FormHandlerRun,
  'formKey' | 'formAlias' | 'handlerName' | 'handlerType' | 'runOn' | 'entryId' | 'payload'
> & { recipients?: string[] }

interface Row {
  id: string
  form_key: string
  form_alias: string
  handler_name: string
  handler_type: string
  run_on: string
  entry_id: string | null
  payload: string
  state: string
  attempts: number
  last_error: string | null
  run_after: unknown
  create_date: unknown
  update_date: unknown
}

const COLUMNS = [
  'id',
  'form_key',
  'form_alias',
  'handler_name',
  'handler_type',
  'run_on',
  'entry_id',
  'payload',
  'state',
  'attempts',
  'last_error',
  'run_after',
  'create_date',
  'update_date',
] as const

const STATES: readonly FormHandlerState[] = ['pending', 'running', 'done', 'failed']

/** The column: the values alone, or with recipients as `{ values, recipients }`. */
const payloadOf = (value: string): Pick<FormHandlerRun, 'payload' | 'recipients'> => {
  try {
    const parsed = JSON.parse(value) as unknown
    if (Array.isArray(parsed)) return { payload: parsed as FormHandlerRun['payload'] }
    const wrapped = parsed as { values?: unknown; recipients?: unknown } | null
    const values = Array.isArray(wrapped?.values)
      ? (wrapped.values as FormHandlerRun['payload'])
      : []
    const recipients = Array.isArray(wrapped?.recipients)
      ? wrapped.recipients.filter((r): r is string => typeof r === 'string')
      : undefined
    return recipients ? { payload: values, recipients } : { payload: values }
  } catch {
    // A row edited by hand should still be visible and still be deletable.
    return { payload: [] }
  }
}

const hydrate = (row: Row): FormHandlerRun => ({
  id: row.id,
  formKey: row.form_key,
  formAlias: row.form_alias,
  handlerName: row.handler_name,
  handlerType: row.handler_type,
  runOn: row.run_on,
  entryId: row.entry_id,
  ...payloadOf(row.payload),
  state: STATES.includes(row.state as FormHandlerState)
    ? (row.state as FormHandlerState)
    : 'pending',
  attempts: Number(row.attempts),
  lastError: row.last_error,
  runAfter: DbDate.fromDb(row.run_after) ?? new Date(0),
  createDate: DbDate.fromDb(row.create_date) ?? new Date(0),
  updateDate: DbDate.fromDb(row.update_date) ?? new Date(0),
})

export class FormHandlerRepository {
  #db: Db
  constructor(db: Db) {
    this.#db = db
  }

  /** Queues the handlers a submission triggered, in the order they are declared. */
  async enqueue(runs: readonly FormHandlerEnqueue[], now = new Date()): Promise<string[]> {
    const ids: string[] = []
    for (const run of runs) {
      const id = randomUUID()
      await this.#db.q
        .insertInto('form_handler_run')
        .values({
          id,
          form_key: run.formKey,
          form_alias: run.formAlias,
          handler_name: run.handlerName,
          handler_type: run.handlerType,
          run_on: run.runOn,
          entry_id: run.entryId,
          payload: JSON.stringify(
            run.recipients ? { values: run.payload, recipients: run.recipients } : run.payload,
          ),
          state: 'pending',
          attempts: 0,
          last_error: null,
          run_after: DbDate.toDb(now),
          create_date: DbDate.toDb(now),
          update_date: DbDate.toDb(now),
        })
        .execute()
      ids.push(id)
    }
    return ids
  }

  /** What is ready to run, oldest first so a backlog drains in order. */
  async due(now = new Date(), limit = 25): Promise<FormHandlerRun[]> {
    const rows = await this.#db.q
      .selectFrom('form_handler_run')
      .select(COLUMNS)
      .where('state', '=', 'pending')
      .where('run_after', '<=', DbDate.toDb(now))
      .orderBy('run_after')
      .orderBy('create_date')
      .limit(limit)
      .execute()
    return rows.map(hydrate)
  }

  /**
   * Takes a row, or finds somebody else already has.
   *
   * The `state = 'pending'` in the WHERE is the whole mechanism: two nodes issue
   * the same UPDATE, and only the first one changes a row.
   */
  async claim(id: string): Promise<FormHandlerRun | undefined> {
    const row = await this.#db.q
      .updateTable('form_handler_run')
      .set((eb) => ({
        state: 'running',
        attempts: eb('attempts', '+', 1),
        update_date: DbDate.toDb(new Date()),
      }))
      .where('id', '=', id)
      .where('state', '=', 'pending')
      .returning(COLUMNS)
      .executeTakeFirst()
    return row ? hydrate(row) : undefined
  }

  async succeed(id: string): Promise<void> {
    await this.#db.q
      .updateTable('form_handler_run')
      .set({ state: 'done', last_error: null, update_date: DbDate.toDb(new Date()) })
      .where('id', '=', id)
      .execute()
  }

  /**
   * Records a failure. `retryAt` puts it back in the queue; without one it is
   * finished and a person has to look.
   */
  async fail(id: string, error: string, retryAt?: Date): Promise<void> {
    await this.#db.q
      .updateTable('form_handler_run')
      .set({
        state: retryAt ? 'pending' : 'failed',
        last_error: error.slice(0, 2000),
        run_after: DbDate.toDb(retryAt ?? new Date()),
        update_date: DbDate.toDb(new Date()),
      })
      .where('id', '=', id)
      .execute()
  }

  async byId(id: string): Promise<FormHandlerRun | undefined> {
    const row = await this.#db.q
      .selectFrom('form_handler_run')
      .select(COLUMNS)
      .where('id', '=', id)
      .executeTakeFirst()
    return row ? hydrate(row) : undefined
  }

  /** The runs whose id starts with `prefix`, at most `take` of them, newest first. */
  async byPrefix(prefix: string, take = 10): Promise<FormHandlerRun[]> {
    const rows = await this.#db.q
      .selectFrom('form_handler_run')
      .select(COLUMNS)
      .where((eb) => eb(eb.cast('id', 'text'), 'like', `${prefix}%`))
      .orderBy('create_date', 'desc')
      .limit(take)
      .execute()
    return rows.map(hydrate)
  }

  /** Takes a run that waits out of the queue, with the answers it held; false for one that no longer does. */
  async drop(id: string): Promise<boolean> {
    const rows = await this.#db.q
      .deleteFrom('form_handler_run')
      .where('id', '=', id)
      .where('state', '=', 'pending')
      .returning('id')
      .execute()
    return rows.length > 0
  }

  /** Every run for a form, newest first; what the backoffice would show. */
  async forForm(formKey: string, limit = 100): Promise<FormHandlerRun[]> {
    const rows = await this.#db.q
      .selectFrom('form_handler_run')
      .select(COLUMNS)
      .where('form_key', '=', formKey)
      .orderBy('create_date', 'desc')
      .limit(limit)
      .execute()
    return rows.map(hydrate)
  }

  /** How many runs sit in each state, for a status line. */
  async counts(): Promise<Record<FormHandlerState, number>> {
    const rows = await this.#db.q
      .selectFrom('form_handler_run')
      .select(['state', sql<number>`count(*)`.as('n')])
      .groupBy('state')
      .execute()
    const out: Record<FormHandlerState, number> = {
      pending: 0,
      running: 0,
      done: 0,
      failed: 0,
    }
    for (const row of rows)
      if (STATES.includes(row.state as FormHandlerState))
        out[row.state as FormHandlerState] = Number(row.n)
    return out
  }
}
