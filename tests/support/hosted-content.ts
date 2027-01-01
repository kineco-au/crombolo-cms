/**
 * The site of `content-site.ts` served as a hosted one (story 831): people with tokens and CI
 * jobs asking its routes, and `crombolo` run against it with a profile.
 */

import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { RemotePermissions } from '@crombolo/core'
import {
  AuditLog,
  RemoteTrustRepository,
  type UserGroupInput,
  UserGroupRepository,
  WorkspaceRepository,
} from '@crombolo/data'
import { type CromboloConfig, GITHUB_ISSUER, REMOTE_API_PATH } from '@crombolo/server'
import type { Ran } from './command.ts'
import { contentSite } from './content-site.ts'
import { BACKOFFICE, type Harness, ORIGIN, signInAsGroup } from './harness.ts'
import { inMain, publishedAsMade } from './in-main.ts'
import { commandBesideLive } from './published.ts'

export const SITE = 'Riverside'

export type HostedContent = Awaited<ReturnType<typeof hostedContent>>

/** What a request meets before the site does; a response answers in its place. */
export type Before = (request: Request) => Promise<Response | undefined> | Response | undefined

export async function hostedContent(
  config: Partial<CromboloConfig> = {},
  options: { access?: string; files?: Record<string, string> } = {},
) {
  const site = await contentSite(
    {
      cliTokens: true,
      siteName: SITE,
      remote: {
        enabled: true,
        access: options.access ?? 'content',
        environment: 'production',
        protected: false,
        approvals: false,
        maxUploadBytes: 1024 ** 2,
      },
      ...config,
    } as never,
    options.files,
  )
  const { h } = site
  const { db } = h.server
  const between: { before?: Before; after?: (request: Request, answer: Response) => Response } = {}
  const listening = Bun.serve({
    port: 0,
    idleTimeout: 60,
    async fetch(request) {
      const asked = request.clone()
      const early = await between.before?.(request)
      if (early) return early
      const answer = await h.server.fetch(request)
      return between.after?.(asked, answer) ?? answer
    },
  })
  const dir = mkdtempSync(join(process.cwd(), 'output', 'hosted-content-'))
  const env = { CROMBOLO_PROFILES_FILE: join(dir, 'profiles') }
  writeFileSync(env.CROMBOLO_PROFILES_FILE, `[prod]\nurl = "http://localhost:${listening.port}"\n`)

  const tokenOf = async (who: Harness) => {
    const made = await who.post(`${BACKOFFICE}/crombolo/api/cli-tokens`, { name: 'content' })
    if (made.status >= 300) throw new Error(await made.text())
    return ((await made.json()) as { token: string }).token
  }
  const token = await tokenOf(h)

  const groups = new UserGroupRepository(db)
  type Given = Omit<Partial<UserGroupInput>, 'startNodes'> & {
    /** The keys of the folders it starts in; the top of a tree not named. */
    start?: Partial<Record<keyof UserGroupInput['startNodes'], string>>
  }
  /** A group like the administrators', but for what is given. */
  const group = async (alias: string, { start = {}, ...over }: Given) => {
    const like = await groups.byAlias('admin')
    if (!like) throw new Error('There is no admin group.')
    const { id: _, ...admins } = like
    const key = randomUUID()
    const top = { root: true, key: null }
    const startNodes = { document: top, media: top, element: top, blueprint: top }
    for (const [tree, at] of Object.entries(start))
      startNodes[tree as keyof typeof startNodes] = { root: false, key: at } as never
    const saved = await groups.save({ ...admins, key, alias, name: alias, startNodes, ...over })
    if (saved !== 'saved') throw new Error(JSON.stringify(saved))
    return key
  }
  /** The token of someone in a group of their own. */
  const person = async (alias: string, over: Given = {}) => {
    await group(alias, over)
    return tokenOf(await signInAsGroup(h, alias))
  }
  /** The token a CI job of a group is given, its rule allowing `more` besides a pull and a push. */
  const ci = async (name: string, over: Given = {}, more: string[] = []) => {
    const rules = new RemoteTrustRepository(db)
    const rule = await rules.create(
      {
        name,
        issuer: GITHUB_ISSUER,
        repository: 'acme/site',
        refKind: 'branch',
        refValue: name,
        permissions: [RemotePermissions.Pull, RemotePermissions.Push, ...more],
        groups: [await group(name, over)],
      } as never,
      null,
    )
    const claims = { repository: 'acme/site' }
    const issued = await rules.issue(
      rule,
      { issuer: GITHUB_ISSUER, jti: randomUUID(), claims },
      600,
    )
    return issued?.token as string
  }

  /** Asks one of the site's routes. */
  const ask = (
    method: string,
    path: string,
    body?: unknown,
    as = token,
    headers: Record<string, string> = {},
  ) =>
    h.server.fetch(
      new Request(`${ORIGIN}${REMOTE_API_PATH}/environments/production/${path}`, {
        method,
        headers: {
          authorization: `Bearer ${as}`,
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
          ...headers,
        },
        ...(body === undefined
          ? {}
          : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
      }),
    )
  const done = async <T = Record<string, never>>(path: string, body: unknown): Promise<T> => {
    const answer = await ask('POST', path, body)
    if (!answer.ok) throw new Error(`${path}: ${answer.status} ${await answer.text()}`)
    return (await answer.json()) as T
  }
  /** `done` in a workspace that is then published, so what it makes is in Main. */
  const live = async <T = Record<string, never>>(path: string, body: object): Promise<T> => {
    // Media names its workspace by a header, which is open already.
    if (path.startsWith('media-items/'))
      return inMain(h, async (main) => {
        const made = await main.post(`${REMOTE_API_PATH}/environments/production/${path}`, body)
        if (!made.ok) throw new Error(`${path}: ${made.status} ${await made.text()}`)
        return (await made.json()) as T
      })
    const workspace = `Set up ${randomUUID()}`
    const made = await done<T>(path, { ...body, workspace, new: true })
    const opened = (await new WorkspaceRepository(db).all()).find((w) => w.name === workspace)
    if (!opened) throw new Error(`${path} changed nothing.`)
    await publishedAsMade(h, opened.key)
    return made
  }

  const runAs = (as: string, ...args: string[]): Promise<Ran> =>
    commandBesideLive([...args, '--profile', 'prod'], {
      cwd: dir,
      env: { ...process.env, ...env, CROMBOLO_TOKEN: as },
    })
  const run = (...args: string[]) => runAs(token, ...args)
  const ok = async (...args: string[]) => {
    const ran = await run(...args)
    if (ran.code !== 0) throw new Error(`${args.join(' ')}: ${ran.code} ${ran.out}${ran.err}`)
    return ran
  }

  return {
    ...site,
    db,
    dir,
    token,
    person,
    ci,
    ask,
    done,
    live,
    run,
    runAs,
    ok,
    /** What stands between a command and the site. */
    between,
    audit: async () => (await new AuditLog(db).page({}, { limit: 100 })).items,
    workspaces: async () =>
      (await new WorkspaceRepository(db).all())
        .filter((w) => w.state === 'open')
        .map((w) => w.name)
        .sort(),
    async close() {
      await listening.stop(true)
      await site.close()
      rmSync(dir, { recursive: true, force: true })
    },
  }
}
