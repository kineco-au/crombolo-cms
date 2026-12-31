/**
 * A workspace linked to its copy on another site (story 730), from the command line: the
 * link read at either end, the profile that reaches the other, and one push or pull carried
 * between the two. docs/workspaces.md, "Linked to its copy on another site".
 */
import { existsSync, realpathSync } from 'node:fs'
import { CliError } from '../errors.ts'
import { chooseSite } from '../profiles/choose.ts'
import { expandHome, isFolder, readProfiles } from '../profiles/profiles-file.ts'
import { problemOf } from '../remote/client.ts'
import { sendPublicFiles } from './change-public-files.ts'
import { notStagedNow } from './not-staged-now.ts'
import type { Io } from './site.ts'
import type { WorkSite } from './work-site.ts'
import type { ChangedActions } from './workspace-commands.ts'

/** What a site has to offer for a workspace there to be linked. */
export const LINKS = 'workspace-links'

export interface LinkSite {
  name: string
  address: string | null
  environment: string | null
}

export interface Link {
  site: LinkSite
  workspace: string
  name: string
  revision: number
  toSend: number
  toBring: number
  conflicts: number
}

/** What a site says of one of its workspaces' link; `ended` once the workspace is gone or published. */
export interface LinkSaid {
  workspace: { key: string; name: string; state: string } | null
  link: Link | null
  agreed?: unknown
  ended?: { how: 'published' | 'discarded'; site?: LinkSite; workspace?: string; name?: string }
}

/** What an exchange answers. */
export interface Exchanged {
  workspace: string | null
  name?: string
  nameTaken?: string
  refused?: boolean
  code?: string
  title?: string
  sentBy?: { name: string; you: boolean }
  pages?: Array<{ name: string; action: string }>
  files?: Array<{ path: string; class: string }>
  actions?: ChangedActions
  conflicts?: Array<{ says: string }>
  notes?: Array<{ says: string }>
  waiting?: Array<{ says: string }>
  link?: { revision: number; agreed: unknown; toSend: number; toBring: number }
}

export type Chosen = { key: string; name: string }

/** The link of a workspace at a site; undefined where it is not this person's, or not offered. */
export async function linkAt(
  site: WorkSite,
  key: string,
  options: { agreed?: boolean } = {},
): Promise<LinkSaid | undefined> {
  if (!site.offers(LINKS)) return undefined
  const response = await site.call(
    'GET',
    `workspaces/${key}/link${options.agreed ? '?agreed=true' : ''}`,
  )
  if (response.status === 404) return undefined
  if (!response.ok) throw new CliError('refused', (await problemOf(response)).message)
  return (await response.json()) as LinkSaid
}

/** A linked workspace published or discarded here, by its name or key, whose other end is untold. */
export async function endedNamed(site: WorkSite, name: string): Promise<Chosen | undefined> {
  if (!site.offers(LINKS)) return undefined
  const { items } = await site.json<{ items: Chosen[] }>('GET', 'workspaces/linked/ended')
  const wanted = name.toLowerCase()
  return items.find((w) => w.key === wanted) ?? items.find((w) => w.name.toLowerCase() === wanted)
}

const placeOf = (path: string) => {
  const folder = expandHome(path)
  return existsSync(folder) ? realpathSync(folder) : folder
}

/** Whether a site reached at `url`, answering as `answersAs`, is the one a link names. */
const sameHost = (url: string, answersAs: string | undefined, address: string) => {
  try {
    const linked = new URL(address)
    return new URL(url).origin === linked.origin || answersAs === linked.host
  } catch {
    return false
  }
}

/** The person's profile that reaches a linked site, if they have one. */
export function profileFor(site: LinkSite): string | undefined {
  const { address } = site
  if (address === null) return undefined
  return readProfiles().find((p) =>
    isFolder(p) ? placeOf(p.path) === placeOf(address) : sameHost(p.url, p.answersAs, address),
  )?.name
}

/** The flags naming a site again, for a command suggested: `--profile staging --env production`. */
export const siteArgs = (
  flags: { profile?: string; env?: string },
  names: { profile: string; env: string } = { profile: '--profile', env: '--env' },
) =>
  (flags.profile ? ` ${names.profile} ${flags.profile}` : '') +
  (flags.env ? ` ${names.env} ${flags.env}` : '')

/** Which way a command goes, with the words and flags it says it in. */
export const WAYS = {
  push: { flag: '--to', env: '--to-env', nothing: 'Nothing was sent.' },
  pull: {
    flag: '--from',
    env: '--from-env',
    nothing: 'Nothing was brought.',
  },
} as const
export type Way = keyof typeof WAYS

/**
 * The site a link leads to, by the profile that reaches it or the one given. One given that is
 * another site is refused for a pull; for a push it is `another`, which is sent a copy.
 */
export async function linkedSite(
  way: Way,
  chosen: Chosen,
  link: { site: LinkSite; name: string; workspace?: string },
  given: { profile?: string; env?: string },
  source: { profile?: string; env?: string },
): Promise<{ site: WorkSite; flags: { profile?: string; env?: string }; another: boolean }> {
  const { workSite } = await import('./work-site.ts')
  const { flag } = WAYS[way]
  const elsewhere = () =>
    new CliError(
      'refused',
      `"${chosen.name}" is linked to "${link.name}" on ${link.site.name}, so it is pulled from there and nowhere else.`,
      { hint: `crombolo workspace pull "${chosen.name}"${siteArgs(source)}` },
    )
  const { address, environment } = link.site
  if (given.profile === undefined) {
    const profile = profileFor(link.site)
    if (!profile)
      throw new CliError(
        'usage',
        `"${chosen.name}" is linked to "${link.name}" on ${link.site.name}, which no profile here names.`,
        {
          hint: address?.startsWith('http')
            ? `Add one and try again: crombolo profile add <name> ${address}`
            : `Name that site with ${flag} <name>.`,
        },
      )
    if (given.env !== undefined && environment !== null && given.env !== environment) {
      if (way === 'pull') throw elsewhere()
      throw new CliError(
        'usage',
        `"${chosen.name}" is linked to "${link.name}" on ${link.site.name}, in ${environment}, not ${given.env}.`,
        { hint: `Name the site too, to send a copy there: --to ${profile} --to-env ${given.env}` },
      )
    }
    const flags = { profile, ...(environment ? { env: environment } : {}) }
    return { site: await workSite(flags), flags, another: false }
  }
  const choice = chooseSite({ profile: given.profile, env: given.env }, { mayDefault: false })
  if (address !== null && choice) {
    const same =
      choice.kind === 'folder'
        ? placeOf(choice.path) === placeOf(address)
        : sameHost(choice.url, choice.answersAs, address) &&
          (given.env === undefined || environment === null || given.env === environment)
    if (!same) {
      if (way === 'pull') throw elsewhere()
      const flags = { profile: given.profile, ...(given.env ? { env: given.env } : {}) }
      return { site: await workSite(flags), flags, another: true }
    }
  }
  const env = given.env ?? (choice?.kind === 'hosted' ? (environment ?? undefined) : undefined)
  const flags = { profile: given.profile, ...(env ? { env } : {}) }
  const site = await workSite(flags)
  if (address !== null || (await isLinkedTo(site, link))) return { site, flags, another: false }
  if (way === 'push') return { site, flags, another: true }
  await site.close()
  throw elsewhere()
}

/**
 * Whether a site is the one a link names, where the link has no address for it, as a hosted
 * site has none for a folder: it goes by that name, or it has the workspace there.
 */
async function isLinkedTo(
  site: WorkSite,
  link: { site: LinkSite; workspace?: string },
): Promise<boolean> {
  if (site.link.name === link.site.name) return true
  if (link.workspace === undefined || !site.offers(LINKS)) return false
  return (await linkAt(site, link.workspace))?.workspace?.key === link.workspace
}

/** How one end names its own site to the other: a folder's path is told only to this machine. */
const namedTo = (own: WorkSite, other: WorkSite): LinkSite =>
  own.kind === 'local' && other.kind === 'hosted' ? { ...own.link, address: null } : own.link

/** What one end keeps of an exchange, or of one it missed. */
async function keep(
  site: WorkSite,
  key: string,
  other: { site: WorkSite; key: string; name: string },
  agreed: { revision: number; agreed: unknown; toBring: number },
): Promise<void> {
  await site.json('PUT', `workspaces/${key}/link`, {
    workspace: other.key,
    name: other.name,
    site: namedTo(other.site, site),
    ...agreed,
  })
}

/**
 * Both ends as they stand before an exchange, one that missed the last brought level with the
 * other; or that they are linked no longer, and how it ended.
 */
export async function level(
  here: WorkSite,
  chosen: Chosen,
  link: Link,
  there: WorkSite,
  way: Way,
): Promise<{ link: Link; theirs: Link; name: string } | { ended: 'published' | 'discarded' }> {
  if (!there.offers(LINKS))
    throw new CliError(
      'refused',
      `${there.where()} needs a newer crombolo to take a linked workspace. ${WAYS[way].nothing}`,
    )
  const said = await linkAt(there, link.workspace)
  if (!said)
    throw new CliError(
      'not_found',
      `"${link.name}" on ${link.site.name} is not shared with you. ${WAYS[way].nothing}`,
    )
  if (said.ended) return { ended: said.ended.how }
  if (!said.workspace || said.workspace.state === 'published') return { ended: 'published' }
  const { name } = said.workspace
  if (said.link && said.link.workspace !== chosen.key)
    throw new CliError(
      'conflict',
      `"${name}" on ${link.site.name} is linked to "${said.link.name}" on ${said.link.site.name} now. ${WAYS[way].nothing}`,
    )
  if (said.link?.revision === link.revision) return { link, theirs: said.link, name }
  const behind = !said.link || said.link.revision < link.revision
  const [ahead, key] = behind ? [here, chosen.key] : [there, link.workspace]
  const full = await linkAt(ahead, key, { agreed: true })
  if (!full?.link || full.agreed === undefined)
    throw new CliError('conflict', `"${chosen.name}" changed its link meanwhile: try again.`)
  const caught = {
    revision: full.link.revision,
    agreed: full.agreed,
    toBring: full.link.toSend,
  }
  if (behind) await keep(there, link.workspace, { site: here, ...chosen }, caught)
  else await keep(here, chosen.key, { site: there, key: link.workspace, name }, caught)
  const [mine, theirs] = [
    (await linkAt(here, chosen.key))?.link,
    (await linkAt(there, link.workspace))?.link,
  ]
  if (!mine || !theirs)
    throw new CliError('conflict', `"${chosen.name}" changed its link meanwhile: try again.`)
  return { link: mine, theirs, name }
}

/**
 * One end's workspace sent to the other: into the one it is linked to, or as the first into
 * one it opens. `check` only asks. What the two then agree is kept at both ends.
 */
export async function exchange(
  from: { site: WorkSite; key: string; name: string; revision?: number },
  to: { site: WorkSite; key?: string },
  options: { check: boolean; editable: boolean; io?: Pick<Io, 'say'> },
): Promise<{ status: number; body: Exchanged }> {
  const taken = await from.site.call('GET', `workspaces/${from.key}/change?linked=true`)
  if (!taken.ok) {
    const problem = await problemOf(taken)
    throw new CliError(
      taken.status === 404 ? 'not_found' : 'refused',
      `"${from.name}" could not be taken: ${problem.message}`,
    )
  }
  const link = {
    workspace: from.key,
    name: from.name,
    site: namedTo(from.site, to.site),
    ...(to.key ? { to: to.key, revision: from.revision } : {}),
  }
  const bytes = new Uint8Array(await taken.arrayBuffer())
  await sendPublicFiles(
    options.io ?? { say: () => {} },
    { site: from.site, workspace: from.key },
    to.site,
    bytes,
    options,
  )
  const answered = await to.site.call(
    'PUT',
    `changes?${options.check ? 'check=true' : 'stage=true'}${options.editable ? '&editable=true' : ''}&link=${encodeURIComponent(JSON.stringify(link))}`,
    bytes,
    {
      'content-type': 'application/gzip',
      'crombolo-sha256': taken.headers.get('crombolo-sha256') ?? '',
    },
  )
  if (!answered.ok && answered.status !== 409) {
    const problem = await problemOf(answered)
    const unavailable = notStagedNow(problem)
    if (unavailable) throw unavailable
    throw new CliError(
      answered.status === 403 ? 'auth' : answered.status === 404 ? 'not_found' : 'refused',
      problem.message,
    )
  }
  const body = (await answered.json()) as Exchanged
  if (body.code && !body.sentBy) throw new CliError('conflict', body.title ?? 'It was refused.')
  if (body.link && body.workspace)
    await keep(
      from.site,
      from.key,
      { site: to.site, key: body.workspace, name: body.name ?? from.name },
      { revision: body.link.revision, agreed: body.link.agreed, toBring: body.link.toSend },
    )
  return { status: answered.status, body }
}

/** Why a workspace waiting for approval takes nothing: who sent it, and how it is taken back. */
export function waitingRefusal(
  sentBy: { name: string; you: boolean },
  name: string,
  where: string,
  way: Way,
  flags: { profile?: string; env?: string },
): CliError {
  const command = sentBy.you ? `crombolo workspace withdraw "${name}"${siteArgs(flags)}` : null
  return new CliError(
    'conflict',
    `"${name}" is waiting for approval ${where}, sent by ${sentBy.you ? 'you' : sentBy.name}. ${WAYS[way].nothing}`,
    {
      hint: command
        ? `Take it back and ${way} again: ${command}`
        : `It is taken once ${sentBy.name} withdraws it or it is decided.`,
      details: { sentBy, command },
    },
  )
}

/** "2 to send, 1 to bring in", or "up to date". */
export const linkWords = (link: { toSend: number; toBring: number }): string =>
  [
    link.toSend > 0 ? `${link.toSend} to send` : '',
    link.toBring > 0 ? `${link.toBring} to bring in` : '',
  ]
    .filter(Boolean)
    .join(', ') || 'up to date'

/** What `list` and `status` say of a workspace's link. */
export interface LinkedStanding {
  site: string
  environment: string | null
  workspace: string
  name: string
  toSend: number
  toBring: number
  conflicts: number
  /** The other end was published or discarded, which ends the link at the next push or pull. */
  ended: 'published' | 'discarded' | null
  /** Whether the other end was asked; else `toBring` is as the last push or pull left it. */
  asked: boolean
}

/** Reads links at the other end, each site opened once and closed by `close`. */
export function linkReader(site: WorkSite) {
  const opened = new Map<string, Promise<WorkSite | undefined>>()
  const other = (link: Link): Promise<WorkSite | undefined> => {
    const id = `${link.site.address} ${link.site.environment}`
    const known = opened.get(id)
    if (known) return known
    const opening = (async () => {
      const profile = profileFor(link.site)
      if (!profile) return undefined
      const { workSite } = await import('./work-site.ts')
      const { environment } = link.site
      return workSite({ profile, ...(environment ? { env: environment } : {}) })
    })().catch(() => undefined)
    opened.set(id, opening)
    return opening
  }
  return {
    async standing(key: string): Promise<LinkedStanding | null> {
      const link = (await linkAt(site, key))?.link
      if (!link) return null
      const there = await other(link)
      const said = there ? await linkAt(there, link.workspace).catch(() => undefined) : undefined
      const ended =
        said?.ended?.how ?? (said?.workspace?.state === 'published' ? 'published' : null)
      return {
        site: link.site.name,
        environment: link.site.environment,
        workspace: link.workspace,
        name: said?.workspace?.name ?? link.name,
        toSend: link.toSend,
        toBring: said?.link ? said.link.toSend : link.toBring,
        conflicts: link.conflicts,
        ended,
        asked: said !== undefined,
      }
    },
    async close(): Promise<void> {
      for (const one of opened.values()) await (await one)?.close()
    },
  }
}

/** One line of a link: "Spring on staging.example, 2 to send, 1 to bring in". */
export const standingWords = (s: LinkedStanding): string =>
  [
    `${s.name} on ${s.site}`,
    ...(s.ended
      ? [`${s.ended} there`]
      : [
          `${linkWords(s)}${s.asked ? '' : ' at the last push or pull'}`,
          ...(s.conflicts > 0 ? [`${s.conflicts} to settle`] : []),
        ]),
  ].join(', ')

/** Says what an exchange brought, or would. */
export function sayExchanged(io: Io, body: Exchanged): void {
  for (const p of body.pages ?? []) io.say(`  page  ${p.action.padEnd(7)} ${p.name}`)
  for (const f of body.files ?? []) io.say(`  file  ${f.path} (${f.class})`)
  for (const c of body.conflicts ?? []) io.say(`  conflict  ${c.says}`)
  for (const w of body.waiting ?? []) io.say(`  waiting  ${w.says}`)
  for (const n of body.notes ?? []) io.say(`  note  ${n.says}`)
}

/**
 * A link whose one end was published or discarded: with `yes` both ends are told and it is
 * gone; either way nothing was sent or brought, and this says why. The other end keeps its work.
 */
export async function linkEnded(
  way: Way,
  here: WorkSite,
  chosen: Chosen,
  other: { site: WorkSite; key: string; name: string; flags: { profile?: string; env?: string } },
  ended: { how: 'published' | 'discarded'; end: 'here' | 'there' },
  yes: boolean,
): Promise<never> {
  if (yes) {
    for (const [site, key] of [
      [other.site, other.key],
      [here, chosen.key],
    ] as const) {
      const told = await site.call('DELETE', `workspaces/${key}/link`)
      if (!told.ok && told.status !== 404)
        throw new CliError('refused', (await problemOf(told)).message)
    }
  }
  const at = other.site.link.name
  const from = WAYS.pull
  const next =
    ended.end === 'here'
      ? undefined
      : ended.how === 'published'
        ? `Bring what it published here: crombolo workspace pull${siteArgs(other.flags, { profile: from.flag, env: from.env })} --yes`
        : `Open a new one there: crombolo workspace push "${chosen.name}"${siteArgs(other.flags, { profile: WAYS.push.flag, env: WAYS.push.env })} --yes`
  throw new CliError(
    'refused',
    ended.end === 'here'
      ? `"${chosen.name}" was ${ended.how} here, so it is no longer linked to "${other.name}" on ${at}. ${WAYS[way].nothing}`
      : `"${other.name}" was ${ended.how} on ${at}, so "${chosen.name}" is no longer linked to it. ${WAYS[way].nothing}`,
    {
      ...(yes ? (next ? { hint: next } : {}) : { hint: '--yes ends the link.' }),
      details: { ended: ended.how, end: ended.end },
    },
  )
}
