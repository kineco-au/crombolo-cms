/**
 * Background jobs, as Umbraco runs them: scheduled publishing every minute and
 * version cleanup every hour when it is enabled, plus the search indexer
 * draining its queue, the audit log ageing out old entries hourly, and the
 * webhook and content notification queues. Each run can also be called
 * directly, which is how tests drive them. Every node that owns writes (`all`
 * and `api`) runs them; each schedule and queued item is claimed atomically, so
 * it runs once.
 */

import { type DocumentOperations, systemActor } from '@crombolo/content'
import type { NodeSchemaState } from '@crombolo/data'
import {
  AuditLog,
  assertNodeMayWrite,
  ContentBusyError,
  ContentEventRepository,
  type Db,
  DocumentRepository,
  ExtensionActivityLog,
  giveHandles,
  pruneCacheInstructions,
  removeKeptFigures,
  SearchIndex,
  sendSynonyms,
  sweepDeveloperReports,
  sweepScratchRecords,
  WebhookDeliveryRepository,
  WriteRejectedError,
} from '@crombolo/data'
import type { PublishedCache } from '@crombolo/render'
import { auditRetainedSince } from './adapters/audit.ts'
import { createElementPort } from './adapters/elements.ts'
import type { BinExpired, BinExpiry } from './bin-expiry.ts'
import type { ContentDispatcher } from './content-dispatch.ts'
import type {
  ContentNotificationRunner,
  ContentNotificationRunReport,
} from './content-notifications.ts'
import type { DeletedMedia } from './deleted-media.ts'
import { removeUnnamedFileObjects } from './file-items.ts'
import { logger } from './logging.ts'
import type { MediaFileStore } from './media-files.ts'
import { removeUnneededMedia } from './media-history.ts'
import { removeUnsavedMedia } from './placed-media.ts'
import { DELIVERY_STALE_AFTER_MS, MAX_ATTEMPTS, type RunReport } from './queue-retry.ts'
import { tracedJob } from './telemetry.ts'
import type { WebhookService } from './webhooks.ts'

/** The most rows of activity kept for one extension, oldest deleted first (story 327). */
export const ACTIVITY_CAP = 100_000

export interface JobsOptions {
  db: Db
  /** How often the scratch stores of visits an hour old are cleared (story 726). */
  scratchSweepMs?: number
  /** Whether a page type has a template: one with none is left out of site search (story 498). */
  hasTemplate?: (typeAlias: string) => boolean
  cache: PublishedCache
  nodeState: NodeSchemaState
  nodeId: string
  /** Told about each document a job changed, for the server event hub. */
  onDocumentChanged?: (key: string) => void
  scheduledPublishingMs?: number
  versionCleanup: {
    enabled: boolean
    keepAllVersionsNewerThanDays: number
    keepLatestVersionPerDayForDays: number
  }
  /** Temporary uploads past their lifetime are dropped hourly. */
  mediaFiles?: MediaFileStore
  /** Prepares pictures of people kept before they were, and deletes files left behind (story 868). */
  sweepPictures?: (stopped: () => boolean) => Promise<unknown>
  /** Moves drafts in Main into workspaces, until it says there are none left (story 1121). */
  settleMain?: (stopped: () => boolean) => Promise<boolean>
  settleMainMs?: number
  /** How often each clean-up runs: hourly unless a test says otherwise. */
  cleanupMs?: number
  /** Drains the delivery queue. */
  webhooks?: Pick<WebhookService, 'runDue'>
  webhooksMs?: number
  /** Turns recorded content events into deliveries and notifications (story 171). */
  dispatcher?: ContentDispatcher
  dispatcherMs?: number
  /** Days delivered webhooks, their log and dispatched events are kept; failed work stays. */
  eventRetentionDays?: number
  /** How often the search indexer looks for queued items; a write here also starts it at once. */
  searchIndexingMs?: number
  /** Days the audit log keeps an entry; 0 or absent keeps them forever. */
  auditRetentionDays?: number
  /** Removes what visitors searched for past the months it is kept (story 603). */
  removeOldSearches?: (now: Date) => Promise<number>
  /** How many days extension activity is kept (story 327); 0 keeps none. */
  extensionActivityDays?: number
  /** Story 943: the files of deleted media, and what finishes a deletion that was cut short. */
  deletedMedia?: DeletedMedia & { finish(): Promise<void> }
  /** Story 1152: what has been in the recycle bin for its days goes. */
  recycleBin?: Pick<BinExpiry, 'run'>
  /** Content notifications (story 045): queued by changes, sent here. Absent without e-mail. */
  contentNotifications?: ContentNotificationRunner
  contentNotificationsMs?: number
  /**
   * Publishes what a schedule says, as the site (story 170): recorded, tracked and
   * announced as an editor's publish is.
   */
  operations: DocumentOperations
  /** Story 699: whether the jobs that can wait do, while the site is short of memory. */
  waiting?: () => boolean
}

export interface ScheduledRun {
  published: string[]
  unpublished: string[]
  failed: Array<{ key: string; reason: string }>
  /** Not possible now: each keeps its time, and is tried again at the next run (story 962). */
  waiting: string[]
}

type DueSchedule = Awaited<ReturnType<DocumentRepository['dueSchedules']>>[number]

/** Another server did what a time says first. */
class TakenByAnother extends Error {}

export interface BackgroundJobs {
  runScheduledPublishing(now?: Date): Promise<ScheduledRun>
  /** Delivers the webhook and bundle events that are due. */
  runWebhooks(now?: Date): Promise<RunReport>
  /** Dispatches the content events waiting in the outbox (story 171). */
  runEvents(now?: Date): Promise<RunReport>
  /** Releases claims left by a node that died, and prunes delivered work. */
  runQueueUpkeep(now?: Date): Promise<void>
  /** Sends the content notifications that are due (story 045). */
  runContentNotifications(now?: Date): Promise<ContentNotificationRunReport>
  /** Indexes every queued item, and returns how many. docs/search.md. */
  runSearchIndexing(): Promise<number>
  /** Something was queued here: index it shortly, rather than at the next tick. */
  kickSearchIndexing(): void
  /** Deletes audit entries older than the retention period, and returns how many. */
  runAuditRetention(now?: Date): Promise<number>
  /** Deletes what visitors searched for past the months it is kept, and returns how many. */
  runSearchesRetention(now?: Date): Promise<number>
  /** Deletes extension activity older than the window, and past each extension's cap (story 327). */
  runActivityRetention(now?: Date): Promise<number>
  /** Runs whether or not the hourly job is enabled; the policy decides what goes. */
  runVersionCleanup(now?: Date): Promise<{ nodes: number; versionsDeleted: number }>
  /** Deletes what has been in the recycle bin for its days (story 1152). */
  runBinExpiry(now?: Date): Promise<BinExpired>
  start(): void
  /**
   * Disarms the timers, then waits for a run already going to finish, so a
   * server closing next never takes the database from under it.
   */
  stop(): Promise<void>
  /** Runs what fell due while the jobs that can wait did (story 699). */
  resume(): void
  /** Whether the timers are armed; false on a node whose role is not to run them. */
  started(): boolean
}

/** Finishes what was begun, then deletes the files whose time is up. Two servers at it do it once. */
export async function clearDeletedMedia(
  media: NonNullable<JobsOptions['deletedMedia']>,
  now = new Date(),
): Promise<number> {
  await media.finish()
  await media.settle()
  return media.clear(now)
}

export function createBackgroundJobs(options: JobsOptions): BackgroundJobs {
  const documents = new DocumentRepository(options.db, {
    nodeState: options.nodeState,
    nodeId: options.nodeId,
  })
  const elementRows = new DocumentRepository(options.db, {
    nodeState: options.nodeState,
    nodeId: options.nodeId,
    kind: 'element',
  })
  const timers: Array<ReturnType<typeof setInterval>> = []
  const search = new SearchIndex(options.db, { hasTemplate: options.hasTemplate })
  let indexing: Promise<number> | undefined
  let kicked: ReturnType<typeof setTimeout> | undefined
  /** Runs the timers started and have not finished, for `stop` to wait on. */
  const inFlight = new Set<Promise<unknown>>()
  const tracked = <T>(run: Promise<T>): Promise<T> => {
    inFlight.add(run)
    void run.finally(() => inFlight.delete(run)).catch(() => {})
    return run
  }

  /** Story 414: a change by the key it travels by, with the name it was given. */
  async function changeNamed(key: string): Promise<{ key: string; name: string | null }> {
    const row = await options.db.q
      .selectFrom('content_transfer_run')
      .select('name')
      .where('change_key', '=', key)
      .orderBy('started_at', 'desc')
      .executeTakeFirst()
    return { key, name: (row?.name as string | null | undefined) ?? null }
  }

  /** Does what one time says, giving it up once it is done or refused for good. */
  async function meetSchedule(
    rows: DocumentRepository,
    due: DueSchedule,
    does: (first: (tx: Db) => Promise<void>) => Promise<{
      ok: boolean
      reason?: string
      passing?: true
    }>,
    run: ScheduledRun,
  ): Promise<void> {
    try {
      const result = await does(async (tx) => {
        if (!(await rows.claimSchedule(due.id, tx))) throw new TakenByAnother()
      })
      if (result.ok) (due.action === 'Release' ? run.published : run.unpublished).push(due.key)
      else if (result.passing) run.waiting.push(due.key)
      else if (await rows.claimSchedule(due.id))
        run.failed.push({ key: due.key, reason: result.reason ?? '' })
    } catch (error) {
      if (error instanceof TakenByAnother) return
      run.waiting.push(due.key)
      if (!(error instanceof ContentBusyError))
        logger('jobs').error('The scheduled {what} of {key} failed, and is tried again: {error}', {
          what: due.action === 'Release' ? 'publish' : 'unpublish',
          key: due.key,
          error: String(error),
        })
    }
  }

  async function runScheduledPublishingUntraced(now = new Date()): Promise<ScheduledRun> {
    const run: ScheduledRun = { published: [], unpublished: [], failed: [], waiting: [] }
    // Paused, or behind the database: every time is left, to a server that may write or to later.
    const may = await assertNodeMayWrite(options.db, options.nodeState).catch((error: unknown) => {
      if (error instanceof WriteRejectedError) return undefined
      throw error
    })
    if (!may) return run
    for (const due of await documents.dueSchedules(now)) {
      // One that waits holds back what is due after it for the same page.
      if (run.waiting.includes(due.key)) continue
      const cultures = due.culture ? [due.culture] : null
      await meetSchedule(
        documents,
        due,
        async (first) => {
          const actor = systemActor('The schedule', {
            note: `scheduled${due.culture ? ` (${due.culture})` : ''}`,
            // Story 414: the change that set it, named as it fires.
            ...(due.changeKey ? { change: await changeNamed(due.changeKey) } : {}),
          })
          return due.action === 'Release'
            ? options.operations.publish(actor, due.key, { cultures, first })
            : options.operations.unpublish(actor, due.key, cultures, first)
        },
        run,
      )
    }
    // Library elements: no approvals and no redirects, so the port publishes them directly.
    for (const due of await elementRows.dueSchedules(now)) {
      if (run.waiting.includes(due.key)) continue
      const cultures = due.culture ? [due.culture] : null
      await meetSchedule(
        elementRows,
        due,
        (first) => {
          const elements = createElementPort(options.db, {
            nodeState: options.nodeState,
            nodeId: options.nodeId,
            onChange: () => options.cache.invalidate(),
            first,
          })
          return due.action === 'Release'
            ? elements.publish(due.key, cultures)
            : elements.unpublish(due.key, cultures)
        },
        run,
      )
    }
    // The operations recorded, announced and refreshed what they did themselves.
    return run
  }

  async function runEventsUntraced(now?: Date): Promise<RunReport> {
    // A run a commit already started finishes first, so this sees what it left.
    await options.dispatcher?.settled()
    return (
      (await options.dispatcher?.runDue(notBefore(now))) ?? {
        claimed: 0,
        done: 0,
        retrying: 0,
        failed: 0,
      }
    )
  }

  /**
   * Hourly: claims left by a node that died go back in their queues, and what
   * was delivered long enough ago goes (story 171). Failed work stays until
   * someone retries it.
   */
  async function runQueueUpkeep(now = new Date()): Promise<void> {
    const deliveries = new WebhookDeliveryRepository(options.db)
    await deliveries.releaseStale(new Date(now.getTime() - DELIVERY_STALE_AFTER_MS), MAX_ATTEMPTS)
    const days = options.eventRetentionDays ?? 30
    if (days > 0) {
      const before = new Date(now.getTime() - days * 86_400_000)
      await deliveries.prune(before)
      await new ContentEventRepository(options.db).prune(before)
    }
    // Every node starts from the newest instruction at boot, so a day's history is plenty.
    await pruneCacheInstructions(options.db, new Date(now.getTime() - 86_400_000))
  }

  async function runContentNotificationsUntraced(
    now = new Date(),
  ): Promise<ContentNotificationRunReport> {
    // What is waiting in the outbox is queued first, so it goes in this run.
    await runEvents(now)
    const runner = options.contentNotifications
    return runner ? runner.runDue(now) : { claimed: 0, sent: 0, skipped: 0, retrying: 0, failed: 0 }
  }

  async function runAuditRetentionUntraced(now = new Date()): Promise<number> {
    const before = auditRetainedSince(options.auditRetentionDays ?? 0, now)
    return before ? new AuditLog(options.db).prune(before) : 0
  }

  async function runSearchesRetentionUntraced(now = new Date()): Promise<number> {
    return (await options.removeOldSearches?.(now)) ?? 0
  }

  async function runActivityRetentionUntraced(now = new Date()): Promise<number> {
    const store = new ExtensionActivityLog(options.db)
    const days = options.extensionActivityDays ?? 14
    // Nothing kept is everything older than now.
    let removed = await store.prune(new Date(now.getTime() - days * 86_400_000))
    for (const id of await store.extensions()) removed += await store.cap(id, ACTIVITY_CAP)
    return removed
  }

  async function runVersionCleanupUntraced(now = new Date()) {
    const done = await documents.cleanupVersions(now, options.versionCleanup)
    const media = await documents.ofKind('media').cleanupVersions(now, options.versionCleanup)
    done.nodes += media.nodes
    done.versionsDeleted += media.versionsDeleted
    if (options.mediaFiles) await removeUnneededMedia(options.db, options.mediaFiles)
    // Story 450: a File's upload goes with the last version naming it.
    if (options.mediaFiles) await removeUnnamedFileObjects(options.db, options.mediaFiles.store)
    return done
  }

  let stopping = false
  async function runBinExpiryUntraced(now = new Date()): Promise<BinExpired> {
    return (await options.recycleBin?.run(now, () => stopping)) ?? { deleted: [], passed: [] }
  }

  /** The later of the time asked for and now: what was queued a moment ago is due too. */
  const notBefore = (asked: Date | undefined) =>
    new Date(Math.max(asked?.getTime() ?? 0, Date.now()))

  async function runWebhooksUntraced(now?: Date): Promise<RunReport> {
    await runEvents(now)
    return (
      (await options.webhooks?.runDue(notBefore(now))) ?? {
        claimed: 0,
        done: 0,
        retrying: 0,
        failed: 0,
      }
    )
  }

  let preparedAt = 0
  /** At most once a minute while it answers; one that does not says so as it is written to. */
  async function prepareSiteSearch(): Promise<void> {
    if (Date.now() - preparedAt < 60_000) return
    try {
      await search.prepareSite()
      preparedAt = Date.now()
    } catch (error) {
      logger('jobs').debug('Site search could not be asked what it holds', { error })
    }
  }

  let synonymsAgainAt = 0
  let synonymsTriedAt = 0
  let synonymsFailed = false
  /** Synonyms changed since they were sent; all of them as it starts and hourly, as the service may have lost them. */
  async function sendSynonymsDue(): Promise<void> {
    // One that fails is given half a minute.
    if (synonymsFailed && Date.now() - synonymsTriedAt < 30_000) return
    synonymsTriedAt = Date.now()
    const again = Date.now() >= synonymsAgainAt
    try {
      await sendSynonyms(options.db, { again })
      if (again) synonymsAgainAt = Date.now() + 60 * 60_000
      synonymsFailed = false
    } catch (error) {
      if (!synonymsFailed)
        logger('jobs').warning('Site search did not take the synonyms: {error}', {
          error: error instanceof Error ? error.message : String(error),
        })
      synonymsFailed = true
    }
  }

  // Its own guard rather than `guarded`: indexing a big rebuild must not hold up
  // a scheduled publish, and a kick while it runs joins the run in progress.
  function runSearchIndexing(): Promise<number> {
    indexing ??= prepareSiteSearch()
      .then(sendSynonymsDue)
      .then(() => search.indexAll())
      .finally(() => {
        indexing = undefined
      })
    return indexing
  }

  const waiting = () => options.waiting?.() ?? false
  /** The jobs that fell due while they waited. */
  const overdue = new Set<() => Promise<void>>()

  const indexQuietly = async () => {
    if (waiting()) return
    await tracked(runSearchIndexing()).catch((error: unknown) => {
      logger('jobs').error('Search indexing failed', { error })
    })
  }

  // One guard per job: a slow webhook run skips its own next tick, never a
  // scheduled publish's.
  const guarded = (job: () => Promise<unknown>) => {
    let running = false
    return async () => {
      if (running) return
      running = true
      try {
        await tracked(job())
      } catch (error) {
        logger('jobs').error('A background job failed', { error })
      } finally {
        running = false
      }
    }
  }

  const every = (ms: number, job: () => Promise<unknown>) => {
    const timer = setInterval(guarded(job), ms)
    timer.unref()
    timers.push(timer)
  }

  /** Clean-up, which waits while the site is short of memory and is then run once. */
  const hourly = (job: () => Promise<unknown>) => {
    const run = guarded(job)
    every(options.cleanupMs ?? 60 * 60_000, async () => {
      if (waiting()) overdue.add(run)
      else await run()
    })
  }

  // Story 262: each run a span and a count, on the role that ran it. The search
  // indexing tick and the queue's upkeep, every few seconds whether or not there
  // is work, are left out, so a quiet site sends nothing.
  const runScheduledPublishing = tracedJob('scheduled publishing', runScheduledPublishingUntraced)
  const runEvents = tracedJob('events', runEventsUntraced)
  const runContentNotifications = tracedJob(
    'content notifications',
    runContentNotificationsUntraced,
  )
  const runAuditRetention = tracedJob('audit retention', runAuditRetentionUntraced)
  const runSearchesRetention = tracedJob('site searches retention', runSearchesRetentionUntraced)
  const runActivityRetention = tracedJob(
    'extension activity retention',
    runActivityRetentionUntraced,
  )
  const runVersionCleanup = tracedJob('version cleanup', runVersionCleanupUntraced)
  const runBinExpiry = tracedJob('recycle bin', runBinExpiryUntraced)
  const runWebhooks = tracedJob('webhooks', runWebhooksUntraced)

  return {
    runScheduledPublishing,
    runVersionCleanup,
    runBinExpiry,
    runAuditRetention,
    runSearchesRetention,
    runActivityRetention,
    runWebhooks,
    runEvents,
    runQueueUpkeep,
    runContentNotifications,
    runSearchIndexing,
    kickSearchIndexing() {
      if (timers.length === 0 || kicked || waiting()) return
      kicked = setTimeout(() => {
        kicked = undefined
        void indexQuietly()
      }, 250)
      kicked.unref()
    },
    start() {
      stopping = false
      every(options.scheduledPublishingMs ?? 60_000, runScheduledPublishing)
      // The queue is shared, so this also picks up what other nodes wrote.
      const searchTimer = setInterval(indexQuietly, options.searchIndexingMs ?? 5_000)
      searchTimer.unref()
      timers.push(searchTimer)
      // More often than the other jobs: a receiver that is waiting notices a minute.
      if (options.webhooks) every(options.webhooksMs ?? 15_000, runWebhooks)
      // A commit nudges the dispatcher at once; this picks up what another node,
      // the command line or a crash left behind.
      if (options.dispatcher) every(options.dispatcherMs ?? 15_000, runEvents)
      every(60 * 60_000, runQueueUpkeep)
      // A digest waits a minute anyway; this is how soon after that it goes.
      const notifications = options.contentNotifications
      if (notifications) {
        every(options.contentNotificationsMs ?? 15_000, runContentNotifications)
        hourly(() => notifications.prune(new Date(Date.now() - 30 * 86_400_000)))
      }
      if (options.versionCleanup.enabled) hourly(runVersionCleanup)
      if (options.auditRetentionDays) hourly(runAuditRetention)
      if (options.removeOldSearches) hourly(runSearchesRetention)
      hourly(runActivityRetention)
      // Story 602: an analytics tool's answers are kept a month, for when it is down.
      hourly(() => removeKeptFigures(options.db, new Date(Date.now() - 30 * 86_400_000)))
      // Story 726: a visit's scratch store goes an hour after its last request; a read already
      // finds nothing of it, so this only clears the rows.
      // Story 799: a developer's report goes after its five minutes the same way.
      every(options.scratchSweepMs ?? 5 * 60_000, async () => {
        await sweepScratchRecords(options.db)
        await sweepDeveloperReports(options.db)
      })
      // Story 868: as it starts too, which is the first boot on this release.
      const { sweepPictures } = options
      if (sweepPictures) {
        const sweep = () => sweepPictures(() => timers.length === 0)
        void guarded(sweep)()
        hourly(sweep)
      }
      const { settleMain } = options
      if (settleMain) {
        let settled = false
        every(options.settleMainMs ?? 60_000, async () => {
          if (!settled) settled = await settleMain(() => timers.length === 0)
        })
      }
      // Story 869: whoever a server of a release before made has none yet.
      hourly(() => giveHandles(options.db))
      const { deletedMedia } = options
      if (deletedMedia) hourly(() => clearDeletedMedia(deletedMedia))
      if (options.recycleBin) hourly(runBinExpiry)
      const files = options.mediaFiles
      if (files) {
        hourly(() => files.cleanupExpired())
        hourly(() => removeUnsavedMedia(options.db, files))
      }
    },
    async stop() {
      stopping = true
      for (const timer of timers.splice(0)) clearInterval(timer)
      if (kicked) clearTimeout(kicked)
      kicked = undefined
      overdue.clear()
      await Promise.allSettled([...inFlight])
    },
    resume() {
      if (timers.length === 0) return
      this.kickSearchIndexing()
      for (const run of overdue) void run()
      overdue.clear()
    },
    started() {
      return timers.length > 0
    },
  }
}
