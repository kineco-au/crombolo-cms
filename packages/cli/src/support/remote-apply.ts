/**
 * `site apply --profile` (story 167): the bundle built or packed here, sent to
 * a hosted site, which checks it and, unless a dry run, applies it as `bundle
 * apply` does on its own machine. A site directory sends its content alone,
 * built against its own schema; --structure sends its schema, views, styles
 * and code with it. Neither side needs the other's database.
 */

import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative, resolve } from 'node:path'
import {
  buildBundleFromDirectory,
  describeProvenance,
  type FilesDeleted,
  type FileToDelete,
  type KeepingEdits,
  type ProvenanceResult,
  type SitePackageChanges,
  type TarEntry,
  writeNpmTarball,
} from '@crombolo/server'
import { CliError } from '../errors.ts'
import { type HostedSite, profileArg } from '../profiles/choose.ts'
import { bundleFormatProblem, problemOf } from '../remote/client.ts'
import { findingsOf, printMediaReplaced, printSitePackage } from './describe.ts'
import { type TransferFlagValues, transferInput } from './flags.ts'
import {
  type Covered,
  keepingResult,
  type StagedAnswer,
  sayCovered,
  sayDeletes,
  sayStaged,
  sayWouldKeep,
  stagedResult,
} from './import-staging.ts'
import { connectSite, needEnvironment } from './remote.ts'
import { writeSeedPackage } from './seed.ts'
import type { Io } from './site.ts'
import { opensNew } from './workspace-name.ts'

type ApplyFlags = TransferFlagValues & {
  'dry-run'?: boolean
  workspace?: string
  editable?: boolean
  /** Its change is published at once: `site deploy`'s. */
  deploys?: boolean
  structure?: boolean
  label?: string
  /** Story 837: the files it deletes there. */
  deleteFiles?: readonly FileToDelete[]
  /** Story 877: into the workspace named, keeping what people changed there. */
  keepEdits?: boolean
}

interface RemoteReport extends Partial<StagedAnswer> {
  dryRun: boolean
  /** Story 695: what a workflow covers there; written without approval when skipped. */
  covered?: Covered[]
  /** Story 1120: a deploy's change, published. */
  publishedToMain?: { changeId: string } | null
  /** Why it isn't to be restarted: packages of what is live aren't installed. */
  notInstalled?: string
  /** Story 1120: what of a deploy no change holds. */
  rest?: { runId: string | null; code: { written: number } | null; problems: string[] }
  /** Story 695: staged into a workspace there and sent for approval. */
  staged?: boolean
  structural: boolean
  /** Story 837: what became of the files named to be deleted. */
  deletes?: FilesDeleted
  /** The site's own code it left out there, and why (story 1220). */
  codeLeftOut?: { files: string[]; says: string } | null
  /** Story 877: with `keepEdits`, on a dry run. */
  staging?: KeepingEdits & { into: string | null; notes: string[] }
  provenance?: ProvenanceResult
  code?:
    | Array<{ path: string; action: string }>
    | { written: number; installed: boolean; live: boolean }
    | null
  bundle?: { id: string }
  /** A site package's config and dependency changes, on a dry run (story 306). */
  sitePackage?: SitePackageChanges | null
  runId?: string | null
  /** Story 490: media files the site holds that this would replace, or did. */
  mediaReplaced?: string[]
  counts: { create: number; update: number; unchanged: number; skip: number }
  findings: Array<{ kind: string; code: string; key: string | null; message: string }>
  outstanding: number
  clean?: boolean
  problems?: string[]
  published?: number
}

/** A server takes 16 KB of headers in all; the rest is left for the others. */
const MOST_ASKED = 12_000

/** What is asked, as a header holds it: a letter outside ASCII written as its escape. */
const headerJson = (asked: object): string =>
  JSON.stringify(asked).replace(
    /[\u007f-\uffff]/g,
    (one) => `\\u${one.charCodeAt(0).toString(16).padStart(4, '0')}`,
  )

/** Every file under `dir`, as tarball entries. */
function entriesOf(dir: string): TarEntry[] {
  const out: TarEntry[] = []
  const walk = (at: string) => {
    for (const name of readdirSync(at)) {
      const path = join(at, name)
      if (statSync(path).isDirectory()) walk(path)
      else out.push({ path: relative(dir, path).split('\\').join('/'), bytes: readFileSync(path) })
    }
  }
  walk(dir)
  return out
}

/** What `site apply` takes and does not send to a hosted site: ignored, it would do otherwise than asked. */
const NOT_SENT = ['under', 'no-schema', 'no-files', 'allow-missing-blobs'] as const

const isSiteDirectory = (dir: string) =>
  existsSync(join(dir, 'schema')) || existsSync(join(dir, 'content'))

/** The bundle to send, packed: a .tgz as it is, a package directory, or a site built. */
export async function packed(source: string, structure: boolean): Promise<Uint8Array> {
  if (/\.(tgz|tar\.gz)$/i.test(source)) return readFileSync(resolve(source))
  const dir = resolve(source)
  if (!existsSync(dir)) throw new CliError('not_found', `${source} does not exist.`)
  if (!isSiteDirectory(dir) || existsSync(join(dir, 'bundle.json')))
    return writeNpmTarball(entriesOf(dir))
  const built = await buildBundleFromDirectory(dir, { media: true })
  if (built.problems.length > 0 || !built.files || !built.seed)
    throw new CliError('refused', `${relative(process.cwd(), dir) || '.'} cannot be built.`, {
      hint: '`crombolo site build --check` lists what is wrong.',
      details: built.problems,
    })
  const out = mkdtempSync(join(tmpdir(), 'crombolo-remote-bundle-'))
  try {
    // Its content alone, unless asked for its structure too.
    writeSeedPackage(structure ? { ...built.seed, files: built.files } : built.seed, out)
    return writeNpmTarball(entriesOf(out))
  } finally {
    rmSync(out, { recursive: true, force: true })
  }
}

/** Sends a bundle to a hosted site and reports what it did; `bytes` sends one already packed. */
export async function applyToRemote(
  io: Io,
  remote: HostedSite,
  source: string,
  flags: ApplyFlags,
  bytes?: Uint8Array,
) {
  const notSent = NOT_SENT.filter((name) => flags[name]).map((name) => `--${name}`)
  if (notSent.length > 0)
    throw new CliError(
      'usage',
      `${notSent.join(', ')} can't be used with ${remote.name}, so nothing was sent.`,
    )
  const { site, client, discovery, environment } = await connectSite(remote)
  const env = needEnvironment(environment, discovery)
  const stages = discovery.capabilities.includes('import-into-change')
  // Story 1120: a site from before 0.118.0 is deployed to as it was, or nothing could upgrade it.
  if (!stages && !(flags.deploys && !flags.workspace))
    throw new CliError(
      'refused',
      `${site.name} needs a newer crombolo to take a package into a workspace, or has workspaces turned off, so nothing was sent.`,
      { hint: 'Upgrade it first.' },
    )
  const deleteFiles = flags.deleteFiles ?? []
  if (deleteFiles.length > 0 && !discovery.capabilities.includes('import-deletes-files'))
    throw new CliError(
      'refused',
      `${site.name} needs a newer crombolo for --delete-file, or has workspaces turned off, so nothing was sent.`,
    )
  if (flags.keepEdits && !discovery.capabilities.includes('import-keeps-edits'))
    throw new CliError(
      'refused',
      `${site.name} needs a newer crombolo for --keep-edits, or has workspaces turned off, so nothing was sent.`,
    )
  const formats = bundleFormatProblem(discovery, 'send')
  if (formats) throw new CliError('refused', formats)
  const input = transferInput(source, flags)
  const asked = headerJson({
    dryRun: flags['dry-run'] === true,
    ...(stages ? { aside: true } : { publish: true }),
    ...(stages && flags.deploys ? { deploys: true } : {}),
    ...(opensNew() ? { new: true } : {}),
    replaceFiles: flags['replace-files'] === true,
    allowDowngrade: flags['allow-downgrade'] === true,
    ...(flags.workspace ? { workspace: flags.workspace } : {}),
    editable: flags.editable === true,
    label: flags.label,
    resolutions: input.resolutions,
    resolveAll: input.resolveAll,
    ...(deleteFiles.length > 0 ? { deleteFiles } : {}),
    ...(flags.keepEdits ? { keepEdits: true } : {}),
  })
  if (deleteFiles.length > 0 && asked.length > MOST_ASKED)
    throw new CliError(
      'refused',
      `${deleteFiles.length} files are too many to delete at once, so nothing was sent.`,
      { hint: 'Name some of them, then the rest in another import into the same workspace.' },
    )
  bytes ??= await packed(source, flags.structure === true)
  const response = await client.api(`environments/${env}/bundles`, {
    method: 'PUT',
    headers: {
      'content-type': 'application/gzip',
      'crombolo-sha256': createHash('sha256').update(bytes).digest('hex'),
      'crombolo-options': asked,
    },
    body: new Blob([bytes as Uint8Array<ArrayBuffer>]),
  })
  if (!response.ok && response.status !== 409) throw await problemOf(response)
  const answered = response.clone()
  const report = (await response.json()) as RemoteReport
  // A bundle refused answers a report; one that could not be staged, or sent at all, a problem.
  if (!response.ok && !report.counts) throw await problemOf(answered)
  for (const problem of report.problems ?? []) io.warning(`  ${problem}`)
  printSitePackage(io, report.sitePackage ?? undefined)
  printMediaReplaced(io, report.mediaReplaced)
  if (report.provenance) io.say(`  signed   ${describeProvenance(report.provenance)}`)
  for (const finding of report.findings) io.say(`  [${finding.kind.padEnd(8)}] ${finding.message}`)
  sayCovered(io, report.covered ?? [], report.edits ?? report.staging)
  sayDeletes(io, report.deletes)
  const c = report.counts
  const staging = report.problems?.length ? undefined : report.staging
  const live = report.publishedToMain?.changeId
  if (live) {
    io.say(`\n  Published on ${site.name} as the change ${live}.`)
  } else if (report.staged) {
    sayStaged(io, {
      workspace: report.workspace ?? null,
      request: report.request ?? null,
      notSent: report.notSent,
      notStaged: report.notStaged,
      notes: report.notes,
      change: report.change,
      staysDown: report.staysDown,
      edits: report.edits,
    })
  } else if (report.dryRun) {
    io.say(
      `\n  would    ${c.create} create, ${c.update} update, ${c.unchanged} unchanged, ${c.skip} skip on ${site.name}`,
    )
    if (Array.isArray(report.code) && report.code.length > 0)
      io.say(`  code     ${report.code.length} file(s) would change; live after a restart`)
    if (staging) sayWouldKeep(io, staging)
    else if (report.outstanding > 0) {
      io.say(`  ${report.outstanding} finding(s) would stop it. Resolve them, or pass --resolve.`)
    } else io.say('  Nothing outstanding: it would apply cleanly.')
  } else if (!report.runId) {
    throw new CliError(
      'refused',
      `${site.name} refused it: ${report.outstanding || report.problems?.length || 0} finding(s) outstanding. Nothing was written.`,
      {
        hint: 'Resolve them with --resolve, or see them with --dry-run.',
        details: findingsOf(report.findings as never),
      },
    )
  } else {
    io.say(`  run      ${report.runId} on ${site.name}`)
    io.say(
      `  applied  ${c.create} created, ${c.update} updated, ${c.unchanged} unchanged, ${c.skip} skipped`,
    )
    if ((report.published ?? 0) > 0) io.say(`  published ${report.published} node(s)`)
    if (report.code && !Array.isArray(report.code))
      io.say(
        `  code     ${report.code.written} file(s) installed; live after \`crombolo restart${profileArg(site)}\``,
      )
    io.say(`\nDone. \`crombolo site revert ${report.runId}${profileArg(site)}\` puts it back.`)
  }
  const left = report.codeLeftOut
  // Staged, `sayStaged` named them.
  const named = !live && report.staged ? report : undefined
  for (const path of left?.files ?? [])
    if (!named?.notStaged?.includes(path)) io.warning(`  left out  ${path}`)
  const saidWhy = [...(named?.notes ?? []), ...(report.problems ?? [])]
  if (left && !saidWhy.includes(left.says)) io.warning(`  ${left.says}`)
  for (const problem of report.rest?.problems ?? []) io.warning(`  ${problem}`)
  if (report.rest?.code) io.say(`  code     ${report.rest.code.written} file(s) installed`)
  const result = {
    runId: report.runId ?? report.rest?.runId ?? null,
    bundle: report.bundle ?? null,
    counts: c,
    findings: report.findings,
    outstanding: report.outstanding,
    saved: null,
    remote: site.name,
    ...stagedResult(report.staged ? (report as StagedAnswer) : null),
    // A deploy's other files no change holds were written beside it.
    notStaged: [...new Set([...(live ? [] : (report.notStaged ?? [])), ...(left?.files ?? [])])],
    notes: [...new Set([...(staging?.notes ?? report.notes ?? []), ...(left ? [left.says] : [])])],
    ...keepingResult(report.edits ?? report.staging),
    deletes: report.deletes ?? null,
  }
  return {
    result,
    /** The change a deploy published, and what could not be written beside it. */
    published: live ?? null,
    unwritten: report.rest?.problems ?? [],
    notInstalled: report.notInstalled,
    /** How many files of the site's code it left out. */
    codeLeft: left?.files.length ?? 0,
    problems: report.problems ?? [],
    dryRun: report.dryRun,
    blocked: report.dryRun && report.outstanding > 0 && !staging,
  }
}
