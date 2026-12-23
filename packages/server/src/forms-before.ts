/**
 * Story 751: forms as sites wrote them before 0.109.0, each `<alias>.form.ts` under
 * `components/forms/`, and the code they ran in `handlers/`. A site still so is refused at start,
 * and `crombolo upgrade check --fix` converts it. docs/packaging-and-upgrades.md.
 */
import { join } from 'node:path'
import { CONVERT_FORMS, FORM_PAGE_FIELD, mayHoldFormsBefore } from '@crombolo/core'
import { type Db, DictionaryRepository } from '@crombolo/data'
import { escapeHtml, PublishedCache } from '@crombolo/render'
import { FORM_EXTENSION, FORMS_DIR } from '@crombolo/schema'
import { filesBelow } from './actions-before.ts'
import { createPublishedContentSource } from './adapters/documents.ts'
import type { CromboloConfig } from './config.ts'
import { wantsJson } from './form-submit.ts'

/** The folder a form's own code was kept in, beside `components/`. */
export const HANDLERS_DIR = 'handlers'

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
  if (mayHoldFormsBefore()) return
  const found = formsBefore(config)
  if (hasFormsBefore(found)) throw new FormsBeforeError(found)
}

// ------------------------------------------------------------------ a page still open

const CHANGED = 'This page has changed since you opened it. Load it again to send your form.'

/**
 * What a post to where the forms of before were sent is answered: nothing is run or kept. A
 * browser is given a link to the page; a script, the words where it shows a form's errors, but for
 * one page's check, which goes on to be told so as the whole is sent.
 */
export async function pageHasChanged(request: Request): Promise<Response> {
  const headers = { 'cache-control': 'no-store' }
  if (wantsJson(request)) {
    const step = await request.formData().then(
      (data) => data.has(FORM_PAGE_FIELD),
      () => false,
    )
    return Response.json(
      { ok: false, error: CHANGED, ...(step ? {} : { errors: [{ field: '', message: CHANGED }] }) },
      { status: 410, headers },
    )
  }
  const page = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>This page has changed</title></head>
<body><main><p>${CHANGED}</p><p><a href="${escapeHtml(pageOf(request))}">Load the page again</a></p></main></body>
</html>
`
  return new Response(page, {
    status: 410,
    headers: { ...headers, 'content-type': 'text/html; charset=utf-8' },
  })
}

/** The page of this site a post came from, by its address here. */
function pageOf(request: Request): string {
  const referer = request.headers.get('referer') ?? ''
  if (!URL.canParse(referer)) return '/'
  const { pathname, search } = new URL(referer)
  return `/${pathname.replace(/^\/+/, '')}${search}`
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
        eb('f.path', 'like', `site/${HANDLERS_DIR}/%`),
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

/** A Library form. */
export interface HeldLibraryForm {
  key: string
  name: string
  /** The form it is made from, by its key, or its alias. */
  formKey: string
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
    .select(['v.node_id', 'v.varchar_value', 'v.text_value'])
    .where('ct.form_key', 'is not', null)
    .where('p.alias', '=', 'recipients')
    .execute()
  const said = (id: number) => [
    ...new Set(
      words
        .filter((row) => Number(row.node_id) === id)
        .map((row) => String(row.varchar_value ?? row.text_value ?? '').trim())
        .filter(Boolean),
    ),
  ]
  return rows.map((row) => ({
    key: String(row.unique_id).toLowerCase(),
    name: row.text ?? '',
    formKey: String(row.form_key),
    recipients: said(Number(row.id)),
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
