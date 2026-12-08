/**
 * Story 548: the files the live site received, on the live side, and a copy of one added to
 * this site's media by hand. Reads pass to the live site's `received-files` routes as the
 * person, keeping what this site's rights let them see; `POST received/{id}/library` is the
 * one write, and it writes this site only: a media item made where the person's own upload
 * would go, audited here, the live site recording who copied it as the file is read.
 * docs/backoffice-hosting.md, "The two sides".
 */
import { hasSection, type Principal } from '@crombolo/api-management/domain'
import { type MediaOperations, userActor } from '@crombolo/content'
import {
  DEFAULT_UPLOAD_SETTINGS,
  isUploadAllowed,
  normaliseUuid,
  ObjectTypes,
} from '@crombolo/core'
import { type Db, NodeRepository, type Workspace } from '@crombolo/data'
import { recordAudit } from './adapters/audit.ts'
import { createMediaPort } from './adapters/media.ts'
import { readWithin } from './bundle-media.ts'
import { entryAccess } from './form-entries-api.ts'
import { linkHere, liveFailure, liveReader, mayBrowseLive } from './live-published.ts'
import type { LiveSiteReach } from './live-site.ts'
import type { MediaFileStore } from './media-files.ts'
import type { ClientWords } from './members-remote.ts'
import { RECEIVED_FILES, type ReceivedFile } from './remote-received.ts'
import { type Params, read, routeTable, write } from './route-table.ts'
import { currentWorkspace } from './workspaces.ts'

/** The audit action a copy made here is recorded under. */
export const ADDED_TO_LIBRARY = 'Added to Media from the live site'

/** An earlier copy of a received file, as this site's audit tells it. */
export interface Added {
  at: string
  by: string
  folder: string
  mediaKey: string
  link: string
}

/** What this site's audit detail says of a copy: `(received <id>), to "<folder>"`. Pure. */
export function addedDetail(
  live: string,
  file: Pick<ReceivedFile, 'id' | 'name' | 'from'>,
  folder: string,
) {
  const from =
    file.from.kind === 'form'
      ? `sent with an entry to ${file.from.form.name}`
      : file.from.kind === 'extension'
        ? `made through ${file.from.name}`
        : `made by ${file.from.name}`
  return `From ${live}: ${file.name}, ${from} (received ${file.id}), to "${folder.replace(/"/g, '')}"`
}

/** The received id and folder a detail names; undefined for any other. Pure. */
export function readAddedDetail(
  detail: string | null | undefined,
): { id: string; folder: string } | undefined {
  const found = /\(received ([^)\s]+)\), to "([^"]*)"/.exec(detail ?? '')
  return found ? { id: found[1] as string, folder: found[2] as string } : undefined
}

/** Whom a received file may be shown to here, by its kind. Pure. */
export function mayShowReceived(
  principal: Principal,
  file: Pick<ReceivedFile, 'from' | 'sensitive' | 'mediaKey' | 'chain'>,
): boolean {
  if (file.from.kind === 'form') {
    const access = entryAccess(principal)
    return access.read && (!file.sensitive || access.sensitive)
  }
  return file.mediaKey !== undefined
    ? mayBrowseLive(principal, 'media', file.chain ?? [], file.mediaKey)
    : false
}

/** Where the list may draw from for this person, or undefined when nowhere. Pure. */
export function receivedFrom(
  principal: Principal,
  asked: string | null,
): { from?: 'forms' | 'media' } | undefined {
  const forms = entryAccess(principal).read
  const media = hasSection(principal, 'media')
  if (asked === 'forms') return forms ? { from: 'forms' } : undefined
  if (asked === 'media') return media ? { from: 'media' } : undefined
  if (forms && media) return {}
  if (forms) return { from: 'forms' }
  return media ? { from: 'media' } : undefined
}

const WORDS: ClientWords = {
  what: 'files',
  setting: 'liveSite.client',
  notAnswering: (source) => `${source} isn't answering.`,
}

const NO_STORE = { 'cache-control': 'no-store' }

export interface LiveReceivedOptions {
  db: Db
  reach: Pick<LiveSiteReach, 'client' | 'site'>
  /** This site's own name, which the live site's audit gives. */
  siteName: string
  /** The workspace a request names, as a media upload is placed: undefined for Shared. */
  scope(
    request: Request,
    principal: Principal,
  ): Promise<Response | { run<T>(fn: () => Promise<T>): Promise<T> } | undefined>
  media: { shared: MediaOperations; in(workspace: Workspace): MediaOperations }
  files(): MediaFileStore
}

type Call = { request: Request; url: URL; principal: Principal }

export function createLiveReceived(options: LiveReceivedOptions) {
  const { db, reach } = options
  const liveRead = liveReader(reach.client.speaking(WORDS))
  const live = reach.site.names.live
  const newerRelease = `${live} needs a newer release to show the files it received here`
  const json = (body: unknown, status = 200) => Response.json(body, { status, headers: NO_STORE })
  const forbidden = () => json({ code: 'forbidden', title: 'You may not see these files' }, 403)

  const sensitiveQuery = (principal: Principal) =>
    entryAccess(principal).sensitive ? {} : { sensitive: 'false' }

  /** The live site's JSON answer, or its refusal in this side's shape. */
  async function ask(
    principal: Principal,
    path: string,
    query: Record<string, string | undefined>,
  ): Promise<{ body: Record<string, unknown> } | { refused: Response }> {
    const response = await liveRead(RECEIVED_FILES, path, principal, query)
    if (response.ok) return { body: (await response.json()) as Record<string, unknown> }
    const said = (await response.json().catch(() => undefined)) as { title?: unknown } | undefined
    const title = typeof said?.title === 'string' ? said.title : `${live} refused that`
    if (response.status === 404) return { refused: json({ code: 'not-found', title }, 404) }
    if (response.status === 403) return { refused: json({ code: 'refused', title }, 403) }
    return { refused: json({ code: 'refused', title }, 502) }
  }

  /** The copies made here of each id, newest first, from this site's audit. */
  async function addedOf(ids: readonly string[]): Promise<Map<string, Added[]>> {
    const out = new Map<string, Added[]>()
    if (ids.length === 0) return out
    const rows = await db.q
      .selectFrom('audit_entry')
      .select(['occurred_at', 'user_name', 'entity_key', 'detail'])
      .where('action', '=', ADDED_TO_LIBRARY)
      .where((eb) => eb.or(ids.map((id) => eb('detail', 'like', `%(received ${id})%`))))
      .orderBy('occurred_at', 'desc')
      .orderBy('id', 'desc')
      .execute()
    for (const row of rows) {
      const said = readAddedDetail(row.detail ? String(row.detail) : null)
      if (!said || !row.entity_key) continue
      const at =
        row.occurred_at instanceof Date ? row.occurred_at : new Date(String(row.occurred_at))
      const mediaKey = normaliseUuid(String(row.entity_key))
      const list = out.get(said.id) ?? []
      list.push({
        at: at.toISOString(),
        by: row.user_name ? String(row.user_name) : 'Someone',
        folder: said.folder,
        mediaKey,
        link: linkHere('media', mediaKey),
      })
      out.set(said.id, list)
    }
    return out
  }

  const withAdded = async (files: readonly ReceivedFile[]) => {
    const added = await addedOf(files.map((file) => file.id))
    return files.map((file) => ({ ...file, added: added.get(file.id) ?? [] }))
  }

  async function list({ url, principal }: Call) {
    const where = receivedFrom(principal, url.searchParams.get('from'))
    if (!where) return forbidden()
    const asked = await ask(principal, 'received/files', {
      ...(where.from ? { from: where.from } : {}),
      form: url.searchParams.get('form') || undefined,
      skip: url.searchParams.get('skip') ?? undefined,
      take: url.searchParams.get('take') ?? undefined,
      ...sensitiveQuery(principal),
    })
    if ('refused' in asked) return asked.refused
    const items = (Array.isArray(asked.body.items) ? asked.body.items : []) as ReceivedFile[]
    const shown = items.filter((file) => mayShowReceived(principal, file))
    return json({
      total: Math.max(0, Number(asked.body.total ?? 0) - (items.length - shown.length)),
      items: await withAdded(shown),
    })
  }

  /** One received file, if the person may see it here; or why not. */
  async function one(
    principal: Principal,
    id: string,
  ): Promise<{ file: ReceivedFile } | { refused: Response }> {
    if (!receivedFrom(principal, null)) return { refused: forbidden() }
    const asked = await ask(
      principal,
      `received/files/${encodeURIComponent(id)}`,
      sensitiveQuery(principal),
    )
    if ('refused' in asked) return asked
    const file = asked.body as unknown as ReceivedFile
    return mayShowReceived(principal, file) ? { file } : { refused: forbidden() }
  }

  async function item({ principal }: Call, { id }: Params) {
    const found = await one(principal, id ?? '')
    if ('refused' in found) return found.refused
    const [shown] = await withAdded([found.file])
    return json(shown)
  }

  /** The live site's file, streamed through; `library` reads it as a copy is made. */
  async function fetchFile(principal: Principal, id: string, library: boolean) {
    return liveRead(
      RECEIVED_FILES,
      `received/files/${encodeURIComponent(id)}/file`,
      principal,
      {
        ...sensitiveQuery(principal),
        ...(library ? { for: 'library', site: options.siteName } : {}),
      },
      true,
    )
  }

  async function file({ principal }: Call, { id }: Params) {
    const found = await one(principal, id ?? '')
    if ('refused' in found) return found.refused
    const response = await fetchFile(principal, found.file.id, false)
    if (!response.ok) return json({ code: 'not-found', title: 'That file is not there' }, 404)
    return new Response(response.body, {
      headers: {
        'content-type': response.headers.get('content-type') ?? 'application/octet-stream',
        'content-disposition':
          response.headers.get('content-disposition') ??
          `attachment; filename="${found.file.name.replace(/["\\\r\n]/g, '')}"`,
        'cache-control': 'private, no-store',
        'x-content-type-options': 'nosniff',
        'content-security-policy': 'sandbox',
      },
    })
  }

  const said = (status: number, title: string, code = 'refused') => json({ code, title }, status)

  /** A media item made from the received file, in the folder asked, where the person's upload goes. */
  async function library({ request, principal }: Call, { id }: Params) {
    if (!hasSection(principal, 'media')) return said(403, 'You may not add media here', 'forbidden')
    const body = (await request.json().catch(() => ({}))) as { folder?: unknown }
    const folderKey =
      typeof body.folder === 'string' && body.folder.trim() ? body.folder.trim() : null
    if (folderKey !== null && !/^[0-9a-f-]{36}$/i.test(folderKey))
      return said(400, 'Choose a folder', 'invalid')
    const found = await one(principal, id ?? '')
    if ('refused' in found) return found.refused
    const source = found.file
    if (!isUploadAllowed(source.name, DEFAULT_UPLOAD_SETTINGS))
      return said(415, 'Files of this type cannot be added here', 'invalid')

    const scope = await options.scope(request, principal)
    if (scope instanceof Response) return scope
    const run = <T>(fn: () => Promise<T>) => (scope ? scope.run(fn) : fn())
    return run(async () => {
      const workspace = currentWorkspace()
      const nodes = new NodeRepository(db)
      let folder = { key: null as string | null, name: 'Media' }
      if (folderKey) {
        const node = await nodes.byKey(normaliseUuid(folderKey))
        const visible =
          node &&
          node.objectType === ObjectTypes.Media &&
          !node.trashed &&
          ((node.workspaceId ?? null) === null || node.workspaceId === workspace?.id)
        if (!visible) return said(404, 'That folder is not here', 'not-found')
        folder = { key: node.key, name: node.text ?? '' }
      }

      const response = await fetchFile(principal, source.id, true)
      if (!response.ok) return said(404, 'That file is not there', 'not-found')
      const max = DEFAULT_UPLOAD_SETTINGS.maxFileSize ?? Number.POSITIVE_INFINITY
      const bytes = await readWithin(response.body, max)
      if (!bytes) return said(413, 'The file is larger than uploads may be', 'invalid')

      const port = createMediaPort(db, workspace ? { workspace: workspace.id } : {})
      const extension = source.name.includes('.')
        ? (source.name.split('.').pop() ?? '').toLowerCase()
        : ''
      const choices = await port.typesForExtension(extension)
      const typeKey = (choices.find((c) => c.matched) ?? choices[0])?.key
      if (!typeKey) return said(415, 'This site has no kind of media for this file', 'invalid')

      const files = options.files()
      const temporary = crypto.randomUUID()
      await files.saveTemporary(temporary, new File([bytes as BlobPart], source.name))
      const operations = workspace ? options.media.in(workspace) : options.media.shared
      const created = await operations.create(
        userActor(principal, { forwardedFor: request.headers.get('x-forwarded-for') }),
        {
          key: crypto.randomUUID(),
          contentTypeKey: typeKey,
          parentKey: folder.key,
          values: [
            {
              alias: 'umbracoFile',
              culture: null,
              segment: null,
              value: { temporaryFileId: temporary },
            },
          ],
          variants: [{ culture: null, segment: null, name: source.name }],
        },
      )
      if (!created.ok) {
        await files.deleteTemporary(temporary).catch(() => {})
        return said(created.status === 403 ? 403 : 400, created.reason)
      }
      await recordAudit(db, {
        category: 'media',
        action: ADDED_TO_LIBRARY,
        source: 'request',
        userKey: principal.id,
        userName: principal.name,
        entityType: 'Media',
        entityKey: created.key,
        entityName: source.name,
        forwardedFor: request.headers.get('x-forwarded-for'),
        detail: addedDetail(live, source, folder.name),
      })
      return json(
        {
          key: created.key,
          name: source.name,
          folder,
          link: linkHere('media', created.key),
          ...(workspace ? { workspace: { key: workspace.key, name: workspace.name } } : {}),
        },
        201,
      )
    })
  }

  const guarded =
    (answer: (call: Call, params: Params) => Promise<Response>) =>
    async (call: Call, params: Params): Promise<Response> => {
      try {
        return await answer(call, params)
      } catch (error) {
        const failed = liveFailure(error, newerRelease)
        if (failed) return failed
        throw error
      }
    }

  const routes = routeTable<Call>([
    read('received', guarded(list)),
    read('received/:id', guarded(item)),
    read('received/:id/file', guarded(file)),
    // The one write on the live side, and it writes this site: the live site is only read.
    write('POST', 'received/:id/library', 'content', guarded(library)),
  ])

  return {
    routes,
    /** Answers `rest`, the path below `live/`, for a signed-in person; undefined for none of these. */
    handle(request: Request, url: URL, principal: Principal, rest: string) {
      return routes.handle(request, rest, { request, url, principal })
    },
  }
}
