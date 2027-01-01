/**
 * What a members file (story 477) and a users file (479) share: written in the site file's
 * format with only `people/` in it, sealed; read back only as its own kind; applied in a run
 * of that kind, which `site runs` and the Upgrades and imports dashboard leave out and which reverts as
 * people always have.
 */
import { rename, rm } from 'node:fs/promises'
import { type Db, type TransferRun, TransferRunRepository } from '@crombolo/data'
import {
  type BundlePackageInfo,
  type BundlePeople,
  bundleIdFor,
  bundleIntegrity,
  bundlePackageJson,
  exportBundle,
  MANIFEST_FILE,
  newSeal,
  notAPeopleFile,
  type PeopleFileKind,
  packageIdentity,
  packageNameFor,
  planStreamedBundle,
  type RevertResult,
  revertRun,
  writeManifest,
} from '@crombolo/transfer'
import { recordAudit } from './adapters/audit.ts'
import { CommandError, type ResolvedBundle, readBundle } from './bundle-install.ts'
import { type CromboloConfig, VERSION } from './config.ts'
import { TarballWriter } from './tar.ts'

/** How each kind is named in the audit log. */
const AUDITED: Record<PeopleFileKind, { category: 'member' | 'user'; entityType: string }> = {
  members: { category: 'member', entityType: 'Members file' },
  users: { category: 'user', entityType: 'Users file' },
}

/** Writes these people to `out` as a sealed people file of this kind; answers its label. */
export async function writePeopleFile(
  db: Db,
  config: CromboloConfig,
  kind: PeopleFileKind,
  people: BundlePeople,
  options: { out: string; passphrase: string },
): Promise<string> {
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
      label: `${config.siteName} (${kind})`,
      provenance: { ...empty.set.manifest.provenance, cmsVersion: VERSION },
    },
  }
  const planned = planStreamedBundle(set, new Map(), [], {
    seal: newSeal(options.passphrase),
    people,
    content: 'sealed',
    bundleType: kind,
  })
  const name = packageNameFor(`${config.siteName}-${kind}`)
  const info: BundlePackageInfo = {
    name,
    version: '1.0.0',
    id: bundleIdFor(name.replace(/^@[^/]+\//, '')),
    label: set.manifest.label,
    private: true,
    peerRange: `>=${VERSION}`,
    bundleType: kind,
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
  return info.label
}

/** A people file of this kind, opened, or a refusal saying why it is not one. */
export function readPeopleFile(
  config: CromboloConfig,
  kind: PeopleFileKind,
  file: string,
  passphrase: string,
): { bundle: ResolvedBundle; people: BundlePeople } {
  const bundle = readBundle(file, config.siteDir, passphrase, { expects: kind })
  const notOne = notAPeopleFile(kind, bundle.set.manifest, bundle.set.nodes.length)
  if (notOne) throw new CommandError(`This file is refused: ${notOne}.`)
  const people = bundle.set.people
  if (!people) throw new CommandError(`The passphrase does not open this ${kind} file.`)
  return { bundle, people }
}

/** The run a people file's import starts, of its own kind. */
export function peopleRun(
  kind: PeopleFileKind,
  bundle: ResolvedBundle,
  options: { schemaStateId: number; appliedBy: string },
): Omit<TransferRun, 'finishedAt' | 'status'> {
  const manifest = bundle.set.manifest
  return {
    id: crypto.randomUUID(),
    bundleId: manifest.id,
    bundleLabel: manifest.label ?? null,
    packageName: bundle.package.packageName,
    packageVersion: bundle.package.version,
    bundleType: kind,
    changeKind: kind,
    direction: 'import',
    revertsRunId: null,
    schemaStateId: options.schemaStateId,
    startedAt: new Date(),
    appliedBy: options.appliedBy,
    nodeCount: 0,
  }
}

/** One audit entry for a people file's export, import or revert, counting and naming nobody. */
export function auditPeopleFile(
  db: Db,
  config: CromboloConfig,
  kind: PeopleFileKind,
  entry: { action: 'Export' | 'Import' | 'Revert'; name: string; detail: string },
  options: { by?: string; source?: 'cli' | 'request' } = {},
): Promise<void> {
  return recordAudit(db, {
    ...AUDITED[kind],
    action: entry.action,
    entityName: entry.name,
    detail: entry.detail,
    source: options.source ?? 'cli',
    userKey: null,
    userName: options.by ?? config.nodeId,
    ipAddress: null,
    forwardedFor: null,
  })
}

/** The people files of this kind imported here and their reverts, newest first. */
export function peopleRuns(
  db: Db,
  kind: PeopleFileKind,
  skip = 0,
  take = 20,
): Promise<{ total: number; items: TransferRun[] }> {
  return new TransferRunRepository(db).ofKind(kind, take, skip)
}

/** Whether a run is a people file's of this kind, which only its own revert undoes. */
export async function isPeopleRun(db: Db, kind: PeopleFileKind, runId: string): Promise<boolean> {
  return (await new TransferRunRepository(db).byId(runId))?.changeKind === kind
}

/** Undoes a people file's import: what it created is removed, what it changed reported kept. */
export async function revertPeopleRun(
  db: Db,
  config: CromboloConfig,
  kind: PeopleFileKind,
  runId: string,
  options: { by?: string; source?: 'cli' | 'request' } = {},
): Promise<RevertResult> {
  const run = await new TransferRunRepository(db).byId(runId)
  if (!run) throw new CommandError(`No run ${runId} here: \`crombolo ${kind} runs\` lists them.`)
  if (run.changeKind !== kind)
    throw new CommandError(
      run.changeKind === 'members' || run.changeKind === 'users'
        ? `Run ${runId} is a ${run.changeKind} file's: undo it with \`crombolo ${run.changeKind} revert\`.`
        : `Run ${runId} is not a ${kind} file's: revert it with \`crombolo site revert\`.`,
    )
  const result = await revertRun(db, runId, { nodeId: config.nodeId })
  if (result.runId)
    await auditPeopleFile(
      db,
      config,
      kind,
      {
        action: 'Revert',
        name: run.bundleLabel ?? run.bundleId,
        detail: `run ${runId} reverted by ${result.runId}: ${result.removed.length} removed`,
      },
      options,
    )
  return result
}
