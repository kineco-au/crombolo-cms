/**
 * A form handler's secret headers (story 304), each already sealed, with the
 * URL it was set for. docs/forms.md, "Where a form may send".
 */
import type { Db } from '../database.ts'
import { DbDate } from '../dialect.ts'

export interface FormHandlerSecret {
  header: string
  sealed: string
  url: string
}

export class FormHandlerSecretRepository {
  constructor(private readonly db: Db) {}

  /** One handler's secrets, by header. */
  async of(formKey: string, handlerKey: string): Promise<Map<string, FormHandlerSecret>> {
    const rows = await this.db.q
      .selectFrom('form_handler_secret')
      .select(['header', 'sealed', 'url'])
      .where('form_key', '=', formKey)
      .where('handler_key', '=', handlerKey)
      .execute()
    return new Map(rows.map((row) => [row.header, row]))
  }

  /** Sets one header's secret for `url`, or with `undefined` removes it. */
  async set(
    formKey: string,
    handlerKey: string,
    header: string,
    secret: { sealed: string; url: string } | undefined,
    by: string | null,
  ): Promise<void> {
    await this.db.q
      .deleteFrom('form_handler_secret')
      .where('form_key', '=', formKey)
      .where('handler_key', '=', handlerKey)
      .where('header', '=', header)
      .execute()
    if (!secret) return
    await this.db.q
      .insertInto('form_handler_secret')
      .values({
        form_key: formKey,
        handler_key: handlerKey,
        header,
        sealed: secret.sealed,
        url: secret.url,
        set_by: by,
        set_at: DbDate.toDb(new Date()),
      })
      .execute()
  }

  /** Forgets a form's secrets, or only those of the handlers not in `keep`. */
  async forget(formKey: string, keep: readonly string[] = []): Promise<void> {
    let query = this.db.q.deleteFrom('form_handler_secret').where('form_key', '=', formKey)
    if (keep.length > 0) query = query.where('handler_key', 'not in', [...keep])
    await query.execute()
  }
}
