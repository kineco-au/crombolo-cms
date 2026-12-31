/** The workspace `--workspace` names on a hosted site, for a request made in it by its key. */
import { noSuchHint } from '@crombolo/server'
import { CliError } from '../errors.ts'
import { opensNew } from './workspace-name.ts'

type SiteJson = <R>(method: string, path: string, body?: unknown) => Promise<R>
type Send = <R>(path: string, method: string, body?: unknown) => Promise<R>

interface Listed {
  key: string
  name: string
  state: string
  changeOnly?: boolean
}

export interface PlaceOptions {
  reading?: boolean
  dryRun?: boolean
}

const UUID_SHAPE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

/**
 * The open workspace a name or key names there. With `--new` one that is not there is opened by
 * its own request, unless this command only reads; one that only tries a change has none then.
 */
export async function hostedWorkspace(
  send: Send,
  named: string,
  { reading = false, dryRun = false }: PlaceOptions = {},
): Promise<{ key: string; name: string } | undefined> {
  const wanted = named.trim().toLowerCase()
  const { items } = await send<{ items: Listed[] }>('workspaces', 'GET')
  const open = items.filter((w) => w.state === 'open' && w.key !== 'main')
  const found =
    open.find((w) => w.key === wanted) ??
    open.find((w) => !w.changeOnly && w.name.toLowerCase() === wanted) ??
    open.find((w) => w.name.toLowerCase() === wanted)
  if (found?.changeOnly && !reading)
    throw new CliError(
      'refused',
      `"${found.name}" is a change with no workspace, so nothing goes into it.`,
      { hint: `\`crombolo changes edit ${found.key}\` makes it a workspace.` },
    )
  if (found) return found
  const mayBeOpened = !reading && !UUID_SHAPE.test(wanted)
  if (mayBeOpened && opensNew())
    return dryRun ? undefined : send('workspaces', 'POST', { name: named.trim() })
  throw new CliError('not_found', `There is no open workspace "${named}".`, {
    hint: noSuchHint(
      open.filter((w) => !w.changeOnly),
      mayBeOpened,
    ),
  })
}

/** What a site opens a workspace for a command by, where the request says so itself (1120). */
const WORKSPACE_NEW = 'workspace-new'

/**
 * What the body of a change says of its workspace. A site from before 0.118.0 opens any it does
 * not know, so there the name is looked up, or opened with `--new`, before the change is sent.
 */
export async function placeInBody(
  site: { offers(capability: string): boolean; json: SiteJson },
  named: string | undefined,
  { nothing = false }: { nothing?: boolean } = {},
): Promise<{ workspace?: string; new?: true }> {
  if (named === undefined) return {}
  if (named.trim().toLowerCase() === 'main') return { workspace: named }
  if (site.offers(WORKSPACE_NEW)) return { workspace: named, ...(opensNew() ? { new: true } : {}) }
  const send: Send = (path, method, body) => site.json(method, path, body)
  const found = await hostedWorkspace(send, named, { dryRun: nothing })
  return { workspace: found?.key ?? named }
}

/** `hostedPlace` for what a site takes in a workspace since 0.118.0; an older one is refused. */
export async function laterPlace(
  { capabilities, name }: { capabilities?: readonly string[]; name: string },
  send: Send,
  named: string | undefined,
  options: PlaceOptions = {},
): Promise<Record<string, string>> {
  const inIt = named !== undefined && named.trim().toLowerCase() !== 'main'
  if (inIt && !capabilities?.includes(WORKSPACE_NEW))
    throw new CliError(
      'refused',
      'This site needs a newer crombolo to do this in a workspace. Nothing was changed.',
      { hint: `${name} has to be upgraded first.` },
    )
  return hostedPlace(send, named, options)
}

/** What a request says to be made there; nothing for Main. */
export async function hostedPlace(
  send: Send,
  named: string | undefined,
  options: PlaceOptions = {},
): Promise<Record<string, string>> {
  if (named === undefined || named.trim().toLowerCase() === 'main') return {}
  const found = await hostedWorkspace(send, named, options)
  return found ? { 'crombolo-workspace': found.key } : {}
}
