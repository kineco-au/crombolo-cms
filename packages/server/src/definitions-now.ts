/**
 * The site's definitions, re-read when they might have changed: memoised for a moment rather than
 * until told, as nothing signals a change to a file. A second of staleness is invisible to
 * somebody editing one, and bounds the cost of re-parsing them on a page that draws a form.
 */
import { loadSchemaDirectory, type SchemaSet } from '@crombolo/schema'
import { logger } from './logging.ts'

const log = logger('schema')

export interface DefinitionsNow {
  current(): SchemaSet
  /** Drops the memo, for a test or after a write. */
  invalidate(): void
}

export function createDefinitionsNow(
  schemaDir: string,
  options: { ttlMs?: number; componentsDir?: string } = {},
): DefinitionsNow {
  const ttl = options.ttlMs ?? 1000
  let at = 0
  let set: SchemaSet = { version: '', languages: [], dataTypes: [], contentTypes: [] }
  return {
    current() {
      if (at !== 0 && Date.now() - at < ttl) return set
      try {
        set = loadSchemaDirectory(schemaDir, { componentsDir: options.componentsDir }).set
      } catch (error) {
        // A broken schema directory fails the boot, so reaching here means it broke
        // afterwards: the last good set stands.
        log.warning('The definitions could not be re-read: {detail}', {
          detail: error instanceof Error ? error.message : String(error),
        })
      }
      at = Date.now()
      return set
    },
    invalidate() {
      at = 0
    },
  }
}
