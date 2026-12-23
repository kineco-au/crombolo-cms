/**
 * The runs of forms' handlers as they were queued until 0.109.0, each with a copy of the answers
 * it was given. Nothing here runs one: a server on the release before may, until 0.110.0 drops
 * the table. docs/packaging-and-upgrades.md, "Forms as they were before".
 */
import type { Db } from '../database.ts'

export type FormHandlerState = 'pending' | 'running' | 'done' | 'failed'

export interface FormHandlerRun {
  id: string
  formAlias: string
  handlerName: string
  state: FormHandlerState
}

const UNFINISHED: readonly FormHandlerState[] = ['pending', 'running']

export class FormHandlerRunRepository {
  #db: Db
  constructor(db: Db) {
    this.#db = db
  }

  #rows() {
    return this.#db.q
      .selectFrom('form_handler_run')
      .select(['id', 'form_alias', 'handler_name', 'state'])
  }

  /** Those still to finish, oldest first. */
  async unfinished(): Promise<FormHandlerRun[]> {
    const rows = await this.#rows()
      .where('state', 'in', UNFINISHED)
      .orderBy('create_date')
      .execute()
    return rows.map(hydrate)
  }

  /** The runs whose id starts with `prefix`, at most `take` of them, newest first. */
  async byPrefix(prefix: string, take = 10): Promise<FormHandlerRun[]> {
    const rows = await this.#rows()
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

  /** Deletes an entry's, with the answers they held; one that is running goes once it is finished. */
  async removeOf(entry: string): Promise<void> {
    await this.#db.q
      .deleteFrom('form_handler_run')
      .where('entry_id', '=', entry)
      .where('state', '<>', 'running')
      .execute()
  }

  /** Deletes those that are finished, done or given up on, and the answers they held; how many. */
  async removeFinished(): Promise<number> {
    const done = await this.#db.q
      .deleteFrom('form_handler_run')
      .where('state', 'not in', UNFINISHED)
      .executeTakeFirst()
    return Number(done?.numDeletedRows ?? 0)
  }
}

const hydrate = (row: {
  id: unknown
  form_alias: unknown
  handler_name: unknown
  state: unknown
}): FormHandlerRun => ({
  id: String(row.id).toLowerCase(),
  formAlias: String(row.form_alias),
  handlerName: String(row.handler_name),
  state: row.state as FormHandlerState,
})
