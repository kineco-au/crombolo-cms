/** A handler's run as a server of 0.108.0 queues one, in the table nothing writes to now. */
import { type Db, DbDate, type FormHandlerState } from '@crombolo/data'

export async function queueHandlerRun(
  db: Db,
  run: {
    state?: FormHandlerState
    handler?: string
    form?: string
    payload?: string
    entry?: string
  } = {},
): Promise<string> {
  const id = crypto.randomUUID()
  const at = DbDate.toDb(new Date())
  const form = run.form ?? 'contact'
  await db.exec(
    `INSERT INTO form_handler_run (id, form_key, form_alias, handler_name, handler_type, run_on,
       entry_id, payload, state, attempts, run_after, create_date, update_date)
     VALUES (?, ?, ?, ?, 'sendEmail', 'submit', ?, ?, ?, 0, ?, ?, ?)`,
    [
      id,
      form,
      form,
      run.handler ?? 'Tell the team',
      run.entry ?? null,
      run.payload ?? '[]',
      run.state ?? 'pending',
      at,
      at,
      at,
    ],
  )
  return id
}
