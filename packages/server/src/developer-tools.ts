/**
 * The developer tools (story 799): who may ask what drew a page, the report of a developer
 * render as it is kept for them, and the routes the command line and the back office read it by.
 * docs/rendering.md, "What drew a page".
 */
import { hasSection, type Principal } from '@crombolo/api-management/domain'
import {
  DEVELOPER_REPORT_VERSION,
  type DeveloperReport,
  type ReportComponent,
  type ReportDrawing,
} from '@crombolo/common'
import { ObjectTypes } from '@crombolo/core'
import {
  ContentTypeRepository,
  type Db,
  describeRefFailure,
  developerReport,
  keepDeveloperReport,
  replaceDeveloperReport,
  resolveNodeRef,
  type Workspace,
  WorkspaceFileRepository,
  WorkspaceRepository,
} from '@crombolo/data'
import type { DeveloperRenderResult, LanguageVersion } from '@crombolo/render'
import type { CromboloConfig } from './config.ts'
import type { TypeChecks, TypeFindings } from './live-reload.ts'
import { logger } from './logging.ts'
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
  'The developer tools are turned off on this site: CROMBOLO_DEVELOPER_TOOLS=true turns them on.'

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

export interface DeveloperRenderAsked {
  principal: Principal
  page: { key: string; name: string; type: string; culture: string | null; url: string | null }
  workspace?: Pick<Workspace, 'id' | 'key' | 'name'>
  /** The page's languages and their addresses, which its head should link to. */
  versions?: readonly LanguageVersion[]
  /** The site's type check. */
  types: TypeChecks
  /** Whether the report waits for one that is running; else it is put right once that is done. */
  waits?: boolean
}

/**
 * The report of a developer render, kept for whoever asked for it; undefined for a render that
 * was not one. Its page carries `result.html`, and nothing of the report but its numbers.
 */
export async function keepReport(
  db: Db,
  result: DeveloperRenderResult,
  asked: DeveloperRenderAsked,
  folders: SiteFolders,
): Promise<DeveloperReport | undefined> {
  const { principal, page, workspace, versions = [] } = asked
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
  const report: DeveloperReport = {
    version: DEVELOPER_REPORT_VERSION,
    id: crypto.randomUUID(),
    made: new Date().toISOString(),
    page,
    workspace: workspace ? { key: workspace.key, name: workspace.name } : null,
    status:
      result.status === 'ok'
        ? 'drawn'
        : result.status === 'outcome' || result.status === 'noTemplate'
          ? result.status
          : 'failed',
    ...(result.status === 'outcome'
      ? {
          outcome: {
            status: result.outcome.status,
            ...(result.outcome.location ? { location: result.outcome.location } : {}),
          },
        }
      : {}),
    ...(drawn?.error ? { error: drawn.error } : {}),
    ms: Math.round((drawn?.ms ?? 0) * 100) / 100,
    components: changed ? withChanged(components, changed) : components,
    ...(result.status === 'ok' ? { head: await reportHead(db, result.html, versions) } : {}),
  }
  // The check reads the site's own files, which a workspace that changed any does not draw from.
  const types =
    changed?.size && asked.types.latest().state !== 'off' ? TYPES_OF_A_WORKSPACE : asked.types
  const problems = await reportProblems(db, report, drawn?.missed ?? [], workspace)
  const withFindings = (findings: TypeFindings) => {
    report.problems = withTypes(problems, findings, report.components, folders)
  }
  withFindings(asked.waits ? await types.settled() : types.latest())
  await keepDeveloperReport(db, principal.id, report)
  if (report.problems?.types.state === 'checking')
    void types
      .settled()
      .then((findings) => {
        if (findings.state === 'checking') return
        withFindings(findings)
        return replaceDeveloperReport(db, principal.id, report)
      })
      .catch((error: unknown) =>
        logger('render').debug('A report was not put right: {error}', { error: String(error) }),
      )
  return report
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
  const answer = (report: DeveloperReport) =>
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
        const resolved = await resolveNodeRef(db, [ObjectTypes.Document], ref, workspace?.id)
        if (!resolved.ok)
          return problem(404, { code: 'not-found', title: describeRefFailure(ref, resolved) })
        const report = await options.draw(request, resolved.node.key, {
          principal,
          culture: url.searchParams.get('culture'),
          waits: waitsForTypes(url),
          ...(workspace ? { workspace } : {}),
        })
        return report
          ? answer(report)
          : problem(403, { code: 'forbidden', title: `You may not see "${ref}".` })
      }),
    ]),

    /** `GET <backoffice>/crombolo/api/preview/report/<id>`: their own, while it is kept. */
    async report(principal: Principal, id: string): Promise<Response> {
      const refusal = developerToolsRefusal(config, principal)
      if (refusal) return problem(403, refusal)
      const report = await developerReport<DeveloperReport>(db, principal.id, id)
      return report
        ? answer(report)
        : problem(404, { code: 'not-found', title: 'There is no such report' })
    },
  }
}
