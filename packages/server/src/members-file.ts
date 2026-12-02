/**
 * Story 477: a site's members in a file of their own. `members export` writes member groups
 * and members, sealed, in the site file's format marked `members`; `members import` is the
 * only thing that applies one, creating by default and updating only when asked. Its runs
 * are kept with the imports, as kind `members`, so they revert as people always have, and
 * neither `site runs` nor the Changes dashboard lists them.
 */
import { rename, rm } from 'node:fs/promises'
import {
  ContentTypeRepository,
  currentSchemaState,
  type Db,
  type Finding,
  type TransferRun,
  TransferRunRepository,
} from '@crombolo/data'
import {
  applyPeople,
  type BundlePackageInfo,
  bundleIdFor,
  bundleIntegrity,
  bundlePackageJson,
  exportBundle,
  exportPeople,
  MANIFEST_FILE,
  membersFilePeople,
  type NodeResolutions,
  newSeal,
  notAMembersFile,
  packageIdentity,
  packageNameFor,
  planPeople,
  planStreamedBundle,
  type Resolution,
  type RevertResult,
  revertRun,
  writeManifest,
} from '@crombolo/transfer'
import { recordAudit } from './adapters/audit.ts'
import { CommandError, readBundle } from './bundle-install.ts'
import { type CromboloConfig, VERSION } from './config.ts'
import type { EmailPort } from './email.ts'
import { siteEmail } from './email-settings.ts'
import { createMemberResetLinks } from './member-reset.ts'
import { TarballWriter } from './tar.ts'

/** The kind a members file's runs are kept under. */
export const MEMBERS_RUN_KIND = 'members'

/** Story 444: why a site whose members another site holds moves none. Pure. */
export const membersHeldElsewhere = (source: string) =>
  `This site holds no members: they are kept at ${source}. Export or import its members there.`

export interface MembersExportOptions {
  out: string
  passphrase: string
  /** Member group names: only those groups, their members and memberships of them. */
  groups?: readonly string[]
  withPasswords?: boolean
  anonymise?: boolean
  /** Who asked, for the audit log. */
  by?: string
}

export interface MembersExportResult {
  out: string
  memberGroups: number
  members: number
  passwords: boolean
  anonymised: boolean
}

/** Writes this site's member groups and members to a sealed members file. */
export async function exportMembers(
  db: Db,
  config: CromboloConfig,
  options: MembersExportOptions,
): Promise<MembersExportResult> {
  if (config.members?.source) throw new CommandError(membersHeldElsewhere(config.members.source))
  if (!options.passphrase)
    throw new CommandError('A members file is always sealed: give a passphrase.')
  const gathered = await exportPeople(db, { members: true, users: false })
  const shaped = membersFilePeople(gathered, {
    ...(options.groups ? { groups: options.groups } : {}),
    withPasswords: Boolean(options.withPasswords),
    ...(options.anonymise ? { anonymise: { sensitive: await sensitiveProperties(db) } } : {}),
  })
  if ('problem' in shaped) throw new CommandError(`Nothing was written: ${shaped.problem}.`)
  const people = shaped.people

  // An empty set, so the manifest says where it came from as a site file's does.
  const empty = await exportBundle(db, {
    roots: [],
    asGiven: [],
    descendants: false,
    snapshot: 'published',
    blueprints: false,
    withBlobs: false,
    siteName: config.siteName,
    nodeId: config.nodeId,
  })
  const set = {
    ...empty.set,
    nodes: [],
    manifest: {
      ...empty.set.manifest,
      blobs: [],
      label: `${config.siteName} (members)`,
      provenance: { ...empty.set.manifest.provenance, cmsVersion: VERSION },
    },
  }
  const planned = planStreamedBundle(set, new Map(), [], {
    seal: newSeal(options.passphrase),
    people,
    content: 'sealed',
    bundleType: 'members',
  })
  const name = packageNameFor(`${config.siteName}-members`)
  const info: BundlePackageInfo = {
    name,
    version: '1.0.0',
    id: bundleIdFor(name.replace(/^@[^/]+\//, '')),
    label: set.manifest.label,
    private: true,
    peerRange: `>=${VERSION}`,
    bundleType: 'members',
  }
  const pkg = bundlePackageJson(
    info,
    planned.files.map((file) => file.path),
  )
  // The manifest and the package's identity close the hash, as a site file's do.
  const manifest = {
    ...planned.manifest,
    integrity: bundleIntegrity(planned.files, {
      manifest: writeManifest({ ...planned.manifest, integrity: '' }),
      packageIdentity: packageIdentity(pkg),
    }),
  }
  const files = [...planned.files, { path: MANIFEST_FILE, text: writeManifest(manifest) }]
  const partial = `${options.out}.partial`
  const writer = TarballWriter.create(partial)
  const encoder = new TextEncoder()
  try {
    for (const file of [...files].sort((a, b) => a.path.localeCompare(b.path)))
      await writer.add(file.path, file.bytes ?? encoder.encode(file.text ?? ''))
    await writer.add('package.json', encoder.encode(`${JSON.stringify(pkg, null, 2)}\n`))
    await writer.close()
    await rename(partial, options.out)
  } catch (error) {
    await writer.abort()
    await rm(partial, { force: true })
    throw error
  }
  await recordAudit(db, {
    category: 'member',
    action: 'Export',
    entityType: 'Members file',
    entityName: info.label,
    detail: `${people.memberGroups.length} member group(s), ${people.members.length} member(s)${options.withPasswords ? ', with passwords' : ''}${options.anonymise ? ', anonymised' : ''}`,
    source: 'cli',
    userKey: null,
    userName: options.by ?? config.nodeId,
    ipAddress: null,
    forwardedFor: null,
  })
  return {
    out: options.out,
    memberGroups: people.memberGroups.length,
    members: people.members.length,
    passwords: Boolean(options.withPasswords),
    anonymised: Boolean(options.anonymise),
  }
}

/** Each member type's sensitive properties, by type alias: what an anonymised file leaves out. */
async function sensitiveProperties(db: Db): Promise<Map<string, Set<string>>> {
  const out = new Map<string, Set<string>>()
  for (const type of await new ContentTypeRepository(db, { kind: 'member' }).all())
    out.set(type.alias, new Set(type.properties.filter((p) => p.isSensitive).map((p) => p.alias)))
  return out
}

export interface MembersImportOptions {
  /** The unpacked members file's directory. */
  file: string
  passphrase: string
  /** Members already here take the file's details; without it the import only adds. */
  update?: boolean
  dryRun?: boolean
  /** Answers to `person-conflict`, by the file's member key. */
  resolutions?: Readonly<Record<string, NodeResolutions>>
  resolveAll?: Resolution
  /** E-mail a reset link to each new member who arrived without a password. */
  sendReset?: boolean
  by?: string
  /** Where the request came from, for the links it makes and the audit. */
  source?: 'cli' | 'request'
  /** The e-mail port, for tests; the site's own otherwise. */
  email?: () => EmailPort | undefined
}

export interface MembersImportResult {
  runId: string | undefined
  dryRun: boolean
  findings: Finding[]
  outstanding: Finding[]
  counts: {
    memberGroups: { create: number; update: number }
    members: { create: number; update: number; skip: number; left: number }
  }
  /** New members who arrived with no password. */
  withoutPassword: number
  /** With `--send-reset`: how many were sent a link, and how many sign in elsewhere. */
  resets?: { sent: number; provider: number; failed: number }
}

/** Checks a members file against this site and, unless asked only to check, applies it. */
export async function importMembers(
  db: Db,
  config: CromboloConfig,
  options: MembersImportOptions,
): Promise<MembersImportResult> {
  if (config.members?.source) throw new CommandError(membersHeldElsewhere(config.members.source))
  if (options.sendReset && options.dryRun)
    throw new CommandError('--send-reset sends e-mail, so it is not part of a --dry-run.')
  const bundle = readBundle(options.file, config.siteDir, options.passphrase, {
    expects: 'members',
  })
  const manifest = bundle.set.manifest
  const notOne = notAMembersFile(manifest, bundle.set.nodes.length)
  if (notOne) throw new CommandError(`This file is refused: ${notOne}.`)
  const people = bundle.set.people
  if (!people) throw new CommandError('The passphrase does not open this members file.')

  const port = options.email ?? (() => undefined)
  let mail: EmailPort | undefined
  if (options.sendReset) {
    mail = options.email ? port() : await siteEmail(db, config)
    const links = createMemberResetLinks(db, config, () => mail)
    if (!config.members?.resetPasswordPage)
      throw new CommandError(
        '--send-reset needs a page to set a password on: this site sets no members.resetPasswordPage.',
      )
    if (!links.mailer())
      throw new CommandError('--send-reset needs e-mail, which this site has not set up.')
  }

  const state = await currentSchemaState(db)
  const nodeState = { version: state.version, revision: state.revision }
  const decided = await db.transaction(async (tx) => {
    const planned = await planPeople(tx, people, {
      resolutions: options.resolutions ?? {},
      resolveAll: options.resolveAll,
      memberProviders: config.memberIdentityProviders.map((p) => p.oidc.id),
      createOnly: !options.update,
    })
    const outstanding = planned.findings.filter((f) => f.kind === 'blocking' || f.kind === 'person')
    if (options.dryRun || outstanding.length > 0) return { planned, outstanding, runId: undefined }
    const runs = new TransferRunRepository(tx)
    const runId = crypto.randomUUID()
    const run: Omit<TransferRun, 'finishedAt' | 'status'> = {
      id: runId,
      bundleId: manifest.id,
      bundleLabel: manifest.label ?? null,
      packageName: bundle.package.packageName,
      packageVersion: bundle.package.version,
      bundleType: 'members',
      changeKind: MEMBERS_RUN_KIND,
      direction: 'import',
      revertsRunId: null,
      schemaStateId: state.id,
      startedAt: new Date(),
      appliedBy: options.by ?? config.nodeId,
      nodeCount: 0,
    }
    await runs.start(run)
    const applied = await applyPeople(tx, people, planned.plan, {
      id: runId,
      runs,
      nodeState,
      nodeId: config.nodeId,
      source: options.source ?? 'cli',
    })
    await runs.finish(runId, applied.length)
    return { planned, outstanding, runId }
  })

  const { planned } = decided
  const memberPlans = planned.plan.filter((p) => p.kind === 'member')
  const created = new Set(memberPlans.filter((p) => p.action === 'create').map((p) => p.key))
  const bare = people.members.filter((m) => created.has(m.key) && !m.passwordHash)
  const counts: MembersImportResult['counts'] = {
    memberGroups: {
      create: planned.counts['member-group'].create,
      update: planned.counts['member-group'].update,
    },
    members: {
      ...planned.counts.member,
      left: memberPlans.filter((p) => p.action === 'unchanged').length,
    },
  }
  let resets: MembersImportResult['resets']
  if (decided.runId && options.sendReset) {
    resets = { sent: 0, provider: 0, failed: 0 }
    const links = createMemberResetLinks(db, config, () => mail)
    for (const member of bare) {
      try {
        const outcome = await links.sendResetLink(member)
        if ('refused' in outcome)
          resets[outcome.refused === 'provider' ? 'provider' : 'failed'] += 1
        else resets[outcome.sent ? 'sent' : 'failed'] += 1
      } catch {
        resets.failed += 1
      }
    }
  }
  if (decided.runId)
    await recordAudit(db, {
      category: 'member',
      action: 'Import',
      entityType: 'Members file',
      entityName: manifest.label ?? manifest.id,
      detail: `run ${decided.runId}: ${counts.members.create} member(s) created, ${counts.members.update} updated, ${counts.members.left} left as they were, ${counts.memberGroups.create} group(s) created${options.update ? ', with --update' : ''}${resets ? `, ${resets.sent} reset link(s) sent` : ''}`,
      source: options.source ?? 'cli',
      userKey: null,
      userName: options.by ?? config.nodeId,
      ipAddress: null,
      forwardedFor: null,
    })
  return {
    runId: decided.runId,
    dryRun: Boolean(options.dryRun),
    findings: planned.findings,
    outstanding: decided.outstanding,
    counts,
    withoutPassword: bare.length,
    ...(resets ? { resets } : {}),
  }
}

/** The members files imported here and their reverts, newest first. */
export async function membersRuns(
  db: Db,
  skip = 0,
  take = 20,
): Promise<{ total: number; items: TransferRun[] }> {
  return new TransferRunRepository(db).ofKind(MEMBERS_RUN_KIND, take, skip)
}

/** Whether a run is a members file's, which only `members revert` undoes. */
export async function isMembersRun(db: Db, runId: string): Promise<boolean> {
  const run = await new TransferRunRepository(db).byId(runId)
  return run?.changeKind === MEMBERS_RUN_KIND
}

/** Undoes a members file's import: what it created is removed, what it changed is reported kept. */
export async function revertMembers(
  db: Db,
  config: CromboloConfig,
  runId: string,
  options: { by?: string } = {},
): Promise<RevertResult> {
  const run = await new TransferRunRepository(db).byId(runId)
  if (!run) throw new CommandError(`No run ${runId} here: \`crombolo members runs\` lists them.`)
  if (run.changeKind !== MEMBERS_RUN_KIND)
    throw new CommandError(
      `Run ${runId} is not a members file's: undo it with \`crombolo site revert\`.`,
    )
  const result = await revertRun(db, runId, { nodeId: config.nodeId })
  if (result.runId)
    await recordAudit(db, {
      category: 'member',
      action: 'Revert',
      entityType: 'Members file',
      entityName: run.bundleLabel ?? run.bundleId,
      detail: `run ${runId} reverted by ${result.runId}: ${result.removed.length} removed`,
      source: 'cli',
      userKey: null,
      userName: options.by ?? config.nodeId,
      ipAddress: null,
      forwardedFor: null,
    })
  return result
}
