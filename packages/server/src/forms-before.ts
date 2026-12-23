/**
 * Story 751: forms as sites wrote them before 0.109.0, each `<alias>.form.ts` under
 * `components/forms/`, and the code they ran in `handlers/`. A site still so is refused at start,
 * and `crombolo upgrade check --fix` converts it. docs/packaging-and-upgrades.md.
 */
import { join, sep } from 'node:path'
import { type Db, DictionaryRepository } from '@crombolo/data'
import { PublishedCache } from '@crombolo/render'
import { FORM_EXTENSION, FORMS_DIR } from '@crombolo/schema'
import { filesBelow } from './actions-before.ts'
import { createPublishedContentSource } from './adapters/documents.ts'
import type { CromboloConfig } from './config.ts'

/** The folder a form's own code was kept in, beside `components/`. */
export const HANDLERS_DIR = 'handlers'

/** The command that converts a site's forms. */
export const CONVERT_FORMS = 'crombolo upgrade check --fix'

/** What of the forms of before a site still has: each file, by its path from the site. */
export interface FormsBefore {
  forms: string[]
  handlers: string[]
}

type Dirs = Pick<CromboloConfig, 'siteDir' | 'componentsDir'>

const isNothing = (path: string) => path.endsWith('.gitkeep') || path.endsWith('.DS_Store')

export function formsBefore({ siteDir, componentsDir }: Dirs): FormsBefore {
  return {
    forms: filesBelow(join(componentsDir, FORMS_DIR), siteDir).filter((path) =>
      path.endsWith(FORM_EXTENSION),
    ),
    handlers: filesBelow(join(siteDir, HANDLERS_DIR), siteDir).filter((path) => !isNothing(path)),
  }
}

export const hasFormsBefore = ({ forms, handlers }: FormsBefore): boolean =>
  forms.length > 0 || handlers.length > 0

/** What is left, by name, for the refusal and the page that shows it. */
export const formsBeforeParts = ({ forms, handlers }: FormsBefore): string[] => [
  ...forms,
  ...handlers,
]

let allowed = false

/** For the tests of the forms of before, until story 752 removes both: nothing is refused. */
export const allowFormsBefore = (allow: boolean): void => {
  allowed = allow
}

/** Whether a site may still have them, as those tests' sites do. */
export const mayHoldFormsBefore = (): boolean => allowed

/** A site starting with forms as they were before. */
export class FormsBeforeError extends Error {
  constructor(readonly found: FormsBefore) {
    super(
      `Forms are components over a type and an action now, and this site still has ${formsBeforeParts(found).join(', ')}. Run \`${CONVERT_FORMS}\` to convert them; what it leaves, it says how to write.`,
    )
    this.name = 'FormsBeforeError'
  }
}

/** Refuses a site that still has forms as they were before. */
export function refuseFormsBefore(config: Dirs): void {
  if (allowed) return
  const found = formsBefore(config)
  if (hasFormsBefore(found)) throw new FormsBeforeError(found)
}

/**
 * Why files made on a release before are not taken: the first form's file among `paths`, or
 * undefined for none. `what` is what holds it: "This bundle".
 */
export function formsBeforeIn(what: string, paths: Iterable<string>): string | undefined {
  if (allowed) return undefined
  const found = [...paths].filter(
    (path) => path.endsWith(FORM_EXTENSION) && /(?:^|\/)forms\//.test(path.split(sep).join('/')),
  )
  return found.length === 0
    ? undefined
    : `${what} holds ${found.sort().join(', ')}, a form as it was written before 0.109.0. Upgrade the site it came from first, with \`${CONVERT_FORMS}\` there, and make it again.`
}

// ------------------------------------------------------------------ what the database holds

/** A run of a form's handler that has not finished. */
export interface WaitingHandlerRun {
  id: string
  form: string
  handler: string
  running: boolean
}

/** The runs of forms' handlers still waiting, oldest first: their code goes with the conversion. */
export async function waitingHandlerRuns(db: Db): Promise<WaitingHandlerRun[]> {
  const rows = await db.q
    .selectFrom('form_handler_run')
    .select(['id', 'form_alias', 'handler_name', 'state'])
    .where('state', 'in', ['pending', 'running'])
    .orderBy('create_date')
    .execute()
  return rows.map((row) => ({
    id: String(row.id).toLowerCase(),
    form: String(row.form_alias),
    handler: String(row.handler_name),
    running: row.state === 'running',
  }))
}

/** Each open workspace that changed a form, its component or a handler, with the files. */
export async function formChangesInWorkspaces(
  db: Db,
): Promise<Array<{ workspace: string; files: string[] }>> {
  const rows = await db.q
    .selectFrom('workspace_file as f')
    .innerJoin('workspace as w', 'w.id', 'f.workspace_id')
    .select(['w.name', 'f.path', 'f.base_hash', 'f.hash'])
    .where('w.state', '=', 'open')
    .where((eb) =>
      eb.or([
        eb('f.path', 'like', `components/${FORMS_DIR}/%`),
        eb('f.path', 'like', `${HANDLERS_DIR}/%`),
      ]),
    )
    .orderBy('w.name')
    .orderBy('f.path')
    .execute()
  const out = new Map<string, string[]>()
  for (const row of rows) {
    if ((row.base_hash ?? null) === (row.hash ?? null)) continue
    const name = String(row.name)
    out.set(name, [...(out.get(name) ?? []), String(row.path)])
  }
  return [...out].map(([workspace, files]) => ({ workspace, files }))
}

/** A Library form, and which of an editor's words any version of it has. */
export interface HeldLibraryForm {
  key: string
  name: string
  /** The form it is made from, by its key, or its alias. */
  formKey: string
  goesTo: boolean
  /** The addresses it has had, as they were written. */
  recipients: string[]
}

/** Every Library form, in the recycle bin or a workspace too, as each is converted. */
export async function heldLibraryForms(db: Db): Promise<HeldLibraryForm[]> {
  const rows = await db.q
    .selectFrom('content as c')
    .innerJoin('node as n', 'n.id', 'c.node_id')
    .innerJoin('content_type as ct', 'ct.node_id', 'c.content_type_id')
    .select(['n.id', 'n.unique_id', 'n.text', 'ct.form_key'])
    .where('ct.form_key', 'is not', null)
    .orderBy('n.text')
    .execute()
  if (rows.length === 0) return []
  const words = await db.q
    .selectFrom('property_value as v')
    .innerJoin('property_type as p', 'p.id', 'v.property_type_id')
    .innerJoin('content as c', 'c.node_id', 'v.node_id')
    .innerJoin('content_type as ct', 'ct.node_id', 'c.content_type_id')
    .select(['v.node_id', 'p.alias', 'v.varchar_value', 'v.text_value'])
    .where('ct.form_key', 'is not', null)
    .where('p.alias', 'in', ['redirectTo', 'recipients'])
    .execute()
  const said = (id: number, alias: string) => [
    ...new Set(
      words
        .filter((row) => Number(row.node_id) === id && row.alias === alias)
        .map((row) => String(row.varchar_value ?? row.text_value ?? '').trim())
        .filter(Boolean),
    ),
  ]
  return rows.map((row) => ({
    key: String(row.unique_id).toLowerCase(),
    name: row.text ?? '',
    formKey: String(row.form_key),
    goesTo: said(Number(row.id), 'redirectTo').length > 0,
    recipients: said(Number(row.id), 'recipients'),
  }))
}

/** What converting a site's forms reads of its database. */
export interface FormsBeforeHeld {
  workspaces: Array<{ workspace: string; files: string[] }>
  runs: WaitingHandlerRun[]
  library: HeldLibraryForm[]
  /** Whether a word is a dictionary item's name; undefined where that cannot be read. */
  items?: ReadonlySet<string>
  /** Each published page's address among `pages`, by its key. */
  addresses: ReadonlyMap<string, string>
}

/** Reads it; a table a release before had not made yet holds nothing. */
export async function readFormsBefore(db: Db, pages: readonly string[]): Promise<FormsBeforeHeld> {
  const tables = new Set(
    (await db.query<{ name: string }>(db.dialect.tableNames)).map(({ name }) => name),
  )
  const has = (...names: string[]) => names.every((name) => tables.has(name))
  const items = has('dictionary_item')
    ? await new DictionaryRepository(db).all().then(
        (all) => new Set(all.map((item) => item.name.toLowerCase())),
        () => undefined,
      )
    : undefined
  const addresses = new Map<string, string>()
  if (pages.length > 0 && has('document', 'property_value')) {
    const cache = new PublishedCache(createPublishedContentSource(db))
    for (const key of pages) {
      const url = (await cache.byKey(key))?.url
      if (url) addresses.set(key, url)
    }
  }
  return {
    workspaces: has('workspace_file') ? await formChangesInWorkspaces(db) : [],
    runs: has('form_handler_run') ? await waitingHandlerRuns(db) : [],
    library: has('content_type', 'property_value') ? await heldLibraryForms(db) : [],
    ...(items ? { items } : {}),
    addresses,
  }
}
