/**
 * Where `media import` puts files (story 845): this site's media library, or, with
 * --profile, a hosted site's through the remote protocol, each through the same rules
 * (`createMediaImport`). A file is read as a stream, hashed here, and sent to a hosted site
 * only once it has asked for it.
 */
import { basename } from 'node:path'
import {
  bootstrapDatabase,
  createMediaImport,
  type FileImported,
  type ImportFile,
  type ImportInto,
  type ImportStart,
  lastingMediaTypes,
  MEDIA_ITEM_HEADER,
  MediaFileStore,
  MediaLibraryError,
  mediaStoreFor,
  siteMediaOperations,
} from '@crombolo/server'
import { CliError } from '../errors.ts'
import { type HostedSite, hostedOrHere, type ProfileFlagValues } from '../profiles/choose.ts'
import { problemOf, RemoteError, sha256File } from '../remote/client.ts'
import { commandActor } from './acting.ts'
import { hostedWorkspace } from './hosted-workspace.ts'
import { COVERED_HINT, workspaceHere } from './in-workspace.ts'
import { gateMain, type KindFlags } from './kinds.ts'
import { refusal } from './media-library.ts'
import { transferClient } from './media-transfer.ts'
import { siteConfig } from './site.ts'

export interface ImportSite {
  hosted: boolean
  /** The workspace it goes into; none for Main. */
  workspace?: { name: string }
  begin(asked: { under?: string; culture?: string; name: string }): Promise<ImportStart>
  folder(
    asked: ImportInto & { name: string; shown: string; dryRun?: boolean },
  ): Promise<{ key: string | null; made: boolean }>
  owner(
    asked: ImportInto & { name: string; beside: readonly string[] },
  ): Promise<{ owner: string; culture: string } | undefined>
  file(asked: ImportFile, path: string): Promise<FileImported>
  /** Told once something was imported. */
  recorded(): Promise<void>
}

/** Runs `work` on the site chosen: this one, a folder profile's, or a hosted one. */
export async function withMediaImport<T>(
  flags: ProfileFlagValues & KindFlags & { under?: string },
  path: string,
  work: (site: ImportSite) => Promise<T>,
): Promise<T> {
  const hosted = hostedOrHere(flags)
  try {
    if (hosted) return await work(await hostedImport(hosted, flags))
    const config = await siteConfig()
    const { db } = await bootstrapDatabase(config)
    try {
      // Story 684: a workflow naming media holds an import into Main; --workspace makes it there.
      const workspace =
        flags.workspace === undefined ? undefined : await workspaceHere(db, config, flags.workspace)
      const recorded = workspace
        ? async () => {}
        : await gateMain(db, config, flags, [
            { kind: 'media', key: null, name: basename(path), does: 'make' },
          ])
      const site = createMediaImport(
        {
          db,
          media: await siteMediaOperations(db, config, { workspace, asked: true }),
          files: new MediaFileStore(await mediaStoreFor(config)),
          anyPlace: true,
          ...(workspace ? { workspace: workspace.id } : {}),
        },
        commandActor(),
      )
      return await work({
        ...site,
        hosted: false,
        ...(workspace ? { workspace } : {}),
        file: (asked, from) => site.file(asked, () => sha256File(from), Bun.file(from)),
        recorded,
      })
    } finally {
      await db.close()
    }
  } catch (error) {
    throw error instanceof MediaLibraryError ? refusal(error) : error
  }
}

async function hostedImport(site: HostedSite, flags: KindFlags): Promise<ImportSite> {
  if (flags['without-approval'] || flags.reason !== undefined)
    throw new CliError('usage', '--without-approval is for this site, not a hosted one.', {
      hint: COVERED_HINT,
    })
  const { discovery, ask, json } = await transferClient(site, 'take files into its media')
  let held: { key: string; name: string } | undefined
  if (flags.workspace !== undefined && flags.workspace.trim().toLowerCase() !== 'main') {
    if (!discovery.capabilities?.includes('workspaces'))
      throw new CliError(
        'refused',
        'This site takes no change in a workspace: CROMBOLO_REMOTE_ACCESS there does not allow it, or workspaces are turned off.',
      )
    // Whoever may not use its media is told so before a workspace is opened for them.
    await json('media-files?take=1')
    held = await hostedWorkspace(json, flags.workspace)
  }
  const inWorkspace: Record<string, string> = held ? { 'crombolo-workspace': held.key } : {}
  const send = async <T>(path: string, body: unknown): Promise<T> => {
    try {
      return await json<T>(path, 'POST', body, inWorkspace)
    } catch (error) {
      if (error instanceof RemoteError && error.problem.code === 'covered')
        throw new CliError('refused', `${error.message} ${COVERED_HINT}`, {
          hint: 'Nothing was changed.',
        })
      throw error
    }
  }
  const lasting = lastingMediaTypes()
  return {
    hosted: true,
    ...(held ? { workspace: held } : {}),
    begin: (asked) => send('media-import', asked),
    folder: (asked) => send('media-import/folder', asked),
    owner: async (asked) =>
      (await send<{ of: { owner: string; culture: string } | null }>('media-import/owner', asked))
        .of ?? undefined,
    async file({ focal, ...asked }, path) {
      const item = {
        ...asked,
        ...(focal ? { focal: `${focal.left},${focal.top}` } : {}),
        sha256: await sha256File(path),
      }
      const wanted = await send<FileImported>('media-import/file', item)
      const { action, type: name, typeKey: key } = wanted
      // A site of an earlier release doesn't say which type it is.
      if (action === 'unsupported' || (action === 'created' && key && name))
        lasting(asked, key && name ? { key, name } : undefined)
      if (!wanted.send) return wanted
      const file = Bun.file(path)
      const response = await ask('media-import/file', {
        method: 'PUT',
        headers: {
          ...inWorkspace,
          [MEDIA_ITEM_HEADER]: encodeURIComponent(JSON.stringify(item)),
          'content-type': 'application/octet-stream',
          'content-length': String(asked.size),
        },
        // Read again for each attempt, and as a stream: over HTTPS a file given whole is held whole.
        get body() {
          return asked.size === 0 ? '' : file.stream()
        },
      })
      // The site's own limit is said by its first answer; this one is from what stands before it.
      if (response.status === 413) {
        await response.body?.cancel()
        return { action: 'too-large', ...(wanted.type ? { type: wanted.type } : {}) }
      }
      if (!response.ok) throw await problemOf(response)
      return (await response.json()) as FileImported
    },
    recorded: async () => {},
  }
}
