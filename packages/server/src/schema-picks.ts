/**
 * What a created bundle carries of the site's forms, approval workflows and
 * user groups (story 226): what its author picked, and what those bring. A
 * workflow brings the document types it covers and the groups its stages
 * name; a form brings the type it is over, and its file the modules it imports, its action among them.
 * What its author unticked stays out. docs/bundles.md, "The Bundle Editor".
 */
import { existsSync, readFileSync } from 'node:fs'
import { dirname, relative, resolve, sep } from 'node:path'
import type { SiteForm } from '@crombolo/core'
import type { BundleSchemaPicks } from '@crombolo/data'
import { DEFINITION_EXTENSION, type LoadedSchema, type SchemaSet } from '@crombolo/schema'
import type { BundleFile } from '@crombolo/transfer'

export type SchemaPickKind = 'form' | 'workflow' | 'userGroup' | 'documentType'

/** One thing a bundle carries, and why: picked, or brought by a pick. */
export interface CarriedPick {
  kind: SchemaPickKind
  alias: string
  /** Absent for what was picked; the pick that brought it, otherwise. */
  for?: { kind: SchemaPickKind; alias: string; name: string }
  /** Brought by a pick and unticked: it is not carried. */
  excluded?: boolean
}

const id = (kind: SchemaPickKind, alias: string) => `${kind}:${alias}`.toLowerCase()

/** Everything the picks carry, and what they would have brought and were unticked. Pure. */
export function carriedPicks(
  set: SchemaSet,
  forms: readonly SiteForm[],
  picks: BundleSchemaPicks,
): CarriedPick[] {
  const out: CarriedPick[] = []
  const seen = new Set<string>()
  const excluded = new Set(picks.excluded.map((entry) => entry.toLowerCase()))
  const add = (pick: CarriedPick) => {
    const key = id(pick.kind, pick.alias)
    if (seen.has(key)) return
    seen.add(key)
    out.push(pick.for && excluded.has(key) ? { ...pick, excluded: true } : pick)
  }
  for (const alias of picks.forms) add({ kind: 'form', alias })
  for (const alias of picks.workflows) add({ kind: 'workflow', alias })
  for (const alias of picks.userGroups) add({ kind: 'userGroup', alias })
  for (const alias of picks.workflows) {
    const workflow = (set.workflows ?? []).find(
      (w) => w.alias.toLowerCase() === alias.toLowerCase(),
    )
    if (!workflow) continue
    const by = { kind: 'workflow' as const, alias: workflow.alias, name: workflow.name }
    for (const type of workflow.appliesTo.contentTypes)
      add({ kind: 'documentType', alias: type, for: by })
    for (const stage of workflow.stages)
      for (const group of stage.approvers) add({ kind: 'userGroup', alias: group, for: by })
  }
  for (const alias of picks.forms) {
    const form = forms.find((f) => f.alias.toLowerCase() === alias.toLowerCase())
    if (!form || !['form', 'page', 'block'].includes(form.type.kind)) continue
    const by = { kind: 'form' as const, alias: form.alias, name: form.name }
    add({ kind: 'documentType', alias: form.type.alias, for: by })
  }
  return out
}

const FILE_KEY: Record<Exclude<SchemaPickKind, 'form'>, (alias: string) => string> = {
  workflow: (alias) => `workflow:${alias}`,
  userGroup: (alias) => `user-group:${alias}`,
  documentType: (alias) => alias,
}

const IMPORTED = /\bfrom\s*(['"])(\.(?:(?!\1)[^\n])+)\1/g

/** A form's file and every module of `components/` it reaches, but for the types they name. */
function formModules(componentsDir: string, file: string): string[] {
  const found = new Set<string>()
  const follow = (at: string) => {
    if (found.has(at) || at.endsWith(DEFINITION_EXTENSION)) return
    if (!at.startsWith(resolve(componentsDir) + sep) || !existsSync(at)) return
    found.add(at)
    for (const [, , from] of readFileSync(at, 'utf8').matchAll(IMPORTED))
      follow(resolve(dirname(at), from as string))
  }
  follow(resolve(componentsDir, file))
  return [...found]
}

/**
 * The site's own files for what is carried, at their `schema/` paths, or their `components/`
 * paths for a form or workflow, which is code (story 527).
 */
export function schemaPickFiles(
  loaded: Pick<LoadedSchema, 'files'>,
  forms: readonly SiteForm[],
  dirs: { schemaDir: string; componentsDir?: string },
  carried: readonly CarriedPick[],
  read: (file: string) => string = (file) => readFileSync(file, 'utf8'),
): BundleFile[] {
  const files = new Map<string, string>()
  const within = (dir: string | undefined, file: string) =>
    dir !== undefined && resolve(file).startsWith(resolve(dir) + sep)
      ? relative(resolve(dir), resolve(file)).split(sep).join('/')
      : undefined
  const add = (file: string) => {
    const inSchema = within(dirs.schemaDir, file)
    const inComponents = within(dirs.componentsDir, file)
    if (inSchema !== undefined) files.set(`schema/${inSchema}`, read(file))
    else if (inComponents !== undefined) files.set(`components/${inComponents}`, read(file))
  }
  for (const pick of carried) {
    if (pick.excluded) continue
    const form = pick.kind === 'form' && forms.find(({ alias }) => alias === pick.alias)
    const its =
      pick.kind !== 'form'
        ? [loaded.files.get(FILE_KEY[pick.kind](pick.alias))]
        : form && dirs.componentsDir
          ? formModules(dirs.componentsDir, form.file)
          : []
    for (const file of its) if (file) add(file)
  }
  return [...files].map(([path, text]) => ({ path, text }))
}
