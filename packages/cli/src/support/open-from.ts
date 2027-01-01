/**
 * A workspace started from another site's Main (story 732): what is asked of both sites before
 * anything is brought, and the workspace opened here with its empty copy there, linked, or
 * neither. docs/workspaces.md, "Started from another site's Main".
 */
import { saidOnce } from '@crombolo/core'
import { classify } from '../classify.ts'
import { CliError } from '../errors.ts'
import { type Chosen, exchange, LINKS, linkAt, siteArgs } from './linked-workspaces.ts'
import { MAIN, type WorkSite } from './work-site.ts'

type SiteNamed = { profile?: string; env?: string }

const NOTHING = 'Nothing was brought or opened.'
const sentence = (message: string) => (/[.!?]$/.test(message) ? message : `${message}.`)

/** The open workspaces a site lists to this person. */
async function openOnes(site: WorkSite): Promise<Chosen[]> {
  const { items } = await site.json<{ items: Array<Chosen & { state: string }> }>(
    'GET',
    'workspaces',
  )
  return items.filter((w) => w.state === 'open' && w.key !== MAIN)
}

/** The change an empty workspace of this name is, to ask a site whether it would take one. */
async function emptyChange(name: string, source: string) {
  const [{ writeChangeBundle }, { writeNpmTarball }] = await Promise.all([
    import('@crombolo/transfer'),
    import('@crombolo/server'),
  ])
  const key = crypto.randomUUID()
  const change = {
    key,
    name,
    kind: 'workspace',
    madeBy: null,
    createdAt: new Date().toISOString(),
    source,
    depends: [],
    files: [],
    pages: [],
    media: [],
  }
  const encoder = new TextEncoder()
  const bytes = writeNpmTarball(
    writeChangeBundle(change, new Map()).map((file) => ({
      path: file.path,
      bytes: file.bytes ?? encoder.encode(file.text ?? ''),
    })),
  )
  return { key, bytes: new Uint8Array(bytes) }
}

/** The name as a workspace takes it, or refused as one has to be. */
export function workspaceName(given: string): string {
  const name = given.trim()
  if (!name || name.length > 255)
    throw new CliError('usage', 'A workspace needs a name of up to 255 characters.')
  if (name.toLowerCase() === MAIN)
    throw new CliError('usage', "Main is the site's own workspace: choose another name.")
  return name
}

/** Refuses, with nothing changed at either site, what opening the two could not do. */
export async function mayOpenFrom(
  here: WorkSite,
  there: WorkSite,
  name: string,
  from: SiteNamed,
): Promise<void> {
  if (here.link.address === there.link.address && here.link.environment === there.link.environment)
    throw new CliError('usage', `--from names this site itself. ${NOTHING}`)
  if (!here.offers(LINKS)) throw needsUpgrade(here)
  const mine = (await openOnes(here)).find((w) => w.name.toLowerCase() === name.toLowerCase())
  if (mine)
    throw new CliError(
      'refused',
      `A workspace called "${mine.name}" is open here already. ${NOTHING}`,
      { hint: 'Choose another name.' },
    )
  if (!there.offers('changes-named')) throw needsUpgrade(there)
  const empty = await emptyChange(name, here.link.name)
  const asked = await there.call('PUT', 'changes?check=true', empty.bytes, {
    'content-type': 'application/gzip',
    'crombolo-sha256': new Bun.CryptoHasher('sha256').update(empty.bytes).digest('hex'),
  })
  const answer = (await asked.json().catch(() => ({}))) as {
    nameTaken?: string
    title?: string
    detail?: string
    conflicts?: Array<{ says: string }>
  }
  if (answer.nameTaken)
    throw new CliError(
      'refused',
      `A workspace called "${answer.nameTaken}" is open on ${there.link.name} already. ${NOTHING}`,
      {
        hint: `Choose another name, or work in that one here: crombolo workspace pull "${answer.nameTaken}"${siteArgs(from, { profile: '--from', env: '--from-env' })} --yes`,
      },
    )
  if (!asked.ok) {
    const why =
      saidOnce(answer.title, answer.detail, ': ') ||
      answer.conflicts?.[0]?.says ||
      `it answered ${asked.status}`
    throw new CliError(
      asked.status === 403
        ? 'auth'
        : asked.status === 404
          ? 'not_found'
          : asked.status === 503
            ? 'unavailable'
            : 'refused',
      `${there.where()}: ${sentence(why)} ${NOTHING}`,
    )
  }
  if (!there.offers(LINKS)) throw needsUpgrade(there)
}

const needsUpgrade = (site: WorkSite) =>
  new CliError(
    'refused',
    `${site.where()} needs a newer crombolo to link a workspace to one on another site. ${NOTHING}`,
    { hint: `${site.site} has to be upgraded first.` },
  )

/** What stopped after changes may have been brought: how many were, and what was not made. */
export function notOpened(
  error: unknown,
  name: string,
  there: WorkSite,
  applied: readonly string[],
  left: readonly string[] = [],
): CliError {
  const failure = classify(error)
  const brought = applied.length > 0 ? `Brought ${applied.length} change(s), but ` : ''
  const hint = left.length > 0 ? left.join('\n') : failure.hint
  return new CliError(
    failure.kind,
    left.length > 0
      ? `${brought}"${name}" could not be opened here and on ${there.link.name}: ${sentence(failure.message)} An empty one may be left.`
      : `${brought}"${name}" was not opened here or on ${there.link.name}: ${sentence(failure.message)}`,
    { ...(hint ? { hint } : {}), details: { applied } },
  )
}

/** Opens the workspace here and its empty copy there, linked; or, where either fails, neither. */
export async function openLinked(
  here: WorkSite,
  there: WorkSite,
  name: string,
  applied: readonly string[],
  sites: { here: SiteNamed; there: SiteNamed },
): Promise<Chosen & { partner: string }> {
  let opened: Chosen | undefined
  try {
    const { key, name: called } = await here.json<Chosen>('POST', 'workspaces', { name })
    opened = { key, name: called }
    const { body } = await exchange(
      { site: here, ...opened },
      { site: there },
      { check: false, editable: true },
    )
    if (body.link && body.workspace) return { ...opened, partner: body.workspace }
    throw new CliError(
      'refused',
      body.nameTaken
        ? `A workspace called "${body.nameTaken}" is open there already`
        : (body.conflicts?.[0]?.says ?? 'it was not taken there'),
    )
  } catch (error) {
    const left = opened ? await takenBack(here, there, opened, sites) : []
    throw notOpened(error, name, there, applied, left)
  }
}

/** Discards the pair just opened, whichever of it was made; answers how to finish what is left. */
async function takenBack(
  here: WorkSite,
  there: WorkSite,
  opened: Chosen,
  sites: { here: SiteNamed; there: SiteNamed },
): Promise<string[]> {
  const left: string[] = []
  // The link goes first, so what cannot be discarded is at least linked to nothing.
  const discard = async (site: WorkSite, key: string) => {
    await site.call('DELETE', `workspaces/${key}/link`)
    await site.json('DELETE', `workspaces/${key}`)
  }
  const see = (named: SiteNamed) =>
    `See whether it is left there: crombolo workspace list${siteArgs(named)}`
  try {
    for (const one of await openOnes(there))
      if (
        one.name.toLowerCase() === opened.name.toLowerCase() &&
        (await linkAt(there, one.key))?.link?.workspace === opened.key
      )
        await discard(there, one.key)
  } catch {
    left.push(see(sites.there))
  }
  try {
    await discard(here, opened.key)
  } catch {
    left.push(
      `Discard the one here: crombolo workspace discard "${opened.name}"${siteArgs(sites.here)} --yes`,
    )
  }
  return left
}
