import { userInfo } from 'node:os'
import { resolve } from 'node:path'
import { groupsOf, isUpperLevel, LEVEL_WORDS, levelOf } from '@crombolo/backoffice-host/registry'
import type { Db } from '@crombolo/data'
import {
  type ActivityAnswer,
  type ActivityPart,
  type BundleActor,
  type BundleAdmin,
  bootstrapDatabase,
  type CromboloConfig,
  type ExtensionJobView,
  type InstalledBundles,
  localBundleAdmin,
  type NeedsCms,
  type ProvenanceResult,
  type UpgradeChanges,
  useSchemaStore,
} from '@crombolo/server'
import { CliError } from '../errors.ts'
import type { HostedSite } from '../profiles/choose.ts'
import { problemOf } from '../remote/client.ts'
import { laterPlace, type PlaceOptions } from './hosted-workspace.ts'
import { confirm, interactive } from './prompt.ts'
import { connectSite, needEnvironment } from './remote.ts'
import { siteConfig } from './site.ts'

/** The person at this terminal, as the audit log names them. */
export const cliActor = (): BundleActor => ({
  id: null,
  name: userInfo().username,
  email: null,
  // Whoever runs the command line on the site's own machine holds the site.
  isAdmin: true,
  mayChangeGroups: true,
  source: 'cli',
})

/** The bundle admin for this site, on its database, closed after `work`. */
export async function withLocalBundles<T>(
  work: (
    admin: BundleAdmin,
    siteDir: string,
    site: { db: Db; config: CromboloConfig },
  ) => Promise<T>,
): Promise<T> {
  const config = await siteConfig()
  await useSchemaStore(config)
  const { db } = await bootstrapDatabase(config)
  try {
    return await work(await localBundleAdmin(db, config), config.siteDir, { db, config })
  } finally {
    await db.close()
  }
}

/** The line for a newer version that needs a later Crombolo than the site runs (story 871). */
export const newerLine = (newer: NeedsCms) => `  ${newer.version} needs Crombolo ${newer.needs}.`

/** A hosted site's installed bundles, and the calls that change them. */
export async function remoteBundles(remote: HostedSite) {
  const { client, discovery, environment, site } = await connectSite(remote)
  const id = needEnvironment(environment, discovery)
  if (!(discovery.capabilities ?? []).includes('bundle-manage'))
    throw new CliError(
      'unavailable',
      `${site.name} does not manage bundles through the remote protocol.`,
      { hint: 'It needs a newer CMS, and CROMBOLO_REMOTE_ACCESS of at least read.' },
    )
  const base = `environments/${id}/installed`
  const offers = (discovery.capabilities ?? []).includes('extension-offer')
  return {
    name: site.name,
    site,
    /** What a request says to be answered in a workspace. */
    placeOf: (workspace: string | undefined, options: PlaceOptions) =>
      laterPlace(
        discovery,
        (path, method, body) =>
          client.json(`environments/${id}/${path}`, {
            method,
            ...(body === undefined
              ? {}
              : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
          }),
        workspace,
        options,
      ),
    installed: (place: Record<string, string> = {}) =>
      client.json<InstalledBundles>(base, { headers: place }),
    /** What it would install (story 871); undefined from a site too old to say. */
    offer: async (name: string, version?: string) =>
      offers
        ? client.json<Awaited<ReturnType<BundleAdmin['inspect']>>>(
            `environments/${id}/extension-offer?${new URLSearchParams({ name, ...(version ? { version } : {}) })}`,
          )
        : undefined,
    /** What an upgrade replaces that the site changed since install (story 459). */
    upgradePreview: (name: string) =>
      client.json<UpgradeChanges>(`${base}/${encodeURIComponent(name)}/upgrade`),
    install: (body: {
      name: string
      version?: string
      grant: string[]
      applyContent: boolean
      delegateTo?: string | null
      settings?: Record<string, unknown>
    }) =>
      client.json<{
        ok: boolean
        message: string
        restartPending?: boolean
        dependency?: { version: string }
        content?: { message: string }
        /** What the site's host has started (story 824); absent when it is done already. */
        job?: ExtensionJobView
        provenance?: ProvenanceResult
      }>(base, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }),
    uninstall: (name: string, options: { dropData?: boolean; dropContent?: boolean } = {}) =>
      client.json<{
        ok: boolean
        message: string
        restartPending?: boolean
        root?: { path: string }
        job?: ExtensionJobView
      }>(
        `${base}/${encodeURIComponent(name)}${
          options.dropData || options.dropContent
            ? `?${new URLSearchParams({
                ...(options.dropData ? { dropData: 'true' } : {}),
                ...(options.dropContent ? { dropContent: 'true' } : {}),
              })}`
            : ''
        }`,
        { method: 'DELETE' },
      ),
    setEnabled: (name: string, enabled: boolean) =>
      client.json<{ ok: boolean; message: string; on?: boolean }>(
        `${base}/${encodeURIComponent(name)}/${enabled ? 'enable' : 'disable'}`,
        { method: 'POST' },
      ),
    /** Sets its settings; a locked site takes secret ones only (story 544). */
    setSettings: (
      name: string,
      values: Record<string, unknown>,
      place: Record<string, string> = {},
    ) =>
      client.json<{ ok: boolean; message: string }>(
        `${base}/${encodeURIComponent(name)}/settings`,
        {
          method: 'PUT',
          headers: { 'content-type': 'application/json', ...place },
          body: JSON.stringify({ values }),
        },
      ),
    grant: (name: string, grant: readonly string[], delegateTo: string | null) =>
      client.json<{ ok: boolean; message: string; on?: boolean }>(
        `${base}/${encodeURIComponent(name)}/grant`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ grant, delegateTo }),
        },
      ),
  }
}

/**
 * What a hosted site's extensions did (story 362), through the remote
 * protocol's `extension-activity` routes, and what it has installed when the
 * person may list it, to name an extension by its package.
 */
export async function remoteActivity(remote: HostedSite) {
  const { client, discovery, environment } = await connectSite(remote)
  if (!(discovery.capabilities ?? []).includes('extension-activity'))
    throw new CliError(
      'refused',
      'This site needs a newer crombolo to show what an extension did.',
      {
        hint: `${discovery.name} has to be upgraded first.`,
      },
    )
  const id = needEnvironment(environment, discovery)
  const env = `environments/${id}/installed`
  return {
    async installed(): Promise<InstalledBundles['items']> {
      if (!(discovery.capabilities ?? []).includes('bundle-manage')) return []
      try {
        return (await client.json<InstalledBundles>(env)).items
      } catch {
        return []
      }
    },
    async read(
      extension: string,
      part: ActivityPart,
      search: URLSearchParams,
    ): Promise<ActivityAnswer> {
      const path = `${env}/${encodeURIComponent(extension)}/activity${part === 'summary' ? '/summary' : part === 'csv' ? '.csv' : ''}?${search}`
      if (part === 'summary') return { part, summary: await client.json(path) }
      if (part === 'page') return { part, page: await client.json(path) }
      const response = await client.api(path)
      if (!response.ok) throw await problemOf(response)
      return { part, csv: await response.text() }
    },
  }
}

/** `name`, `name@version` or `@scope/name@version`, or a packed bundle on this machine. */
export function parseSpec(spec: string): { name: string; version?: string; file?: string } {
  if (/\.(tgz|tar\.gz)$/i.test(spec)) return { name: spec, file: resolve(spec) }
  const at = spec.lastIndexOf('@')
  if (at <= 0) return { name: spec }
  return { name: spec.slice(0, at), version: spec.slice(at + 1) || undefined }
}

/** What a grant leaves out, and what it names that was not asked for. */
export function grantGaps(asked: readonly string[], granted: readonly string[]) {
  return {
    missing: asked.filter((p) => !granted.includes(p)),
    extra: granted.filter((p) => !asked.includes(p)),
  }
}

/**
 * What is about to be granted, at a glance (story 324): its level's badge and
 * sentence, and what it sees, changes, sends to and adds. At a terminal, either
 * upper level asks first, defaulting to no; off one, naming its permissions with
 * --grant is the answer.
 */
export async function confirmLevel(
  say: (line: string) => void,
  name: string,
  grant: readonly string[],
): Promise<void> {
  if (grant.length === 0) return
  const level = levelOf(grant)
  const words = LEVEL_WORDS[level]
  say(`  access   ${words.label}: ${words.sentence}`)
  const groups = groupsOf(grant)
  for (const [label, items] of [
    ['sees', groups.sees],
    ['changes', groups.changes],
    ['sends to', groups.sendsTo],
    ['adds', groups.adds],
    ['acts as', groups.actsAs],
  ] as const)
    if (items.length > 0) say(`  ${label.padEnd(8)} ${items.join(', ')}`)
  if (!isUpperLevel(level) || !interactive()) return
  await confirm(`Grant ${name} ${words.label} access? (y/N)`, {
    bypass: `--grant ${grant.join(' --grant ')} from a script`,
    declined: `Nothing was granted to ${name}.`,
  })
}
