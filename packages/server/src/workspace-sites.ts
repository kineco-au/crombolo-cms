/**
 * A workspace's site (story 379): its pages as it has them published, rendered
 * with its own views where it changed any, in a process of its own (story 378),
 * from a published cache of its own.
 * Built when first asked for, kept fresh by the workspace's revision (its newest
 * event, its newest waiting change, its changed files), read with every request;
 * nothing goes on the cache instruction stream. At most so many are kept on a
 * node, and one left alone long enough is dropped.
 */
import { createHash } from 'node:crypto'
import type { SiteForms } from '@crombolo/core'
import type { Db, NodeSchemaState, WorkspaceScope } from '@crombolo/data'
import {
  type ExtensionFieldsPort,
  PublishedCache,
  type PublishedCacheOptions,
  Renderer,
  type ViewSnapshots,
} from '@crombolo/render'
import type { ActionRegistry } from './actions.ts'
import { createPublishedContentSource } from './adapters/documents.ts'
import { buildWorkspaceIslands } from './island-builds.ts'
import { logger } from './logging.ts'
import type { DeclaredRoute } from './routes.ts'
import { siteFormsReader } from './site-forms.ts'
import type { WorkspaceProcesses } from './workspace-processes.ts'
import type { PlainRoute } from './workspace-route-calls.ts'
import { listedOnly } from './workspace-routes.ts'
import {
  changedViews,
  createWorkspaceViews,
  workspaceGeneration,
  workspaceIslandFile,
} from './workspace-views.ts'

const log = logger('workspaces')

/** How long a build of a workspace's islands may take where its views render on the node. */
const BUILD_HERE_MS = 15_000

interface Site {
  workspace: WorkspaceScope
  cache: PublishedCache
  shared: Renderer
  revision: string
  usedAt: number
  /** Its renderer in its process, made when it first changed a view. */
  own?: Renderer
  /** Story 769: its routes, as its process read them at a revision. */
  routes?: { revision: string; read: { generation: string; routes: PlainRoute[] } }
}

/** What the workspace holds now, as one string: it moves with every write there. */
export async function workspaceRevision(db: Db, workspaceId: number): Promise<string> {
  const events = await db.q
    .selectFrom('content_version')
    .select((eb) => eb.fn.max('id').as('n'))
    .where('workspace_id', '=', workspaceId)
    .execute()
  const pending = await db.q
    .selectFrom('workspace_pending')
    .select((eb) => eb.fn.max('id').as('n'))
    .where('workspace_id', '=', workspaceId)
    .execute()
  const files = await db.q
    .selectFrom('workspace_file')
    .select(['path', 'hash'])
    .where('workspace_id', '=', workspaceId)
    .orderBy('path')
    .execute()
  const digest = createHash('sha256')
  for (const f of files) digest.update(`${f.path}:${f.hash ?? ''}\n`)
  return `${events[0]?.n ?? 0}|${pending[0]?.n ?? 0}|${digest.digest('hex').slice(0, 16)}`
}

export function createWorkspaceSites(options: {
  db: Db
  nodeState?: NodeSchemaState
  /** The environment whose own values its pages show (story 387). */
  environment?: string
  cacheOptions: Omit<PublishedCacheOptions, 'onInvalidate' | 'onRead'>
  /**
   * Where a workspace that changed its views renders. Without them (a database in
   * memory, which no other process can open) it renders here, as story 377 did.
   */
  processes?: WorkspaceProcesses
  componentsCacheDir: string
  componentsDir: string
  /** The site's definitions, which hold the member types a form may be over. */
  schemaDir: string
  /** Where the back office is, which no route may take. */
  backOfficePath: string
  snapshots?: ViewSnapshots
  renderTimeoutMs?: number
  /** The stylesheet every page links (story 452). */
  stylesheet?: () => string | undefined
  /** Whether islands are built for development, unminified (story 755). */
  development?: boolean
  /** The manifest Main's pages name where Vite builds its islands. */
  viteIslands?: string
  /** What draws and checks the fields its forms have from extensions (story 750). */
  extensionFields?: ExtensionFieldsPort
  /** How many a node keeps. */
  limit: number
  /** How long one is kept unused. */
  idleMs: number
}) {
  const sites = new Map<string, Site>()
  /** Main's forms, for a workspace drawn with Main's views (story 742). */
  const siteForms = siteFormsReader(options.schemaDir)
  const here = options.processes
    ? undefined
    : createWorkspaceViews({
        db: options.db,
        config: {
          componentsCacheDir: options.componentsCacheDir,
          componentsDir: options.componentsDir,
          schemaDir: options.schemaDir,
          backOfficePath: options.backOfficePath,
          renderTimeoutMs: options.renderTimeoutMs,
        },
        cache: undefined as never,
        ...(options.extensionFields ? { extensionFields: options.extensionFields } : {}),
        ...(options.stylesheet ? { stylesheet: options.stylesheet } : {}),
        ...(options.viteIslands ? { viteIslands: options.viteIslands } : {}),
        async buildIslands(workspace, hash) {
          const dir = workspaceGeneration(options.componentsCacheDir, workspace.key, hash)
          if (dir)
            await buildWorkspaceIslands({
              workspace,
              dir,
              development: options.development === true,
              limitMs: BUILD_HERE_MS,
            })
        },
      })

  /** The workspace with its name, as its errors say it. */
  const named = async (workspace: WorkspaceScope & { name?: string }) => ({
    id: workspace.id,
    key: workspace.key,
    name:
      workspace.name ??
      (
        await options.db.q
          .selectFrom('workspace')
          .select('name')
          .where('id', '=', workspace.id)
          .executeTakeFirst()
      )?.name ??
      workspace.key,
  })

  const sweep = (now: number, keep: string) => {
    for (const [key, site] of sites)
      if (key !== keep && now - site.usedAt > options.idleMs) sites.delete(key)
    while (sites.size > Math.max(1, options.limit)) {
      const oldest = [...sites.entries()]
        .filter(([key]) => key !== keep)
        .sort((a, b) => a[1].usedAt - b[1].usedAt)[0]
      if (!oldest) break
      sites.delete(oldest[0])
    }
  }

  return {
    /** The workspace's cache and renderer, brought up to what it holds. */
    async siteFor(workspace: WorkspaceScope & { name?: string }): Promise<{
      cache: PublishedCache
      renderer: Renderer
      workspace: WorkspaceScope
      views: 'workspace' | 'shared'
    }> {
      const revision = await workspaceRevision(options.db, workspace.id)
      let site = sites.get(workspace.key)
      if (!site) {
        const cache = new PublishedCache(
          createPublishedContentSource(options.db, {
            nodeState: options.nodeState,
            workspace: workspace.id,
            ...(options.environment ? { environment: options.environment } : {}),
          }),
          { ...options.cacheOptions, readersWait: true },
        )
        site = {
          workspace,
          cache,
          revision,
          usedAt: 0,
          shared: new Renderer({
            cache,
            componentsDir: options.componentsDir,
            snapshots: options.snapshots,
            siteForms,
            ...(options.extensionFields ? { extensionFields: options.extensionFields } : {}),
            renderTimeoutMs: options.renderTimeoutMs,
            ...(options.stylesheet ? { stylesheet: options.stylesheet } : {}),
            ...(options.viteIslands ? { islandsManifest: () => options.viteIslands } : {}),
          }),
        }
        sites.set(workspace.key, site)
      } else if (site.revision !== revision) {
        site.cache.invalidate()
        site.revision = revision
      }
      site.usedAt = Date.now()
      sweep(site.usedAt, workspace.key)
      if (!(await changedViews(options.db, workspace.id)))
        return { cache: site.cache, renderer: site.shared, workspace, views: 'shared' }
      if (!options.processes) {
        const own = (await here?.rendererFor(workspace, site.cache)) as Renderer
        return { cache: site.cache, renderer: own, workspace, views: 'workspace' }
      }
      const current = site
      if (!current.own) {
        current.own = options.processes.rendererFor(
          await named(workspace),
          current.shared,
          () => current.revision,
        )
      }
      return { cache: site.cache, renderer: current.own as Renderer, workspace, views: 'workspace' }
    },

    /**
     * Story 724: where a post on the workspace's site runs its action: Main's, where it
     * changed no component; its own generation's here, where its views render here; else
     * in its process, at the revision its pages are drawn at.
     */
    async actionsOf(
      workspace: WorkspaceScope & { name: string },
    ): Promise<
      | { kind: 'main' }
      | { kind: 'here'; registry: ActionRegistry | undefined; forms: SiteForms }
      | { kind: 'process'; revision: string }
    > {
      if (!(await changedViews(options.db, workspace.id))) return { kind: 'main' }
      const site = await this.siteFor(workspace)
      if (!options.processes)
        return {
          kind: 'here',
          registry: await here?.actionsFor(workspace, site.cache),
          forms: (await here?.formsFor(workspace, site.cache)) ?? { forms: [], problems: [] },
        }
      return { kind: 'process', revision: sites.get(workspace.key)?.revision ?? '' }
    },

    /**
     * Story 769: the workspace's own routes, or why none can answer; undefined where it
     * changed no component. `declared` where their handlers run on this node.
     */
    async routesOf(workspace: WorkspaceScope & { name: string }): Promise<
      | {
          generation: string
          routes: readonly PlainRoute[] | readonly DeclaredRoute[]
          declared?: readonly DeclaredRoute[]
        }
      | { unloaded: string }
      | undefined
    > {
      if (!(await changedViews(options.db, workspace.id))) return undefined
      try {
        await this.siteFor(workspace)
        const site = sites.get(workspace.key) as Site
        if (!options.processes) {
          const own = await here?.routesFor(workspace, site.cache)
          if (!own || 'unloaded' in own) return own
          return { ...own, declared: own.routes }
        }
        const { revision } = site
        if (site.routes?.revision === revision) return site.routes.read
        const read = await options.processes.routesOf(workspace)
        if ('unloaded' in read) return read
        // The same list while they are the same generation's, so what is made of it is kept.
        const same = site.routes?.read.generation === read.generation
        site.routes = { revision, read: same && site.routes ? site.routes.read : read }
        return site.routes.read
      } catch (error) {
        return { unloaded: (error as Error).message }
      }
    },

    /** The revision a workspace's site is at on this node. */
    revisionOf: (key: string): string => sites.get(key)?.revision ?? '',

    /** Story 769: its routes were these files changed, by path under `components/`; none is run. */
    async tryRoutes(
      workspace: WorkspaceScope & { name: string },
      changes: ReadonlyMap<string, string | null>,
    ): Promise<{ routes: DeclaredRoute[]; problems: string[] }> {
      if (!options.processes) {
        const { cache } = await this.siteFor(workspace)
        const tried = await here?.tryRoutes(workspace, changes, cache)
        return { routes: tried?.routes ?? [], problems: tried?.problems ?? [] }
      }
      const { routes, problems } = await options.processes.tryRoutes(workspace, changes)
      return { routes: routes.map(listedOnly), problems }
    },

    /**
     * What the forms its site shows say (story 748): Main's, or those of its own views. None
     * where its views cannot be read, which is logged.
     */
    async formsOf(workspace: WorkspaceScope & { name?: string }): Promise<SiteForms> {
      const none: SiteForms = { forms: [], problems: [] }
      if (!(await changedViews(options.db, workspace.id)))
        return siteForms(options.snapshots?.directory() ?? options.componentsDir)
      try {
        const { cache } = await this.siteFor(workspace)
        return (
          (await (options.processes
            ? options.processes.formsOf(await named(workspace))
            : here?.formsFor(workspace, cache))) ?? none
        )
      } catch (error) {
        log.error('The forms of the workspace {workspace} could not be read: {error}', {
          workspace: workspace.key,
          error: (error as Error).message,
        })
        return none
      }
    },

    /**
     * Story 755: a file of the workspace's own islands, whichever node drew the page: where this
     * one has not, its views are brought up to date here first, and their islands built.
     */
    async islandFile(
      workspace: WorkspaceScope & { name?: string },
      hash: string,
      path: string,
    ): Promise<string | undefined> {
      const { componentsCacheDir, processes } = options
      const file = () => workspaceIslandFile(componentsCacheDir, workspace.key, hash, path)
      if (file() || !processes || !/^[0-9a-f]{16}$/.test(hash)) return file()
      if (!(await changedViews(options.db, workspace.id))) return undefined
      await processes.bringViews(await named(workspace))
      return file()
    },

    /** Forgets a workspace's site: it was merged or discarded. */
    forget(key: string): void {
      sites.delete(key)
      here?.forget(key)
      options.processes?.stop(key)
    },

    /** Drops every site's cache, to be built when next looked at; its process is left (story 699). */
    drop(): void {
      sites.clear()
    },

    get size(): number {
      return sites.size
    },
  }
}

export type WorkspaceSites = ReturnType<typeof createWorkspaceSites>
