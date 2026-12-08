/**
 * Migration 119 — the Forms place is retired (story 542). Designing a form is Components'
 * (Structure and Code) and a form's entries are reviewed in Approvals, so `forms` leaves
 * every group's sections and the form-design verbs, `Crombolo.Form.Read` and
 * `Crombolo.Form.Manage`, leave every group's defaults. The entry verbs each group held stay,
 * so "See forms and answers" reads as Read and "Manage forms" as Review.
 *
 * Statements only, never a read, so an upgrade can be planned before it runs.
 */
import type { Db } from '../database.ts'
import type { Migration } from '../migrations.ts'
import { STATE_PAGE_TEMPLATES_DROPPED } from './page-templates-dropped.ts'

export const STATE_FORMS_PLACE_RETIRED = '{2c7e9b41-0119-4f3a-8d62-5a1e7c3b0119}'

export const formsPlaceRetiredMigration: Migration = {
  from: STATE_PAGE_TEMPLATES_DROPPED,
  to: STATE_FORMS_PLACE_RETIRED,
  name: 'RetireFormsPlace',
  kind: 'expand',
  release: '0.96.0',
  async up(db: Db) {
    await db.q.deleteFrom('user_group_section').where('app_alias', '=', 'forms').execute()
    await db.q
      .deleteFrom('user_group_permission')
      .where('permission', 'in', ['Crombolo.Form.Read', 'Crombolo.Form.Manage'])
      .execute()
  },
}
