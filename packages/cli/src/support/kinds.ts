/**
 * Story 684: a command that changes types and code or settings in this site's files, held by
 * a workflow naming their kind as the server holds them: refused in Main, naming the workflow,
 * unless an administrator gives a reason; with `--workspace <name>` written into that workspace.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative } from 'node:path'
import type { Db, Workspace } from '@crombolo/data'
import {
  bootstrapDatabase,
  type CromboloConfig,
  DefinitionsRefused,
  EditRefused,
  editInWorkspace,
  fileItem,
  type KindItem,
  kindCoveredInMain,
  MainMovedOn,
  recordAudit,
  recordKindPassed,
  type SettingAsked,
  saveSettingAsked,
  siteFilesInTheWay,
} from '@crombolo/server'
import { CliError } from '../errors.ts'
import { commandActorName } from '../operations/commands.ts'
import { acceptFlag } from './accept.ts'
import { commandActor, signedIn } from './acting.ts'
import { fileAudit } from './file-audit.ts'
import { goneFlags } from './gone-flags.ts'
import {
  askerHere,
  changeFlags,
  heldIn,
  reasonFlag,
  refusalWords,
  withoutApprovalFlag,
  workspaceHere,
} from './in-workspace.ts'
import { asCliError } from './refusals.ts'
import { inMain, type TypesConfig } from './workspace-types.ts'

/** The flags a command changing media, types and code or settings takes (story 684). */
export const kindFlags = {
  ...changeFlags,
  accept: acceptFlag,
  ...goneFlags('without-approval', 'reason'),
}

/** The flags of a change no workspace holds, made in Main at once: a member type's, say. */
export const inMainFlags = {
  accept: acceptFlag,
  'without-approval': withoutApprovalFlag,
  reason: reasonFlag,
}

/** What a command asks of a change's place: a workspace, or Main without approval. */
export interface KindFlags {
  workspace?: string
  'without-approval'?: boolean
  reason?: string
}

/** A file a change writes; null removes it. */
interface Written {
  file: string
  next: string | null
}

/** A file's key in the site, as a workspace and a workflow's kind read it. */
export function siteKey(config: CromboloConfig, file: string): string {
  const areas: Array<[string, string]> = [
    ['schema/', config.schemaDir],
    ['components/', config.componentsDir],
    ['stylesheets/', config.stylesheetsDir],
    ['scripts/', config.scriptsDir],
  ]
  for (const [prefix, dir] of areas) {
    const inside = relative(dir, file)
    if (!inside.startsWith('..') && !isAbsolute(inside))
      return `${prefix}${inside.replaceAll('\\', '/')}`
  }
  return relative(config.siteDir, file).replaceAll('\\', '/')
}

/** The items of a kind these files are, as their writes read. */
function itemsOf(config: CromboloConfig, files: readonly Written[]): KindItem[] {
  return files.flatMap(({ file, next }) => {
    const item = fileItem(
      siteKey(config, file),
      next === null ? 'delete' : existsSync(file) ? 'change' : 'make',
    )
    return item ? [item] : []
  })
}

/** Whether the site keeps any workflow, so that one might name a kind: none needs no database. */
const mainGated = (config: CromboloConfig): boolean => {
  if (config.mainWorkspaceOnly === true) return true
  const dir = join(config.componentsDir, 'workflows')
  return existsSync(dir) && readdirSync(dir, { recursive: true }).length > 0
}

/** Refused, naming what and when, where these are in the way of a scheduled workspace (story 789). */
export const askOfFiles = (config: CromboloConfig, files: readonly Written[]): Promise<void> =>
  siteFilesInTheWay(
    config,
    files.map(({ file, next }) => ({
      path: siteKey(config, file),
      before: existsSync(file) ? readFileSync(file, 'utf8') : null,
      after: next,
    })),
  )

/** Why a workspace did not take an edit, as the command line says it. */
function editRefused(error: unknown, workspace: Workspace): unknown {
  if (error instanceof DefinitionsRefused)
    return new CliError('refused', 'Nothing was changed: the site would not accept it.', {
      details: [...error.problems],
    })
  if (error instanceof MainMovedOn)
    return new CliError('conflict', `Nothing was changed. ${error.message}`, {
      hint: `Run \`crombolo workspace update "${workspace.name}"\` first.`,
    })
  if (!(error instanceof EditRefused)) return error
  return error.why === 'made'
    ? new CliError('conflict', error.message)
    : new CliError('refused', `Nothing was changed. ${error.message}`, {
        hint: `Settle it with \`crombolo workspace update "${workspace.name}" ${error.path}\` first.`,
      })
}

/** Where a change to these files goes. */
export type KindPlace = { workspace: Workspace } | { main: true; after?: () => Promise<void> }

/**
 * Where a change to these files goes: into the workspace `--workspace` names, written there
 * now; or Main, where a workflow naming their kind refuses it unless an administrator gives a
 * reason, recorded once the change is made (`after`). With `audited`, one a workspace takes is in the audit log.
 */
export async function placeForFiles(
  config: TypesConfig,
  files: readonly Written[],
  flags: KindFlags,
  { audited = false } = {},
): Promise<KindPlace> {
  const items = itemsOf(config, files)
  if (flags.workspace === undefined) await askOfFiles(config, files)
  if (flags.workspace === undefined && (items.length === 0 || !mainGated(config)))
    return { main: true }
  const actor = commandActor({
    withoutApproval: flags['without-approval'],
    ...(flags.reason !== undefined ? { reason: flags.reason } : {}),
  })
  const { db } = await bootstrapDatabase(config.main ?? config)
  let open = true
  try {
    const workspace =
      flags.workspace === undefined
        ? undefined
        : await workspaceHere(db, config.main ?? config, flags.workspace)
    if (workspace) {
      const textOf = (file: string) => (existsSync(file) ? readFileSync(file, 'utf8') : null)
      const edits = files.map(({ file, next }) => ({
        key: siteKey(config, file),
        main: textOf(inMain(config, file)),
        from: textOf(file),
        next,
      }))
      await editInWorkspace(db, config.main ?? config, workspace, edits).catch((error: unknown) => {
        throw editRefused(error, workspace)
      })
      const by = signedIn()
      if (audited)
        await recordAudit(
          db,
          edits.map(({ key, from, next }) => ({
            ...fileAudit(key, from, next, workspace.name),
            source: 'cli',
            ...(by ? { userKey: by.key } : {}),
            userName: by?.name ?? commandActorName(),
          })),
        )
      return { workspace }
    }
    if (flags.workspace !== undefined) await askOfFiles(config, files)
    const verdict = await kindCoveredInMain(db, actor, items, {
      on: config.publishWithoutApproval !== false,
      workspaceOnly: config.mainWorkspaceOnly === true,
    })
    if (!verdict) return { main: true }
    if ('refusal' in verdict)
      throw new CliError('refused', refusalWords(verdict.refusal), {
        hint: 'Nothing was changed.',
      })
    open = false
    return {
      main: true,
      after: async () => {
        try {
          await recordKindPassed(db, actor, verdict.passed)
        } finally {
          await db.close()
        }
      },
    }
  } finally {
    if (open) await db.close()
  }
}

/**
 * One file written where its change goes: into the workspace `--workspace` names, or Main as
 * `placeForFiles` allows. Answers the workspace that holds it, or undefined for Main.
 */
export async function writeFileWhere(
  io: { say(text: string): void },
  config: TypesConfig,
  file: string,
  text: string | null,
  flags: KindFlags,
): Promise<Workspace | undefined> {
  const place = await placeForFiles(config, [{ file, next: text }], flags, { audited: true })
  if ('workspace' in place) {
    io.say(heldIn(place.workspace))
    return place.workspace
  }
  if (text === null) await rm(file, { force: true })
  else {
    await mkdir(dirname(file), { recursive: true })
    await writeFile(file, text)
  }
  await place.after?.()
  return undefined
}

/**
 * A Settings value saved where its change goes (story 684): in the workspace `--workspace`
 * names, run as a request naming it is; or Main, where a workflow naming settings refuses it
 * unless an administrator gives a reason.
 */
export async function settingWhere<T>(
  db: Db,
  config: CromboloConfig,
  flags: KindFlags,
  item: { key: string; name: string },
  save: () => Promise<T>,
): Promise<{ value: T; workspace?: Workspace }> {
  try {
    return await saveSettingAsked(db, config, settingAsked(db, config, flags), item, save)
  } catch (error) {
    throw asCliError(error)
  }
}

/** A Settings change as whoever is at this command line asks for it. */
export const settingAsked = (db: Db, config: CromboloConfig, flags: KindFlags): SettingAsked => ({
  ...(flags.workspace !== undefined ? { workspace: flags.workspace } : {}),
  asker: askerHere(db, config),
  actor: commandActor({
    withoutApproval: flags['without-approval'],
    ...(flags.reason !== undefined ? { reason: flags.reason } : {}),
  }),
  gated: mainGated(config),
})

/**
 * Story 684: a change to Main of items of a kind, asked of the workflows naming it: refused,
 * naming the workflow, unless an administrator gives a reason; answers what records a change an
 * administrator made past them once it is made.
 */
export async function gateMain(
  db: Db,
  config: CromboloConfig,
  flags: KindFlags,
  items: readonly KindItem[],
): Promise<() => Promise<void>> {
  const actor = commandActor({
    withoutApproval: flags['without-approval'],
    ...(flags.reason !== undefined ? { reason: flags.reason } : {}),
  })
  const verdict = mainGated(config)
    ? await kindCoveredInMain(db, actor, items, {
        on: config.publishWithoutApproval !== false,
        workspaceOnly: config.mainWorkspaceOnly === true,
      })
    : undefined
  if (verdict && 'refusal' in verdict)
    throw new CliError('refused', refusalWords(verdict.refusal), { hint: 'Nothing was changed.' })
  return async () => {
    if (verdict) await recordKindPassed(db, actor, verdict.passed)
  }
}
