/**
 * Story 477: a members file to and from a hosted site, through the remote protocol. Answered
 * in the request rather than as a job: a members file is small beside a whole site.
 *
 * - `POST members-file/export` answers the sealed file, for whoever may pull a full copy.
 * - `POST members-file/import` takes one, for a person holding Import members, never a CI
 *   or API-client token, where remote access is `all`.
 * - `GET members-file/runs` and `POST members-file/runs/{id}/revert`, under the same grant.
 */
import { mkdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Principal } from '@crombolo/api-management/domain'
import { RemotePermissions } from '@crombolo/core'
import type { Db } from '@crombolo/data'
import type { NodeResolutions, Resolution } from '@crombolo/transfer'
import { CommandError } from './bundle-install.ts'
import type { CromboloConfig } from './config.ts'
import { exportMembers, importMembers, membersRuns, revertMembers } from './members-file.ts'
import { extractTarball } from './tar.ts'

interface ProblemBody {
  code: string
  title: string
  detail?: string
  items?: string[]
}

type Problem = (status: number, body: ProblemBody) => Response

export interface MembersFileRouteOptions {
  db: Db
  config: CromboloConfig
  problem: Problem
  may(principal: Principal, verb: string): boolean
  /** A refusal when remote access is below what the route needs, or undefined. */
  levelRefusal(level: 'read' | 'all', what: string): Response | undefined
  /** Streams the body to a file, with its hash; undefined when it carried none. */
  receive(request: Request, path: string): Promise<{ sha256: string; size: number } | undefined>
  minPassphrase: number
}

export const MEMBERS_FILE_CAPABILITY = 'members-file'

export function createMembersFileRoutes(options: MembersFileRouteOptions) {
  const { db, config, problem } = options
  const by = (principal: Principal) => principal.name ?? principal.id
  const refusedBy = (error: unknown): Response => {
    if (error instanceof CommandError)
      return problem(409, { code: 'refused', title: error.message })
    throw error
  }
  const mayImport = (principal: Principal): Response | undefined => {
    if (!options.may(principal, RemotePermissions.ImportMembers))
      return problem(403, { code: 'forbidden', title: 'You may not import members here' })
    if ((principal as { ci?: boolean }).ci)
      return problem(403, {
        code: 'person-required',
        title: 'Only a person signed in may import members',
        detail: 'A CI or API-client token cannot plant people on a site.',
      })
    return options.levelRefusal('all', 'importing members')
  }
  const passphraseOf = (value: unknown): string | undefined =>
    typeof value === 'string' && value.length >= options.minPassphrase ? value : undefined
  const noPassphrase = () =>
    problem(400, {
      code: 'passphrase-required',
      title: `A passphrase of at least ${options.minPassphrase} characters is required`,
    })

  async function exportFile(request: Request, principal: Principal): Promise<Response> {
    if (!options.may(principal, RemotePermissions.PullFull))
      return problem(403, {
        code: 'forbidden',
        title: 'You may not take members from here',
        detail: 'A members file carries people; it needs the full-pull permission.',
      })
    const level = options.levelRefusal('read', 'exporting members')
    if (level) return level
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
    const passphrase = passphraseOf(body.passphrase)
    if (!passphrase) return noPassphrase()
    const groups = Array.isArray(body.groups)
      ? body.groups.filter((g): g is string => typeof g === 'string')
      : []
    const dir = join(tmpdir(), `crombolo-members-${crypto.randomUUID()}`)
    await mkdir(dir, { recursive: true })
    const out = join(dir, 'members.tgz')
    try {
      await exportMembers(db, config, {
        out,
        passphrase,
        groups,
        withPasswords: body.withPasswords === true,
        anonymise: body.anonymise === true,
        by: by(principal),
      })
      const bytes = await Bun.file(out).arrayBuffer()
      return new Response(bytes, {
        headers: { 'content-type': 'application/gzip', 'cache-control': 'no-store' },
      })
    } catch (error) {
      return refusedBy(error)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  }

  async function importFile(request: Request, principal: Principal): Promise<Response> {
    const refused = mayImport(principal)
    if (refused) return refused
    const passphrase = passphraseOf(request.headers.get('crombolo-passphrase'))
    if (!passphrase) return noPassphrase()
    let given: Record<string, unknown> = {}
    try {
      given = JSON.parse(request.headers.get('crombolo-options') ?? '{}') as Record<string, unknown>
    } catch {
      return problem(400, { code: 'bad-options', title: 'Crombolo-Options is not JSON' })
    }
    const dir = join(tmpdir(), `crombolo-members-${crypto.randomUUID()}`)
    const file = join(dir, 'members.tgz')
    const unpacked = join(dir, 'file')
    await mkdir(unpacked, { recursive: true })
    try {
      const received = await options.receive(request, file).catch(() => undefined)
      if (!received)
        return problem(400, { code: 'body-required', title: 'The request carried no file' })
      await extractTarball(file, unpacked)
      const resolveAll =
        given.resolveAll === 'skip' || given.resolveAll === 'take-bundle'
          ? (given.resolveAll as Resolution)
          : undefined
      const result = await importMembers(db, config, {
        file: unpacked,
        passphrase,
        update: given.update === true,
        dryRun: given.dryRun === true,
        sendReset: given.sendReset === true,
        resolutions: (given.resolutions ?? {}) as Record<string, NodeResolutions>,
        ...(resolveAll ? { resolveAll } : {}),
        by: by(principal),
        source: 'request',
      })
      return Response.json(result)
    } catch (error) {
      return refusedBy(error)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  }

  return {
    capabilities: [MEMBERS_FILE_CAPABILITY],
    async handle(
      request: Request,
      url: URL,
      principal: Principal,
      what: string,
    ): Promise<Response | undefined> {
      if (!what.startsWith('members-file/')) return undefined
      if (what === 'members-file/export' && request.method === 'POST')
        return exportFile(request, principal)
      if (what === 'members-file/import' && request.method === 'POST')
        return importFile(request, principal)
      if (what === 'members-file/runs' && request.method === 'GET') {
        const refused = mayImport(principal)
        if (refused) return refused
        const limit = Math.min(Number(url.searchParams.get('limit') ?? 20) || 20, 200)
        const offset = Number(url.searchParams.get('offset') ?? 0) || 0
        return Response.json(await membersRuns(db, offset, limit))
      }
      const revert = /^members-file\/runs\/([^/]+)\/revert$/.exec(what)
      if (revert && request.method === 'POST') {
        const refused = mayImport(principal)
        if (refused) return refused
        try {
          const result = await revertMembers(db, config, revert[1] as string, {
            by: by(principal),
          })
          return Response.json(result)
        } catch (error) {
          return refusedBy(error)
        }
      }
      return problem(404, { code: 'not-found', title: `No ${what} here` })
    },
  }
}
