/** A stored value in and out of the column its data type keeps it in. */
import { dateFromText, type ValueStorageTypeName } from '@crombolo/core'
import { DbDate } from './dialect.ts'

export function fromStorage(raw: unknown, storage: ValueStorageTypeName): unknown {
  if (raw === null || raw === undefined) return null
  switch (storage) {
    case 'Integer':
    case 'Decimal':
      return Number(raw)
    case 'Date':
      return DbDate.fromDb(raw)?.toISOString() ?? null
    default:
      return raw
  }
}

export function toStorage(value: unknown, storage: ValueStorageTypeName): unknown {
  if (value === null || value === undefined) return null
  switch (storage) {
    case 'Integer':
      return typeof value === 'boolean' ? (value ? 1 : 0) : Number(value)
    case 'Decimal':
      return String(Number(value))
    case 'Date': {
      if (value instanceof Date) return DbDate.toDb(value)
      // The date pickers send wall-clock time with no zone ("2026-01-02 03:04:05");
      // it is kept as that wall-clock time, not shifted by the server's zone.
      const date = dateFromText(String(value))
      return date ? DbDate.toDb(date) : null
    }
    default:
      return typeof value === 'string' ? value : JSON.stringify(value)
  }
}
