/**
 * What the form commands share (story 251): a form by its alias, and what uses it on this site.
 */
import { existsSync } from 'node:fs'
import { basename } from 'node:path'
import type { SiteForm, SiteForms } from '@crombolo/core'
import {
  connect,
  type Db,
  FormEntryRepository,
  listFormElements,
  ObjectTypes,
} from '@crombolo/data'
import { siteFormsIn } from '@crombolo/schema'
import { bootstrapDatabase, type CromboloConfig, readingWorkspaceFiles } from '@crombolo/server'
import { CliError } from '../errors.ts'
import { workspaceUnopened } from './in-workspace.ts'
import { loadTypes } from './types.ts'

/** The site's forms, and what is wrong with any that cannot be read. */
export const siteForms = (config: CromboloConfig): SiteForms =>
  siteFormsIn(config.componentsDir, () => loadTypes(config).set)

/** The form of an alias; one that cannot be read is refused, saying why. */
export function formOf(config: CromboloConfig, alias: string): SiteForm {
  const said = siteForms(config)
  const same = (one: string) => one.toLowerCase() === alias.toLowerCase()
  const problem = said.problems.find((one) => same(basename(one.file, '.tsx')))
  if (problem)
    throw new CliError('refused', `components/${problem.file}:${problem.line}: ${problem.message}`)
  const form = said.forms.find((one) => same(one.alias))
  if (!form)
    throw new CliError('not_found', `The site has no form called "${alias}".`, {
      hint: '`crombolo forms list` lists them.',
    })
  return form
}

/** What uses a form on this site, in its own picker or by a Library element that shows it. */
export interface FormUsage {
  pages: number
  /** The Library's elements that show it. */
  elements: number
  /** Story 243: the entries it holds, spam left out. */
  entries: number
}

async function usageIn(
  db: Db,
  form: Pick<SiteForm, 'key' | 'alias'>,
  workspace?: number,
): Promise<FormUsage> {
  const t = db.dialect.boolValue(true) as boolean
  const f = db.dialect.boolValue(false) as boolean
  const id = (form.key ?? form.alias).toLowerCase()
  const elements = (await listFormElements(db)).filter((one) => one.form.toLowerCase() === id)
  const ids = [id, ...elements.map(({ key }) => key)]
  const picked = await db.q
    .selectFrom('property_value as pv')
    .innerJoin('property_type as pt', 'pt.id', 'pv.property_type_id')
    .innerJoin('data_type as dt', 'dt.node_id', 'pt.data_type_id')
    .innerJoin('node as n', 'n.id', 'pv.node_id')
    .select((eb) => eb.fn.count<number>('pv.node_id').distinct().as('n'))
    .where('dt.editor_alias', '=', 'Crombolo.FormPicker')
    .where('n.trashed', '=', f)
    .where('n.node_object_type', 'in', [
      ObjectTypes.Document,
      ...(workspace === undefined ? [] : [ObjectTypes.WorkspaceDocument]),
    ])
    .where((eb) => {
      const main = eb('pv.is_current', '=', t)
      if (workspace === undefined) return main
      // As the workspace has it: its latest value over Main's, without the pages it deletes.
      const later = eb
        .selectFrom('property_value as own')
        .select('own.id')
        .whereRef('own.node_id', '=', 'pv.node_id')
        .whereRef('own.property_type_id', '=', 'pv.property_type_id')
        .where('own.workspace_id', '=', workspace)
        .where((w) =>
          w.and([
            w(
              w.fn.coalesce('own.language_id', w.lit(0)),
              '=',
              w.fn.coalesce('pv.language_id', w.lit(0)),
            ),
            w(w.fn.coalesce('own.segment', w.val('')), '=', w.fn.coalesce('pv.segment', w.val(''))),
            w(
              w.fn.coalesce('own.environment', w.val('')),
              '=',
              w.fn.coalesce('pv.environment', w.val('')),
            ),
          ]),
        )
        .where((w) => w.or([w('pv.workspace_id', 'is', null), w('own.id', '>', w.ref('pv.id'))]))
      const gone = eb
        .selectFrom('workspace_pending as wp')
        .innerJoin('node as g', 'g.id', 'wp.node_id')
        .select('wp.id')
        .where('wp.workspace_id', '=', workspace)
        .where('wp.kind', 'in', ['trash', 'delete'])
        .where((w) =>
          w.or([w('g.id', '=', w.ref('n.id')), w('n.path', 'like', w('g.path', '||', ',%'))]),
        )
      return eb.and([
        eb.or([main, eb('pv.workspace_id', '=', workspace)]),
        eb.not(eb.exists(later)),
        eb.not(eb.exists(gone)),
      ])
    })
    .where((eb) => {
      const quoted = ids.map((value) => JSON.stringify(value))
      return eb.or(
        (['pv.varchar_value', 'pv.text_value'] as const).flatMap((column) => [
          eb(eb.fn('lower', [column]), 'in', ids),
          eb(eb.fn('lower', [column]), 'in', quoted),
        ]),
      )
    })
    .execute()
  const entries = await new FormEntryRepository(db).count(form.key ?? form.alias)
  return { pages: Number(picked[0]?.n ?? 0), elements: elements.length, entries }
}

/** What uses the form, or undefined when the site has no database to say. Never creates one. */
export async function formUsage(
  config: CromboloConfig,
  form: Pick<SiteForm, 'key' | 'alias'>,
  workspace?: number,
): Promise<FormUsage | undefined> {
  if (
    config.dialect === 'sqlite' &&
    config.sqliteFile !== ':memory:' &&
    !existsSync(config.sqliteFile)
  )
    return undefined
  let db: Db
  try {
    db = await connect({ dialect: config.dialect, file: config.sqliteFile })
  } catch {
    return undefined
  }
  try {
    return await usageIn(db, form, workspace)
  } catch {
    return undefined
  } finally {
    await db.close()
  }
}

/**
 * The site's files a form command reads: with `--workspace`, those of the open workspace it
 * names. One still to be opened, by the command's own write, has Main's.
 */
export async function withFilesWhere<T>(
  config: CromboloConfig,
  named: string | undefined,
  use: (own: CromboloConfig, workspace?: number) => Promise<T>,
): Promise<T> {
  if (named === undefined) return use(config)
  const { db } = await bootstrapDatabase(config)
  try {
    const { workspace } = await workspaceUnopened(db, config, named)
    if (!workspace) return await use(config)
    return await readingWorkspaceFiles(db, config, workspace, (own) => use(own, workspace.id))
  } finally {
    await db.close()
  }
}
