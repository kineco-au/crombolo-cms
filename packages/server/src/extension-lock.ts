/**
 * Story 543: on a site whose content is locked, an extension is installed, upgraded or removed
 * only as it is where content is edited. The site reads that site's installed extensions over
 * its remote protocol (`bundle-manage`), signing in as `content.client`, else `members.client`.
 * docs/configuration.md, "What a locked site takes".
 */
import { type CromboloConfig, contentLocked } from './config.ts'
import {
  type ClientWords,
  createMembersClient,
  type MembersClient,
  MembersSourceDown,
  MembersSourceError,
} from './members-remote.ts'

export const BUNDLE_MANAGE = 'bundle-manage'

/** One extension as the content site lists it. */
export interface ListedExtension {
  packageName: string
  id: string
  version: string
}

/** What the lock says of an install or a removal: go on, at a version, or why not. */
export type LockAnswer = { ok: true; version?: string } | { ok: false; message: string }

export interface ExtensionLock {
  install(request: { name: string; version?: string; file?: boolean }): Promise<LockAnswer>
  uninstall(name: string): Promise<LockAnswer>
}

const WORDS = (source: string): ClientWords => ({
  what: 'installed extensions',
  setting: 'content.client',
  notAnswering: () => notAnswering(source),
})

/** Pure. */
export const notAnswering = (source: string) =>
  `Extensions here follow ${source}, which isn't answering, so this can't be checked. Try again once it is.`

/** Pure. */
export const noAccount = (source: string) =>
  `Extensions here follow ${source}: name a service account there in content.client (CROMBOLO_CONTENT_CLIENT_ID and CROMBOLO_CONTENT_CLIENT_SECRET) so this site can read them.`

/** Pure. */
export const notShared = (source: string) =>
  `Extensions here follow ${source}, which doesn't list its extensions to this site: give its remote access at read or above.`

/** Pure. */
export const notThere = (source: string, name: string) =>
  `${name} isn't installed at ${source}. Install it there: it reaches this site with that site's changes.`

/** Pure. */
export const otherVersion = (source: string, name: string, version: string) =>
  `${source} has ${name} ${version}. Install that version here, or change it there first.`

/** Pure. */
export const stillThere = (source: string, name: string) =>
  `${name} is still installed at ${source}. Remove it there first.`

/** Pure. */
export const fileRefused = (source: string) =>
  `Extensions here follow ${source}: install one from its package there, by name and version, then here.`

/** The site a locked site's content is edited at, as an address; undefined when it names none. Pure. */
export function contentSiteOf(config: Pick<CromboloConfig, 'contentEditedAt'>): string | undefined {
  const at = config.contentEditedAt?.trim()
  if (!at) return undefined
  try {
    return new URL(at).origin
  } catch {
    return undefined
  }
}

/** What an install of `name` at `version` is, against what the content site lists. Pure. */
export function installAnswer(
  source: string,
  listed: readonly ListedExtension[],
  name: string,
  version: string | undefined,
): LockAnswer {
  const there = listed.find((item) => item.packageName === name || item.id === name)
  if (!there) return { ok: false, message: notThere(source, name) }
  if (version !== undefined && version !== there.version)
    return { ok: false, message: otherVersion(source, name, there.version) }
  return { ok: true, version: there.version }
}

/** What removing `name` is, against what the content site lists. Pure. */
export function uninstallAnswer(
  source: string,
  listed: readonly ListedExtension[],
  name: string,
): LockAnswer {
  const there = listed.some((item) => item.packageName === name || item.id === name)
  return there ? { ok: false, message: stillThere(source, name) } : { ok: true }
}

/**
 * The lock's check for this site, or undefined when its content isn't locked; reading the
 * content site's list anew each time, as an install is rare and must not go on a stale one.
 */
export function extensionLockFor(
  config: Pick<CromboloConfig, 'contentEditing' | 'contentEditedAt' | 'content' | 'members'>,
  options: { fetch?: typeof fetch; client?: MembersClient } = {},
): ExtensionLock | undefined {
  if (!contentLocked(config)) return undefined
  const source = contentSiteOf(config)
  const account = config.content?.client ?? config.members?.client
  const client =
    options.client ??
    (source && account
      ? createMembersClient({
          source,
          client: account,
          fetch: options.fetch,
          words: WORDS(source),
        })
      : undefined)
  const unnamed =
    'Extensions here follow the site content is edited at: set CROMBOLO_CONTENT_EDITED_AT to its address.'

  const listed = async (): Promise<ListedExtension[] | { message: string }> => {
    if (!source) return { message: unnamed }
    if (!client) return { message: noAccount(source) }
    let response: Response
    try {
      response = await client.remote(BUNDLE_MANAGE, 'GET', 'installed')
    } catch (error) {
      if (error instanceof MembersSourceDown) return { message: notAnswering(source) }
      if (error instanceof MembersSourceError)
        return {
          message: error.message.includes('earlier release') ? notShared(source) : error.message,
        }
      return { message: notAnswering(source) }
    }
    if (!response.ok) return { message: notShared(source) }
    const body = (await response.json().catch(() => undefined)) as
      | { items?: Array<Partial<ListedExtension>> }
      | undefined
    return (body?.items ?? []).flatMap((item) =>
      typeof item.packageName === 'string' && typeof item.version === 'string'
        ? [{ packageName: item.packageName, id: String(item.id ?? ''), version: item.version }]
        : [],
    )
  }

  return {
    async install(request) {
      if (request.file) return { ok: false, message: fileRefused(source ?? 'another site') }
      const list = await listed()
      if (!Array.isArray(list)) return { ok: false, message: list.message }
      return installAnswer(source as string, list, request.name, request.version)
    },
    async uninstall(name) {
      const list = await listed()
      if (!Array.isArray(list)) return { ok: false, message: list.message }
      return uninstallAnswer(source as string, list, name)
    },
  }
}
