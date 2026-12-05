/** A change to the site's set-up, in the form its file is in (story 502). */
import {
  DefinitionWriteError,
  type LoadedSchema,
  type SetupKind,
  type SetupValue,
  setupEdit,
  setupPaths,
  setupPlacesOf,
} from '@crombolo/schema'
import type { CromboloConfig } from '@crombolo/server'
import { CliError } from '../errors.ts'

/**
 * The file a set-up change goes to and its text before and after: changed in place
 * where it is TypeScript, else the TOML given.
 */
export function setupFileEdit(
  config: Pick<CromboloConfig, 'schemaDir' | 'siteDir'>,
  loaded: LoadedSchema,
  value: SetupValue,
  toml: { current: string; next: string },
  alias?: string,
): { file: string; current: string; next: string } {
  try {
    const kind: SetupKind = value.kind
    const { file, current, next } = setupEdit(
      setupPaths(kind, { schemaDir: config.schemaDir, siteDir: config.siteDir }, alias),
      setupPlacesOf(loaded),
      value,
      toml,
    )
    return { file, current, next }
  } catch (error) {
    if (error instanceof DefinitionWriteError) throw new CliError('refused', error.message)
    throw error
  }
}
