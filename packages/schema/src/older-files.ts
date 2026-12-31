/** A start on the files from before a workflow was changed in Settings (story 1224). docs/workflows.md. */
import type { SchemaWorkflow } from '@crombolo/core'
import {
  type Db,
  keepOlderFiles,
  type OlderFiles,
  readAllWorkflows,
  readOlderFiles,
  type SchemaStateRow,
  updateSchemaStateHash,
} from '@crombolo/data'
import { hashSchemaSet, type LoadedSchema } from './load.ts'
import { workflowVersion } from './workflows.ts'

/** A workflow that Settings has otherwise than the files. */
export interface WorkflowAhead {
  name: string
  file: string
  how: 'made' | 'changed' | 'deleted'
}

/**
 * What files that hash to `hash` are to a database whose definitions hash to `stored`: the `same`,
 * those `kept` from before a workflow was changed, `unrecorded` where an earlier release changed
 * one and kept nothing, or `other`. `ahead` is their hash with the workflows the database has. Pure.
 */
export function olderFiles(input: {
  hash: string
  ahead: string
  stored: string | null
  state: number
  kept?: OlderFiles
}): 'same' | 'kept' | 'unrecorded' | 'other' {
  const { hash, ahead, stored, state, kept } = input
  if (hash === stored) return ahead === hash ? 'same' : 'unrecorded'
  return kept?.state === state && kept.now === stored && kept.from === hash ? 'kept' : 'other'
}

/** How the workflows in Settings differ from those in the files. Pure. */
export function workflowsAhead(
  inFiles: readonly SchemaWorkflow[],
  inSettings: readonly SchemaWorkflow[],
  fileOf: (alias: string) => string,
): WorkflowAhead[] {
  const settings = new Map(inSettings.map((w) => [w.alias, w]))
  const files = new Map(inFiles.map((w) => [w.alias, w]))
  const told = (w: SchemaWorkflow, how: WorkflowAhead['how']) => ({
    name: w.name,
    file: fileOf(w.alias),
    how,
  })
  const same = (a: SchemaWorkflow, b: SchemaWorkflow) =>
    workflowVersion(a) === workflowVersion(b) && (a.enabled !== false) === (b.enabled !== false)
  return [
    ...inSettings.flatMap((w) => {
      const file = files.get(w.alias)
      return !file ? [told(w, 'made')] : same(w, file) ? [] : [told(w, 'changed')]
    }),
    ...inFiles.flatMap((w) => (settings.has(w.alias) ? [] : [told(w, 'deleted')])),
  ]
}

/**
 * The workflows Settings has otherwise, where the files are those the site was last synced from,
 * and undefined where they are not. Files with nothing older about them clear what was kept.
 */
export async function startsOnOlderFiles(
  tx: Db,
  loaded: LoadedSchema,
  hash: string,
  state: SchemaStateRow,
  dryRun: boolean,
): Promise<WorkflowAhead[] | undefined> {
  const { set } = loaded
  const inSettings = (await readAllWorkflows(tx)).map((stored) => stored.workflow)
  const ahead = hashSchemaSet({ ...set, workflows: inSettings })
  const kept = await readOlderFiles(tx)
  const found = olderFiles({ hash, ahead, stored: state.hash, state: state.id, kept })
  if (found === 'other') return undefined
  if (found === 'same') {
    if (kept && !dryRun) await keepOlderFiles(tx, undefined)
    return undefined
  }
  if (found === 'unrecorded' && !dryRun) {
    await updateSchemaStateHash(tx, state.id, ahead)
    await keepOlderFiles(tx, { state: state.id, from: hash, now: ahead })
  }
  return workflowsAhead(set.workflows ?? [], inSettings, (alias) => {
    const file = loaded.files.get(`workflow:${alias}`)?.replaceAll('\\', '/')
    return file?.slice(file.lastIndexOf('/components/') + 1) ?? `components/workflows/${alias}.ts`
  })
}
