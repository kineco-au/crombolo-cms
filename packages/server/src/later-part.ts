/**
 * The parts of the server few sites use, loaded when first needed (story 821): the
 * assistant's tools, the checks of a Sigstore signature, and Tailwind's compiler.
 * `docs/development.md`, "Loaded when first needed".
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { logger } from './logging.ts'
import { VERSION } from './version.ts'

/** A part that could not be loaded. Its message is for a person; the log says why. */
export class LaterPartError extends Error {}

/** The release now on disk, which an upgrade changes under a running server; undefined when it is gone. */
export function installedRelease(
  manifest: string = join(import.meta.dir, '..', 'package.json'),
): string | undefined {
  try {
    return (JSON.parse(readFileSync(manifest, 'utf8')) as { version?: string }).version
  } catch {
    return undefined
  }
}

/**
 * A part and how to load it: loaded once, and kept. One that fails is tried again the next
 * time it is asked for. One from another release than the server running is never loaded.
 */
export function laterPart<T>(
  name: string,
  load: () => Promise<T>,
  installed: () => string | undefined = installedRelease,
): () => Promise<T> {
  let loaded: Promise<T> | undefined
  const sameRelease = () => {
    if (installed() !== VERSION)
      throw new LaterPartError(
        'Crombolo has been upgraded since this server started, so the server needs a restart',
      )
  }
  const attempt = async () => {
    sameRelease()
    try {
      const part = await load()
      // Packages replaced while it loaded may have given some of each.
      sameRelease()
      return part
    } catch (error) {
      sameRelease()
      throw new LaterPartError(`${name} could not be loaded`, { cause: error })
    }
  }
  return () => {
    loaded ??= attempt().catch((error: LaterPartError) => {
      loaded = undefined
      logger('server').error('{part} could not be loaded: {error}', {
        part: name,
        error: String(error.cause ?? error.message),
      })
      throw error
    })
    return loaded
  }
}

/** What a request that needed a part answers when it could not be loaded. */
export const partUnavailable = (error: LaterPartError): Response =>
  Response.json(
    { title: 'Not available', status: 503, detail: `${error.message}.` },
    { status: 503, headers: { 'content-type': 'application/problem+json' } },
  )
