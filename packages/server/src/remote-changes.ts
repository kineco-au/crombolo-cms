/**
 * The remote protocol's routes for changes (story 383): the site's changes, which
 * of some it already holds, one exported as a change bundle (or an open
 * workspace, or the page edits since a point), and one sent here to be staged or
 * applied. Exporting is a pull; staging and applying need Apply changes, and
 * Install code too when the change carries templates or the site's own code.
 * docs/changes.md.
 */

import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { createWriteStream, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Principal } from '@crombolo/api-management/domain'
import {
  formNameRefusedIn,
  formsBeforeIn,
  heldAsBytes,
  normaliseUuid,
  PUBLIC_FILES,
  type PublicBytes,
  RemotePermissions,
  type RemoteVerb,
  routesBeforeIn,
} from '@crombolo/core'
import {
  ChangeRepository,
  ChangeSourceRepository,
  type Db,
  isWorkspaceMember,
  type Workspace,
  WorkspaceFileRepository,
  WorkspaceRepository,
  workBegins,
} from '@crombolo/data'
import {
  CHANGE_FILE,
  CHANGE_PUBLIC_FILES,
  CHANGES_PUBLISHED,
  type ChangeBundle,
  ChangeBundleError,
  NewerChangeFormat,
  publicFilesOf,
  readChangeBundle,
  writeChangeBundle,
} from '@crombolo/transfer'
import { changedActions } from './action-modules.ts'
import { codeFilesOf } from './change-code.ts'
import { holdsNothingElse, setInMainAlone, withoutSetInMain } from './change-left-out.ts'
import {
  filesAsked,
  givenBytes,
  lackingHere,
  namedAmong,
  packedWhole,
  SHA256,
} from './change-public-files.ts'
import {
  ChangeExportRefused,
  type ChangeTransfer,
  SENT_BACK,
  stagedName,
  undoneHereSaid,
} from './change-transfer.ts'
import { closedSince } from './changed-since-access.ts'
import type { CromboloConfig } from './config.ts'
import { fillingWorkspaces } from './filling-workspaces.ts'
import {
  type LinkAsked,
  type LinkedOutcome,
  type LinkedWorkspaces,
  LinkRefused,
  linkAsked,
} from './linked-workspaces.ts'
import { PublicBytesLost, publicBytesFor } from './public-bytes.ts'
import type { RemoteContext } from './remote-context.ts'
import { any, type Gate, type Params, read, routeTable, write } from './route-table.ts'
import { cancelExpected, expectImport } from './site-files.ts'
import { StagingUnavailable, stagingProblem } from './staging-unavailable.ts'
import { extractTarball, fileInTarball, writeNpmTarball } from './tar.ts'
import { LIMIT_SETTING, publicTooLarge, takesUpTo } from './upload-limit.ts'
import { changeFileProblem } from './workspace-schema.ts'
import { takeRefused } from './workspaces.ts'

interface Problem {
  code: string
  title: string
  detail?: string
  items?: string[]
}

export interface ChangeRouteOptions {
  db: Db
  config: CromboloConfig
  changes: () => ChangeTransfer | undefined
  /** Story 730: a workspace linked to its copy on another site; none where it is not offered. */
  linked?: () => LinkedWorkspaces | undefined
  problem(status: number, body: Problem): Response
  atLeast(level: 'read' | 'content' | 'all'): boolean
  notAtLevel(level: 'read' | 'content' | 'all', what: string): Response
  may(principal: Principal, verb: RemoteVerb): boolean
  /** A change's detail and its revert, as the back office's change routes answer them (story 386). */
  changeRoutes?: () =>
    | {
        handle(request: Request, principal: Principal, rest: string): Promise<Response>
        listed(
          principal: Principal,
          asked: { skip: number; take: number; state: string | null },
        ): Promise<Response>
      }
    | undefined
  /** The request's body, written to `path`, with its hash; undefined when it carried none. */
  receive(request: Request, path: string): Promise<{ sha256: string; size: number } | undefined>
  /** Story 902: what a workspace holds that this person may not open, by name. */
  closedTo(principal: Principal, workspace: Workspace): Promise<string[]>
  /** Story 908: the same of a recorded change, by its id. */
  closedInChange(principal: Principal, id: string): Promise<string[]>
  /** Asked before a route that may write runs (story 543). */
  gate?: Gate
}

/** The SHA-256 of no bytes. */
const EMPTY = new Bun.CryptoHasher('sha256').digest('hex')
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Whether the principal may stage or apply a change (story 394): Apply changes, and
 * under `exchange` only for a sign-in exchanged for applying one.
 */
export const mayApplyChanges = (
  principal: Principal,
  by: 'any' | 'exchange',
  may: (principal: Principal, verb: RemoteVerb) => boolean,
) =>
  may(principal, RemotePermissions.ApplyChanges) &&
  (by === 'any' || principal.viaExchange?.forApplying === true)

/** Streams a request body to a file, hashing it as it goes; undefined when it carried none. */
export async function streamBody(
  request: Request,
  path: string,
  maxBytes: number,
): Promise<{ sha256: string; size: number } | undefined> {
  if (!request.body) return undefined
  const hasher = createHash('sha256')
  let size = 0
  const sink = createWriteStream(path)
  // Unheard, a disk that is full would end the process rather than the request.
  let failed: Error | undefined
  sink.on('error', (error) => {
    failed = error
  })
  const reader = request.body.getReader()
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.length
      if (size > maxBytes) throw new Error('too large')
      if (failed) throw failed
      hasher.update(value)
      if (!sink.write(value)) await once(sink, 'drain')
    }
  } finally {
    await new Promise<void>((resolve) => sink.end(() => resolve()))
  }
  if (failed) throw failed
  return { sha256: hasher.digest('hex'), size }
}

/** A change bundle packed as a tarball, as it travels. */
export function packChange(change: ChangeBundle, media: ReadonlyMap<string, Uint8Array>) {
  const encoder = new TextEncoder()
  return writeNpmTarball(
    writeChangeBundle(change, media).map((file) => ({
      path: file.path,
      bytes: file.bytes ?? encoder.encode(file.text ?? ''),
    })),
  )
}

/** What a packed change says of itself, unchecked: whoever takes it checks it whole. */
export function packedChange(bytes: Uint8Array): ChangeBundle {
  const file = fileInTarball(bytes as Uint8Array<ArrayBuffer>, CHANGE_FILE)
  if (!file) throw new ChangeBundleError('It is not a change: it has no change.json.')
  return JSON.parse(new TextDecoder().decode(file)) as ChangeBundle
}

/** A packed change, unpacked and checked whole. */
export async function unpackChange(
  file: string,
  /** Given the public files it came with, by SHA-256, while they are still there. */
  carrying?: (change: ChangeBundle, carried: ReadonlyMap<string, string>) => Promise<void>,
) {
  const dir = mkdtempSync(join(tmpdir(), 'crombolo-change-'))
  try {
    await extractTarball(file, dir)
    const { change, media, carried } = readChangeBundle(dir)
    // Story 1204: a site on 0.117.0 sends what is set in Main alone.
    const read = { change: withoutSetInMain(change), media }
    // Story 751: one that takes a form of before away is a site's that has converted its own.
    const formsBefore = formsBeforeIn(
      read.change.files.filter(({ after }) => after !== null).map(({ path }) => path),
    )
    if (formsBefore) throw new ChangeBundleError(`It cannot be taken: ${formsBefore}.`)
    for (const { path, after } of read.change.files) {
      const refused =
        after === null ? undefined : (routesBeforeIn(path, after) ?? formNameRefusedIn(path, after))
      if (refused) throw new ChangeBundleError(`It cannot be taken: ${refused}.`)
    }
    // Story 481: every file is one a change may carry, or the whole change is refused.
    for (const { path } of read.change.files) {
      const problem = changeFileProblem(path)
      if (problem) throw new ChangeBundleError(`Its file "${path}" ${problem}.`)
    }
    await carrying?.(read.change, carried)
    return read
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

export function createChangeRoutes(options: ChangeRouteOptions) {
  const { problem } = options
  const limit = options.config.remote.maxUploadBytes
  const publicBytes = publicBytesFor(options.db, options.config)
  const tooLarge = (what: string, detail: string) =>
    problem(413, { code: 'too-large', title: `The ${what} is larger than this site takes`, detail })

  const packed = async (
    change: ChangeBundle,
    media: ReadonlyMap<string, Uint8Array>,
    { url }: Pick<RemoteContext, 'url'>,
  ) => {
    if (url.searchParams.get('files') === 'true' && publicFilesOf(change).length > 0)
      return packedWithFiles(change, media)
    const bytes = packChange(change, media)
    // Story 492: a change is sent whole, so one no site would take is refused here.
    if (bytes.length > options.config.remote.maxUploadBytes)
      return problem(413, {
        code: 'change-too-large',
        title: 'The change is larger than a site takes',
        detail: `It carries more than the largest upload a site accepts (${LIMIT_SETTING}). Move the site file it came from, or the media it carries, another way.`,
      })
    return new Response(bytes, {
      headers: {
        'content-type': 'application/gzip',
        'crombolo-sha256': new Bun.CryptoHasher('sha256').update(bytes).digest('hex'),
        'content-disposition': `attachment; filename="change-${change.key}.tgz"`,
      },
    })
  }
  /** The change with its public files' bytes in it, for somebody to carry (story 1221). */
  const packedWithFiles = async (
    change: ChangeBundle,
    media: ReadonlyMap<string, Uint8Array>,
  ): Promise<Response> => {
    const large = publicTooLarge(publicFilesOf(change), limit)
    if (large)
      return problem(413, {
        code: 'change-too-large',
        title: 'The change is larger than a site takes',
        detail: large,
      })
    try {
      const { body, size, sha256 } = await packedWhole(change, media, publicBytes)
      return new Response(body, {
        headers: {
          'content-type': 'application/gzip',
          'content-length': String(size),
          'crombolo-sha256': sha256,
          'content-disposition': `attachment; filename="change-${change.key}.tgz"`,
        },
      })
    } catch (error) {
      if (!(error instanceof PublicBytesLost)) throw error
      return problem(409, { code: 'files-missing', title: error.message })
    }
  }

  /** Why a change can't be staged for want of its public files, or for their size. */
  const publicRefusal = async (
    change: ChangeBundle,
    checking: boolean,
  ): Promise<Response | undefined> => {
    const files = publicFilesOf(change)
    const large = publicTooLarge(files, limit)
    if (large) return tooLarge('change', large)
    if (checking || files.length === 0) return undefined
    const lacking = new Set(
      (await lackingHere(await publicBytes(), options.config.publicDir, files)).map(
        ({ sha256 }) => sha256,
      ),
    )
    if (lacking.size === 0) return undefined
    return problem(409, {
      code: 'files-missing',
      title: 'Some of its public files have not been sent, so nothing was staged',
      detail: 'Send each of them (PUT changes/files/{sha256}), then the change again.',
      items: files.filter(({ sha256 }) => lacking.has(sha256)).map(({ path }) => path),
    })
  }

  const forbidden = (title: string, detail: string) =>
    problem(403, { code: 'forbidden', title, detail })

  /** Why someone may not take what holds these, which they may not open. */
  const notTaken = (what: string, closed: string[]) =>
    problem(403, { code: 'forbidden', ...takeRefused(what, closed), items: closed })

  /** Story 399: a site bundle sent to be staged, unpacked to a folder `use` reads, then removed. */
  async function receiveSite<T>(
    request: Request,
    use: (dir: string) => Promise<T>,
  ): Promise<T | Response> {
    const declared = request.headers.get('crombolo-sha256')?.toLowerCase()
    if (!declared || !/^[0-9a-f]{64}$/.test(declared))
      return problem(400, { code: 'hash-required', title: 'Crombolo-Sha256 is required' })
    const dir = mkdtempSync(join(tmpdir(), 'crombolo-site-in-'))
    const file = join(dir, 'site.tgz')
    const unpacked = join(dir, 'site')
    try {
      let received: { sha256: string } | undefined
      try {
        received = await options.receive(request, file)
      } catch {
        return problem(413, {
          code: 'too-large',
          title: 'The site is larger than this site takes',
          detail: takesUpTo(options.config.remote.maxUploadBytes),
        })
      }
      if (!received)
        return problem(400, { code: 'body-required', title: 'The request carried no site' })
      if (received.sha256 !== declared)
        return problem(400, {
          code: 'hash-mismatch',
          title: 'The site is not the one described',
          detail:
            'Its SHA-256 does not match Crombolo-Sha256: it was changed or cut short on the way.',
        })
      try {
        await extractTarball(file, unpacked)
      } catch (error) {
        return problem(400, {
          code: 'not-a-site',
          title: 'It is not a site bundle this site can read',
          detail: String(error),
        })
      }
      return await use(unpacked)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }

  async function receiveChange(request: Request) {
    const declared = request.headers.get('crombolo-sha256')?.toLowerCase()
    if (!declared || !/^[0-9a-f]{64}$/.test(declared))
      return problem(400, { code: 'hash-required', title: 'Crombolo-Sha256 is required' })
    const dir = mkdtempSync(join(tmpdir(), 'crombolo-change-in-'))
    const file = join(dir, 'change.tgz')
    try {
      let received: { sha256: string } | undefined
      try {
        received = await options.receive(request, file)
      } catch {
        return problem(413, {
          code: 'too-large',
          title: 'The change is larger than this site takes',
          detail: takesUpTo(options.config.remote.maxUploadBytes),
        })
      }
      if (!received)
        return problem(400, { code: 'body-required', title: 'The request carried no change' })
      if (received.sha256 !== declared)
        return problem(400, {
          code: 'hash-mismatch',
          title: 'The change is not the one described',
          detail:
            'Its SHA-256 does not match Crombolo-Sha256: it was changed or cut short on the way.',
        })
      try {
        let large: string | undefined
        const read = await unpackChange(file, async (change, carried) => {
          large = publicTooLarge(publicFilesOf(change), limit)
          if (large || carried.size === 0) return
          const kept = await publicBytes()
          for (const one of publicFilesOf(change)) {
            const at = carried.get(one.sha256)
            if (at) await kept.keep(at, one)
          }
        })
        return large ? tooLarge('change', large) : read
      } catch (error) {
        if (error instanceof NewerChangeFormat)
          return problem(409, {
            code: 'change-format-newer',
            title: 'The change was made by a newer crombolo than this site runs',
            detail: 'Nothing was taken. Send it again once this site has been upgraded.',
          })
        return problem(400, {
          code: 'not-a-change',
          title: 'It is not a change this site can read',
          detail: error instanceof ChangeBundleError ? error.message : String(error),
        })
      }
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }

  /** Story 730: the link a request names, as JSON. */
  const linkOf = (named: string): LinkAsked | undefined => {
    try {
      return linkAsked(JSON.parse(named))
    } catch {
      return undefined
    }
  }

  /** Story 730: what a linked workspace takes, or why it takes nothing. */
  const throughLink = async (
    run: () => Promise<LinkedOutcome>,
  ): Promise<LinkedOutcome | Response> => {
    try {
      return await run()
    } catch (error) {
      if (!(error instanceof LinkRefused)) throw error
      if (!error.sentBy) return problem(error.status, { code: error.code, title: error.message })
      return Response.json(
        { refused: true, code: error.code, title: error.message, sentBy: error.sentBy },
        { status: error.status },
      )
    }
  }

  const linkedAnswer = (done: LinkedOutcome, checking: boolean) =>
    Response.json(
      {
        workspace: checking ? null : (done.workspace?.key ?? null),
        ...(done.workspace ? { name: done.workspace.name } : {}),
        skipped: done.skipped,
        conflicts: done.conflicts,
        pages: done.pages,
        files: done.files,
        actions: changedActions(done.staged),
        ...(done.link ? { link: done.link } : {}),
        ...(done.refused ? { refused: true } : {}),
        ...(done.nameTaken ? { nameTaken: done.nameTaken } : {}),
        ...(done.rules ? { rules: done.rules } : {}),
        ...(done.notes ? { notes: done.notes } : {}),
        ...(done.waiting ? { waiting: done.waiting } : {}),
      },
      { status: done.conflicts.length > 0 && !checking ? 409 : done.refused ? 409 : 200 },
    )

  const off = () =>
    problem(404, {
      code: 'not-enabled',
      title: 'Workspaces are not turned on for this site',
    })
  const noRoute = () => problem(404, { code: 'not-found', title: 'There is no such route' })
  /** Story 833: an undo's answer, its refusal said with what is lacking or in the way. */
  const undoAnswered = async (answered: Response) => {
    if (answered.ok) return answered
    const body = (await answered.json().catch(() => ({}))) as {
      message?: string
      refusals?: string[]
      findings?: string[]
      inTheWay?: Array<{ name: string; by: string | null }>
    }
    const items =
      body.refusals ??
      body.inTheWay?.map(({ name, by }) => (by ? `${name}: ${by}` : name)) ??
      body.findings
    const title = body.message ?? 'It cannot be reverted'
    return problem(answered.status, {
      code:
        answered.status === 409 ? 'conflict' : answered.status === 404 ? 'not-found' : 'refused',
      title: items?.length ? title.replace(/\.$/, '') : title,
      ...(items?.length ? { detail: items.join(body.refusals ? ' ' : ', '), items } : {}),
    })
  }
  /** Story 660: only one it is shared with may take a workspace, or an administrator. */
  const mayTake = (workspace: Workspace, principal: Principal) =>
    principal.isAdmin || isWorkspaceMember(workspace, principal.id, principal.groupKeys ?? [])

  /** The public file asked for, where the change or the workspace named may be taken and holds it. */
  const publicFileIn = async (
    { url, principal }: RemoteContext,
    sha256: string,
  ): Promise<PublicBytes | Response | undefined> => {
    const id = url.searchParams.get('change') ?? undefined
    const key = url.searchParams.get('workspace') ?? undefined
    if (id !== undefined && isId(id)) {
      const changes = new ChangeRepository(options.db)
      const change = await changes.byId(normaliseUuid(id))
      if (!change) return undefined
      const closed = await options.closedInChange(principal, change.id)
      if (closed.length > 0)
        return notTaken(change.name ? `"${change.name}"` : 'this change', closed)
      return namedAmong(
        sha256,
        (await changes.itemsOf(change.id))
          .filter(({ path, after }) => heldAsBytes(path, after))
          .map(({ after }) => after),
      )
    }
    if (key !== undefined && isId(key)) {
      const workspace = await new WorkspaceRepository(options.db).byKey(normaliseUuid(key))
      if (workspace?.state !== 'open' || !mayTake(workspace, principal)) return undefined
      const closed = await options.closedTo(principal, workspace)
      if (closed.length > 0) return notTaken(`"${workspace.name}"`, closed)
      return namedAmong(
        sha256,
        (
          await Promise.all(
            [PUBLIC_FILES, 'site/'].map((under) =>
              new WorkspaceFileRepository(options.db).changes(workspace.id, under),
            ),
          )
        )
          .flat()
          .filter(({ path, now }) => heldAsBytes(path, now))
          .map(({ now }) => now),
      )
    }
    return problem(400, {
      code: 'change-required',
      title: 'Name the change the file is in, as change=<id>, or the workspace, as workspace=<key>',
    })
  }

  const isId = (value: string | undefined) => /^[0-9a-f-]{36}$/i.test(value ?? '')

  type Answer = (
    transfer: ChangeTransfer,
    context: RemoteContext,
    params: Params,
  ) => Response | undefined | Promise<Response | undefined>

  /** A route of changes moving: refused where they don't move here. */
  const moving = (answer: Answer) => async (context: RemoteContext, params: Params) => {
    const transfer = options.changes()
    if (!transfer) return off()
    try {
      return await answer(transfer, context, params)
    } catch (error) {
      if (!(error instanceof StagingUnavailable)) throw error
      return stagingProblem(error, problem)
    }
  }

  /** A route taking changes from here: at the `read` level, with Pull. */
  const taking = (answer: Answer) =>
    moving((transfer, context, params) => {
      if (!options.atLeast('read')) return options.notAtLevel('read', 'pulls')
      if (!options.may(context.principal, RemotePermissions.Pull))
        return forbidden(
          'You may not take changes from this site',
          'It needs Crombolo.Remote.Pull.',
        )
      return answer(transfer, context, params)
    })

  /** A route sending a change here: at the `content` level, with Apply changes. */
  const sending = (answer: Answer) =>
    moving((transfer, context, params) => {
      if (!options.atLeast('content')) return options.notAtLevel('content', 'changes')
      if (!options.may(context.principal, RemotePermissions.ApplyChanges))
        return forbidden(
          'You may not apply changes here',
          'Staging or applying a change needs "Apply changes" (Crombolo.Remote.ApplyChanges).',
        )
      return answer(transfer, context, params)
    })

  /** Story 690: declaring an import is part of a deploy: level `all` and ApplyTypes. */
  const expecting = (answer: (context: RemoteContext) => Promise<Response>) =>
    moving((_, context) => {
      if (!options.atLeast('all')) return options.notAtLevel('all', 'deploys')
      if (!options.may(context.principal, RemotePermissions.ApplyTypes))
        return forbidden(
          'You may not declare an import here',
          "It needs Crombolo.Remote.ApplyTypes, as the import of a site's structure does.",
        )
      return answer(context)
    })

  const routes = routeTable<RemoteContext>([
    read('workspaces/:key/change', (context, params) =>
      isId(params.key)
        ? taking(async (transfer, { url }, { key }) => {
            const workspace = await new WorkspaceRepository(options.db).byKey(
              normaliseUuid(key as string),
            )
            // Story 660: only one it is shared with may take it, or an administrator.
            if (workspace?.state !== 'open' || !mayTake(workspace, context.principal))
              return problem(404, {
                code: 'not-found',
                title: 'There is no such open workspace here',
              })
            const closed = await options.closedTo(context.principal, workspace)
            if (closed.length > 0) return notTaken(`"${workspace.name}"`, closed)
            const linked =
              url.searchParams.get('linked') === 'true' ? options.linked?.() : undefined
            const out = linked
              ? await linked.send(workspace)
              : await transfer.exportWorkspace(workspace)
            return packed(out.change, out.media, { url })
          })(context, params)
        : undefined,
    ),
    read(
      'changes',
      taking(async (_, { url, principal }) => {
        const skip = Number(url.searchParams.get('skip') ?? 0) || 0
        const take = Math.min(Number(url.searchParams.get('take') ?? 50) || 50, 500)
        // Story 794: `workspace pull` of 0.110 and before asks exactly this and skips a kind it
        // does not know, leaving the change behind unsaid.
        if (url.search === '?take=500')
          return Response.json(await new ChangeRepository(options.db).list(skip, take))
        const routes = options.changeRoutes?.()
        if (!routes) return noRoute()
        const state = url.searchParams.get('state')
        return undoAnswered(await routes.listed(principal, { skip, take, state }))
      }),
    ),
    read(
      'changes/held',
      taking(async (_, { url, principal }) => {
        const keys = (url.searchParams.get('keys') ?? '').split(',').filter((k) => UUID.test(k))
        const held = [...(await new ChangeRepository(options.db).held(keys))]
        const waiting = await new WorkspaceRepository(options.db).waitingWith(
          keys.filter((key) => !held.includes(normaliseUuid(key))),
        )
        const undone = await new ChangeSourceRepository(options.db).undoneHere(held)
        return Response.json({
          held,
          // Named only to whoever is in it.
          waiting: [...waiting].map(([key, workspace]) => ({
            key,
            workspace: isWorkspaceMember(workspace, principal.id, principal.groupKeys ?? [])
              ? workspace.key
              : null,
            // Worked in since, it holds more than the change.
            ...(workspace.stagedAsCame ? {} : { opened: true }),
          })),
          ...(undone.length > 0
            ? { undone: undone.map((one) => ({ ...one, says: undoneHereSaid(one) })) }
            : {}),
        })
      }),
    ),
    read(
      'changes/since',
      taking(async (transfer, { url, principal }) => {
        const at = new Date(url.searchParams.get('at') ?? '')
        if (Number.isNaN(at.getTime()))
          return problem(400, {
            code: 'bad-time',
            title: 'Say since when, as an ISO time in `at`',
          })
        const touched = await transfer.touchedSince(at)
        const closed = await closedSince(options.db, principal, touched.keys, touched.since)
        if (closed.length > 0) return notTaken('the pages changed since then', closed)
        const out = await transfer.exportSince(touched, principal.isAdmin)
        return packed(out.change, out.media, { url })
      }),
    ),
    // Story 1221: a public file's bytes, moved beside the change that names it.
    read(
      'changes/files/:sha256',
      taking(async (_, context, { sha256 = '' }) => {
        if (!SHA256.test(sha256)) return noRoute()
        const bytes = await publicFileIn(context, sha256)
        if (bytes instanceof Response) return bytes
        return (
          (bytes && (await givenBytes(await publicBytes(), bytes, context.request.method))) ??
          problem(404, { code: 'not-found', title: 'It holds no such public file' })
        )
      }),
    ),
    write(
      'POST',
      'changes/files/lacking',
      'allowed',
      sending(async (_, { request }) => {
        const files = filesAsked(await request.json().catch(() => null))
        if (!files)
          return problem(400, {
            code: 'files-required',
            title: 'Name the files as files: [{ path, sha256, size }]',
          })
        const large = publicTooLarge(files, limit)
        if (large) return tooLarge('change', large)
        const lacking = await lackingHere(await publicBytes(), options.config.publicDir, files)
        return Response.json({ lacking: lacking.map(({ sha256 }) => sha256) })
      }),
    ),
    write(
      'PUT',
      'changes/files/:sha256',
      'allowed',
      sending(async (_, { request }, { sha256 = '' }) => {
        if (!SHA256.test(sha256)) return noRoute()
        const dir = mkdtempSync(join(tmpdir(), 'crombolo-public-in-'))
        const at = join(dir, sha256)
        try {
          let received: { sha256: string; size: number } | undefined
          try {
            received = await options.receive(request, at)
          } catch (error) {
            if (!(error instanceof Error && error.message === 'too large')) throw error
            return tooLarge('file', takesUpTo(limit))
          }
          // One of no bytes is a request with no body.
          if (!received) await Bun.write(at, '')
          const bytes = received ?? { sha256: EMPTY, size: 0 }
          if (bytes.sha256 !== sha256)
            return problem(400, {
              code: 'hash-mismatch',
              title: 'The file is not the one described',
              detail: 'Its SHA-256 is not the one in the address: it was cut short on the way.',
            })
          const kept = await publicBytes()
          await kept.keep(at, bytes)
          return Response.json(bytes)
        } finally {
          rmSync(dir, { recursive: true, force: true })
        }
      }),
    ),
    read(
      'changes/:id',
      taking((_, { request, principal }, { id }) => {
        const routes = options.changeRoutes?.()
        return isId(id) && routes ? routes.handle(request, principal, `/${id}`) : noRoute()
      }),
    ),
    read(
      'changes/:id/bundle',
      taking(async (transfer, { url, principal }, { id }) => {
        if (!isId(id)) return noRoute()
        const change = await new ChangeRepository(options.db).byId(normaliseUuid(id as string))
        if (!change)
          return problem(404, { code: 'not-found', title: 'There is no such change here' })
        const closed = await options.closedInChange(principal, change.id)
        if (closed.length > 0)
          return notTaken(change.name ? `"${change.name}"` : 'this change', closed)
        try {
          const out = await transfer.exportChange(change.id)
          if (!out)
            return problem(404, { code: 'not-found', title: 'There is no such change here' })
          return await packed(out.change, out.media, { url })
        } catch (error) {
          if (!(error instanceof ChangeExportRefused)) throw error
          return problem(409, { code: error.code, title: error.title, detail: error.detail })
        }
      }),
    ),
    // Story 833: what undoing it would do.
    read(
      'changes/:id/revert',
      moving(async (_, { request, principal }, { id }) => {
        if (!options.atLeast('content')) return options.notAtLevel('content', 'changes')
        const routes = options.changeRoutes?.()
        if (!isId(id) || !routes) return noRoute()
        return undoAnswered(await routes.handle(request, principal, `/${id}/revert`))
      }),
    ),
    read(
      'changes/*rest',
      taking(() => noRoute()),
    ),
    // Story 406: Main checked since a change, as the back office's route answers it.
    write(
      'POST',
      'changes/check',
      'allowed',
      moving(async (_, { request, principal }) => {
        if (!options.atLeast('read')) return options.notAtLevel('read', 'checks')
        if (!options.may(principal, RemotePermissions.Pull))
          return forbidden(
            'You may not check this site’s changes',
            'It needs Crombolo.Remote.Pull.',
          )
        const routes = options.changeRoutes?.()
        if (!routes) return noRoute()
        const answered = await routes.handle(request, principal, '/check')
        if (answered.ok) return answered
        const body = (await answered.json().catch(() => ({}))) as { message?: string }
        return problem(answered.status, {
          code: answered.status === 404 ? 'not-found' : 'refused',
          title: body.message ?? 'It cannot be checked',
        })
      }),
    ),
    write(
      'POST',
      'changes/:id/revert',
      'content',
      moving(async (_, { request, principal }, { id }) => {
        if (!isId(id)) return undefined
        if (!options.atLeast('content')) return options.notAtLevel('content', 'changes')
        const routes = options.changeRoutes?.()
        if (!routes) return noRoute()
        return undoAnswered(await routes.handle(request, principal, `/${id}/revert`))
      }),
    ),
    // Staging a site as a change is how one arrives, so a locked site takes it.
    write(
      'PUT',
      'changes/from-site',
      'allowed',
      moving(async (transfer, { request, url, principal }) => {
        if (!options.atLeast('content')) return options.notAtLevel('content', 'changes')
        if (!options.may(principal, RemotePermissions.ApplyChanges))
          return forbidden(
            'You may not stage changes here',
            'Staging a site as a change needs "Apply changes" (Crombolo.Remote.ApplyChanges).',
          )
        const source = (url.searchParams.get('source') ?? '').trim()
        const into = (url.searchParams.get('into') ?? '').trim()
        if (!source || source.length > 255 || !into || into.length > 255)
          return problem(400, {
            code: 'source-required',
            title: 'Name the source and the workspace, as source and into',
          })
        const base = url.searchParams.get('base') ?? undefined
        if (base !== undefined && base !== 'now' && !UUID.test(base))
          return problem(400, {
            code: 'bad-base',
            title: 'Name the base as now, or as a change key',
          })
        // Misspelt, it would replace the workspace it was to keep the edits of.
        const keeping = url.searchParams.get('keep-edits')
        if (keeping !== null && keeping !== 'true' && keeping !== 'false')
          return problem(400, {
            code: 'bad-keep-edits',
            title: 'Give keep-edits as true or false',
          })
        const answered = await receiveSite(request, async (dir) => {
          await workBegins()
          return transfer.stageSite(
            {
              dir,
              source,
              into,
              ...(base ? { base } : {}),
              prune: url.searchParams.get('prune') === 'true',
              check: url.searchParams.get('check') === 'true',
              keepEdits: keeping === 'true',
            },
            principal,
            (change) =>
              codeFilesOf(change, options.config).length === 0 ||
              options.may(principal, RemotePermissions.InstallCode),
          )
        })
        if (answered instanceof Response) return answered
        if (!answered.ok)
          return problem(answered.status, {
            code: answered.code,
            title: answered.title,
            ...(answered.detail ? { detail: answered.detail } : {}),
          })
        const { ok: _, workspace, ...rest } = answered
        return Response.json(
          { workspace: workspace?.key ?? null, ...rest },
          { status: rest.conflicts.length > 0 ? 409 : 200 },
        )
      }),
    ),
    write(
      'PUT',
      'changes',
      'allowed',
      moving(async (transfer, { request, url, principal }) => {
        if (!options.atLeast('content')) return options.notAtLevel('content', 'changes')
        if (!options.may(principal, RemotePermissions.ApplyChanges))
          return forbidden(
            'You may not apply changes here',
            'Staging or applying a change needs "Apply changes" (Crombolo.Remote.ApplyChanges).',
          )
        const received = await receiveChange(request)
        if (received instanceof Response) return received
        const code = codeFilesOf(received.change, options.config)
        if (code.length > 0 && !options.may(principal, RemotePermissions.InstallCode))
          return problem(403, {
            code: 'forbidden',
            title: 'You may not apply this change here',
            detail:
              'It carries templates, the site\'s own code, or a stylesheet that loads a module, which needs "Install code on this site" (Crombolo.Remote.InstallCode).',
            items: code,
          })
        const refusedFiles = await publicRefusal(
          received.change,
          url.searchParams.get('check') === 'true',
        )
        if (refusedFiles) return refusedFiles
        const linked = options.linked?.()
        const named = url.searchParams.get('link')
        const link = named === null ? undefined : linkOf(named)
        if (named !== null && (!link || !linked || received.change.kind !== 'workspace'))
          return problem(400, {
            code: 'bad-link',
            title: 'Name the workspace it is linked to, and its site, as `link`',
          })
        const checking = url.searchParams.get('check') === 'true'
        await workBegins()
        if (link && linked && (link.to !== undefined || !checking)) {
          const done = await throughLink(async () =>
            checking
              ? linked.check(received, link, principal)
              : linked.receive(received, link, principal),
          )
          if (done instanceof Response) return done
          if (!checking && url.searchParams.get('editable') === 'true' && done.workspace)
            await new WorkspaceRepository(options.db).setStaged(
              done.workspace.id,
              done.workspace.stagedChanges,
              false,
            )
          return linkedAnswer(done, checking)
        }
        const nothingToDo = holdsNothingElse(received.change)
        const own = (received.change.leftOut ?? []).filter(setInMainAlone)
        const leftOut = own.length > 0 ? { leftOut: own } : {}
        // Story 386: what applying it here would do, staged and set aside again.
        if (checking) {
          const outcome = await transfer.stage(
            [received],
            principal,
            undefined,
            true,
            false,
            true,
            link !== undefined,
          )
          const workspaces = new WorkspaceRepository(options.db)
          if (outcome.workspace)
            await workspaces.discard(outcome.workspace.id, principal.id, { quiet: true })
          // Story 403: a change needing what this site lacks is refused, here as when staged.
          if (outcome.refused)
            return Response.json(
              {
                skipped: outcome.skipped,
                conflicts: outcome.conflicts,
                refused: true,
                ...(outcome.nameTaken ? { nameTaken: outcome.nameTaken } : {}),
              },
              { status: 409 },
            )
          return Response.json({
            ...(nothingToDo ? { nothingToDo } : {}),
            ...leftOut,
            // Story 729: what the workspace staging it opens is called.
            name: stagedName([received.change]),
            skipped: outcome.skipped,
            conflicts: outcome.conflicts,
            pages: received.change.pages.map((p) => ({
              key: p.key,
              name: p.after?.name ?? p.before?.name ?? p.key,
              action: p.action,
            })),
            files: received.change.files.map((f) => ({ path: f.path, class: f.class })),
            // Story 645: its action modules apart, each action an endpoint anyone can post to.
            actions: changedActions(received.change.files),
            // Story 1077: who may see what it deletes.
            ...(outcome.rules ? { rules: outcome.rules } : {}),
            // Story 460: what it stages as it comes but should be known.
            ...(outcome.notes ? { notes: outcome.notes } : {}),
            // Story 462: staged, it would wait for this site to upgrade an extension.
            ...(outcome.waiting ? { waiting: outcome.waiting } : {}),
          })
        }
        const stage = url.searchParams.get('stage') === 'true'
        const intoKey = url.searchParams.get('into')
        const accepted = (url.searchParams.get('accept') ?? '').split(',').filter(Boolean)
        if (stage) {
          const workspaces = new WorkspaceRepository(options.db)
          const found = intoKey && UUID.test(intoKey) ? await workspaces.byKey(intoKey) : undefined
          // Story 658: only into a staged change the person is in.
          const into =
            found && isWorkspaceMember(found, principal.id, principal.groupKeys ?? [])
              ? found
              : undefined
          if (intoKey && (!into?.stagedAsCame || !into.stagedChanges || into.state !== 'open'))
            return problem(404, { code: 'not-found', title: 'There is no such staged change here' })
          // Story 458: a change sent back is worked in where it arrives, in a workspace of its own.
          if (intoKey && received.change.kind === SENT_BACK)
            return problem(409, {
              code: 'sent-back',
              title: 'A change sent back is staged into a workspace of its own',
              detail:
                'It is worked in where it arrives, three ways against Main: stage it without into.',
            })
          // Story 1204: held from here on, so it is not offered again, and leaves no empty workspace.
          if (nothingToDo && !into) {
            const done = await transfer.apply([received], principal, { accepted })
            return Response.json(
              {
                workspace: done.workspace ?? null,
                skipped: done.skipped,
                conflicts: done.ok ? [] : done.conflicts,
                actions: [],
                ...(done.ok ? { nothingToDo } : { refused: true }),
                ...leftOut,
                ...(done.ok && done.notes ? { notes: done.notes } : {}),
              },
              { status: done.ok ? 200 : 409 },
            )
          }
          const outcome = await fillingWorkspaces(options.db, principal.id, async () => {
            const staged = await transfer.stage([received], principal, into, false, false, !into)
            // Story 386: a workspace pulled to work on, rather than a change to look at.
            if (url.searchParams.get('editable') === 'true' && staged.workspace)
              await workspaces.setStaged(staged.workspace.id, staged.workspace.stagedChanges, false)
            // Story 416: shown to the site's editors, to look at before it is applied.
            if (url.searchParams.get('visibility') === 'editors' && staged.workspace)
              await workspaces.setPrivacy(staged.workspace.id, { visibility: 'editors' })
            return staged
          })
          return Response.json(
            {
              workspace: outcome.workspace?.key ?? null,
              ...(outcome.workspace ? { name: outcome.workspace.name } : {}),
              skipped: outcome.skipped,
              conflicts: outcome.conflicts,
              // Story 723: its action modules apart, as the check lists them.
              actions: changedActions(received.change.files),
              ...leftOut,
              // Story 462: refused before anything was staged, as the check says.
              ...(outcome.refused ? { refused: true } : {}),
              ...(outcome.nameTaken ? { nameTaken: outcome.nameTaken } : {}),
              ...(outcome.rules ? { rules: outcome.rules } : {}),
              ...(outcome.notes ? { notes: outcome.notes } : {}),
              ...(outcome.waiting ? { waiting: outcome.waiting } : {}),
            },
            { status: outcome.conflicts.length > 0 ? 409 : 200 },
          )
        }
        const publishes = url.searchParams.get('publish') === 'true'
        const outcome = await transfer.apply([received], principal, { accepted, publishes })
        return Response.json({ ...outcome, ...leftOut }, { status: outcome.ok ? 200 : 409 })
      }),
    ),
    // Story 690: an import declared before the restart onto its files, or no longer coming.
    write(
      'PUT',
      'changes/expected',
      'allowed',
      expecting(async ({ request }) => {
        const body = ((await request.json().catch(() => null)) ?? {}) as { bundle?: unknown }
        const bundle = typeof body.bundle === 'string' ? body.bundle.trim() : ''
        if (!bundle || bundle.length > 64)
          return problem(400, {
            code: 'bundle-required',
            title: 'Name the bundle by its id, as bundle',
          })
        const id = await expectImport(options.db, bundle, options.config.nodeId)
        return Response.json({ id, bundle })
      }),
    ),
    write(
      'DELETE',
      'changes/expected',
      'allowed',
      expecting(async () =>
        Response.json({
          cancelled: (await cancelExpected(options.db, options.config.nodeId)) ?? null,
        }),
      ),
    ),
    any(
      'changes/*rest',
      'allowed',
      moving(() => new Response(null, { status: 405 })),
    ),
  ])

  return {
    capabilities(): string[] {
      // Story 729: `changes-named` stages a change under its own name, refusing one taken.
      if (!options.changes() || !options.atLeast('read')) return []
      return [
        'changes',
        'changes-named',
        // Story 1147: changes not published yet are listed by their state.
        'change-states',
        // Story 1148: a change with no workspace is told from a workspace, and made one.
        'change-actions',
        // Story 834: a site staged again with `keep-edits` keeps what its workspace was edited to.
        'staging-keeps-edits',
        // Story 837: a bundle applied here deletes the files named with it.
        'import-deletes-files',
        // Story 1120: a bundle applied here goes into a workspace or a change of its own.
        'import-into-change',
        // Story 877: a bundle applied into a workspace keeps what people changed there.
        'import-keeps-edits',
        // Story 1221: a change may hold public files, whose bytes are moved beside it.
        CHANGE_PUBLIC_FILES,
        // Story 1119: a change is published as it is taken with `publish`, and waits without it.
        CHANGES_PUBLISHED,
        // Story 730: a workspace's change updates the one it is linked to.
        ...(options.linked?.() && options.atLeast('content') ? ['workspace-links'] : []),
      ]
    },

    routes,

    /** Answers the route, or undefined when `what` is not one of these. */
    handle(
      request: Request,
      url: URL,
      principal: Principal,
      what: string,
    ): Promise<Response | undefined> {
      return routes.handle(request, what, { request, url, principal }, options.gate)
    },
  }
}
