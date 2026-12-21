/**
 * What the webhook commands share (stories 251, 708): a running site's webhooks, this
 * folder's or a hosted environment's, through the remote protocol. A webhook is the
 * environment's own, so no workspace holds one; a secret comes from stdin or a variable,
 * never an argument. The site package loads only once a command runs.
 */
import { CliError } from '../errors.ts'
import type { ProfileFlagValues } from '../profiles/choose.ts'
import { readStdin } from './prompt.ts'
import { profileFlags } from './remote.ts'

export const webhookFlags = { ...profileFlags }

/** A webhook as the site answers it: content types by alias, a typed-in secret masked. */
export interface SiteWebhook {
  key: string
  name: string | null
  description: string | null
  url: string
  enabled: boolean
  events: string[]
  contentTypes: string[]
  workflows: string[]
  headers: Record<string, string>
  payload: 'minimal' | 'crombolo'
}

export interface WebhookSite {
  where: string
  ask<T>(method: string, path?: string, body?: unknown): Promise<T>
  list(): Promise<SiteWebhook[]>
  /** The webhook a name or key names. */
  find(named: string): Promise<SiteWebhook>
}

/** What a webhook is called on the command line: its name, or its key when it has none. */
export const webhookLabel = (webhook: Pick<SiteWebhook, 'name' | 'key'>) =>
  webhook.name ?? webhook.key

/** The alias an older site's file gave it, as `Search index` → `searchIndex`. Pure. */
const aliasOf = (name: string) =>
  name
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((w, i) =>
      i === 0 ? w.charAt(0).toLowerCase() + w.slice(1) : w.charAt(0).toUpperCase() + w.slice(1),
    )
    .join('')

/** Runs `work` on the site chosen: this folder's, or a profile's environment. */
export async function withWebhooks<T>(
  flags: ProfileFlagValues,
  work: (site: WebhookSite) => Promise<T>,
): Promise<T> {
  const { workSite, jsonOf } = await import('./work-site.ts')
  const site = await workSite(flags)
  try {
    if (!site.offers('webhooks'))
      throw new CliError('refused', 'This site needs a newer crombolo for its webhooks.', {
        hint: `${site.site} has to be upgraded first.`,
      })
    const ask = async <A>(method: string, path = '', body?: unknown): Promise<A> =>
      jsonOf<A>(await site.call(method, `webhooks${path}`, body))
    const where = site.where()
    const list = async () => (await ask<{ items: SiteWebhook[] }>('GET')).items
    return await work({
      where,
      ask,
      list,
      async find(named) {
        const wanted = named.toLowerCase()
        const all = await list()
        const found =
          all.find((w) => w.key === wanted) ??
          all.find((w) => w.name?.toLowerCase() === wanted) ??
          all.find((w) => w.name && aliasOf(w.name).toLowerCase() === wanted)
        if (!found)
          throw new CliError('not_found', `${where} has no webhook called "${named}".`, {
            hint: '`crombolo webhooks list` lists them.',
          })
        return found
      },
    })
  } finally {
    await site.close()
  }
}

/** Headers typed as Name=env:VARIABLE; anything else would put a secret on the command line. */
export function headersOf(given: readonly string[] = []): Record<string, string> {
  const headers: Record<string, string> = {}
  for (const header of given) {
    const at = header.indexOf('=')
    if (at <= 0) throw new CliError('usage', `"${header}" is not Name=env:VARIABLE.`)
    const name = header.slice(0, at).trim()
    const value = header.slice(at + 1).trim()
    if (!/^env:[A-Za-z_][A-Za-z0-9_]*$/.test(value))
      throw new CliError('usage', `The header "${name}" is not env:VARIABLE.`, {
        hint: 'A secret is never given as an argument: --secret-header reads it from stdin, --secret-env from a variable.',
      })
    headers[name] = value
  }
  return headers
}

/**
 * Headers holding a secret: `--secret-header Name`, each read from stdin, one line apiece in
 * the order given; `--secret-env Name=VARIABLE`, from this command's environment.
 */
export async function secretHeadersOf(
  fromStdin: readonly string[] = [],
  fromEnv: readonly string[] = [],
): Promise<Record<string, string>> {
  const headers: Record<string, string> = {}
  if (fromStdin.length > 0) {
    const lines = (await readStdin())
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
    if (lines.length !== fromStdin.length)
      throw new CliError(
        'usage',
        `stdin needs ${fromStdin.length} line(s), one secret for each --secret-header.`,
      )
    fromStdin.forEach((name, i) => {
      headers[name] = lines[i] as string
    })
  }
  for (const pair of fromEnv) {
    const at = pair.indexOf('=')
    if (at <= 0) throw new CliError('usage', `"${pair}" is not Name=VARIABLE.`)
    const name = pair.slice(0, at).trim()
    const variable = pair.slice(at + 1).trim()
    const value = Bun.env[variable]
    if (!value)
      throw new CliError('usage', `${variable} is not set here, for the header "${name}".`)
    headers[name] = value
  }
  return headers
}
