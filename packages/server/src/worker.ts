/**
 * A node that runs the background jobs and nothing else (story 223): core's,
 * the site's and its bundles' jobs and schedules, on the core every node is
 * built on. It answers `/health` alone; no page, back office or API is
 * mounted. docs/operations.md, "Running a cluster".
 */
import type { WritesPaused } from '@crombolo/data'
import type { Server } from 'bun'
import type { CromboloConfig } from './config.ts'
import { VERSION } from './config.ts'
import { createCore } from './core.ts'
import { closeTables } from './custom-tables.ts'
import type { BackgroundJobs } from './jobs.ts'
import { logger } from './logging.ts'
import type { MemoryReport } from './memory-watch.ts'
import type { JobRunner } from './owner-jobs.ts'
import type { SchemaBoot } from './schema.ts'
import { createSeoHost } from './seo.ts'
import type { MemoryHooks, SiteMemory } from './site-memory.ts'
import { restartField } from './staging-unavailable.ts'
import { stopTelemetry } from './telemetry.ts'

export interface WorkerHealth {
  /** False once the database is ahead of this node, as on any node that writes. */
  ok: boolean
  readOnly: boolean
  /** It has to be restarted to take the types that were published (story 1109). */
  restart?: true
  /** Story 636: standing aside for an upgrade its release cannot follow. */
  holding: boolean
  paused: WritesPaused | null
  version: string
  revision: string
  nodeId: string
  role: 'worker'
  /** The job this worker is running, and when it last claimed one. */
  jobs: { running: string | null; lastClaimAt: string | null }
  /** Story 699: whether it is short of memory, and how much it holds; absent with no limit known. */
  degraded?: boolean
  memory?: MemoryReport
}

export interface WorkerHandle {
  config: CromboloConfig
  db: Awaited<ReturnType<typeof createCore>>['db']
  schema: SchemaBoot
  /** A worker never seeds, so there is never a password to print. */
  seededAdminPassword: undefined
  health(): WorkerHealth
  memory: SiteMemory | undefined
  /** `/health`, and no answer to anything else. */
  fetch(request: Request): Promise<Response>
  serveOptions: {
    port: number
    maxRequestBodySize: number
    fetch(request: Request, server: Server<unknown>): Promise<Response>
    websocket: { message(): void }
  }
  /** The wired bundles an administrator has disabled, and who did. */
  disabledBundles(): { id: string; by: string | null }[]
  /** Core's jobs; each run can be called directly. */
  jobs: BackgroundJobs
  /** The site's and bundles' jobs (story 187). */
  backgroundJobs: JobRunner
  /** What the site's code asked to send (story 746), run apart from its jobs. */
  sends: JobRunner
  /** Applies cache instructions other nodes appended; the interval calls this too. */
  poll(): Promise<number>
  /** Finishes or releases the running job, then closes the database. */
  close(): Promise<void>
}

export async function createWorker(
  config: CromboloConfig,
  options: { memory?: MemoryHooks } = {},
): Promise<WorkerHandle> {
  if (config.role !== 'worker')
    throw new Error(`createWorker needs the worker role, not '${config.role}'.`)
  let seo: ReturnType<typeof createSeoHost> | undefined
  const core = await createCore(config, {
    // E-mails are rendered here, pages never: no island needs its browser code.
    buildIslands: false,
    memory: options.memory,
    siteName: async () => (await seo?.siteDefaults())?.siteName ?? config.siteName,
  })
  const { db, schema, poller, bundleGrants, bundlePackages, jobs, jobRunner, sendsRunner } = core
  // For the site's name in the e-mails a form sends, as its settings give it.
  seo = createSeoHost({
    db,
    config,
    cache: core.cache,
    hasTemplate: () => true,
    isProtected: async () => true,
    draft: async () => undefined,
  })

  const health = (): WorkerHealth => {
    const paused = poller.paused
    return {
      ok: !schema.compatibilityMode && !poller.behind && !poller.holding,
      holding: poller.holding,
      readOnly: schema.compatibilityMode || poller.behind || paused !== undefined,
      ...restartField(schema.compatibilityMode || poller.restart),
      paused: paused ?? null,
      version: schema.nodeState.version,
      revision: schema.nodeState.revision,
      nodeId: schema.nodeId,
      role: 'worker',
      jobs: jobRunner.state(),
      ...core.memory?.health(),
    }
  }
  const fetch = async (request: Request): Promise<Response> => {
    if (new URL(request.url).pathname !== '/health') return new Response(null, { status: 404 })
    const report = health()
    return Response.json(report, {
      status: report.ok ? 200 : 503,
      headers: { 'cache-control': 'no-store' },
    })
  }

  await core.startJobs()
  core.memory?.start()
  logger('server').info('Crombolo {version} started on node {nodeId} as worker', {
    version: VERSION,
    nodeId: schema.nodeId,
  })

  return {
    config,
    db,
    schema,
    seededAdminPassword: undefined,
    health,
    memory: core.memory,
    fetch,
    serveOptions: {
      port: config.port,
      maxRequestBodySize: 1024,
      fetch: (request) => fetch(request),
      websocket: { message() {} },
    },
    disabledBundles: () =>
      config.bundles.flatMap((bundle) => {
        const pkg = bundlePackages.find((candidate) => candidate.id === bundle.id)
        if (!pkg || bundleGrants.isOn(bundle.id)) return []
        return [{ id: bundle.id, by: bundleGrants.state(pkg).disabledBy }]
      }),
    jobs,
    backgroundJobs: jobRunner,
    sends: sendsRunner,
    poll: () => poller.poll(),
    async close() {
      core.diagnostics.stop()
      await core.stopJobs()
      // A dispatch a job started finishes before the connection goes.
      await core.dispatcher.settled().catch(() => {})
      poller.stop()
      await closeTables(core.chains)
      await db.close()
      await stopTelemetry()
    },
  }
}
