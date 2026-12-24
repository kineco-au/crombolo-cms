/**
 * Story 771: which middleware a workspace's site and preview run where the site's config lists
 * `componentMiddleware()`: the workspace's own, in its process, and never Main's in their place.
 * One that cannot be loaded is not passed over: nothing is answered without it.
 * docs/workspaces.md, "Its middleware".
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import { MIDDLEWARE_DIR, type MiddlewareChain } from '@crombolo/common'
import { type Db, WorkspaceFileRepository, type WorkspaceScope } from '@crombolo/data'
import {
  currentInterceptPlace,
  type LoadedMiddleware,
  type RequestMember,
  recordIntercepted,
  type SiteServices,
} from '@crombolo/render'
import { logger } from './logging.ts'
import { MiddlewareError, middlewareClock } from './middleware.ts'
import { scratchNodeOf } from './scratch-pages.ts'
import {
  type MiddlewareSet,
  middlewareSet,
  NOTHING,
  type SiteMiddleware,
} from './site-middleware.ts'
import { childAfters } from './workspace-afters.ts'
import { fromPlain, type PlainMiddleware } from './workspace-middleware-calls.ts'
import {
  changeWorkspaceTurned,
  followedIn,
  readWorkspaceTurned,
  workspaceOff,
} from './workspace-middleware-switch.ts'
import type { WorkspaceProcesses } from './workspace-processes.ts'
import type { ServiceAnswer, ServiceCall } from './workspace-services.ts'
import type { WorkspaceSites } from './workspace-sites.ts'

const log = logger('workspaces')

type Named = WorkspaceScope & { name: string }

/** A workspace whose middleware could not be loaded: said on its error page, to whoever it lets in. */
export class WorkspaceMiddlewareError extends MiddlewareError {}

/** What the chain adds to a request for a workspace's middleware. */
export interface MiddlewareFrom {
  /** The request as the visitor made it. */
  request: Request
  address?: string
  /** Whoever asks, whom the site's services act as. */
  member(request: Request, preview: boolean): Promise<RequestMember | undefined>
  /** Has a request made of the visitor's go by its address. */
  carry(made: Request): void
  /** Makes a call of the site's services for the handler, whose `site()` this is. */
  serve(call: ServiceCall, site: () => SiteServices): Promise<ServiceAnswer>
  /** Aborted once the whole of the request's answer has been sent. */
  sent: AbortSignal
}

const calling = new AsyncLocalStorage<MiddlewareFrom>()

/** Runs a chain with a workspace's middleware in it, each told who asked and from where. */
export const middlewareFrom = <T>(from: MiddlewareFrom, run: () => T): T => calling.run(from, run)

/** One of a workspace's, whose handler runs in its process. */
function inProcess(
  processes: WorkspaceProcesses,
  workspace: Named,
  generation: string,
  revision: () => string,
  plain: PlainMiddleware,
): LoadedMiddleware {
  return fromPlain(plain, async (request, next, context) => {
    const from = calling.getStore()
    const clock = middlewareClock()
    const place = currentInterceptPlace()
    if (!from || !clock || !place) throw new Error('It is not run by the middleware chain.')
    const inRequest = AsyncLocalStorage.snapshot()
    const serve = (call: ServiceCall) => from.serve(call, context.site as () => SiteServices)
    const member =
      context.stage === 'page'
        ? (context.member as RequestMember | undefined)
        : await clock.uncounted(() => from.member(request, context.preview))
    const page = context.page as Parameters<typeof scratchNodeOf>[0] | undefined
    const node = page && scratchNodeOf(page)
    const answer = await processes.middleware(
      workspace,
      {
        generation,
        file: plain.file,
        exported: plain.exported,
        stage: context.stage,
        ...(page
          ? {
              page: {
                key: page.key,
                culture: page.culture,
                ...(node ? { node, url: page.url } : {}),
              },
            }
          : {}),
        ...(member ? { member } : {}),
        preview: context.preview,
        place,
        revision: revision(),
      },
      {
        request,
        next,
        carry: from.carry,
        personal: () => void context.cookies,
        ...(from.address ? { address: from.address } : {}),
        host: new URL(from.request.url).host,
        clock,
        sent: from.sent,
        // A call comes back outside the request: made in its context, so in this workspace.
        serving: (call) => inRequest(() => serve(call)),
        asked: childAfters(serve),
        intercepted: (operations) =>
          inRequest(() => {
            for (const operation of operations) recordIntercepted(operation)
          }),
      },
    )
    return answer as Response
  })
}

export function createWorkspaceMiddleware(options: {
  db: Db
  chain: MiddlewareChain<never, never, never> | undefined
  site: SiteMiddleware
  sites: WorkspaceSites
  /** None where its views render on the node, as with a database in memory. */
  processes?: WorkspaceProcesses
  /** Brings the modules a workspace has not changed to Main's now. */
  follow(workspace: WorkspaceScope): Promise<unknown>
}) {
  const { db, chain, site, sites } = options
  /** Main's middleware as each workspace last followed it. */
  const followed = new Map<string, readonly LoadedMiddleware[]>()
  /** The lists each workspace's switch has followed the renames of. */
  const renamed = new Map<string, readonly LoadedMiddleware[]>()
  const made = new WeakMap<readonly PlainMiddleware[], readonly LoadedMiddleware[]>()

  /** Its middleware, in the order it runs, or why it could not be loaded. */
  async function read(
    workspace: Named,
  ): Promise<
    { loaded: readonly LoadedMiddleware[]; hash: string } | { unloaded: string; behind?: true }
  > {
    const live = site.loaded()
    if (live && followed.get(workspace.key) !== live) {
      try {
        await options.follow({ id: workspace.id, key: workspace.key })
      } catch (error) {
        log.warning('The workspace {workspace} could not follow the middleware of Main: {error}', {
          workspace: workspace.name,
          error,
        })
        return { unloaded: "It could not be brought up to date with Main's.", behind: true }
      }
      followed.set(workspace.key, live)
    }
    const own = await sites.middlewareOf(workspace)
    if (own === undefined)
      return live
        ? { loaded: live, hash: '' }
        : {
            unloaded: `The middleware in components/${MIDDLEWARE_DIR}/ could not be loaded.`,
            behind: true,
          }
    if ('unloaded' in own) return own
    if ('loaded' in own) return { loaded: own.loaded, hash: own.generation }
    let loaded = made.get(own.middleware)
    if (!loaded) {
      loaded = own.middleware.map((one) =>
        inProcess(
          options.processes as WorkspaceProcesses,
          workspace,
          own.generation,
          () => sites.revisionOf(workspace.key),
          one,
        ),
      )
      made.set(own.middleware, loaded)
    }
    return { loaded, hash: own.generation }
  }

  /** What is off of these, a rename in the workspace followed first. */
  async function offOf(workspace: Named, loaded: readonly LoadedMiddleware[]) {
    const live = site.off()
    if (live.length === 0) {
      renamed.delete(workspace.key)
      return workspaceOff([], { on: [], moved: [] }, loaded)
    }
    if (renamed.get(workspace.key) !== loaded) {
      await changeWorkspaceTurned(db, workspace.key, (off, own) => followedIn(off, own, loaded))
      renamed.set(workspace.key, loaded)
    }
    return workspaceOff(live, await readWorkspaceTurned(db, workspace.key), loaded)
  }

  const holdsMiddleware = async (workspace: WorkspaceScope) =>
    (await new WorkspaceFileRepository(db).files(workspace.id, `components/${MIDDLEWARE_DIR}/`))
      .size > 0

  return {
    /**
     * What a request on the workspace's site or preview runs where the entry is listed. It throws,
     * naming the file, rather than leave out one that is not loaded.
     */
    async setOf(workspace: Named): Promise<MiddlewareSet> {
      if (!site.listed || !site.on) return NOTHING
      const now = await read(workspace)
      if ('unloaded' in now) {
        // Behind Main, its own files do not say what it should run.
        const holds = now.behind ? site.holds() : await holdsMiddleware(workspace)
        if (!holds) return NOTHING
        throw new WorkspaceMiddlewareError(
          'componentMiddleware()',
          `The middleware of the workspace "${workspace.name}" could not be loaded, so nothing is answered without it. ${now.unloaded}`,
        )
      }
      const { off } = await offOf(workspace, now.loaded)
      return middlewareSet(chain, now.loaded, off, `${workspace.key}\u0000${now.hash}`)
    },

    /** Its middleware, with what is off live and what of that it does not run; none where unloaded. */
    async listOf(workspace: Named): Promise<{
      loaded: readonly LoadedMiddleware[]
      live: ReadonlySet<LoadedMiddleware>
      off: ReadonlySet<LoadedMiddleware>
    }> {
      const now = await read(workspace)
      const loaded = 'unloaded' in now ? [] : now.loaded
      return { loaded, ...(await offOf(workspace, loaded)) }
    },

    /** Its middleware, and what is wrong with it, were these files changed; none is run. */
    tried: async (workspace: Named, changes: ReadonlyMap<string, string | null>) =>
      (await sites.tryModules(workspace, changes)).middleware,

    /** Follows a rename its files were saved with, so that what is off live stays so. */
    async follow(workspace: Named): Promise<void> {
      const now = await read(workspace)
      if ('loaded' in now) await offOf(workspace, now.loaded)
    },

    /** Forgets a workspace: it was merged or discarded. */
    forget(key: string): void {
      followed.delete(key)
      renamed.delete(key)
    },
  }
}

export type WorkspaceMiddleware = ReturnType<typeof createWorkspaceMiddleware>
