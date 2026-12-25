/** The content types and forms a site declares, which say which components are templates. */
import { existsSync } from 'node:fs'
import {
  type AlteredField,
  type ComponentGap,
  type CromboloConfig,
  type PublicClash,
  templatesIn,
} from '@crombolo/server'
import { loadTypes } from './types.ts'

export const declaredTypes = (config: CromboloConfig) =>
  existsSync(config.schemaDir) ? loadTypes(config).set.contentTypes : []

const PUBLIC_CLASHES: Record<PublicClash['kind'], (clash: PublicClash) => string> = {
  reserved: (clash) => `[warn]   public/${clash.file} never answers: ${clash.address} is the CMS's`,
  route: (clash) => `[warn]   public/${clash.file} takes ${clash.address} from a route`,
  generated: (clash) =>
    `[note]   public/${clash.file} replaces the ${clash.address} the CMS writes`,
}

/** One public file at an address something else answers, as a line of output. */
export const publicClashLine = (clash: PublicClash) => `  ${PUBLIC_CLASHES[clash.kind](clash)}`

/** One gap, as a line of output. */
export const gapLine = (gap: ComponentGap) =>
  `  [gap]    ${gap.file}:${gap.line}  ${gap.reason ?? '(set in code)'}${gap.was ? ` (was: ${gap.was})` : ''}`

/** One field a template writes altered, as a line of output. */
export const alteredLine = ({ file, line, field }: AlteredField) =>
  `  [note]   ${file}:${line}  "${field}" is altered as it is written, so a click on it in the preview opens its block or page, not its field`

/**
 * Each page type's template that is there (story 498), by the alias it is
 * loaded by, with the type it draws.
 */
export function typeTemplates(config: CromboloConfig): Map<string, string> {
  const files = templatesIn(config.componentsDir, 'type')
  const found = new Map<string, string>()
  for (const type of declaredTypes(config)) {
    const alias = type.isElement ? undefined : files.get(type.alias)
    if (alias) found.set(alias, type.alias)
  }
  return found
}
