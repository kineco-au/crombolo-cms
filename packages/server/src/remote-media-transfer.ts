/**
 * The remote protocol's routes for files into the media library and out of it (story 845):
 * an import a folder or a file at a time, its bytes sent only once the site has asked for
 * them, and an export's list and files. docs/remote-protocol.md, "Files in and out of the
 * media library".
 */
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Principal } from '@crombolo/api-management/domain'
import type { Actor } from '@crombolo/content'
import { MediaLibraryError, parseFocalPoint } from './media-library.ts'
import {
  createMediaImport,
  exportedFile,
  exportPage,
  hashOfStored,
  type ImportFile,
  type ImportInto,
  type MediaImport,
} from './media-transfer.ts'
import type { RemoteContext } from './remote-context.ts'
import type { MediaLibraryRouteOptions } from './remote-media-library.ts'
import { takesUpTo } from './upload-limit.ts'

/** The capability of a site that takes and gives files this way. */
export const MEDIA_TRANSFER = 'media-transfer'

/** What a file sent is, as the JSON the site was asked about it with, encoded as a URI component. */
export const MEDIA_ITEM_HEADER = 'crombolo-media-item'

/** A file's size in bytes, whatever its answer was encoded as on the way. */
export const FILE_SIZE_HEADER = 'crombolo-file-size'

const SHA256 = /^[0-9a-f]{64}$/

type Sent = Record<string, unknown>

const bad = (message: string) => new MediaLibraryError('usage', message)

function text(sent: Sent, field: string): string {
  const value = sent[field]
  if (typeof value !== 'string') throw bad(`${field} is text`)
  return value
}
const optional = (sent: Sent, field: string): string | undefined =>
  sent[field] === undefined || sent[field] === null ? undefined : text(sent, field)

const into = (sent: Sent): ImportInto => ({
  parent: optional(sent, 'parent') ?? null,
  ...(sent.dryRun === true && sent.below === true ? { below: true } : {}),
})

/** How messages name it, kept to a line's length. */
const shownOf = (sent: Sent) => (optional(sent, 'shown') ?? text(sent, 'name')).slice(0, 500)

/** A file as a request describes it. Throws, saying what is wrong with it. */
function fileOf(sent: Sent): ImportFile & { sha256: string } {
  const { size } = sent
  if (typeof size !== 'number' || !Number.isSafeInteger(size) || size < 0)
    throw bad('size is a whole number of bytes')
  const sha256 = text(sent, 'sha256').toLowerCase()
  if (!SHA256.test(sha256)) throw bad('sha256 is the SHA-256 of the file, in hex')
  const said = optional(sent, 'focal')
  const focal = said === undefined ? undefined : parseFocalPoint(said)
  if (said !== undefined && !focal) throw bad('focal is two numbers from 0 to 1, as 0.4,0.6')
  const alt = optional(sent, 'alt')
  return {
    ...into(sent),
    name: text(sent, 'name'),
    fileName: text(sent, 'fileName'),
    shown: shownOf(sent),
    size,
    sha256,
    culture: optional(sent, 'culture') ?? null,
    ...(alt === undefined ? {} : { alt }),
    ...(focal ? { focal } : {}),
    ...(sent.dryRun === true ? { dryRun: true } : {}),
  }
}

export function createMediaTransferAnswers(
  options: MediaLibraryRouteOptions & {
    body(request: Request): Promise<Sent | undefined>
    notAllowed(): Response
  },
) {
  const { db, problem, notAllowed } = options

  const importing = async (
    { request, principal }: RemoteContext,
    actor: Actor,
    work: (site: MediaImport) => Promise<Response>,
  ): Promise<Response> => {
    const place = await options.inWorkspace?.(request, principal as Principal)
    if (place instanceof Response) return place
    return work(
      createMediaImport(
        {
          db,
          files: await options.files(),
          media: place?.media ?? options.media,
          ...(place ? { workspace: place.id } : {}),
          ...(options.maxUploadBytes === undefined ? {} : { maxBytes: options.maxUploadBytes }),
        },
        actor,
      ),
    )
  }

  /** A route that is sent JSON. */
  const asked =
    (answer: (site: MediaImport, sent: Sent) => Promise<unknown>) =>
    async (context: RemoteContext, actor: Actor): Promise<Response> => {
      if (context.request.method !== 'POST') return notAllowed()
      const sent = await options.body(context.request)
      if (!sent) return problem(400, { code: 'bad-request', title: 'Send what to import' })
      return importing(context, actor, async (site) => Response.json(await answer(site, sent)))
    }

  /** The bytes of a file the site has asked for. */
  async function taken(context: RemoteContext, actor: Actor): Promise<Response> {
    const { request } = context
    let sent: unknown
    try {
      sent = JSON.parse(decodeURIComponent(request.headers.get(MEDIA_ITEM_HEADER) ?? ''))
    } catch {
      sent = undefined
    }
    if (!sent || typeof sent !== 'object')
      return problem(400, { code: 'bad-request', title: `${MEDIA_ITEM_HEADER} says what it is` })
    const file = fileOf(sent as Sent)
    const hash = async () => file.sha256
    return importing(context, actor, async (site) => {
      const wanted = await site.file(file, hash)
      if (!wanted.send) return Response.json(wanted)
      const local = join(tmpdir(), `crombolo-remote-import-${crypto.randomUUID()}`)
      try {
        let received: { sha256: string; size: number } | undefined
        try {
          received = await options.receive(request, local)
        } catch (error) {
          // A disk that is full is not a file that is too large, which an import passes over.
          if (!(error instanceof Error && error.message === 'too large')) throw error
          return problem(413, {
            code: 'too-large',
            title: 'The file is larger than this remote takes',
            ...(options.maxUploadBytes === undefined
              ? {}
              : { detail: takesUpTo(options.maxUploadBytes) }),
          })
        }
        if (!received && file.size > 0)
          return problem(400, { code: 'body-required', title: 'The request carried no file' })
        if (!received) await Bun.write(local, '')
        const empty = new Bun.CryptoHasher('sha256').digest('hex')
        if ((received?.sha256 ?? empty) !== file.sha256 || (received?.size ?? 0) !== file.size)
          return problem(400, {
            code: 'hash-mismatch',
            title: 'The file is not the one described',
          })
        return Response.json(await site.file(file, hash, Bun.file(local)))
      } finally {
        await rm(local, { force: true })
      }
    })
  }

  const look = asked((site, sent) => {
    const file = fileOf(sent)
    return site.file(file, async () => file.sha256)
  })

  return {
    begin: asked((site, sent) =>
      site.begin({
        name: text(sent, 'name'),
        under: optional(sent, 'under'),
        culture: optional(sent, 'culture'),
      }),
    ),
    folder: asked((site, sent) =>
      site.folder({
        ...into(sent),
        name: text(sent, 'name'),
        shown: shownOf(sent),
        ...(sent.dryRun === true ? { dryRun: true } : {}),
      }),
    ),
    owner: asked(async (site, sent) => {
      const beside = Array.isArray(sent.beside) ? sent.beside : []
      if (beside.some((name) => typeof name !== 'string')) throw bad('beside is a list of names')
      const of = await site.owner({ ...into(sent), name: text(sent, 'name'), beside })
      return { of: of ?? null }
    }),
    file: (context: RemoteContext, actor: Actor) =>
      context.request.method === 'PUT' ? taken(context, actor) : look(context, actor),

    async listed({ request, url }: RemoteContext, actor: Actor): Promise<Response> {
      if (request.method !== 'GET') return notAllowed()
      const query = (name: string) => url.searchParams.get(name) || undefined
      return Response.json(
        await exportPage(db, actor, {
          item: query('item'),
          under: query('under'),
          culture: query('culture'),
          skip: Number(query('skip')) || 0,
          take: Number(query('take')) || 100,
        }),
        { headers: { 'cache-control': 'no-store' } },
      )
    },

    /** A file itself, or 204 where the bytes the request describes are the same. */
    async sent({ request, url }: RemoteContext, actor: Actor, ref: string): Promise<Response> {
      if (request.method !== 'GET') return notAllowed()
      const file = await exportedFile(
        db,
        await options.files(),
        actor,
        ref,
        url.searchParams.get('culture') || null,
      )
      if (!file)
        return problem(404, {
          code: 'file-missing',
          title: 'This file is not in the media store',
        })
      const have = url.searchParams.get('sha256')
      const headers = { 'cache-control': 'no-store', [FILE_SIZE_HEADER]: String(file.size) }
      if (
        have &&
        Number(url.searchParams.get('size')) === file.size &&
        (await hashOfStored(file)) === have.toLowerCase()
      )
        return new Response(null, { status: 204, headers })
      const body = file.localPath
        ? Bun.file(file.localPath)
        : file.stream
          ? await file.stream()
          : new Uint8Array(await file.bytes())
      return new Response(body, {
        headers: {
          ...headers,
          'content-type': 'application/octet-stream',
          'content-disposition': 'attachment',
          'x-content-type-options': 'nosniff',
        },
      })
    },
  }
}
