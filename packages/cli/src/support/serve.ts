/**
 * Serving a site: the boot with its retries, the bundles a start applies, the
 * signals that stop it, and `start --from`, which makes a site out of a file.
 * `crombolo start` and `crombolo pull` both end here.
 */
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { AuthStore, resetAdminPassword } from '@crombolo/auth'
import {
  DocumentRepository,
  readSetupState,
  recordInLedger,
  TransferRunRepository,
  writeReport,
} from '@crombolo/data'
import {
  answersGiven,
  assertPortAvailable,
  type BootFailure,
  backupBefore,
  bootFailurePage,
  bootRetryDelays,
  bootstrapDatabase,
  type CromboloConfig,
  clearRestartPending,
  compileSeed,
  coveredInBundle,
  createServer,
  createWorker,
  describeBootFailure,
  describeDatabase,
  describeProvenance,
  type ImportToStage,
  installBundleContent,
  listeningBodyLimit,
  mediaStoreFor,
  NOT_COVERED,
  placeBlobs,
  provenanceProblem,
  type RestartOutcome,
  readSeed,
  recordWorkflowsSkipped,
  type ServerHandle,
  setting,
  settleMain,
  siteBundleTrust,
  verifyProvenance,
  type WorkerHandle,
} from '@crombolo/server'

/** A running node: a server, or a worker that runs only the jobs (story 223). */
type RunningNode = ServerHandle | WorkerHandle

import { answersInVain, importBundle, placeNamed } from '@crombolo/transfer'
import { CliError } from '../errors.ts'
import * as ops from '../operations/commands.ts'
import { scaffoldFiles } from '../templates.ts'
import {
  banner,
  CARRIES_CODE,
  describePlaced,
  describeSync,
  printTransferFindings,
  sayHeldChanges,
} from './describe.ts'
import { type TransferFlagValues, transferInput } from './flags.ts'
import { localStager, orStagingRefused, type StagedAnswer, sayStaged } from './import-staging.ts'
import { PASSPHRASE_ENV, passphraseForPeople, passphraseToOpen } from './prompt.ts'
import { writeSeedPackage } from './seed.ts'
import { cwd, hasSite, type Io, siteConfig } from './site.ts'
import {
  type ChildMessage,
  isRestartChild,
  isSupervisedChild,
  readRestart,
  type SupervisorMessage,
} from './supervise.ts'

/** How long a shutdown gets before it is abandoned and the process leaves anyway. */
const SHUTDOWN_MS = 10_000
/** How long the answers in hand get before a restart for want of memory goes on without them. */
const DRAIN_MS = 60_000
/** The same where a new server waits for this one to go (story 718), as the site is down meanwhile. */
const HANDOVER_DRAIN_MS = 10_000
/** What the site leaves with to be started again: not 0, so a policy that restarts only failures does. */
const RESTART_CODE = 75

/** Set once the site listens: takes no more requests, finishes those in hand, and exits (story 699). */
let leaveForRestart: (() => void) | undefined

/**
 * Stops the site on SIGINT and SIGTERM.
 *
 * Without a handler neither signal does anything at all in a container: `bun` is
 * PID 1 there, and the kernel drops a signal PID 1 has registered no handler
 * for. That is why Ctrl-C did nothing under `docker compose run` — the keystroke
 * reaches the container's own terminal, which raises a SIGINT nothing was
 * listening for — and why `docker stop` sat out its ten-second grace and then
 * resorted to SIGKILL. Outside a container the default would at least have
 * killed the process, so this was invisible there.
 *
 * `server.close()` is the point of it either way: the job runner, the event
 * hubs, the component watcher, the poller and the database all get to stop,
 * rather than being taken away mid-write. Connections are closed with the
 * listener because the live-update sockets are long-lived, and waiting for a
 * socket that is meant to stay open would be waiting for ever.
 *
 * A second signal, or a close that will not finish, leaves immediately.
 */
function stopOnSignal(
  listening: { stop: (closeActiveConnections?: boolean) => void; readonly pendingRequests: number },
  current: () => RunningNode | undefined,
): void {
  let stopping = false
  let draining = false
  const stop = (signal: string, code = 0) => {
    // 130 is what a shell reports for a SIGINT death, and what this was.
    if (stopping) process.exit(130)
    stopping = true
    process.stderr.write(`\nStopping (${signal})…\n`)
    // A restart nobody waits for gives a job in hand its whole grace to go back in the queue.
    if (code) setTimeout(() => process.exit(code), 2 * SHUTDOWN_MS).unref()
    else setTimeout(() => process.exit(130), SHUTDOWN_MS).unref()
    void (async () => {
      listening.stop(true)
      const server = current()
      if (server) await server.close()
      process.exit(code)
    })()
  }
  const leave = (why: string, code: number, within: number) => {
    if (draining || stopping) return
    draining = true
    void (async () => {
      listening.stop(false)
      const until = Date.now() + within
      while (listening.pendingRequests > 0 && Date.now() < until && !stopping) await Bun.sleep(50)
      if (!stopping) stop(why, code)
    })()
  }
  leaveForRestart = () => leave('short of memory', RESTART_CODE, DRAIN_MS)
  if (!isSupervisedChild()) {
    for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => stop(signal))
    return
  }
  // Supervised (story 241), the supervisor stops this server with SIGTERM. A
  // terminal's Ctrl-C reaches the whole process group, so SIGINT is left to it.
  process.on('SIGTERM', () => stop('SIGTERM'))
  process.on('SIGINT', () => {})
  process.on('message', (message: SupervisorMessage) => {
    if (message?.type === 'retire') listening.stop(false)
    if (message?.type === 'leave') leave('restarting', 0, HANDOVER_DRAIN_MS)
  })
  // A supervisor that was killed outright cannot ask: the server goes with it.
  const parent = process.ppid
  setInterval(() => {
    if (process.ppid !== parent) stop('the supervisor went away')
  }, 2_000).unref()
}

/** Asked of the supervising `crombolo start`, answered once the new server serves or failed. */
const asked = new Map<number, (outcome: RestartOutcome) => void>()
let asks = 0
function supervisedRestart(): Promise<RestartOutcome> {
  if (asks === 0)
    process.on('message', (message: SupervisorMessage) => {
      if (message?.type === 'restarting') asked.get(message.id)?.({ ok: true, since: message.at })
      else if (message?.type === 'restarted')
        asked.get(message.id)?.({
          ok: message.ok,
          ...(message.reason ? { reason: message.reason } : {}),
        })
      else return
      asked.delete(message.id)
    })
  const id = ++asks
  return new Promise((resolve) => {
    asked.set(id, resolve)
    process.send?.({ type: 'restart', id } satisfies ChildMessage)
  })
}

/** How a site short of memory leaves, for whatever runs `crombolo start` to start it again. */
const memory = { restart: () => leaveForRestart?.() }

/** What the server is told about its supervisor: how to ask it for a new one. */
const serverOptions = (siteDir: string) => ({
  memory,
  ...(isSupervisedChild()
    ? { restart: supervisedRestart, lastRestart: () => readRestart(siteDir) }
    : {}),
})

export interface StartOptions extends TransferFlagValues {
  keepAdmin: boolean
  bundles: string[]
  /** Apply this site's content files first, once per change to them (stories 163, 167). */
  seed?: boolean
  /** Apply them, published, when the site is new: no pages and nothing imported (story 537). */
  seedIfNew?: boolean
  label?: string
  backupTaken: boolean
  /** Story 669: write what a workflow covers to Main too, without approval, on the record. */
  'skip-workflows'?: boolean
  /** Story 695: who owns, and sends, the workspace a covered bundle goes into. */
  owner?: string
  /** Story 695: that workspace, by name, and whether it is opened to work in. */
  workspace?: string
  editable?: boolean
}

/** What a started site answers on, and the sign-in a development start printed. */
export interface Started {
  backoffice: string | null
  site: string | null
  role: string
  admin: { username: string; password: string } | null
  setupPending: boolean
  bundles: string[]
}

/** Boots the site and says how to reach it; it serves until a signal stops it. */
export async function serveSite(io: Io, options: StartOptions): Promise<Started> {
  const config = await siteConfig()
  // Before the migration and the seed, so a clash with the container stack is
  // reported in a second rather than after the database work. A restart's new
  // server shares the port with the one it replaces.
  if (!isRestartChild())
    await assertPortAvailable(config.port).catch((error: unknown) => {
      throw new CliError('unavailable', error instanceof Error ? error.message : String(error))
    })
  const { listening, server, bundles } = isRestartChild()
    ? await bootForRestart(io, config, options)
    : await bootWithRetries(io, config, options)
  // It runs the site's code as it is now, so nothing waits for a restart.
  clearRestartPending(config.siteDir)
  const seededAdminPassword = server.seededAdminPassword
  const backoffice =
    config.role === 'all' || config.role === 'api'
      ? `${listening.url}${config.backOfficePath.slice(1)}`
      : null
  const site = config.role === 'all' || config.role === 'web' ? String(listening.url) : null
  const started: Started = {
    backoffice,
    site,
    role: config.role,
    admin: null,
    setupPending: false,
    bundles,
  }

  const lines = ['Crombolo is running', '']
  // What this node actually answers, so a split deployment's banner does not
  // advertise an address that 404s here.
  if (backoffice) lines.push(`  backoffice  ${backoffice}`)
  if (site) lines.push(`  site        ${site}`)
  if (config.role !== 'all') lines.push(`  role        ${config.role}`)
  lines.push('')

  // A `web` node owns nothing and writes nothing at boot: resetting the password
  // here would be a write from the node whose whole point is not to make them,
  // and would end the sessions of editors signed in to the api node.
  if (config.role === 'web' || config.role === 'worker') {
    // Nothing to print: this node has no sign-in.
  } else if (!config.development) {
    // Production never touches an existing administrator at start: a restart an
    // attacker forced must not reset, re-enable or sign anyone out.
    if ((await readSetupState(server.db)) === 'pending') {
      started.setupPending = true
      lines.push(
        '  Set up your new site at',
        `    ${backoffice}/setup`,
        config.setupCode
          ? '  with the code in CROMBOLO_SETUP_CODE.'
          : '  First set CROMBOLO_SETUP_CODE (16+ characters) and restart.',
        '',
      )
    }
  } else if (options.keepAdmin) {
    if (seededAdminPassword) {
      started.admin = { username: config.adminLogin, password: seededAdminPassword }
      lines.push(
        '  Sign in with',
        `    username  ${config.adminLogin}`,
        `    password  ${seededAdminPassword}`,
        '',
      )
    }
  } else {
    const admin = await resetAdminPassword(
      new AuthStore(server.db),
      config.adminLogin,
      config.adminPassword,
    )
    if (admin) {
      started.admin = { username: admin.login, password: admin.password }
      lines.push(
        '  Sign in with',
        `    username  ${admin.login}`,
        `    password  ${admin.password}`,
        '',
      )
      lines.push(
        config.adminPassword
          ? '  (from CROMBOLO_ADMIN_PASSWORD)'
          : '  A fresh password is generated on every start; set',
      )
      if (!config.adminPassword)
        lines.push('  CROMBOLO_ADMIN_PASSWORD to keep one, or pass --keep-admin.')
      if (admin.sessionsEnded > 0)
        lines.push(`  Ended ${admin.sessionsEnded} session(s): the password changed.`)
    }
  }
  const health = server.health()
  lines.push(`  database    ${describeDatabase(config)}`)
  if ('components' in health)
    lines.push(
      `  components  ${config.componentsDir}${health.components.hash ? `   generation ${health.components.hash.slice(0, 8)}` : ''}`,
    )
  else lines.push(`  health      ${listening.url}health`)
  if (!config.runJobs) lines.push('  jobs        left to a worker (CROMBOLO_JOBS=off)')
  for (const line of bundles) lines.push(line)
  const report = server.schema.report
  if (report) lines.push(`  schema      ${describeSync(report)}`)
  if (server.schema.compatibilityMode)
    lines.push(
      "  ⚠ the database is ahead of the site's definitions: reads only, writes refused with 409",
    )
  // Story 225: a wired site runs unless an administrator has disabled it.
  const disabled = config.role === 'web' ? [] : server.disabledBundles()
  if (disabled.length > 0) {
    lines.push('', '  Disabled')
    for (const bundle of disabled)
      lines.push(
        `    ${bundle.id}  by ${bundle.by ?? 'an administrator'}; enable in Packages → Installed`,
      )
  }
  banner(io, lines)
  if (seededAdminPassword) io.say('Database created and seeded.')
  if (isSupervisedChild())
    process.send?.({ type: 'ready', port: Number(listening.port) } satisfies ChildMessage)
  return started
}

/**
 * A restart's new server (story 241): booted before it listens, so it never
 * answers with the holding page beside the server it replaces, and not retried,
 * so a boot that fails is reported and the old server keeps serving.
 */
async function bootForRestart(io: Io, config: CromboloConfig, options: StartOptions) {
  let server: RunningNode | undefined
  try {
    let bundles: string[] = []
    if (config.role === 'worker') server = await createWorker(config, { memory })
    else {
      server = await createServer(config, serverOptions(config.siteDir))
      bundles = (await importStartupBundles(io, server, config, options)).lines
    }
    const booted = server
    const listening = Bun.serve({
      ...(booted.serveOptions as object),
      port: config.port,
      reusePort: true,
    } as never) as ReturnType<typeof Bun.serve>
    stopOnSignal(listening, () => booted)
    return { listening, server: booted, bundles }
  } catch (error) {
    await server?.close().catch(() => {})
    throw error
  }
}

/**
 * Listens at once, serving a page that says why the site is not up yet, and
 * retries the boot with backoff: a database that comes up after the server is
 * picked up without a restart. After the last attempt it exits, so the
 * platform's restart policy and alerts take over. docs/operations.md.
 */
async function bootWithRetries(io: Io, config: CromboloConfig, options: StartOptions) {
  const attempts = Math.max(1, Number(setting('CROMBOLO_BOOT_ATTEMPTS') ?? 10) || 10)
  const delays = bootRetryDelays(attempts)
  let failure: BootFailure | undefined
  let progress = { attempt: 1, attempts, retryInSeconds: undefined as number | undefined }
  const holding = (request: Request) => {
    if (new URL(request.url).pathname === '/health')
      return Response.json(
        { ok: false, starting: true, problem: failure?.title ?? null },
        { status: 503 },
      )
    return new Response(bootFailurePage(failure, progress), {
      status: 503,
      headers: { 'content-type': 'text/html; charset=utf-8', 'retry-after': '10' },
    })
  }
  const listening = Bun.serve({
    port: config.port,
    // Supervised, a restart's new server binds the same port beside this one.
    reusePort: isSupervisedChild(),
    maxRequestBodySize: listeningBodyLimit(config),
    fetch: holding,
    websocket: { message() {} },
  })
  let current: RunningNode | undefined
  // Registered the moment it listens, so there is no window, retries included,
  // in which it answers requests and cannot be asked to stop.
  stopOnSignal(listening, () => current)
  for (let attempt = 1; ; attempt++) {
    let server: RunningNode | undefined
    try {
      if (config.role === 'worker') {
        // A worker applies no bundle or seed: that is an owning node's boot.
        if (options.bundles.length > 0 || options.seed)
          throw new CliError(
            'usage',
            "A worker only runs the jobs; apply bundles and the site's content on an api or all node.",
          )
        server = await createWorker(config, { memory })
        current = server
        listening.reload(server.serveOptions as never)
        return { listening, server, bundles: [] }
      }
      server = await createServer(config, serverOptions(config.siteDir))
      current = server
      // After the schema sync inside `createServer`, which is what gives the
      // bundle content types to land on, and before anything is served.
      const imported = await importStartupBundles(io, server, config, options)
      // A bundle that brought schema and views changed what this server booted
      // from, so it boots again to load them; the content is already in.
      if (imported.reboot) {
        await server.close()
        server = await createServer(config, serverOptions(config.siteDir))
        current = server
      }
      const bundles = imported.lines
      listening.reload(server.serveOptions as never)
      return { listening, server, bundles }
    } catch (error) {
      current = undefined
      await server?.close().catch(() => {})
      failure = describeBootFailure(error, describeDatabase(config))
      const said = error instanceof Error ? error.message : String(error)
      const delay = delays[attempt - 1]
      io.warning(
        `crombolo: ${failure.title}. ${failure.detail}\n  To fix it: ${failure.remedy}${failure.detail === said ? '' : `\n  (${said})`}`,
      )
      if (delay === undefined || error instanceof ops.CommandError || error instanceof CliError) {
        progress = { attempt, attempts, retryInSeconds: undefined }
        listening.stop(true)
        if (error instanceof ops.CommandError || error instanceof CliError) throw error
        throw new CliError('unavailable', `Gave up after ${attempt} attempt(s): ${failure.title}.`)
      }
      progress = { attempt, attempts, retryInSeconds: Math.round(delay / 1000) }
      if (attempt === 1) io.warning(`  ${listening.url} explains this while it retries.`)
      io.warning(
        `  Trying again in ${Math.round(delay / 1000)}s (attempt ${attempt} of ${attempts}).`,
      )
      await Bun.sleep(delay)
    }
  }
}

/**
 * A site with content files of its own, no pages and nothing imported: one just made from a
 * template, whose first start applies them as `--bundle . --publish` would (story 537). Any
 * page or import run means the site has content of its own, which only `--bundle .` changes.
 */
async function isNewSite(server: ServerHandle, config: CromboloConfig): Promise<boolean> {
  if ((await new TransferRunRepository(server.db).count()) > 0) return false
  if ((await new DocumentRepository(server.db).children(null, 0, 1)).total > 0) return false
  return readSeed(config.siteDir).items.length > 0
}

/**
 * `start --bundle <dir>`, repeatable: apply a bundle before the site serves
 * anything, taking the flags `site apply` takes.
 *
 * Imported once per bundle — a run still standing here means this site already
 * has that content — so a restart costs a query and a line in the banner. It
 * runs after the schema sync, which is what gives the bundle its content types,
 * and before anything is served. A refusal stops the boot: a site missing the
 * content the command line asked for is worse than a site that did not come up.
 */
async function importStartupBundles(
  io: Io,
  server: ServerHandle,
  config: CromboloConfig,
  options: StartOptions,
): Promise<{ lines: string[]; reboot: boolean }> {
  // A new site has no pages and nothing imported, so nothing a backup would keep.
  const isNew = Boolean(server.seededAdminPassword) || (await isNewSite(server, config))
  if (!options.seed && options.seedIfNew && isNew)
    options = { ...options, seed: true, publish: true, backupTaken: true }
  // Story 695: what a workflow covers is staged and sent for approval, unless an administrator
  // skips the workflows; a site being made has nothing in Main for a workflow to keep, so its
  // first content is written whole.
  const skipWorkflows = options['skip-workflows'] === true || isNew
  if (options.bundles.length === 0 && !options.seed) return { lines: [], reboot: false }
  let reboot = false
  const stager = localStager(config, {
    server,
    owner: options.owner,
    workspace: options.workspace,
    editable: options.editable,
  })
  /** Story 695: staged as the owner, who must be named; the start stops without one. */
  const stage = async (target: string, input: ImportToStage) => {
    if (!options.owner)
      throw new CliError(
        'refused',
        `${target} carries what a workflow covers, so it goes into a workspace sent for approval. The site has not started.`,
        {
          hint: config.mainWorkspaceOnly
            ? 'Name who owns and sends that workspace with --owner <user>.'
            : 'Name who owns and sends that workspace with --owner <user>, or write it to Main with --skip-workflows (administrators only).',
        },
      )
    return orStagingRefused(() => stager.stage(input))
  }
  const sayStagedAt = (id: string, staged: StagedAnswer | undefined) => {
    const out: string[] = []
    sayStaged(
      {
        say: (line = '') => {
          out.push(line)
        },
        progress: (line) => io.progress(line),
        warning: (line) => io.warning(line),
      },
      staged ?? { workspace: null, request: null },
    )
    lines.push(`  bundle      ${id}: staged`, ...out.filter((line) => line.trim() !== ''))
  }

  const lines: string[] = []
  const db = server.db
  let imported = false
  // The seed, built from the files as they are now, goes first as a bundle of
  // its own: its id is its content, so it is applied once for each change.
  let seedDir: string | undefined
  if (options.seed) {
    const build = await compileSeed(db, config)
    if (build.findings.length > 0)
      throw new CliError(
        'refused',
        "This site's content files have problems, so it has not started.",
        {
          hint: '`crombolo site build --check` lists them.',
          details: build.findings.map((f) => `${f.file}:${f.line}  ${f.message}`),
        },
      )
    seedDir = mkdtempSync(join(tmpdir(), 'crombolo-content-'))
    writeSeedPackage(build, seedDir)
  }
  const targets = seedDir ? [seedDir, ...options.bundles] : options.bundles
  try {
    for (const target of targets) {
      let resolved: ops.ResolvedBundle
      const passphrase = await passphraseToOpen(target, config)
      try {
        resolved = ops.readBundle(target, config.siteDir, passphrase)
      } catch (error) {
        if (!(error instanceof ops.CommandError)) throw error
        throw new CliError('refused', `${target} cannot be read. The site has not started.`, {
          details: [error.message, ...error.problems],
        })
      }
      // Where it was built, before anything of it is applied (story 060); the
      // site's own content files, built here, are its own.
      const local = target === seedDir
      if (!local) {
        const provenance = await verifyProvenance(resolved.directory)
        // A site bundle only from a signer this site trusts (story 316).
        const trust =
          resolved.set.manifest.bundleType === 'site'
            ? await siteBundleTrust(db, config, provenance)
            : { problem: provenanceProblem(provenance, config.bundlePolicy) }
        const refused = trust.problem
        if ('warning' in trust && trust.warning)
          io.progress(`  bundle      ${target}: ${trust.warning}`)
        if (refused)
          throw new CliError(
            'refused',
            `${target} is refused: ${refused}. The site has not started.`,
          )
        io.progress(`  bundle      ${target}: ${describeProvenance(provenance)}`)
      }
      resolved = await ops.bundleHere(db, config, resolved)
      const set = resolved.set
      const standing = await new TransferRunRepository(db).appliedFor(set.manifest.id)
      if (standing) {
        lines.push(`  bundle      ${set.manifest.id} already imported (run ${standing.id})`)
        continue
      }
      // Story 695: staged before, and waiting or merged since: not staged again.
      const waiting = await server.importStaging.stagedFrom(set.manifest.id)
      if (waiting) {
        lines.push(`  bundle      ${set.manifest.id} waits in ${waiting.name}`)
        continue
      }
      if (await server.importStaging.mergedFrom(set.manifest.id)) {
        lines.push(`  bundle      ${set.manifest.id} already imported`)
        continue
      }

      // A bundle that carries the site's schema and views (`crombolo bundle
      // build`, story 164) installs as `site apply` installs it: files
      // staged, schema synced and content imported in one transaction. The
      // server then boots again to load what it brought.
      if (Object.keys(resolved.carried.carries).length > 0) {
        const result = await installBundleContent(
          db,
          config,
          {
            ...transferInput(target, options),
            // Started from the operator's shell, as `bundle install` is (story 336).
            installTemplates: true,
            passphrase,
            mayOpen: async () => true,
            publish: options.publish,
            label: options.label,
            backupTaken: options.backupTaken || Boolean(server.seededAdminPassword),
            skipWorkflows,
            firstContent: isNew,
            stage: (input) => stage(target, input),
            read: resolved,
          },
          local ? { vouchedBy: 'site' } : undefined,
        )
        if (result.staged !== undefined) {
          sayStagedAt(set.manifest.id, result.staged ?? undefined)
          continue
        }
        if (!result.runId) {
          printTransferFindings(io, result.check)
          throw new CliError(
            'refused',
            `${target} was refused. Nothing was written, and the site has not started.`,
            { details: [...result.problems, ...result.check.outstanding.map((f) => f.message)] },
          )
        }
        const c = result.check.counts
        lines.push(
          `  bundle      ${set.manifest.id}: ${c.create} created, ${c.update} updated, with its schema and views` +
            `${result.published > 0 ? `, ${result.published} published` : ''} (run ${result.runId})`,
        )
        reboot = true
        imported = true
        continue
      }

      // Nothing to roll back to on a database this boot created, so the backup
      // rule — which on Postgres means refusing without one — applies only to a
      // site that already had content.
      if (!server.seededAdminPassword) {
        const backup = await backupBefore(config, {
          reason: 'content-import',
          backupTaken: options.backupTaken,
        })
        if (backup.path) io.progress(`  backup   ${backup.path}`)
      }

      const prepared = await ops.transferOptions(
        db,
        config,
        resolved,
        transferInput(target, options),
      )
      for (const problem of prepared.problems) io.warning(`  ${problem}`)
      const covered = isNew ? [] : await coveredInBundle(db, set, prepared.under)
      const workspaceOnly = config.mainWorkspaceOnly && !isNew
      const inBin = prepared.under?.trashed ? prepared.under : undefined
      const inVain = await answersInVain(db, set, prepared.options.resolutions ?? {})
      // Told to go into the recycle bin, or answered for what it hasn't, it is not staged: the import
      // below refuses it, saying so.
      if (
        !inBin &&
        inVain.length === 0 &&
        (workspaceOnly || (covered.length > 0 && !skipWorkflows))
      ) {
        const staged = await stage(target, {
          payloadDir: resolved.payloadDir,
          opened: { set, openBlob: resolved.openBlob, loaded: resolved.loaded },
          name: options.label ?? resolved.package.packageName ?? set.manifest.id,
          bundleId: set.manifest.id,
          publish: options.publish === true,
          under: prepared.under?.key ?? null,
          answers: answersGiven(prepared.options),
        })
        if (staged !== NOT_COVERED) {
          sayStagedAt(
            set.manifest.id,
            staged?.workspace ? staged : { workspace: null, request: null, notes: staged?.notes },
          )
          continue
        }
      }
      // Its media files are placed once its content is in, so they are held to it before.
      if (!resolved.loaded.unchanged())
        throw new CliError('refused', `${target} cannot be read. The site has not started.`, {
          details: ['The bundle is incomplete or damaged; nothing was read from it.'],
        })
      const started = performance.now()
      const result = await importBundle(db, set, {
        ...prepared.options,
        publish: options.publish,
        nodeId: config.nodeId,
        label: options.label,
        package: { name: resolved.package.packageName, version: resolved.package.version },
      })
      await writeReport(db, result.check.findings, { source: 'transfer', scope: set.manifest.id })
      if (!result.runId) {
        printTransferFindings(
          io,
          inBin ? placeNamed(result.check, inBin.text ?? inBin.key) : result.check,
        )
        throw new CliError(
          'refused',
          `${target} was refused: ${result.check.outstanding.length} finding(s) outstanding. Nothing was written, and the site has not started.`,
        )
      }
      if (isNew) await settleMain(db, { config })
      const c = result.check.counts
      const placed = describePlaced(
        resolved.blobs.size > 0
          ? await placeBlobs(await mediaStoreFor(config), resolved.blobs, resolved.openBlob)
          : null,
      )
      lines.push(
        `  bundle      ${set.manifest.id}: ${c.create} created, ${c.update} updated` +
          `${result.published.length > 0 ? `, ${result.published.length} published` : ''} (run ${result.runId})`,
      )
      if (placed) lines.push(`  blobs       ${placed}`)
      if (set.manifest.carries?.code) lines.push(CARRIES_CODE)
      if (covered.length > 0 && skipWorkflows && !isNew)
        await recordWorkflowsSkipped(
          db,
          `${resolved.package.packageName}@${resolved.package.version}`,
          covered,
          config.nodeId,
          result.runId,
        )
      for (const failure of result.publishFailures)
        io.warning(`  not published  ${failure.key}: ${failure.reason}`)
      for (const says of result.timesLeft) io.warning(`  left out  ${says}`)
      await recordInLedger(db, {
        name: `site apply ${set.manifest.id}`,
        kind: 'transfer',
        durationMs: Math.round(performance.now() - started),
        appliedBy: config.nodeId,
        note: `run ${result.runId}, ${resolved.package.packageName}@${resolved.package.version} (start --bundle)`,
      })
      imported = true
    }
  } finally {
    if (seedDir) rmSync(seedDir, { recursive: true, force: true })
    await stager.close()
  }
  // The content landed under a cache this process had already constructed.
  if (imported) server.cache.invalidate()
  return { lines, reboot }
}

export interface FromFileOptions {
  name?: string
  postgres: boolean
  install: boolean
  allowMissingMedia: boolean
  /** A pull already holds the passphrase it sealed the file with. */
  passphrase?: string
}

/**
 * `start --from <file>` (story 105): an empty folder in, a working site out —
 * scaffolded as `init` scaffolds one, its packages installed, and the file
 * imported as a replace so nothing of the scaffold's own starting point stays.
 * The new administrator's password is printed here, once.
 */
/** Sets each `NAME=value` in an env file that the process has not set already. */
function takeUpEnv(file: string): void {
  if (!existsSync(file)) return
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const match = /^\s*([A-Z][A-Z0-9_]*)=(.*)$/.exec(line)
    if (match && Bun.env[match[1] as string] === undefined)
      Bun.env[match[1] as string] = (match[2] as string).trim()
  }
}

export async function startFromFile(
  io: Io,
  from: string,
  options: FromFileOptions,
): Promise<{
  runId: string
  admin: { username: string; password: string } | null
  changes: number | null
}> {
  const file = resolve(cwd(), from)
  if (!existsSync(file)) throw new CliError('not_found', `${from} does not exist.`)
  if (hasSite())
    throw new CliError('conflict', 'There is a site here already.', {
      hint: '`crombolo site import <file> --replace` replaces it; start --from starts a new one in an empty folder.',
    })
  const dir = await ops.unpackBundle(file, cwd())
  const manifest = ops.readBundle(dir, cwd()).set.manifest
  if (manifest.scope !== 'site')
    throw new CliError('usage', `${from} is not a whole-site file.`, {
      hint: 'Write one with `crombolo site export`.',
    })
  const sealed =
    manifest.people !== undefined ||
    manifest.siteData !== undefined ||
    manifest.content === 'sealed'
  const passphrase = options.passphrase ?? (sealed ? await passphraseForPeople() : undefined)
  if (sealed && !passphrase)
    throw new CliError('auth', `${from} is sealed.`, {
      hint: `Set ${PASSPHRASE_ENV} to its passphrase.`,
    })

  for (const scaffolded of scaffoldFiles({
    siteName: options.name ?? manifest.provenance.siteName,
    postgres: options.postgres,
  })) {
    const target = join(cwd(), scaffolded.path)
    if (existsSync(target)) continue
    await mkdir(join(target, '..'), { recursive: true })
    if (scaffolded.copyFrom === undefined) await writeFile(target, scaffolded.text ?? '')
    else await Bun.write(target, Bun.file(scaffolded.copyFrom))
  }
  io.progress(`  scaffolded a site for ${manifest.provenance.siteName || 'the file'}`)
  // Bun read .env before it was written, so the database it names is taken up here.
  takeUpEnv(join(cwd(), '.env'))
  if (options.install) {
    const install = Bun.spawnSync(['bun', 'install'], {
      cwd: cwd(),
      stdout: 'inherit',
      stderr: 'inherit',
    })
    if (install.exitCode !== 0)
      throw new CliError('internal', '`bun install` failed.', {
        hint: 'Run it, then `crombolo site import <file> --replace`.',
      })
  }

  const config = await siteConfig()
  const { db, seededAdminPassword } = await bootstrapDatabase(config)
  await db.close()
  const result = await ops.contentImport(config, {
    bundle: dir,
    passphrase,
    replace: 'replace',
    allowMissingBlobs: options.allowMissingMedia,
    backupTaken: true,
    label: `start --from ${basename(file)}`,
    // Story 669: a site being made from a file is written whole, workflows or not.
    skipWorkflows: true,
    firstContent: true,
  })
  for (const problem of result.problems) io.warning(`  ${problem}`)
  if (!result.runId) {
    printTransferFindings(io, result.check)
    throw new CliError(
      'refused',
      'The file could not be imported; the scaffolded site is left as it is.',
    )
  }
  io.say(`  imported ${result.check.counts.create} item(s), run ${result.runId}`)
  sayHeldChanges(io, result.bundle)
  const placed = describePlaced(result.blobs)
  if (placed) io.say(`  media    ${placed}`)
  if (seededAdminPassword)
    banner(io, [
      'Sign in with (shown once)',
      `  username  ${config.adminLogin}`,
      `  password  ${seededAdminPassword}`,
    ])
  return {
    runId: result.runId,
    admin: seededAdminPassword
      ? { username: config.adminLogin, password: seededAdminPassword }
      : null,
    changes: result.bundle.changes ?? null,
  }
}
