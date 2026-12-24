/**
 * Story 770: `GET <plugin>/api/middleware`, the site's middleware in the order it runs, for
 * Components' Middleware row and a module's screen; `middleware/move` rewrites the numbers in the
 * files; and turning one off or on, which the remote protocol answers alike. The text is read and
 * saved through the components' file API, as an action's is.
 */
import { join } from 'node:path'
import { hasSection, type Principal } from '@crombolo/api-management/domain'
import type { MiddlewareChain } from '@crombolo/common'
import type { AuditEntryInput, Db } from '@crombolo/data'
import type { GenerationMiddleware, LoadedMiddleware } from '@crombolo/render'
import { recordAudit } from './adapters/audit.ts'
import { recordEdit } from './adapters/change-recording.ts'
import { newRouteProblems } from './adapters/route-file-port.ts'
import { writeFileAtomic } from './atomic-write.ts'
import { type FolderResult, foldersIn } from './definition-folders.ts'
import {
  cannotMove,
  type ListedMiddleware,
  listedMiddleware,
  middlewareModulePaths,
  middlewareModulesOf,
  moveInFiles,
  type SiteMiddleware,
} from './site-middleware.ts'

/** What a site offers the command line, or another site, its middleware's switch under. */
export const COMPONENT_MIDDLEWARE = 'component-middleware'

/** What is said of a middleware changed with a workspace chosen: it has no copy of its own yet. */
export const MIDDLEWARE_IN_MAIN = 'Middleware is changed in Main.'

type AnyChain = MiddlewareChain<never, never, never>

const listNow = (chain: AnyChain | undefined, site: SiteMiddleware): ListedMiddleware[] => {
  const loaded = site.loaded() ?? []
  return listedMiddleware(chain, loaded, { off: site.offAmong(loaded), on: site.on })
}

/** The site's middleware and its modules, as they are served now. */
export function readMiddleware(options: {
  componentsDir: string
  chain: AnyChain | undefined
  site: SiteMiddleware
  /** `workspace`: middleware is changed in Main. */
  readOnlyBecause: 'locked' | 'workspace' | null
}) {
  const middleware = listNow(options.chain, options.site)
  const editable = options.readOnlyBecause === null
  return {
    modules: middlewareModulesOf(middlewareModulePaths(options.componentsDir), middleware),
    folders: foldersIn(options.componentsDir, 'middleware'),
    middleware,
    /** Every one kept as a file is off, by the server's own setting. */
    allOff: !options.site.on,
    editable,
    readOnlyBecause: options.readOnlyBecause,
    foldersEditable: editable,
  }
}

/** Moves one up or down among the files of its stage, by the numbers they are written with. */
export async function moveMiddleware(
  body: { name?: unknown; direction?: unknown },
  options: {
    db: Db
    componentsDir: string
    writable: boolean
    by?: string
    tried: (changes: ReadonlyMap<string, string | null>) => Promise<GenerationMiddleware>
    /** Runs what was written, here and on every other node. */
    changed: () => Promise<void>
  },
): Promise<FolderResult> {
  const { name, direction } = body
  if (typeof name !== 'string' || (direction !== 'up' && direction !== 'down'))
    return { ok: false, status: 'invalid', message: 'Say which middleware, and up or down.' }
  const { db, by, componentsDir, tried } = options
  if (!options.writable)
    return { ok: false, status: 'readOnly', message: "The site's code cannot be changed here." }
  const now = await tried(new Map())
  const move = moveInFiles(componentsDir, now.middleware, name, direction)
  if ('problem' in move) return { ok: false, status: 'conflict', message: move.problem }
  const changes = new Map([...move.changes].map(([key, { after }]) => [key, after]))
  const problems = await newRouteProblems(
    { problems: async (of) => (await tried(of)).problems },
    changes,
  )
  if (problems.length > 0) return { ok: false, status: 'conflict', message: problems.join('\n') }
  const moved = now.middleware.find(
    ({ middleware }) => middleware.name === name,
  ) as LoadedMiddleware
  const { stage } = moved.middleware
  const names = (await tried(changes)).middleware
    .filter(({ middleware }) => middleware.stage === stage)
    .map(({ middleware }) => middleware.name)
  // What was written is not what is read: an order worked out elsewhere, or overridden.
  if (names.join('\n') !== move.wanted.join('\n'))
    return { ok: false, status: 'conflict', message: cannotMove(moved) }
  const written: string[] = []
  try {
    for (const [key, { after }] of move.changes) {
      writeFileAtomic(join(componentsDir, ...key.split('/')), after)
      written.push(key)
    }
  } catch (error) {
    for (const key of written)
      writeFileAtomic(
        join(componentsDir, ...key.split('/')),
        (move.changes.get(key) as { before: string }).before,
      )
    throw error
  }
  for (const [key, { before, after }] of move.changes)
    await recordEdit(db, by, `components/${key}`, before, after)
  await options.changed()
  return { ok: true }
}

const NO_STORE = { 'cache-control': 'no-store' }
const refused = (status: number, code: string, title: string) =>
  Response.json({ title, code, status, message: title }, { status, headers: NO_STORE })

export interface MiddlewareSwitch {
  /**
   * Answers for the back office and the remote protocol alike: GET lists what runs, PUT with
   * `{ name, on }` turns one off or on. The Code permission alone is asked for.
   */
  handle(request: Request, principal: Principal): Promise<Response>
}

export function createMiddlewareSwitch(options: {
  db: Db
  chain: AnyChain | undefined
  site: SiteMiddleware
  /** Where a request came from, for the audit log. */
  clientAddress(request: Request): Partial<Pick<AuditEntryInput, 'ipAddress' | 'forwardedFor'>>
}): MiddlewareSwitch {
  const { db, chain, site } = options
  return {
    async handle(request, principal) {
      if (!principal.isAdmin && !hasSection(principal, 'code'))
        return refused(403, 'forbidden', "You may not change the site's code here")
      if (request.method === 'GET')
        return Response.json(
          { items: listNow(chain, site), allOff: !site.on },
          { headers: NO_STORE },
        )
      if (request.method !== 'PUT') return new Response('Method Not Allowed', { status: 405 })
      const body = (await request.json().catch(() => null)) as {
        name?: unknown
        on?: unknown
      } | null
      if (typeof body?.name !== 'string' || typeof body.on !== 'boolean')
        return refused(400, 'bad-request', 'Say which middleware, and whether it is on.')
      const { on } = body
      const asked = body.name.toLowerCase()
      const all = site.loaded() ?? []
      const one =
        all.find(({ middleware }) => middleware.name === body.name) ??
        all.find(({ middleware }) => middleware.name.toLowerCase() === asked)
      if (!one)
        return listNow(chain, site).some(({ name }) => name.toLowerCase() === asked)
          ? refused(
              409,
              'conflict',
              `"${body.name}" is listed in the site's own files, and is changed there.`,
            )
          : refused(404, 'not-found', `There is no middleware named "${body.name}".`)
      const changed = await site.turn(one, on ? 'on' : 'off')
      if (changed)
        await recordAudit(db, {
          category: 'settings',
          action: on ? 'Enable' : 'Disable',
          source: 'request',
          userKey: principal.id,
          userName: principal.name,
          entityType: 'Middleware',
          entityName: one.middleware.name,
          detail: one.file,
          ...options.clientAddress(request),
        })
      const now = listNow(chain, site).find(
        ({ name, from }) => from.kind === 'site' && name === one.middleware.name,
      )
      return Response.json({ changed, middleware: now, allOff: !site.on }, { headers: NO_STORE })
    },
  }
}
