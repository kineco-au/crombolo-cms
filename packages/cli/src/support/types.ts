/** What the `types` commands share: loading `schema/`, applying it, and the upgrade check. */
import { existsSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import {
  allSchemaStates,
  type Db,
  groupLosingSays,
  openPageRequestSays,
  type PagesOfOneName,
} from '@crombolo/data'
import {
  allProperties,
  hashSchemaSet,
  type LoadedSchema,
  loadSchemaDirectory,
  type SchemaSet,
  type SyncReport,
  storedByEarlier,
  type ValueMigration,
  validateSchemaSet,
} from '@crombolo/schema'
import {
  bootstrapDatabase,
  type CromboloConfig,
  finishPublishes,
  reconcileSiteFiles,
  serversToRestart,
  siteFileSourceFor,
  syncSchemaDirectory,
  type TimeOff,
  unopenedSays,
  webhookFileLeftSays,
} from '@crombolo/server'
import { CliError } from '../errors.ts'
import * as ops from '../operations/commands.ts'
import { describeSync, notApplied, printFindings, printProblems, problemsOf } from './describe.ts'
import { setupFileEdit } from './setup-edit.ts'
import type { Io } from './site.ts'
import { withExisting } from './site-definitions.ts'
import { loadWithFormsBefore } from './upgrade-forms/read-form-file.ts'

export const loadTypes = (config: CromboloConfig) =>
  loadSchemaDirectory(config.schemaDir, {
    componentsDir: config.componentsDir,
  })

export function needSchemaDir(config: CromboloConfig): void {
  if (!existsSync(config.schemaDir))
    throw new CliError('not_found', 'There is no crombolo site here.', {
      hint: "Run this in a site's directory, or `crombolo init` to set one up.",
    })
}

export function refuseProblems(
  problems: SyncReport['problems'],
  schemaDir: string,
  message?: string,
): void {
  if (problems.length > 0)
    throw new CliError(
      'refused',
      message ?? `The site's definitions have ${problems.length} problem(s).`,
      { details: problemsOf(problems, schemaDir) },
    )
}

/**
 * Refuses what a new file alone gets wrong (an alias that names nothing),
 * before it is written: `set` has the new file in it, and `file` is its
 * name without the extension.
 */
export function refuseOwnProblems(set: SchemaSet, file: string, schemaDir: string): void {
  refuseProblems(
    validateSchemaSet(set).filter((p) => p.file === file || p.file.startsWith(`${file}.`)),
    schemaDir,
    'Nothing was changed: the site would not accept it.',
  )
}

/** Among what a command answers that applies the site's definitions here. */
export const serversField = {
  name: 'servers',
  type: 'array',
  items: { type: 'string' },
  description: 'the running servers that take the change only once they are restarted',
} as const

/** Names the servers that what was just applied leaves waiting for a restart (story 1109). */
export async function sayToRestart(io: Io, db: Db, named: readonly string[] = []) {
  const servers = (await serversToRestart(db)).filter(({ nodeId }) => !named.includes(nodeId))
  if (servers.length > 0)
    io.say(
      `Restart these servers: ${servers.map(({ nodeId, role }) => (role ? `${nodeId} (${role})` : nodeId)).join(', ')}`,
    )
  return servers.map(({ nodeId }) => nodeId)
}

/** Brings the list of the site's files to this folder, as a start-up does (story 493). */
export async function recordFiles(io: Io, db: Db, config: CromboloConfig): Promise<void> {
  const { differences, pendingRun } = await reconcileSiteFiles(
    db,
    await siteFileSourceFor(db, config),
    { by: config.nodeId, start: true },
  )
  if (differences.length > 0)
    io.say(
      pendingRun
        ? `  recorded ${differences.length} file(s) with the import that brought them`
        : `  recorded ${differences.length} file(s) changed outside the back office`,
    )
}

/**
 * Applies `schema/` as a boot or a deploy step would, and reports what it did, with the servers it
 * leaves waiting for a restart.
 */
export async function applySchema(
  io: Io,
  config: CromboloConfig,
  options: { forceRetireTypes?: boolean } = {},
): Promise<SyncReport & { servers: string[] }> {
  const { db } = await bootstrapDatabase(config)
  try {
    await finishPublishes(db, config)
    const report = await syncSchemaDirectory(
      db,
      config,
      { nodeId: config.nodeId, revision: config.schemaRevision },
      options,
    )
    const problems = problemsOf(report.problems, config.schemaDir)
    if (problems.length > 0) printProblems(io, problems)
    io.say(`  schema   ${describeSync(report)}`)
    if (report.action === 'refused')
      throw new CliError('refused', notApplied(report), {
        details: problems,
      })
    if (report.action !== 'skipped-older') await recordFiles(io, db, config)
    return { ...report, servers: report.action === 'applied' ? await sayToRestart(io, db) : [] }
  } finally {
    await db.close()
  }
}

/**
 * The pull-request rules: migrations well-formed, nothing the database needs.
 * Keys are not required: sync derives them (story 161).
 */
export function staticProblems(
  loaded: ReturnType<typeof loadSchemaDirectory>,
  migrations: ValueMigration[],
): string[] {
  const problems: string[] = []
  for (const m of migrations) {
    const type = loaded.set.contentTypes.find((t) => t.alias === m.from.type)
    if (!type) {
      problems.push(`migration ${m.id}: no content type "${m.from.type}"`)
      continue
    }
    for (const target of m.to)
      if (!allProperties(type).some((p) => p.alias === target.property))
        problems.push(
          `migration ${m.id}: "${m.from.type}" has no property "${target.property}" to write to`,
        )
  }
  return problems
}

/** `--set type.property=value`, repeatable: a value for a new mandatory property. */
export function parseSet(pairs: readonly string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const pair of pairs) {
    const eq = pair.indexOf('=')
    if (eq < 0) throw new CliError('usage', `--set wants <type>.<property>=<value>, not "${pair}".`)
    const raw = pair.slice(eq + 1)
    let value: unknown = raw
    try {
      value = JSON.parse(raw)
    } catch {}
    out[pair.slice(0, eq)] = value
  }
  return out
}

/** Story 739: pages of one name beside each other, for their owner to rename one. Pure. */
export const sameNameSays = ({ name, culture, place, pages }: PagesOfOneName): string =>
  `${pages.length} pages ${place === '/' ? 'at the top level' : `under ${place}`} are called "${name}"${culture ? ` in ${culture}` : ''}: rename one of them (${pages.join(', ')})`

/** Story 1121: what the upgrade does with the drafts in Main. */
export const draftsMoveSays = ({ drafts, workspaces }: { drafts: number; workspaces: number }) =>
  `the upgrade moves ${drafts === 1 ? '1 draft' : `${drafts} drafts`} in Main into ${workspaces === 1 ? '1 workspace' : `${workspaces} workspaces, one for each person`}`

/** Story 1122: what the upgrade does with the times pages have of their own. */
export const timesMoveSays = (scheduled: number) =>
  `the upgrade makes ${scheduled === 1 ? '1 scheduled change' : `${scheduled} scheduled changes`} of the times pages and Library items have`

export const timeOffSays = ({ name, does, at, workspace }: TimeOff) =>
  `"${name}"${workspace ? ` in the workspace "${workspace.name}"` : ''} was to ${does === 'publish' ? 'go live' : 'come down'} on ${at.toISOString().slice(0, 16).replace('T', ' ')} UTC`

/** A time as a command's result has it. */
export const timeOffRow = ({ key, name, does, at, workspace }: TimeOff) => ({
  key,
  name,
  does,
  at: at.toISOString(),
  workspace: workspace?.name ?? null,
})

export const timesOffField = (description: string) => ({
  name: 'timesOff',
  type: 'array' as const,
  description,
  items: {
    type: 'object' as const,
    fields: [
      { name: 'key', type: 'string' as const },
      { name: 'name', type: 'string' as const },
      { name: 'does', type: 'string' as const, enum: ['publish', 'unpublish'] },
      { name: 'at', type: 'string' as const },
      { name: 'workspace', type: 'string' as const, nullable: true as const },
    ],
  },
})

/** What the deployed `schema/` would do to this database's data: the check an upgrade runs. */
export async function upgradeCheck(io: Io, config: CromboloConfig, set: Record<string, unknown>) {
  const report = await ops.upgradeCheck(config, { set })
  for (const bundle of report.bundles)
    if (bundle.pending.length > 0)
      io.say(
        `  bundle   ${bundle.id}: ${bundle.pending.map((step) => `${step.name} (${step.kind})`).join(', ')}`,
      )
  printFindings(io, report)
  for (const held of report.deprecated)
    io.say(
      `  deprecated  the group "${held.group}" names ${held.permission}, which nothing checks; it goes in ${held.goesIn}`,
    )
  for (const held of report.groupsLosing) io.say(`  group    ${groupLosingSays(held)}`)
  for (const rule of report.ciWithoutGroup)
    io.say(
      `  ci  the CI rule "${rule.name}" (${rule.repository}) may apply changes but acts as no group: its changes are refused until \`crombolo remote trust groups\` gives it one`,
    )
  for (const open of report.perPageRequests)
    io.say(
      `  approval  ${openPageRequestSays(open)}: approve, send back or withdraw it on the release before, then upgrade`,
    )
  for (const held of report.workflowChanges)
    io.say(
      `  workflows  the workspace "${held.workspace}" changes ${held.files.join(', ')}: the upgrade takes its changes out, since workflows are set in Main`,
    )
  for (const held of report.nowLive)
    io.say(
      `  workspace  ${held.pages.length === 1 ? '1 page now goes' : `${held.pages.length} pages now go`} live with "${held.workspace}": ${held.pages.join(', ')}`,
    )
  if (report.drafts.drafts > 0) io.say(`  drafts   ${draftsMoveSays(report.drafts)}`)
  if (report.drafts.scheduled > 0) io.say(`  times    ${timesMoveSays(report.drafts.scheduled)}`)
  for (const time of report.drafts.timesOff)
    io.say(`  times    ${timeOffSays(time)}: the upgrade takes the time off, and tells its owner`)
  for (const held of report.webhookChanges)
    io.say(
      `  webhooks  the workspace "${held.workspace}" changes ${held.files.join(', ')}: the upgrade takes its changes out, since a webhook is made on each environment`,
    )
  for (const { webhook, was, now } of report.webhookEvents)
    io.say(`  webhooks  "${webhook}" is called for ${was}: the upgrade moves it to ${now}`)
  for (const file of report.webhookFiles) io.say(`  webhooks  ${webhookFileLeftSays(file)}`)
  for (const held of report.sameNames) io.say(`  names    ${sameNameSays(held)}`)
  for (const number of report.filesLeft)
    io.say(
      `  workspace  files are left of a workspace that is gone (number ${number}): nothing uses them`,
    )
  for (const held of report.unopened) io.say(`  secrets  ${unopenedSays(held)}`)
  if (report.recycleBin) {
    const { items, changed, from } = report.recycleBin
    const day = from.slice(0, 10)
    if (changed > 0)
      io.say(
        changed === 1
          ? '  bin      1 item was changed while in the recycle bin. If you restore it, you get the changed version.'
          : `  bin      ${changed} items were changed while in the recycle bin. If you restore them, you get the changed version.`,
      )
    io.say(
      items === 1
        ? `  bin      1 item is in the recycle bin. It will be deleted permanently from ${day}. Restore it if you want to keep it, or set CROMBOLO_RECYCLE_BIN_DAYS=0.`
        : `  bin      ${items} items are in the recycle bin. They will be deleted permanently from ${day}. Restore what you want to keep, or set CROMBOLO_RECYCLE_BIN_DAYS=0 to keep them all.`,
    )
  }
  if (!report.siteChecked)
    io.say(
      'The site schema is checked once the framework migrations have run (`crombolo upgrade`).',
    )
  return report
}

/** The next minor version: `1.0.0` to `1.1.0`, `2` to `2.1`. */
export function nextMinor(version: string): string {
  const parts = version.split('.').map((part) => Number(part) || 0)
  while (parts.length < 2) parts.push(0)
  return parts.map((part, i) => (i === 1 ? part + 1 : i > 1 ? 0 : part)).join('.')
}

/**
 * Raises the definitions' version a minor step in the site's files, where this version was
 * applied here with others (story 751), or with what the files no longer say (story 854): a site
 * in production refuses one version of two.
 */
export async function raiseVersion(
  io: Io,
  config: CromboloConfig,
  { dropped = false } = {},
): Promise<void> {
  const loaded = loadWithFormsBefore(config)
  if (loaded.problems.length > 0) return
  const { version } = loaded.set
  const first = await withExisting(config, async (db) =>
    (await allSchemaStates(db)).find((s) => s.version === version && s.status === 'current'),
  )
  const hash = hashSchemaSet(loaded.set)
  if (!dropped && (!first?.hash || first.hash === hash)) return
  const next = nextMinor(version)
  await writeVersion(config, loaded, next)
  io.say(`  version  ${version} → ${next} in schema/schema.ts: the definitions changed`)
}

async function writeVersion(config: CromboloConfig, loaded: LoadedSchema, version: string) {
  const edit = setupFileEdit(config, loaded, {
    kind: 'site',
    settings: {
      version,
      ...(loaded.set.urls ? { urls: loaded.set.urls } : {}),
      ...(loaded.set.environments ? { environments: loaded.set.environments } : {}),
      ...(loaded.set.upgradedFrom ? { upgradedFrom: loaded.set.upgradedFrom } : {}),
    },
  })
  await writeFile(edit.file, edit.next)
}

/**
 * Raises the definitions' version a minor step when they changed since this
 * version was first applied here, and applies it (story 252). A site that
 * ships the same version with different definitions is refused in production,
 * so a bundle or push carries a new one; the database's history shows whether
 * one is needed.
 */
export async function raiseVersionIfChanged(
  io: Io,
  config: CromboloConfig,
): Promise<{ version: string; servers: string[] } | undefined> {
  const loaded = loadTypes(config)
  if (loaded.problems.length > 0) return undefined
  const { version } = loaded.set
  const first = await withExisting(config, async (db) =>
    (await allSchemaStates(db)).find((s) => s.version === version && s.status === 'current'),
  )
  const hash = hashSchemaSet(loaded.set)
  if (!first?.hash || first.hash === hash || storedByEarlier(first.hash, loaded, hash))
    return undefined
  const next = nextMinor(version)
  const edit = setupFileEdit(config, loaded, {
    kind: 'site',
    settings: {
      version: next,
      ...(loaded.set.urls ? { urls: loaded.set.urls } : {}),
      ...(loaded.set.environments ? { environments: loaded.set.environments } : {}),
    },
  })
  await writeFile(edit.file, edit.next)
  io.say(`  version  ${version} → ${next}: the definitions changed since ${version}`)
  const { servers } = await applySchema(io, config)
  return { version: next, servers }
}
