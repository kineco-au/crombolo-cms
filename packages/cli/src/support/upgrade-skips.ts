/**
 * Story 671: `publishersMaySkip` is off unless a workflow's file says so. `crombolo upgrade
 * check` names each workflow whose file does not, since its publishers no longer skip it, and
 * changes nothing. docs/workflows.md, "Skipping a workflow".
 */
import { existsSync, readFileSync } from 'node:fs'
import { relative, sep } from 'node:path'
import type { LoadedSchema } from '@crombolo/schema'
import type { CromboloConfig } from '@crombolo/server'

/** A workflow whose file leaves `publishersMaySkip` out. */
export interface UnstatedSkip {
  workflow: string
  file: string
}

/** Whether a workflow's file says whether publishers may skip it. Pure. */
export const statesSkip = (text: string): boolean => /\bpublishersMaySkip\s*:/.test(text)

/** Each workflow the site keeps whose file does not say whether publishers may skip it. */
export function unstatedSkips(config: CromboloConfig, loaded: LoadedSchema): UnstatedSkip[] {
  const out: UnstatedSkip[] = []
  for (const workflow of loaded.set.workflows ?? []) {
    const file = loaded.files.get(`workflow:${workflow.alias}`)
    if (!file || !existsSync(file) || statesSkip(readFileSync(file, 'utf8'))) continue
    out.push({ workflow: workflow.name, file: relative(config.siteDir, file).split(sep).join('/') })
  }
  return out
}

/** The line `upgrade check` says for one. Pure. */
export const unstatedSkipLine = (held: UnstatedSkip): string =>
  `  workflow  "${held.workflow}" (${held.file}) does not say publishersMaySkip, so publishers no longer skip it`
