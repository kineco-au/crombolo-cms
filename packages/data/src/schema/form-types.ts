/**
 * Migration 158 — a form's type (story 740): what it says of itself beside the type, and
 * what each of its fields says beside the property, as JSON. Null for every other type.
 * docs/forms.md, "A form's type".
 */
import type { Db } from '../database.ts'
import type { Migration } from '../migrations.ts'
import { schemaOps } from '../schema-ops.ts'
import { STATE_LINKED_WORKSPACES } from './linked-workspaces.ts'

export const STATE_FORM_TYPES = '{6d1e8a37-0158-4c92-a7f4-3b5c9e2d0158}'

export const formTypesMigration: Migration = {
  from: STATE_LINKED_WORKSPACES,
  to: STATE_FORM_TYPES,
  name: 'AddFormTypes',
  kind: 'expand',
  release: '0.109.0',
  async up(db: Db) {
    const ops = schemaOps(db)
    await ops.addColumn('content_type', 'form_type', db.dialect.types.text)
    await ops.addColumn('property_type', 'form_field', db.dialect.types.text)
  },
}
