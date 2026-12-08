/**
 * A members file (story 477) or a users file (479) to and from a hosted site, through the
 * remote protocol. Answered in the request rather than as a job: a people file is small
 * beside a whole site.
 *
 * - `POST {kind}-file/export` answers the sealed file: a members file for whoever may pull,
 *   a users file for an administrator, since it can carry their password hashes.
 * - `POST {kind}-file/import` takes one where remote access is `all`, never from a CI or
 *   API-client token: members for a person holding Import members, users for an
 *   administrator, who is then never changed by it.
 * - `GET {kind}-file/runs` and `POST {kind}-file/runs/{id}/revert`, as import.
 */
import { mkdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Principal } from '@crombolo/api-management/domain'
import { RemotePermissions } from '@crombolo/core'
import type { Db } from '@crombolo/data'
import type { NodeResolutions, PeopleFileKind, Resolution } from '@crombolo/transfer'
import { CommandError } from './bundle-install.ts'
import type { CromboloConfig } from './config.ts'
import { exportMembers, importMembers } from './members-file.ts'
import { peopleRuns, revertPeopleRun } from './people-file.ts'
import type { RemoteContext } from './remote-context.ts'
import { any, type Gate, type Params, read, routeTable, write } from './route-table.ts'
import { extractTarball } from './tar.ts'
import { exportUsers, importUsers } from './users-file.ts'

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
  /** Asked before a route that may write runs (story 543). */
  gate?: Gate
}

export const MEMBERS_FILE_CAPABILITY = 'members-file'
export const USERS_FILE_CAPABILITY = 'users-file'

/** The routes for both kinds of people file. */
export function createMembersFileRoutes(options: MembersFileRouteOptions) {
  const { db, config, problem } = options
  const by = (principal: Principal) => principal.name ?? principal.id
  const refusedBy = (error: unknown): Response => {
    if (error instanceof CommandError)
      return problem(409, { code: 'refused', title: error.message })
    throw error
  }
  const mayImport = (kind: PeopleFileKind, principal: Principal): Response | undefined => {
    if (kind === 'members' && !options.may(principal, RemotePermissions.ImportMembers))
      return problem(403, { code: 'forbidden', title: 'You may not import members here' })
    if (kind === 'users' && !principal.isAdmin)
      return problem(403, {
        code: 'forbidden',
        title: 'Only an administrator may import users',
        detail: 'A users file can create administrators.',
      })
    if ((principal as { ci?: boolean }).ci)
      return problem(403, {
        code: 'person-required',
        title: `Only a person signed in may import ${kind}`,
        detail: 'A CI or API-client token cannot plant people on a site.',
      })
    return options.levelRefusal('all', `importing ${kind}`)
  }
  const passphraseOf = (value: unknown): string | undefined =>
    typeof value === 'string' && value.length >= options.minPassphrase ? value : undefined
  const noPassphrase = () =>
    problem(400, {
      code: 'passphrase-required',
      title: `A passphrase of at least ${options.minPassphrase} characters is required`,
    })

  async function exportFile(
    kind: PeopleFileKind,
    request: Request,
    principal: Principal,
  ): Promise<Response> {
    if (kind === 'members' && !options.may(principal, RemotePermissions.Pull))
      return problem(403, { code: 'forbidden', title: 'You may not take members from here' })
    if (kind === 'users' && !principal.isAdmin)
      return problem(403, {
        code: 'forbidden',
        title: 'Only an administrator may take users from here',
        detail: 'A users file can carry back-office password hashes.',
      })
    const level = options.levelRefusal('read', `exporting ${kind}`)
    if (level) return level
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
    const passphrase = passphraseOf(body.passphrase)
    if (!passphrase) return noPassphrase()
    const groups = Array.isArray(body.groups)
      ? body.groups.filter((g): g is string => typeof g === 'string')
      : []
    const dir = join(tmpdir(), `crombolo-${kind}-${crypto.randomUUID()}`)
    await mkdir(dir, { recursive: true })
    const out = join(dir, `${kind}.tgz`)
    try {
      const chosen = {
        out,
        passphrase,
        groups,
        withPasswords: body.withPasswords === true,
        anonymise: body.anonymise === true,
        by: by(principal),
      }
      if (kind === 'members') await exportMembers(db, config, chosen)
      else await exportUsers(db, config, chosen)
      return new Response(await Bun.file(out).arrayBuffer(), {
        headers: { 'content-type': 'application/gzip', 'cache-control': 'no-store' },
      })
    } catch (error) {
      return refusedBy(error)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  }

  async function importFile(
    kind: PeopleFileKind,
    request: Request,
    principal: Principal,
  ): Promise<Response> {
    const refused = mayImport(kind, principal)
    if (refused) return refused
    const passphrase = passphraseOf(request.headers.get('crombolo-passphrase'))
    if (!passphrase) return noPassphrase()
    let given: Record<string, unknown> = {}
    try {
      given = JSON.parse(request.headers.get('crombolo-options') ?? '{}') as Record<string, unknown>
    } catch {
      return problem(400, { code: 'bad-options', title: 'Crombolo-Options is not JSON' })
    }
    const dir = join(tmpdir(), `crombolo-${kind}-${crypto.randomUUID()}`)
    const file = join(dir, `${kind}.tgz`)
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
      const chosen = {
        file: unpacked,
        passphrase,
        update: given.update === true,
        dryRun: given.dryRun === true,
        resolutions: (given.resolutions ?? {}) as Record<string, NodeResolutions>,
        ...(resolveAll ? { resolveAll } : {}),
        by: by(principal),
        source: 'request' as const,
      }
      const result =
        kind === 'members'
          ? await importMembers(db, config, { ...chosen, sendReset: given.sendReset === true })
          : await importUsers(db, config, { ...chosen, importer: principal.id })
      return Response.json(result)
    } catch (error) {
      return refusedBy(error)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  }

  /** The kind a `{kind}-file` segment names, or undefined when it names none. */
  const kindOf = ({ file }: Params): PeopleFileKind | undefined =>
    file === 'members-file' ? 'members' : file === 'users-file' ? 'users' : undefined

  const routes = routeTable<RemoteContext>([
    write('POST', ':file/export', 'allowed', ({ request, principal }, params) => {
      const kind = kindOf(params)
      return kind && exportFile(kind, request, principal)
    }),
    write('POST', ':file/import', 'allowed', ({ request, principal }, params) => {
      const kind = kindOf(params)
      return kind && importFile(kind, request, principal)
    }),
    read(':file/runs', async ({ url, principal }, params) => {
      const kind = kindOf(params)
      if (!kind) return undefined
      const refused = mayImport(kind, principal)
      if (refused) return refused
      const limit = Math.min(Number(url.searchParams.get('limit') ?? 20) || 20, 200)
      const offset = Number(url.searchParams.get('offset') ?? 0) || 0
      return Response.json(await peopleRuns(db, kind, offset, limit))
    }),
    write('POST', ':file/runs/:id/revert', 'allowed', async ({ principal }, params) => {
      const kind = kindOf(params)
      if (!kind) return undefined
      const refused = mayImport(kind, principal)
      if (refused) return refused
      try {
        return Response.json(
          await revertPeopleRun(db, config, kind, params.id as string, {
            by: by(principal),
            source: 'request',
          }),
        )
      } catch (error) {
        return refusedBy(error)
      }
    }),
    any(':file/*rest', 'allowed', (_, params) =>
      kindOf(params)
        ? problem(404, { code: 'not-found', title: `No ${params.file}/${params.rest} here` })
        : undefined,
    ),
  ])

  return {
    capabilities: [MEMBERS_FILE_CAPABILITY, USERS_FILE_CAPABILITY],
    routes,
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
