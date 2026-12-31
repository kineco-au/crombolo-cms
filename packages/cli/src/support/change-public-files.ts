/**
 * The public files a change names, sent beside it (story 1221): only those the other site lacks,
 * one at a time, by way of a file on this machine. docs/workspaces.md, "Public files".
 */
import { mkdtemp, open, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { isPublicFileKey } from '@crombolo/core'
import { CliError } from '../errors.ts'
import { problemOf } from '../remote/client.ts'
import type { Io } from './site.ts'
import type { WorkSite } from './work-site.ts'

/** Where a site gives a change's public files from. */
export type ChangeFrom = { site: WorkSite } & ({ workspace: string } | { change: string })

const MB = 1024 * 1024

const sizeWords = (bytes: number) =>
  bytes < MB ? `${Math.ceil(bytes / 1024)} KB` : `${(bytes / MB).toFixed(1)} MB`

/**
 * Refuses a change with public files where the other site takes none yet, and unless `check` sends
 * it the bytes it lacks. A change without them asks nothing.
 */
export async function sendPublicFiles(
  io: Pick<Io, 'say'>,
  from: ChangeFrom,
  to: WorkSite,
  packed: Uint8Array,
  { check }: { check: boolean },
): Promise<void> {
  const [{ packedChange }, { CHANGE_PUBLIC_FILES, holdsPublicFiles, publicFilesOf }] =
    await Promise.all([import('@crombolo/server'), import('@crombolo/transfer')])
  // One this command can't read is the other site's to refuse, in its own words.
  const change = readOrNothing(packedChange, packed)
  if (!change || !holdsPublicFiles(change)) return
  if (!to.offers(CHANGE_PUBLIC_FILES))
    throw new CliError(
      'refused',
      `${to.where()} needs a newer crombolo to take public files in a change, so nothing was sent.`,
      {
        hint: 'Upgrade it to 0.118.0 or later, then send this again.',
        details: { code: 'site-needs-upgrade' },
      },
    )
  const files = publicFilesOf(change)
  if (check || files.length === 0) return
  const { lacking } = await to.json<{ lacking: string[] }>('POST', 'changes/files/lacking', {
    files,
  })
  const named = 'workspace' in from ? `workspace=${from.workspace}` : `change=${from.change}`
  const dir = await mkdtemp(join(tmpdir(), 'crombolo-public-files-'))
  try {
    for (const sha256 of lacking) {
      const { path, size } = files.find((one) => one.sha256 === sha256) ?? { path: sha256, size: 0 }
      io.say(`  ${isPublicFileKey(path) ? 'public file' : 'file'}  ${path}  ${sizeWords(size)}`)
      const at = join(dir, sha256)
      const given = await from.site.call('GET', `changes/files/${sha256}?${named}`)
      if (!given.ok) throw await refusal(given, `${path} could not be taken`)
      await writeStream(given, at)
      const sent = await to.call('PUT', `changes/files/${sha256}`, Bun.file(at), {
        'content-type': 'application/octet-stream',
      })
      if (!sent.ok) throw await refusal(sent, `${path} could not be sent`)
      await rm(at, { force: true })
    }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

function readOrNothing<T>(read: (bytes: Uint8Array) => T, packed: Uint8Array): T | undefined {
  try {
    return read(packed)
  } catch {
    return undefined
  }
}

async function refusal(answered: Response, what: string): Promise<CliError> {
  const { message } = await problemOf(answered)
  return new CliError(answered.status === 403 ? 'auth' : 'refused', `${what}: ${message}`)
}

/** Writes an answer to a file a piece at a time. */
export async function writeStream(answered: Response, path: string): Promise<void> {
  const out = await open(path, 'w')
  try {
    for await (const piece of answered.body ?? [])
      for (let at = 0; at < piece.length; )
        at += (await out.write(piece, at, piece.length - at)).bytesWritten
  } finally {
    await out.close()
  }
}
