/**
 * Story 770: `GET <plugin>/api/middleware`, the site's middleware in the order it runs, for
 * Components' Middleware row and a module's screen; `middleware/move` rewrites the numbers in the
 * files; and turning one off or on, which the remote protocol answers alike. The text is read and
 * saved through the components' file API, as an action's is. Story 771: with a workspace chosen,
 * its own, where the switch turns one off live on for that workspace alone.
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { hasSection, type Principal } from '@crombolo/api-management/domain'
import type { MiddlewareChain } from '@crombolo/common'
import {
  type AuditEntryInput,
  type Db,
  type Workspace,
  WorkspaceFileRepository,
} from '@crombolo/data'
import type { GenerationMiddleware, LoadedMiddleware } from '@crombolo/render'
import { actionFoldersOf, isMiddlewarePath } from './action-modules.ts'
import { recordAudit } from './adapters/audit.ts'
import { oneAtATime, recordEdit } from './adapters/change-recording.ts'
import { newRouteProblems } from './adapters/route-file-port.ts'
import { type FolderResult, foldersIn, withEmptyFolders } from './definition-folders.ts'
import { type FilesDirs, saidOnDisk, savedFiles } from './main-files.ts'
import { filesInTheWay } from './scheduled-in-main.ts'
import {
  cannotMove,
  type ListedMiddleware,
  listedMiddleware,
  middlewareModulePaths,
  middlewareModulesOf,
  moveInFiles,
  type SiteMiddleware,
} from './site-middleware.ts'
import type { WorkspaceMiddleware } from './workspace-middleware.ts'
import { turnInWorkspace } from './workspace-middleware-switch.ts'

/** What a site offers the command line, or another site, its middleware's switch under. */
export const COMPONENT_MIDDLEWARE = 'component-middleware'

/** Offered where a workspace may turn one on for itself (story 771). */
export const COMPONENT_MIDDLEWARE_WORKSPACES = 'component-middleware-workspaces'

type AnyChain = MiddlewareChain<never, never, never>

const listNow = (chain: AnyChain | undefined, site: SiteMiddleware): ListedMiddleware[] => {
  const loaded = site.loaded() ?? []
  return listedMiddleware(chain, loaded, { off: site.offAmong(loaded), on: site.on })
}

type WorkspaceList = Awaited<ReturnType<WorkspaceMiddleware['listOf']>>

const listIn = (
  chain: AnyChain | undefined,
  site: SiteMiddleware,
  { loaded, live, off }: WorkspaceList,
): ListedMiddleware[] => listedMiddleware(chain, loaded, { off, on: site.on, offInMain: live })

const PREFIX = 'middleware/'

/** A workspace's text of one module, from its files by path under `components/`. */
export function workspaceMiddlewareText(
  files: ReadonlyMap<string, string>,
  path: string,
): string | undefined {
  const key = `${PREFIX}${path.replace(/^\/+/, '')}`
  return isMiddlewarePath(`components/${key}`) ? files.get(key) : undefined
}

/** The site's middleware and its modules, as they are served now, or as a workspace has them. */
export function readMiddleware(options: {
  componentsDir: string
  chain: AnyChain | undefined
  site: SiteMiddleware
  /** A workspace's files, by path under `components/`, and what it runs. */
  workspace?: { files: ReadonlyMap<string, string>; list: WorkspaceList }
  readOnlyBecause: 'locked' | null
}) {
  const held = options.workspace
  const middleware = held
    ? listIn(options.chain, options.site, held.list)
    : listNow(options.chain, options.site)
  const editable = options.readOnlyBecause === null
  const modules = middlewareModulesOf(
    held
      ? [...held.files.keys()]
          .filter((path) => isMiddlewarePath(`components/${path}`))
          .map((path) => path.slice(PREFIX.length))
          .sort()
      : middlewareModulePaths(options.componentsDir),
    middleware,
  )
  return {
    modules,
    folders: held
      ? withEmptyFolders(actionFoldersOf(modules), options.componentsDir, 'middleware')
      : foldersIn(options.componentsDir, 'middleware'),
    middleware,
    /** Every one kept as a file is off, by the server's own setting. */
    allOff: !options.site.on,
    editable,
    readOnlyBecause: options.readOnlyBecause,
    // Folders are the site's: a workspace's are those its modules are in.
    foldersEditable: editable && !held,
    /** Whether any can be turned off and on; in a workspace, only one marked `offInMain`. */
    switchable: !held,
  }
}

/** The files a move reads and rewrites, by path under `components/`: Main's or a workspace's. */
export interface MiddlewareFiles {
  read(key: string): string | undefined
  write(changes: ReadonlyMap<string, { before: string; after: string }>): Promise<void>
}

/** Main's, each written recorded as its author's change. */
export const mainMiddlewareFiles = (
  db: Db,
  { schemaDir, componentsDir }: Pick<FilesDirs, 'schemaDir' | 'componentsDir'>,
  by: string | undefined,
): MiddlewareFiles => {
  const at = (key: string) => join(componentsDir, ...key.split('/'))
  const dirs = { schemaDir, componentsDir }
  return {
    read: (key) => (existsSync(at(key)) ? readFileSync(at(key), 'utf8') : undefined),
    write: (changes) =>
      oneAtATime(db, async () => {
        const files = [...changes].map(([key, text]) => ({ key: `components/${key}`, ...text }))
        if (files.some(({ key, before }) => saidOnDisk(dirs, key) !== before))
          throw new FilesMovedOn()
        await filesInTheWay(
          db,
          files.map(({ key: path, before, after }) => ({ path, before, after })),
        )
        await savedFiles(db, dirs, files, async (tx) => {
          for (const { key, before, after } of files) await recordEdit(tx, by, key, before, after)
        })
      }),
  }
}

/** A file was changed since it was read. */
class FilesMovedOn extends Error {}

/** A workspace's own. */
export const workspaceMiddlewareFiles = (
  db: Db,
  workspace: number,
  files: ReadonlyMap<string, string>,
): MiddlewareFiles => ({
  read: (key) => files.get(key),
  write: (changes) =>
    oneAtATime(db, () =>
      db.transaction(async (tx) => {
        const store = new WorkspaceFileRepository(tx)
        for (const [key, { after }] of changes)
          await store.write(workspace, `components/${key}`, after, 'none')
      }),
    ),
})

/** Moves one up or down among the files of its stage, by the numbers they are written with. */
export async function moveMiddleware(
  body: { name?: unknown; direction?: unknown },
  options: {
    files: MiddlewareFiles
    writable: boolean
    tried: (
      changes: ReadonlyMap<string, string | null>,
    ) => Promise<Pick<GenerationMiddleware, 'middleware' | 'problems'>>
    /** Runs what was written, here and on every other node. */
    changed: () => Promise<void>
  },
): Promise<FolderResult> {
  const { name, direction } = body
  if (typeof name !== 'string' || (direction !== 'up' && direction !== 'down'))
    return { ok: false, status: 'invalid', message: 'Say which middleware, and up or down.' }
  const { files, tried } = options
  if (!options.writable)
    return { ok: false, status: 'readOnly', message: "The site's code cannot be changed here." }
  const now = await tried(new Map())
  const move = moveInFiles(files.read, now.middleware, name, direction)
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
  try {
    await files.write(move.changes)
  } catch (error) {
    if (!(error instanceof FilesMovedOn)) throw error
    const message = 'Someone else changed one of these files just now. Try again.'
    return { ok: false, status: 'conflict', message }
  }
  await options.changed()
  return { ok: true }
}

const NO_STORE = { 'cache-control': 'no-store' }
const refused = (status: number, code: string, title: string) =>
  Response.json({ title, code, status, message: title }, { status, headers: NO_STORE })

/** The one of this name, however it is written. */
const named = (all: readonly LoadedMiddleware[], asked: string) =>
  all.find(({ middleware }) => middleware.name === asked) ??
  all.find(({ middleware }) => middleware.name.toLowerCase() === asked.toLowerCase())

const notThere = (listed: readonly ListedMiddleware[], asked: string) =>
  listed.some(({ name }) => name.toLowerCase() === asked.toLowerCase())
    ? refused(
        409,
        'conflict',
        `"${asked}" is listed in the site's own files, and is changed there.`,
      )
    : refused(404, 'not-found', `There is no middleware named "${asked}".`)

export interface MiddlewareSwitch {
  /**
   * Answers for the back office and the remote protocol alike: GET lists what runs, PUT with
   * `{ name, on }` turns one off or on. The Code permission alone is asked for. `workspace`, a
   * key, or `{ workspace }` in what is sent, has one that is off live run in it alone.
   */
  handle(request: Request, principal: Principal, workspace?: string): Promise<Response>
}

export function createMiddlewareSwitch(options: {
  db: Db
  chain: AnyChain | undefined
  site: SiteMiddleware
  /** The workspace of this key for whoever asks, or why they may not change it (story 771). */
  workspaceFor(
    key: string,
    principal: Principal,
  ): Promise<{ workspace: Workspace } | { status: number; message: string }>
  /** What each workspace runs. */
  workspaces: () => WorkspaceMiddleware
  /** Where a request came from, for the audit log. */
  clientAddress(request: Request): Partial<Pick<AuditEntryInput, 'ipAddress' | 'forwardedFor'>>
}): MiddlewareSwitch {
  const { db, chain, site } = options

  /** One that is off live turned on for a workspace, or having it follow the live site again. */
  async function turnIn(
    request: Request,
    principal: Principal,
    workspace: Workspace,
    { name: asked, on }: { name: string; on: boolean },
  ): Promise<Response> {
    const list = await options.workspaces().listOf(workspace)
    const one = named(list.loaded, asked)
    if (!one) return notThere(listIn(chain, site, list), asked)
    const { name } = one.middleware
    if (!on && !list.live.has(one))
      return refused(409, 'conflict', `"${name}" is on in Main, and is turned off there.`)
    const changed =
      list.live.has(one) &&
      (await turnInWorkspace(db, workspace.key, one, list.loaded, on ? 'on' : 'off'))
    if (changed)
      await recordAudit(db, {
        category: 'settings',
        action: on ? 'Enable' : 'Disable',
        source: 'request',
        userKey: principal.id,
        userName: principal.name,
        entityType: 'Workspace',
        entityKey: workspace.key,
        entityName: workspace.name,
        detail: `The middleware "${name}" (${one.file})`,
        ...options.clientAddress(request),
      })
    const now = listIn(chain, site, await options.workspaces().listOf(workspace)).find(
      ({ name: its, from }) => from.kind === 'site' && its === name,
    )
    return Response.json(
      { changed, middleware: now, allOff: !site.on, workspace: workspace.name },
      { headers: NO_STORE },
    )
  }

  return {
    async handle(request, principal, workspaceKey) {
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
        workspace?: unknown
      } | null
      if (typeof body?.name !== 'string' || typeof body.on !== 'boolean')
        return refused(400, 'bad-request', 'Say which middleware, and whether it is on.')
      const { name: asked, on } = body
      const key = workspaceKey ?? body.workspace
      if (key !== undefined) {
        if (typeof key !== 'string') return refused(400, 'bad-request', 'Say which workspace.')
        const found = await options.workspaceFor(key, principal)
        return 'workspace' in found
          ? turnIn(request, principal, found.workspace, { name: asked, on })
          : refused(found.status, found.status === 404 ? 'not-found' : 'conflict', found.message)
      }
      const one = named(site.loaded() ?? [], asked)
      if (!one) return notThere(listNow(chain, site), asked)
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
