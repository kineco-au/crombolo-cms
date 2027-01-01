/**
 * The diagnostics port: health checks for what actually goes wrong on a site,
 * the troubleshooting report and the upgrade check. docs/diagnostics.md.
 */
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import type {
  DiagnosticsPort,
  HealthCheckGroup,
  HealthCheckResult,
} from '@crombolo/api-management/domain'
import { RemotePermissions } from '@crombolo/core'
import {
  ApprovalRepository,
  afterStandings,
  changedSince,
  compareStates,
  compareVersions,
  currentSchemaState,
  type Db,
  type LiveNode,
  type LostText,
  latestCheckpoint,
  liveNodes,
  lostTexts,
  memoryStandings,
  type NodeSchemaState,
  type QueueCounts,
  queueCounts,
  RESTART_TO_TAKE,
  RemoteTrustRepository,
  readWorkflows,
  searchProvidersOf,
  sql,
  storedBlockProblems,
  storedProblemLines,
  UserGroupRepository,
  UserRepository,
  WorkspaceFileRepository,
} from '@crombolo/data'
import { nobodyWords, stagesNobodyCanApprove } from '../approvals.ts'
import { backOfficeOverlap, overlapWarning, readBackOfficeSeen } from '../back-office-nodes.ts'
import { type CromboloConfig, describeDatabase, groupsManaged, VERSION } from '../config.ts'
import { BundleConfigurationError, pendingTablesSteps, tablesChainsFor } from '../custom-tables.ts'
import { cutShort } from '../cut-short.ts'
import { frameworkStanding } from '../database.ts'
import { type EmailPort, emailAvailability } from '../email.ts'
import type { MediaStore } from '../media-store.ts'
import { groupNames, missingGroupWords, missingMemberGroups } from '../member-groups-missing.ts'
import { type MembersSource, MembersSourceError, membersSourceFor } from '../members-remote.ts'
import { packagesMissing } from '../packages-wait.ts'
import { restartPending, restartPendingSays } from '../restart-pending.ts'
import { type NextStart, nextStart } from '../schema.ts'
import { unopenedHere, unopenedSays } from '../sealed-here.ts'
import { usableSecretKey } from '../secrets.ts'
import { needsRestart } from '../servers-to-restart.ts'
import { MEMORY_WORDS } from '../site-memory.ts'
import { filesLost } from '../staged-media.ts'
import { backofficeVersion } from '../status.ts'
import { type TelemetryStatus, telemetryStatus } from '../telemetry.ts'
import { upgradeStanding } from '../upgrade-holding.ts'

/** How recently a node must have polled to count as part of the cluster. */
const LIVE_WITHIN_MS = 60_000

const CHECKS = {
  database: { id: '6f1d4a8e-0047-4c1a-9e7d-000000000001', name: 'Database connection' },
  migrations: { id: '6f1d4a8e-0047-4c1a-9e7d-000000000002', name: 'Database upgrades' },
  media: { id: '6f1d4a8e-0047-4c1a-9e7d-000000000003', name: 'Media storage' },
  email: { id: '6f1d4a8e-0047-4c1a-9e7d-000000000004', name: 'E-mail delivery' },
  nodes: { id: '6f1d4a8e-0047-4c1a-9e7d-000000000005', name: 'Servers' },
  outgoing: { id: '6f1d4a8e-0047-4c1a-9e7d-000000000006', name: 'Outgoing changes' },
  routes: { id: '6f1d4a8e-0047-4c1a-9e7d-000000000007', name: 'Routes and pages' },
  settings: { id: '6f1d4a8e-0047-4c1a-9e7d-000000000008', name: 'Site settings' },
  code: { id: '6f1d4a8e-0047-4c1a-9e7d-000000000009', name: 'Installing code' },
  search: { id: '6f1d4a8e-0047-4c1a-9e7d-00000000000a', name: 'Search providers' },
  approvers: { id: '6f1d4a8e-0047-4c1a-9e7d-00000000000b', name: 'Approval workflows' },
  blocks: { id: '6f1d4a8e-0047-4c1a-9e7d-00000000000c', name: 'Blocks' },
  workspaces: { id: '6f1d4a8e-0047-4c1a-9e7d-00000000000d', name: 'Workspaces' },
  memory: { id: '6f1d4a8e-0047-4c1a-9e7d-00000000000e', name: 'Memory' },
  memberGroups: { id: '6f1d4a8e-0047-4c1a-9e7d-00000000000f', name: 'Member groups' },
  unfinished: { id: '6f1d4a8e-0047-4c1a-9e7d-000000000010', name: 'Work cut short' },
  secrets: { id: '6f1d4a8e-0047-4c1a-9e7d-000000000011', name: 'Keys and secrets' },
  typeFiles: { id: '6f1d4a8e-0047-4c1a-9e7d-000000000012', name: 'Type files' },
} as const

/** What is said of a file whose text is lost, by where it was kept (story 924). */
const lostTextSaid = ({ in: place, name, path }: LostText): string =>
  place === 'workspace'
    ? `The text of ${path} in the workspace "${name}" is lost. Save the file there again, or undo its changes to have Main's.`
    : place === 'main'
      ? `The text of ${path} kept for Main is lost. The file itself is used as it is.`
      : `The text of ${path} kept with the change "${name ?? 'Unnamed'}" is lost, so that change can't be shown, reverted or moved.`

/** Waiting longer than this means nothing is sending: no server is running its jobs, or one is stuck. */
export const BACKLOG_AFTER_MS = 10 * 60_000

const GROUPS: HealthCheckGroup[] = [
  {
    name: 'Database',
    checks: [
      { ...CHECKS.database, description: 'Whether the database answers, and which one it is.' },
      {
        ...CHECKS.migrations,
        description: 'Whether the database is up to date with this release and its schema files.',
      },
      {
        ...CHECKS.unfinished,
        description: 'Whether an import, a revert of one or a restore was stopped partway.',
      },
    ],
  },
  {
    name: 'Media',
    checks: [
      {
        ...CHECKS.media,
        description:
          'Whether uploaded files can be written and read, and published ones are there.',
      },
    ],
  },
  {
    name: 'E-mail',
    checks: [{ ...CHECKS.email, description: 'Whether this site can send e-mail.' }],
  },
  {
    name: 'Servers',
    checks: [
      {
        ...CHECKS.nodes,
        description: 'The servers running this site, and whether they run the same release.',
      },
      {
        ...CHECKS.outgoing,
        description:
          'Whether changes are reaching webhooks and the people who asked to hear of them.',
      },
    ],
  },
  {
    name: 'Search',
    checks: [
      {
        ...CHECKS.search,
        description: 'Which search the back office and the site use, and whether each answers.',
      },
    ],
  },
  {
    name: 'Content',
    checks: [
      {
        ...CHECKS.approvers,
        description:
          'Whether every stage of each approval workflow has someone who could approve it.',
      },
      {
        ...CHECKS.blocks,
        description:
          'Pages and Library items whose blocks would be refused on their next save, and where.',
      },
      {
        ...CHECKS.workspaces,
        description:
          'Open workspaces made before 0.94, which cannot be opened or published until the site converts them, and files whose text is lost.',
      },
      {
        ...CHECKS.memberGroups,
        description: 'Pages, media and settings that name a member group that doesn’t exist.',
      },
    ],
  },
  {
    name: 'Site',
    checks: [
      {
        ...CHECKS.routes,
        description:
          "Whether a route in the site's code answers at an address a published page also has, which hides the page.",
      },
      {
        ...CHECKS.settings,
        description:
          "Whether each site has at most one settings page, kept directly below the site's top page.",
      },
      {
        ...CHECKS.code,
        description:
          'Who may install code on this site, whether installed code is waiting for a restart, and which installed extensions cannot be used.',
      },
      {
        ...CHECKS.secrets,
        description: 'Whether the keys and secrets kept on this site can be opened.',
      },
      {
        ...CHECKS.typeFiles,
        description: 'Whether the site would start again on the type files it has now.',
      },
    ],
  },
]

/** Story 699: beside the servers, on a site that knows its memory limit. */
const MEMORY_CHECK = {
  ...CHECKS.memory,
  description: 'Whether each server keeps within the memory it has.',
}

/** Behind the latest content for longer than this, a node is worth a warning: it is not catching up. */
export const CONTENT_STALE_AFTER_MS = 60_000

/**
 * Which nodes serve older published content than the latest committed, and for
 * how long (story 174). Pure: `since` is when the first change a node lacks was
 * recorded. Numbers and times only, never content.
 */
export function freshnessResults(
  nodes: ReadonlyArray<Pick<LiveNode, 'nodeId' | 'servedCheckpoint'>>,
  latest: number,
  since: ReadonlyMap<string, Date>,
  at: Date,
): HealthCheckResult[] {
  const results: HealthCheckResult[] = []
  for (const node of nodes) {
    if (node.servedCheckpoint === null) continue
    if (node.servedCheckpoint >= latest) continue
    const from = since.get(node.nodeId)
    if (from && at.getTime() - from.getTime() > CONTENT_STALE_AFTER_MS)
      results.push(
        result(
          'Warning',
          `${node.nodeId} serves published content as of change ${node.servedCheckpoint}; the latest is ${latest}, since ${from.toISOString()}. It is not catching up: check it can reach the database, or restart it.`,
        ),
      )
  }
  return results
}

const QUEUE_LABELS = {
  changes: 'change(s) waiting to be passed on',
  webhooks: 'webhook delivery(ies)',
  notifications: 'change e-mail(s)',
} as const

/** What the outgoing queues say about delivery, worst first (story 171). Pure. */
export function outgoingResults(
  queues: Record<keyof typeof QUEUE_LABELS, QueueCounts>,
  at: Date,
): HealthCheckResult[] {
  const results: HealthCheckResult[] = []
  for (const [name, counts] of Object.entries(queues) as Array<
    [keyof typeof QUEUE_LABELS, QueueCounts]
  >) {
    if (counts.failed > 0)
      results.push(
        result(
          'Warning',
          `${counts.failed} ${QUEUE_LABELS[name]} failed. \`crombolo events failed\` says why; \`crombolo events retry --all\` sends them again.`,
        ),
      )
    if (counts.oldestPending && at.getTime() - counts.oldestPending.getTime() > BACKLOG_AFTER_MS)
      results.push(
        result(
          'Warning',
          `${counts.pending} ${QUEUE_LABELS[name]} waiting, the oldest since ${counts.oldestPending.toISOString()}. Check a server is running background jobs.`,
        ),
      )
  }
  if (results.length === 0) results.push(result('Success', 'Changes are going out as they happen.'))
  return results
}

export interface HealthCheckOptions {
  config: CromboloConfig
  db: Db
  media: MediaStore
  email?: EmailPort
  /** What this node deploys at; read from the database's own state when omitted. */
  nodeState?: NodeSchemaState
  now?: () => Date
  /** Published pages a route answers in place of (story 211). */
  hiddenByRoutes?: () => Promise<Array<{ route: string; owner: string; page: string; url: string }>>
  /** Settings pages that are not, or not alone, their site's settings (story 058). */
  siteSettingsFindings?: () => Promise<
    Array<{ kind: 'second' | 'deep'; name: string; counted?: string }>
  >
  /** Dependencies that claim to be bundles and are not usable ones, and why (story 306). */
  bundleProblems?: () => Array<{ packageName: string; problems: string[]; untyped?: unknown }>
  /** Granted extensions that could not start, and why (story 311). */
  failedExtensions?: () => readonly { id: string; reason: string }[]
  /** Story 850: the live site's members, where this site has none of its own. */
  membersSource?: MembersSource | undefined
  /** Story 850: the member groups the site's routes are limited to. */
  routeGroups?: () => readonly string[]
  /** Extensions whose `layout` setting names a layout the site no longer has (story 312). */
  lostLayouts?: () => readonly { id: string; layout: string }[]
}

/** Whether `schema/user-groups/` holds any group file. */
const groupFilesIn = (schemaDir: string): boolean => {
  const dir = join(schemaDir, 'user-groups')
  return (
    existsSync(dir) && readdirSync(dir, { recursive: true }).some((f) => String(f).endsWith('.ts'))
  )
}

const result = (
  resultType: HealthCheckResult['resultType'],
  message: string,
): HealthCheckResult => ({ resultType, message })

const failure = (error: unknown) => (error instanceof Error ? error.message : String(error))

const sentence = (text: string) => text.trimEnd().replace(/[.!?]?$/, (end) => end || '.')

/** Story 1285: what is said of the files the site would start on; never an error, as it runs. */
export function nextStartResults({ reads, problems, reason }: NextStart): HealthCheckResult[] {
  if (!reads) return [result('Info', 'This site doesn’t read type files as it starts.')]
  if (reason !== undefined)
    return [
      result(
        'Warning',
        `The site is running, but it wouldn’t start again with its files as they are: ${sentence(reason)}`,
      ),
    ]
  if (problems.length === 0)
    return [result('Success', 'The site would start again with the type files it has.')]
  return problems.map(({ file, line, path, message }) =>
    result(
      'Warning',
      `${file}${line ? `, line ${line}` : ''}: ${path ? `${path}: ` : ''}${sentence(message)} The site is running, but it wouldn’t start again with this file as it is. Put the file right before the site is restarted.`,
    ),
  )
}

function ago(then: Date, now: Date): string {
  const seconds = Math.max(0, Math.round((now.getTime() - then.getTime()) / 1000))
  return seconds < 2 ? 'just now' : `${seconds} seconds ago`
}

export function createDiagnosticsPort(options: HealthCheckOptions): DiagnosticsPort {
  const { config, db, media } = options
  const now = options.now ?? (() => new Date())
  const membersSource = options.membersSource ?? membersSourceFor(config)

  async function database(): Promise<HealthCheckResult[]> {
    const dialect = db.dialect.name === 'postgres' ? 'PostgreSQL' : 'SQLite'
    try {
      await db.q.selectNoFrom(sql<number>`1`.as('ok')).execute()
      return [result('Success', `${dialect} is answering (${describeDatabase(config)}).`)]
    } catch (error) {
      return [result('Error', `${dialect} is not answering: ${failure(error)}`)]
    }
  }

  async function migrations(): Promise<HealthCheckResult[]> {
    const results: HealthCheckResult[] = []
    try {
      const { pending, ahead } = await frameworkStanding(db)
      results.push(
        ahead.length > 0
          ? result(
              'Warning',
              `The database is ahead of Crombolo ${VERSION} by ${ahead.join(', ')}, which only add: this release runs on it as it is. Upgrade to the release that added them.`,
            )
          : pending.length === 0
            ? result('Success', `The database is up to date with Crombolo ${VERSION}.`)
            : result(
                'Error',
                `${pending.length} database upgrade(s) for Crombolo ${VERSION} have not run yet: ${pending.join(', ')}. Run \`crombolo upgrade\`.`,
              ),
      )
      for (const bundle of await pendingTablesSteps(db, tablesChainsFor(config)))
        if (bundle.pending.length > 0)
          results.push(
            result(
              'Error',
              `${bundle.id === 'site' ? "The site's own tables have" : `The bundle "${bundle.name}" has`} ${bundle.pending.length} upgrade step(s) that have not run yet. Run \`crombolo upgrade\`.`,
            ),
          )
      if (options.nodeState) {
        const state = await currentSchemaState(db)
        const difference = compareStates(options.nodeState, state)
        if (difference < 0)
          results.push(
            result(
              'Warning',
              `The database's schema is ${state.version} (revision ${state.revision}), newer than this server's ${options.nodeState.version} (revision ${options.nodeState.revision}): this server reads but refuses changes until it is replaced.`,
            ),
          )
        else if (difference > 0)
          results.push(
            result(
              'Warning',
              `This server's schema files are ${options.nodeState.version} (revision ${options.nodeState.revision}), ahead of the database's ${state.version} (revision ${state.revision}).`,
            ),
          )
      }
      // Story 552: the host's definitions are the only ones, so these files are left unread.
      if (groupsManaged(config) && groupFilesIn(config.schemaDir))
        results.push(
          result('Warning', 'Group files in schema/user-groups/ are not read on this site'),
        )
    } catch (error) {
      results.push(
        result(
          'Error',
          error instanceof BundleConfigurationError
            ? error.problems.join(' ')
            : `The upgrade state could not be read: ${failure(error)}`,
        ),
      )
    }
    return results
  }

  async function mediaStorage(): Promise<HealthCheckResult[]> {
    const key = `health-check/${crypto.randomUUID()}.txt`
    const written = new TextEncoder().encode('ok')
    try {
      await media.put(key, written, { contentType: 'text/plain' })
      const read = await media.get(key)
      const bytes = read ? await read.bytes() : undefined
      await media.delete(key)
      if (!bytes || new TextDecoder().decode(bytes) !== 'ok')
        return [result('Error', `A file written to ${media.description} could not be read back.`)]
      // Story 960: a published file nothing holds any more.
      const lost = await filesLost(db, media)
      return lost.length === 0
        ? [result('Success', `Files can be written to and read from ${media.description}.`)]
        : lost.map(({ workspace, file }) =>
            result(
              'Error',
              `media/${file} was published with "${workspace}" and can’t be found. Upload it again to its item, or publish the change again from where it was made.`,
            ),
          )
    } catch (error) {
      return [result('Error', `${media.description} could not be used: ${failure(error)}`)]
    }
  }

  function email(): HealthCheckResult[] {
    const availability = emailAvailability(options.email)
    if (availability.available)
      return [result('Success', `E-mail is sent through ${availability.description}.`)]
    const affects =
      availability.affects.length > 0
        ? ` Unavailable until it is: ${availability.affects.join(', ')}.`
        : ''
    return [
      result(
        availability.provider === 'log' ? 'Info' : 'Warning',
        `${availability.reason}${affects}`,
      ),
    ]
  }

  async function nodes(): Promise<HealthCheckResult[]> {
    const live = await liveNodes(db, { seenWithinMs: LIVE_WITHIN_MS })
    if (live.length === 0) return [result('Warning', 'No server has reported in the last minute.')]
    const at = now()
    const latest = await latestCheckpoint(db)
    const results = live.map((node) =>
      result(
        'Info',
        `${node.nodeId}${node.role ? ` (${node.role})` : ''} runs Crombolo ${node.cromboloVersion ?? 'of an unknown release'} with schema ${node.version ?? '?'} revision ${node.revision ?? '?'}, last seen ${ago(node.lastSeen, at)}${node.servedCheckpoint === null ? '' : `, serving published content as of change ${node.servedCheckpoint} of ${latest}`}.`,
      ),
    )
    const since = new Map<string, Date>()
    for (const node of live)
      if (node.servedCheckpoint !== null && node.servedCheckpoint < latest) {
        const from = await changedSince(db, node.servedCheckpoint)
        if (from) since.set(node.nodeId, from)
      }
    const releases = new Set(live.map((node) => node.cromboloVersion ?? 'unknown'))
    const schemas = new Set(live.map((node) => `${node.version}/${node.revision}`))
    // Story 636: by name, each still on an earlier release than this one.
    const older = live.filter(
      (node) => !node.cromboloVersion || compareVersions(node.cromboloVersion, VERSION) < 0,
    )
    const waiting: LiveNode[] = []
    for (const node of live)
      if (!older.includes(node) && (await needsRestart(db, node))) waiting.push(node)
    const summary =
      releases.size > 1
        ? result(
            'Warning',
            `The servers run different releases (${[...releases].join(', ')}). That is expected only while an upgrade rolls out.`,
          )
        : older.length > 0 || waiting.length > 0
          ? undefined
          : schemas.size > 1
            ? result(
                'Warning',
                'The servers deploy different schema files. That is expected only while a deploy rolls out.',
              )
            : result('Success', `${live.length} server(s) running Crombolo ${[...releases][0]}.`)
    results.unshift(
      ...(summary ? [summary] : []),
      ...older.map((node) =>
        result(
          'Warning',
          `${node.nodeId}${node.role ? ` (${node.role})` : ''} still runs Crombolo ${node.cromboloVersion ?? 'of an earlier release'}. Replace it with one on ${VERSION}.`,
        ),
      ),
      ...waiting.map((node) =>
        result(
          'Warning',
          `${node.nodeId}${node.role ? ` (${node.role})` : ''} ${RESTART_TO_TAKE}.`,
        ),
      ),
    )
    results.unshift(...freshnessResults(live, latest, since, at))
    const upgrade = await upgradeStanding(db)
    if (upgrade) results.unshift(result(upgrade.stopped ? 'Error' : 'Warning', upgrade.says))
    // Story 772: what a server lost of the work left until its answers had gone.
    for (const { nodeId, lost } of await afterStandings(db).catch(() => []))
      results.unshift(
        result(
          'Warning',
          `${nodeId}: ${lost} ${lost === 1 ? 'piece' : 'pieces'} of work left until after an answer lost since it started. The log says which.`,
        ),
      )
    // Story 623: two serving the back office together past a deploy's length, named; never an error.
    const overlap = backOfficeOverlap(live, await readBackOfficeSeen(db).catch(() => undefined), at)
    if (overlap) results.unshift(result('Warning', overlapWarning(overlap)))
    return results
  }

  async function memory(): Promise<HealthCheckResult[]> {
    const standings = await memoryStandings(db)
    if (standings.length === 0) return [result('Info', 'No server has said yet.')]
    return standings.map(({ nodeId, state, usedMb, limitMb }) =>
      result(
        state === 'ok' ? 'Success' : state === 'close' ? 'Warning' : 'Error',
        `${nodeId}: ${usedMb} of ${limitMb} MB in use.${state === 'ok' ? '' : ` ${MEMORY_WORDS[state]}`}`,
      ),
    )
  }

  const groups =
    config.memory?.limitMb === undefined
      ? GROUPS
      : GROUPS.map((group) =>
          group.name === 'Servers' ? { ...group, checks: [...group.checks, MEMORY_CHECK] } : group,
        )

  const runners: Record<string, () => HealthCheckResult[] | Promise<HealthCheckResult[]>> = {
    [CHECKS.database.id]: database,
    [CHECKS.migrations.id]: migrations,
    [CHECKS.media.id]: mediaStorage,
    [CHECKS.email.id]: email,
    [CHECKS.nodes.id]: nodes,
    [CHECKS.memory.id]: memory,
    [CHECKS.routes.id]: async () => {
      const hidden = (await options.hiddenByRoutes?.()) ?? []
      if (hidden.length === 0) return [result('Success', 'No route hides a published page.')]
      return hidden.map((h) =>
        result(
          'Warning',
          `The route ${h.route} (${h.owner}) answers ${h.url}, so the page "${h.page}" published there is never shown.`,
        ),
      )
    },
    [CHECKS.secrets.id]: async () => {
      if (!usableSecretKey(config.secretKey))
        return [result('Info', 'This site has no secret key, so it keeps no keys or secrets.')]
      const unopened = await unopenedHere(db, config)
      return unopened.length === 0
        ? [result('Success', 'The keys and secrets kept here can be opened.')]
        : unopened.map((each) => result('Error', unopenedSays(each)))
    },
    [CHECKS.typeFiles.id]: async () => {
      try {
        return nextStartResults(await nextStart(db, config))
      } catch (error) {
        return [result('Warning', `The type files could not be checked: ${failure(error)}`)]
      }
    },
    [CHECKS.unfinished.id]: async () => {
      const said = await cutShort(db, options.config)
      return said.length === 0
        ? [result('Success', 'Nothing was stopped partway.')]
        : said.map((each) => result('Error', each))
    },
    [CHECKS.settings.id]: async () => {
      const findings = (await options.siteSettingsFindings?.()) ?? []
      if (findings.length === 0)
        return [result('Success', 'Every settings page is where its site reads it.')]
      return findings.map((f) =>
        result(
          'Warning',
          f.kind === 'second'
            ? `"${f.name}" is a second settings page for its site, so it is not used: "${f.counted}" is.`
            : `"${f.name}" is a settings page below another page, so no site reads it. Move it directly below its site's top page.`,
        ),
      )
    },
    // Story 456: what is stored keeps rendering, but its next save is refused until fixed.
    [CHECKS.blocks.id]: async () => {
      const problems = await storedBlockProblems(options.db)
      if (problems.length === 0)
        return [result('Success', 'Every page’s blocks would be accepted on its next save.')]
      return [
        result(
          'Warning',
          `${problems.length} page(s) or Library item(s) hold blocks their next save would refuse; they still show as they are. \`crombolo content check\` lists each one and where.`,
        ),
        ...problems.flatMap((p) => storedProblemLines(p).map((line) => result('Warning', line))),
      ]
    },
    // Story 529: a workspace whose files this release no longer reads, until converted.
    [CHECKS.workspaces.id]: async () => {
      const left = await new WorkspaceFileRepository(options.db).leftBehind()
      const lost = await lostTexts(options.db)
      if (left.length === 0 && lost.length === 0)
        return [result('Success', 'Every open workspace can be opened and published.')]
      const lostFiles = lost.map((file) => result('Error', lostTextSaid(file)))
      const old = left.map((w) =>
        result(
          'Warning',
          `"${w.name}" was made before 0.94 and cannot be opened or published. Run \`crombolo upgrade definitions\` on the site to bring it up to date, or discard it.`,
        ),
      )
      return [...lostFiles, ...old]
    },
    // Story 850: what a group's rename left before 0.115.0, or its removal.
    [CHECKS.memberGroups.id]: async () => {
      let known: string[]
      try {
        known = membersSource
          ? (await membersSource.groups()).map((g) => g.name)
          : await groupNames(db)
      } catch (error) {
        if (error instanceof MembersSourceError) return [result('Warning', error.message)]
        throw error
      }
      const missing = await missingMemberGroups(db, config, known, options.routeGroups?.())
      if (missing.length === 0)
        return [result('Success', 'Every member group that pages, media and settings name exists.')]
      return missing.map((m) => result(m.in === 'code' ? 'Error' : 'Warning', missingGroupWords(m)))
    },
    // Story 229: a stage nobody could approve, and the pages waiting at it.
    [CHECKS.approvers.id]: async () => {
      const workflows = (await readWorkflows(options.db)).map((s) => s.workflow)
      const stuck = await stagesNobodyCanApprove(options.db, workflows)
      // Story 552: a group defined outside the site that the host has yet to make here.
      const here = new Set((await new UserGroupRepository(options.db).all()).map((g) => g.alias))
      const missing = groupsManaged(options.config)
        ? [...new Set(workflows.flatMap((w) => w.stages.flatMap((s) => s.approvers)))].filter(
            (alias) => !here.has(alias),
          )
        : []
      if (stuck.length === 0 && missing.length === 0)
        return [result('Success', 'Every workflow stage has someone who could approve it.')]
      const approvals = new ApprovalRepository(options.db)
      const out: HealthCheckResult[] = missing.map((alias) =>
        result('Warning', `Group ${alias}: missing in this site`),
      )
      const waitingAt = async (stage: (typeof stuck)[number]) => {
        let waiting = 0
        for (const request of await approvals.waitingPartsUnder(stage.workflowKey))
          if (
            (await approvals.steps(request.id)).some(
              (s) => s.state === 'waiting' && s.stage === stage.stage,
            )
          )
            waiting++
        return waiting
      }
      for (const stage of stuck) {
        const workspaces = await waitingAt(stage)
        const waiting = workspaces > 0 ? [`${workspaces} workspace(s)`] : []
        out.push(
          result(
            waiting.length > 0 ? 'Error' : 'Warning',
            `"${stage.workflow}": ${nobodyWords(stage)}${waiting.length > 0 ? ` ${waiting.join(' and ')} wait there.` : ' A workspace sent through it is refused.'}`,
          ),
        )
      }
      return out
    },
    [CHECKS.search.id]: async () => {
      const { backoffice, site } = searchProvidersOf(db)
      const checked = async (
        what: string,
        provider: { name: string; health?(): Promise<{ ok: boolean; detail?: string }> },
      ) => {
        try {
          const health = (await provider.health?.()) ?? { ok: true }
          return health.ok
            ? result('Success', `${what} uses ${provider.name}, which is answering.`)
            : result(
                'Error',
                `${what} uses ${provider.name}, which is not answering${health.detail ? `: ${health.detail}` : '.'}`,
              )
        } catch (error) {
          return result(
            'Error',
            `${what} uses ${provider.name}, which is not answering: ${failure(error)}`,
          )
        }
      }
      return [await checked('Back-office search', backoffice), await checked('Site search', site)]
    },
    [CHECKS.code.id]: async () => {
      const results: HealthCheckResult[] = []
      const verb = RemotePermissions.InstallCode
      const groups = (await new UserGroupRepository(db).all()).filter((group) =>
        group.permissions.includes(verb),
      )
      const users = await new UserRepository(db).all()
      for (const group of groups) {
        const members = users.filter((user) => user.groupKeys.includes(group.key)).length
        results.push(
          result(
            'Info',
            `The group "${group.name}" may install code on this site: ${members} user(s) in it.`,
          ),
        )
      }
      for (const rule of (await new RemoteTrustRepository(db).all()).filter(
        (candidate) => !candidate.disabled && candidate.permissions.includes(verb),
      ))
        results.push(
          result(
            'Info',
            `The CI rule "${rule.name}" (${rule.repository}) may install code on this site.`,
          ),
        )
      if (results.length === 0)
        results.push(result('Success', 'Nobody may install code on this site.'))
      for (const found of options.bundleProblems?.() ?? [])
        results.push(
          result(
            'Warning',
            found.untyped
              ? `${found.packageName} is turned off: it does not say it is an extension. Install a version that does.`
              : `${found.packageName} is not used: ${found.problems.join('; ')}.`,
          ),
        )
      for (const lost of options.lostLayouts?.() ?? [])
        results.push(
          result(
            'Warning',
            `The extension ${lost.id}'s layout setting names "${lost.layout}", which the site no longer has, so its pages render on their own. Choose another in Bundles → Installed.`,
          ),
        )
      for (const failed of options.failedExtensions?.() ?? [])
        results.push(
          result(
            'Warning',
            `The extension ${failed.id} is granted but could not start: ${failed.reason}`,
          ),
        )
      const missing = packagesMissing(config.siteDir)
      const pending = missing ? undefined : restartPending(config.siteDir)
      if (missing) results.push(result('Warning', missing))
      if (pending) results.push(result('Warning', restartPendingSays(pending)))
      return results
    },
    [CHECKS.outgoing.id]: async () =>
      outgoingResults(
        {
          changes: await queueCounts(db, 'content_event'),
          webhooks: await queueCounts(db, 'webhook_delivery'),
          notifications: await queueCounts(db, 'content_notification'),
        },
        now(),
      ),
  }

  return {
    groups: () => groups,

    async run(name) {
      const group = groups.find((candidate) => candidate.name === name)
      if (!group) return undefined
      return Promise.all(
        group.checks.map(async (check) => {
          try {
            return {
              id: check.id,
              results: await (runners[check.id] as () => Promise<HealthCheckResult[]>)(),
            }
          } catch (error) {
            return {
              id: check.id,
              results: [result('Error', `The check failed: ${failure(error)}`)],
            }
          }
        }),
      )
    },

    async troubleshooting() {
      const availability = emailAvailability(options.email)
      const state = options.nodeState
      const items: Array<[string, string | undefined]> = [
        ['Crombolo version', VERSION],
        ['Backoffice version', backofficeVersion()],
        ['Runtime', `Bun ${Bun.version}`],
        ['Operating system', `${process.platform} ${process.arch}`],
        ['Mode', config.development ? 'Development' : 'Production'],
        ['Server', `${config.nodeId} (${config.role})`],
        ['Database', db.dialect.name === 'postgres' ? 'PostgreSQL' : 'SQLite'],
        ['Database location', describeDatabase(config)],
        ['Schema', state ? `${state.version} revision ${state.revision}` : undefined],
        ['Upgrade policy', config.upgradePolicy],
        ['Media storage', media.description],
        [
          'E-mail',
          availability.available ? (availability.description ?? undefined) : 'Not configured',
        ],
        ['Back-office search', searchProvidersOf(db).backoffice.name],
        ['Site search', searchProvidersOf(db).site.name],
        ['Log level', config.logLevel],
        ['Telemetry', describeTelemetry(telemetryStatus())],
        ['Time zone', Intl.DateTimeFormat().resolvedOptions().timeZone],
        ['Server time', now().toISOString()],
      ]
      return {
        items: items
          .filter((item): item is [string, string] => item[1] !== undefined)
          .map(([name, data]) => ({ name, data })),
      }
    },
  }
}

/** Where traces, metrics and logs go, or that they go nowhere (story 262); never the headers. */
export function describeTelemetry(status: TelemetryStatus): string {
  if (!status.enabled) return 'Not sent anywhere'
  return `Sent to ${status.endpoint} as ${status.serviceName} (${status.role})`
}
