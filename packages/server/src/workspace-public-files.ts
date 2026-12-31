/** Public files, and the site's own code, put in a workspace and taken from it (stories 1221, 1259). docs/workspaces.md, "Public files". */
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { SCRIPTING_FILE } from '@crombolo/backoffice-host'
import {
  heldAsBytes,
  PUBLIC_FILES,
  type PublicBytes,
  publicLine,
  readPublicLine,
} from '@crombolo/core'
import { type Db, WorkspaceFileRepository } from '@crombolo/data'
import { splitHashedAddress } from '@crombolo/render'
import { publicPathProblem } from './public-paths.ts'
import { streamBody } from './remote-changes.ts'
import { isReservedPublicPath } from './site-public.ts'
import { publicTooLarge, takesUpTo } from './upload-limit.ts'
import type { WorkspaceSchema } from './workspace-schema.ts'

export type PublicFileAnswer =
  | {
      ok: true
      path: string
      size?: number
      change: Awaited<ReturnType<WorkspaceSchema['carryPublic']>>
    }
  | { ok: false; status: number; says: string }

const no = (status: number, says: string): PublicFileAnswer => ({ ok: false, status, says })

const badPath = (path: string) => {
  const problem = path ? publicPathProblem(path) : 'names no file'
  return problem ? no(400, `${JSON.stringify(path)} ${problem}.`) : undefined
}

/** Runs `use` with the request's bytes in a file of their own, held to what was said of them and to the site's limit. */
async function received(
  db: Db,
  request: Request,
  { workspace, key, path, limit }: { workspace: number; key: string; path: string; limit: number },
  use: (local: string, bytes: PublicBytes) => Promise<PublicFileAnswer>,
): Promise<PublicFileAnswer> {
  const local = join(tmpdir(), `crombolo-public-file-${crypto.randomUUID()}`)
  try {
    let came: { sha256: string; size: number } | undefined
    try {
      came = await streamBody(request, local, limit)
    } catch (error) {
      if (!(error instanceof Error && error.message === 'too large')) throw error
      return no(413, `${path} is larger than that. ${takesUpTo(limit)}`)
    }
    if (!came) await Bun.write(local, '')
    const bytes = came ?? { sha256: new Bun.CryptoHasher('sha256').digest('hex'), size: 0 }
    const declared = request.headers.get('crombolo-sha256')
    if (declared && declared.toLowerCase() !== bytes.sha256)
      return no(400, `The bytes sent for ${path} are not the ones described: send the file again.`)
    const beside = (await new WorkspaceFileRepository(db).changes(workspace)).flatMap((c) => {
      const held =
        c.path !== key && heldAsBytes(c.path, c.now) ? readPublicLine(c.now ?? '') : undefined
      return held ? [{ path: c.path, size: held.size }] : []
    })
    const large = publicTooLarge([...beside, { path: key, size: bytes.size }], limit)
    return large ? no(413, large) : await use(local, bytes)
  } finally {
    await rm(local, { force: true })
  }
}

const NO_PLACE =
  'Name the package, the config, or a route, job or middleware file, with its text or null.'

/** Takes the request's bytes as a file of the site's own code in the workspace, text or not (story 1259). */
export const putCodeFile = (
  db: Db,
  schema: WorkspaceSchema,
  request: Request,
  { workspace, path, limit }: { workspace: number; path: string; limit: number },
): Promise<PublicFileAnswer> =>
  received(
    db,
    request,
    { workspace, key: `site/${path}`, path, limit },
    async (local, { size }) => {
      const change = await schema.carryCode(workspace, path, local)
      return change ? { ok: true, path, size, change } : no(400, NO_PLACE)
    },
  )

/** Takes a file of the site's own code away as the workspace is published. */
export async function removeCodeFile(
  schema: WorkspaceSchema,
  { workspace, path }: { workspace: number; path: string },
): Promise<PublicFileAnswer> {
  const change = await schema.carryCode(workspace, path, null)
  if (!change) return no(400, NO_PLACE)
  return change === 'not-there'
    ? no(404, `The site’s code has no file ${path}.`)
    : { ok: true, path, change }
}

/** Takes the request's bytes as the workspace's file at `path`, once all of them are here and kept. */
export async function putPublicFile(
  db: Db,
  schema: WorkspaceSchema,
  request: Request,
  asked: { workspace: number; path: string; limit: number },
): Promise<PublicFileAnswer> {
  const { workspace, path, limit } = asked
  const bad = badPath(path)
  if (bad) return bad
  const key = `${PUBLIC_FILES}${path}`
  return received(db, request, { workspace, key, path, limit }, async (local, bytes) => {
    await (await schema.publicBytes()).keep(local, bytes)
    const change = await schema.carryPublic(workspace, path, publicLine(bytes))
    return { ok: true, path, size: bytes.size, change }
  })
}

/** Takes the file at `path` away as the workspace is published. */
export async function removePublicFile(
  schema: WorkspaceSchema,
  { workspace, path }: { workspace: number; path: string },
): Promise<PublicFileAnswer> {
  const bad = badPath(path)
  if (bad) return bad
  const change = await schema.carryPublic(workspace, path, null)
  return change === 'not-there'
    ? no(404, `There is no public file ${path}.`)
    : { ok: true, path, change }
}

/** What a workspace's site answers at the address of a public file it changed; undefined at any other. */
export async function servePublicFileOf(
  db: Db,
  schema: Pick<WorkspaceSchema, 'publicBytes'>,
  workspace: number,
  { method, path, backOfficePath }: { method: string; path: string; backOfficePath: string },
): Promise<Response | undefined> {
  if (!['GET', 'HEAD'].includes(method)) return undefined
  let asked: string
  try {
    asked = decodeURIComponent(path)
  } catch {
    return undefined
  }
  const files = new WorkspaceFileRepository(db)
  // A page names one by its hash in Main, where it has one: it is the workspace's all the same.
  for (const at of new Set([asked, splitHashedAddress(asked)?.path ?? asked])) {
    if (isReservedPublicPath(at, backOfficePath) || publicPathProblem(at.slice(1))) continue
    const held = await files.held(workspace, `${PUBLIC_FILES}${at.slice(1)}`)
    if (!held) continue
    const bytes = held.text === null ? undefined : readPublicLine(held.text)
    const file = bytes && (await (await schema.publicBytes()).open(bytes))
    if (!file) return new Response('Not Found', { status: 404 })
    const headers = new Headers({
      'content-type': Bun.file(at).type,
      'content-length': String(file.size),
      'x-content-type-options': 'nosniff',
      ...(SCRIPTING_FILE.test(at) ? { 'content-security-policy': 'sandbox' } : {}),
    })
    if (method === 'HEAD' || file.size === 0) return new Response('', { headers })
    return new Response(
      file.stream
        ? await file.stream()
        : new Blob([(await file.bytes()) as Uint8Array<ArrayBuffer>]),
      { headers },
    )
  }
  return undefined
}
