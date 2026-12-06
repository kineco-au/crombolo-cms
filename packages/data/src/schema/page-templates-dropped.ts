/**
 * Migration 118 — a page's stored template is dropped (story 509). Since story 498 a page
 * type has one template, the file of its name beside it, so a page no longer chooses one:
 * `document_version.template_id` and a type's list of allowed templates,
 * `content_type_template`, mean nothing and go.
 */
import type { Db } from '../database.ts'
import type { Migration } from '../migrations.ts'
import { schemaOps } from '../schema-ops.ts'
import { STATE_FORM_HANDLER_NAMES } from './form-handler-names.ts'

export const STATE_PAGE_TEMPLATES_DROPPED = '{4f9c2d73-0118-4a6e-8b15-3e7d1c9a0118}'

export const pageTemplatesDroppedMigration: Migration = {
  from: STATE_FORM_HANDLER_NAMES,
  to: STATE_PAGE_TEMPLATES_DROPPED,
  name: 'DropPageTemplates',
  kind: 'expand',
  release: '0.93.0',
  async up(db: Db) {
    const ops = schemaOps(db)
    await ops.dropColumn('document_version', 'template_id')
    await ops.dropTable('content_type_template')
  },
}
