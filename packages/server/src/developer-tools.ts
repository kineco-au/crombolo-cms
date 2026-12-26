/**
 * The developer tools (story 799): who may ask what drew a page, the report of a developer
 * render as it is kept for them, and the routes the command line and the back office read it by.
 * docs/rendering.md, "What drew a page".
 */
import { hasSection, type Principal } from '@crombolo/api-management/domain'
import {
  DEVELOPER_REPORT_VERSION,
  type DeveloperReport,
  type PageTools,
  type ReportComponent,
  type ReportData,
  type ReportDrawing,
  type ReportLogs,
  type ReportProperty,
  type ReportRoute,
} from '@crombolo/common'
import { normaliseUuid, ObjectTypes } from '@crombolo/core'
import {
  ContentTypeRepository,
  changeDeveloperReport,
  type Db,
  describeRefFailure,
  developerReport,
  keepDeveloperReport,
  type Workspace,
  WorkspaceFileRepository,
  WorkspaceRepository,
} from '@crombolo/data'
import {
  type DeveloperRenderResult,
  type LanguageVersion,
  type LineRecorder,
  lineText,
} from '@crombolo/render'
import type { CromboloConfig } from './config.ts'
import { resolveWithin } from './content-commands/reach.ts'
import type { TypeChecks, TypeFindings } from './live-reload.ts'
import { logger } from './logging.ts'
import { fieldsOfTypes, type PageToolsAsked, pageToolsOf } from './page-tools.ts'
import { postsOf } from './post-activity.ts'
import type { RemoteContext } from './remote-context.ts'
import { reportHead } from './report-head.ts'
import {
  reportProblems,
  type SiteFolders,
  TYPES_OF_A_WORKSPACE,
  withTypes,
} from './report-problems.ts'
import { routeTable, write } from './route-table.ts'
import { workspaceHeaderOf } from './workspace-header.ts'

/** The capability a site answers `crombolo content inspect` under. */
export const CONTENT_INSPECT = 'content-inspect'

/** Whether a request for a report waits for the type check, as the command's `--problems` does. */
export const waitsForTypes = (url: URL): boolean => url.searchParams.get('types') === 'settled'

/** Seconds one may go without sending anything: an upper limit, not how long a check should take. */
export const TYPE_CHECK_IDLE_SECONDS = 120

export const DEVELOPER_TOOLS_OFF =
  'What drew a page is not told on this site: CROMBOLO_DEVELOPER_TOOLS=true turns it on.'

/** Why someone may ask for no report here; undefined where they may, of a page they may read. */
export function developerToolsRefusal(
  config: Pick<CromboloConfig, 'developerTools'>,
  principal: Principal,
): { code: string; title: string } | undefined {
  if (!config.developerTools) return { code: 'turned-off', title: DEVELOPER_TOOLS_OFF }
  if (!hasSection(principal, 'code'))
    return { code: 'forbidden', title: 'Looking into what drew a page needs the Code permission.' }
  return undefined
}

/** Why someone may not have Page tools at all (story 582): they work on no page. */
export function pageToolsRefusal(
  principal: Principal,
): { code: string; title: string } | undefined {
  return hasSection(principal, 'site')
    ? undefined
    : { code: 'forbidden', title: 'Page tools need the Content permission.' }
}

/** Marks each component whose file the workspace changed. */
const withChanged = (
  components: readonly ReportComponent[],
  changed: ReadonlySet<string>,
): ReportComponent[] =>
  components.map((one) => ({
    ...one,
    ...(one.file && changed.has(one.file.replace(/^[^/]+/, 'components'))
      ? { changed: true as const }
      : {}),
    children: withChanged(one.children, changed),
  }))

const drawingsIn = (components: readonly ReportComponent[]): ReportDrawing[] =>
  components.flatMap((one) => [...one.drawings, ...drawingsIn(one.children)])

/** What a page logged, each line by the innermost component of it that the report lists. */
function pageLogs(lines: LineRecorder, components: readonly ReportComponent[]): ReportLogs {
  const listed = new Set(drawingsIn(components).map(({ id }) => id))
  const logs = lines.logs(lineText)
  return {
    ...logs,
    lines: logs.lines.map(({ drawings = [], ...line }) => {
      const drawing = drawings.find((id) => listed.has(id))
      return { ...line, ...(drawing === undefined ? {} : { drawing }) }
    }),
  }
}

/** A report as it is kept, with what its page writes. */
export interface ReportedPage {
  person: string
  report: DeveloperReport
  lines: LineRecorder
  /** What `lines.changes` was as it was last kept. */
  kept: number
  /** Its writes, one at a time, each of the latest. */
  keeping: Promise<void>
}

/** Keeps a page's report again, with `more` and what has been logged since; nothing where neither is. */
export async function keepReported(
  db: Db,
  page: ReportedPage,
  more?: Partial<DeveloperReport>,
): Promise<void> {
  const { changes } = page.lines
  if (!more && changes === page.kept) return
  page.kept = changes
  page.report = {
    ...page.report,
    ...more,
    logs: pageLogs(page.lines, page.report.components),
  }
  page.keeping = page.keeping
    .catch(() => {})
    .then(() => changeDeveloperReport(db, page.person, page.report))
  await page.keeping
}

/** Says what the type of each page and block drawn is called. */
async function nameTypes(
  db: Db,
  components: readonly ReportComponent[],
  workspace: Pick<Workspace, 'id' | 'key'> | undefined,
): Promise<void> {
  const subjects = drawingsIn(components).flatMap(({ of }) => (of?.type ? [of] : []))
  const names = await new ContentTypeRepository(db, {
    ...(workspace ? { workspace: { id: workspace.id, key: workspace.key } } : {}),
  }).namesByAlias([...new Set(subjects.map(({ type }) => type as string))])
  for (const of of subjects) {
    const name = names.get(of.type as string)
    if (name) of.typeName = name
  }
}

/**
 * Every property each type has, in the type's own order: what holds nothing is not among what
 * was stored, and what a template asked for that its type has not is no property of it.
 */
async function withEveryProperty(
  db: Db,
  data: ReportData,
  page: { type: string },
  workspace: Pick<Workspace, 'id' | 'key'> | undefined,
): Promise<ReportData> {
  const types = new ContentTypeRepository(db, {
    ...(workspace ? { workspace: { id: workspace.id, key: workspace.key } } : {}),
  })
  const known = new Map<string, Promise<string[] | undefined>>()
  const aliasesOf = (alias: string) => {
    const found =
      known.get(alias) ??
      types.byAlias(alias).then(async (type) => {
        if (!type) return undefined
        const all = [...type.properties, ...(await types.resolveProperties(type.key))]
        return [...new Set(all.map((property) => property.alias))]
      })
    known.set(alias, found)
    return found
  }
  const filled = async <T extends { properties: ReportProperty[] }>(
    one: T,
    type: string | null,
  ): Promise<T> => {
    const aliases = type === null ? undefined : await aliasesOf(type)
    if (!aliases) return one
    const held = new Map(one.properties.map((property) => [property.alias, property]))
    return {
      ...one,
      properties: aliases.map(
        (alias) => held.get(alias) ?? { alias, value: null, from: 'nothing' },
      ),
    }
  }
  const blocks: ReportData['blocks'] = {}
  for (const [key, block] of Object.entries(data.blocks))
    blocks[key] = {
      ...(await filled(block, block.type)),
      ...(block.settings ? { settings: await filled(block.settings, block.settings.type) } : {}),
    }
  return { ...(await filled(data, page.type)), blocks }
}

export interface PageRenderAsked {
  principal: Principal
  page: { key: string; name: string; type: string; culture: string | null; url: string | null }
  workspace?: Pick<Workspace, 'id' | 'key' | 'name'>
  /** The page's languages and their addresses, which its head should link to. */
  versions?: readonly LanguageVersion[]
}

export interface DeveloperRenderAsked extends PageRenderAsked {
  /** What an editor is shown of the page, in a preview. */
  tools?: PageTools
  /** What its code and Crombolo wrote as it was drawn. */
  lines: LineRecorder
  route?: ReportRoute
  /** The site's type check. */
  types: TypeChecks
  /** Whether the report waits for one that is running; else it is put right once that is done. */
  waits?: boolean
}

/** What drew a page, as far as someone who edits it is told (story 582). */
export type PageReport = Pick<DeveloperReport, 'version' | 'id' | 'made' | 'status'> & {
  page: Pick<DeveloperReport['page'], 'key' | 'name' | 'culture'>
  workspace: DeveloperReport['workspace']
  tools: PageTools
}

const statusOf = (result: DeveloperRenderResult): DeveloperReport['status'] =>
  result.status === 'ok'
    ? 'drawn'
    : result.status === 'outcome' || result.status === 'noTemplate'
      ? result.status
      : 'failed'

/** What Page tools shows of a developer render, but for what `mayOpen` refuses. */
export async function toolsOf(
  db: Db,
  result: DeveloperRenderResult,
  { page, workspace, versions = [] }: PageRenderAsked,
  mayOpen: PageToolsAsked['mayOpen'],
): Promise<PageTools> {
  const { data, fields } = result.drawn ?? {}
  return pageToolsOf({
    page,
    ...(data ? { data } : {}),
    ...(fields ? { fields } : {}),
    ...(result.status === 'ok' ? { head: await reportHead(db, result.html, versions) } : {}),
    typeOf: fieldsOfTypes(
      new ContentTypeRepository(
        db,
        workspace ? { workspace: { id: workspace.id, key: workspace.key } } : {},
      ),
    ),
    mayOpen,
  })
}

/** Keeps for someone without Code what Page tools shows them, and nothing else of the render. */
export async function keepPageReport(
  db: Db,
  result: DeveloperRenderResult,
  { principal, page: { key, name, culture }, workspace }: PageRenderAsked,
  tools: PageTools,
): Promise<string> {
  const report: PageReport = {
    version: DEVELOPER_REPORT_VERSION,
    id: crypto.randomUUID(),
    made: new Date().toISOString(),
    page: { key, name, culture },
    workspace: workspace ? { key: workspace.key, name: workspace.name } : null,
    status: statusOf(result),
    tools,
  }
  await keepDeveloperReport(db, principal.id, report)
  return report.id
}

/** A kept report as someone without Code is told it: they may have had Code when it was made. */
const forEditors = ({
  version,
  id,
  made,
  status,
  page: { key, name, culture },
  workspace,
  tools,
}: DeveloperReport | PageReport): PageReport | undefined =>
  tools && { version, id, made, status, page: { key, name, culture }, workspace, tools }

/**
 * The report of a developer render, kept for whoever asked for it; undefined for a render that
 * was not one. Its page carries `result.html`, and nothing of the report but its numbers.
 */
export async function keepReport(
  db: Db,
  result: DeveloperRenderResult,
  asked: DeveloperRenderAsked,
  folders: SiteFolders,
): Promise<ReportedPage | undefined> {
  const { principal, page, workspace, versions = [], lines, route } = asked
  const { drawn } = result
  if (!drawn && result.status !== 'noTemplate') return undefined
  const changed = workspace
    ? new Set(
        (await new WorkspaceFileRepository(db).changes(workspace.id))
          .map(({ path }) => path)
          .filter((path) => /^(components|schema)\//.test(path)),
      )
    : undefined
  const components = drawn?.components ?? []
  await nameTypes(db, components, workspace)
  const kept = lines.changes
  const report: DeveloperReport = {
    version: DEVELOPER_REPORT_VERSION,
    id: crypto.randomUUID(),
    made: new Date().toISOString(),
    page,
    workspace: workspace ? { key: workspace.key, name: workspace.name } : null,
    status: statusOf(result),
    ...(result.status === 'outcome'
      ? {
          outcome: {
            status: result.outcome.status,
            ...(result.outcome.location ? { location: result.outcome.location } : {}),
            ...(drawn?.outcomeBy ? { by: drawn.outcomeBy } : {}),
          },
        }
      : {}),
    ...(drawn?.error ? { error: drawn.error } : {}),
    ms: Math.round((drawn?.ms ?? 0) * 100) / 100,
    components: changed ? withChanged(components, changed) : components,
    ...(drawn?.data ? { data: await withEveryProperty(db, drawn.data, page, workspace) } : {}),
    logs: pageLogs(lines, components),
    ...(drawn?.timing ? { timing: drawn.timing } : {}),
    ...(result.status === 'ok' ? { head: await reportHead(db, result.html, versions) } : {}),
    ...(route ? { route } : {}),
    ...(asked.tools ? { tools: asked.tools } : {}),
  }
  // The check reads the site's own files, which a workspace that changed any does not draw from.
  const types =
    changed?.size && asked.types.latest().state !== 'off' ? TYPES_OF_A_WORKSPACE : asked.types
  const problems = await reportProblems(db, report, drawn?.missed ?? [], workspace)
  const withFindings = (findings: TypeFindings) =>
    withTypes(problems, findings, report.components, folders)
  report.problems = withFindings(asked.waits ? await types.settled() : types.latest())
  await keepDeveloperReport(db, principal.id, report)
  const reported = { person: principal.id, report, lines, kept, keeping: Promise.resolve() }
  lines.keep = () => keepReported(db, reported)
  if (report.problems?.types.state === 'checking')
    void types
      .settled()
      .then((findings) => {
        if (findings.state === 'checking') return
        return keepReported(db, reported, { problems: withFindings(findings) })
      })
      .catch((error: unknown) =>
        logger('render').debug('A report was not put right: {error}', { error: String(error) }),
      )
  return reported
}

export interface DeveloperToolsOptions {
  db: Db
  config: CromboloConfig
  /** Whether a person may see a workspace's preview. */
  mayPreviewIn(workspace: Workspace, principal: Principal): Promise<boolean>
  /** Draws a page's draft as a developer render; undefined where they may not read it. */
  draw(
    request: Request,
    key: string,
    asked: {
      principal: Principal
      culture: string | null
      workspace?: Workspace
      waits: boolean
    },
  ): Promise<DeveloperReport | undefined>
}

export type DeveloperTools = ReturnType<typeof createDeveloperTools>

export function createDeveloperTools(options: DeveloperToolsOptions) {
  const { db, config } = options
  const problem = (status: number, body: { code: string; title: string }) =>
    Response.json({ status, ...body }, { status, headers: { 'cache-control': 'no-store' } })
  const answer = (report: DeveloperReport | PageReport) =>
    Response.json(report, { headers: { 'cache-control': 'private, no-store' } })

  return {
    /** `POST …/environments/<env>/inspect/<page>`, for `crombolo content inspect`. */
    routes: routeTable<RemoteContext>([
      write('POST', 'inspect/:page', 'allowed', async ({ request, url, principal }, params) => {
        const refusal = developerToolsRefusal(config, principal)
        if (refusal) return problem(403, refusal)
        const ref = params.page as string
        const named = workspaceHeaderOf(request)
        const workspace = named ? await new WorkspaceRepository(db).byKey(named) : undefined
        if (
          named &&
          (!config.workspaces ||
            workspace?.state !== 'open' ||
            !(await options.mayPreviewIn(workspace, principal)))
        )
          return problem(404, { code: 'no-such-workspace', title: 'There is no such workspace' })
        const resolved = await resolveWithin(
          db,
          principal,
          [ObjectTypes.Document],
          ref,
          workspace?.id,
        )
        if (!resolved.ok)
          return problem(404, { code: 'not-found', title: describeRefFailure(ref, resolved) })
        const report = await options.draw(request, resolved.node.key, {
          principal,
          culture: url.searchParams.get('culture'),
          waits: waitsForTypes(url),
          ...(workspace ? { workspace } : {}),
        })
        if (!report) return problem(403, { code: 'forbidden', title: `You may not see "${ref}".` })
        const activity = await postsOf(db, principal, {
          workspace: workspace?.key ?? '',
          page: normaliseUuid(resolved.node.key),
        })
        return answer({ ...report, activity })
      }),
    ]),

    /** `GET <backoffice>/crombolo/api/preview/report/<id>`: their own, while it is kept. */
    async report(principal: Principal, id: string): Promise<Response> {
      const refusal = pageToolsRefusal(principal)
      if (refusal) return problem(403, refusal)
      const kept = await developerReport<DeveloperReport | PageReport>(db, principal.id, id)
      const report = kept && (developerToolsRefusal(config, principal) ? forEditors(kept) : kept)
      return report
        ? answer(report)
        : problem(404, { code: 'not-found', title: 'There is no such report' })
    },

    /** `GET <backoffice>/crombolo/api/preview/activity`: what their own preview's posts did. */
    async activity(
      principal: Principal,
      at: { workspace: string; visit: string | undefined },
    ): Promise<Response> {
      const refusal = developerToolsRefusal(config, principal)
      if (refusal) return problem(403, refusal)
      const { workspace, visit } = at
      const posts = await postsOf(db, principal, { workspace, ...(visit ? { visit } : {}) })
      return Response.json({ posts }, { headers: { 'cache-control': 'private, no-store' } })
    },
  }
}
