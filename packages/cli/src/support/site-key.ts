/** What `crombolo site key` does to this site's own key, and who is told of a new one (story 1267). */

import { resolve } from 'node:path'
import { LinkedWorkspaceRepository } from '@crombolo/data'
import {
  bootstrapDatabase,
  type CromboloConfig,
  type KeyPair,
  newSiteSigningKey,
  recordAudit,
  resealSiteKey,
  SECRET_KEY_VARIABLE,
  type Unopened,
  unopenedHere,
} from '@crombolo/server'
import { CliError } from '../errors.ts'
import { expandHome, isFolder, type Profile, readProfiles } from '../profiles/profiles-file.ts'
import { signedIn, signedInPerson } from './acting.ts'
import { interactive, readSecret, readStdin } from './prompt.ts'
import { siteConfig } from './site.ts'

/** Another site this one knows, and where it is. */
export interface KnownSite {
  name: string
  where: string
}

const sameWhere = (where: string) => where.replace(/\/+$/, '').toLowerCase()

/**
 * The other sites this one knows: the profiles, then the sites its workspaces are linked to that
 * no profile reaches. Not this site's own folder. Pure.
 */
export function knownSites(
  profiles: readonly Profile[],
  linked: readonly { name: string; address: string | null }[],
  siteDir: string,
): KnownSite[] {
  const sites = [
    ...profiles.map((profile) => ({
      name: profile.name,
      where: isFolder(profile) ? resolve(expandHome(profile.path)) : profile.url,
    })),
    ...linked.map(({ name, address }) => ({ name, where: address ?? '' })),
  ]
  const own = resolve(siteDir)
  const seen = new Set<string>()
  return sites.filter(({ name, where }) => {
    const known = where ? sameWhere(where) : name
    if (where === own || seen.has(known)) return false
    seen.add(known)
    return true
  })
}

/** A word in double quotes, as a shell reads it whole. */
const inQuotes = (word: string) => `"${word.replace(/["$`\\]/g, '\\$&')}"`

/** What another site runs to trust this one's key. Pure. */
export const trustCommand = (siteName: string, line: string): string =>
  `crombolo keys trust ${inQuotes(siteName || 'site')} ${inQuotes(line)} --site`

/** The secret the key was sealed with: a variable's, typed without echo, or from stdin. */
export async function otherSecret(fromEnv: string | undefined): Promise<string> {
  if (fromEnv !== undefined) {
    const value = Bun.env[fromEnv]
    if (!value) throw new CliError('usage', `${fromEnv} is not set here.`)
    return value
  }
  const typed = interactive()
    ? await readSecret('  The secret key it was sealed with: ')
    : await readStdin()
  if (!typed.trim())
    throw new CliError('usage', 'Nothing was given as the secret key it was sealed with.', {
      hint: 'Type it, pipe it in, or name the variable that holds it with --from-env.',
    })
  return typed.trim()
}

/** Changing the key is an administrator's, as what a site trusts is. */
export function needsAdministrator(what: string): void {
  const person = signedInPerson()
  if (person && !person.isAdmin) throw new CliError('refused', `${what} is for administrators.`)
}

type Opened = Awaited<ReturnType<typeof bootstrapDatabase>>['db']

async function onKey<T>(
  action: string,
  work: (
    db: Opened,
    config: CromboloConfig & { secretKey: string },
  ) => Promise<{
    changed: boolean
    answer: T
  }>,
): Promise<T> {
  const config = await siteConfig()
  const { secretKey } = config
  if (!secretKey) throw noSecretKey()
  const { db } = await bootstrapDatabase(config)
  try {
    const { changed, answer } = await work(db, { ...config, secretKey })
    const by = signedIn()
    if (changed)
      await recordAudit(db, {
        category: 'system',
        action,
        entityType: 'Signing key',
        entityName: 'Signing key',
        detail: null,
        source: 'cli',
        userKey: by?.key ?? null,
        userName: by?.name ?? process.env.USER ?? 'the CLI',
        ipAddress: null,
        forwardedFor: null,
      })
    return answer
  } finally {
    await db.close()
  }
}

export const noSecretKey = () =>
  new CliError(
    'refused',
    `This site has no ${SECRET_KEY_VARIABLE}, which keeps its signing key sealed: set one first.`,
  )

/** Seals the key again with the site's own secret; false where it opened with it already. */
export const resealKey = (other: string): Promise<{ changed: boolean; left: Unopened[] }> =>
  onKey('Reseal', async (db, config) => {
    const is = await resealSiteKey(db, config.secretKey, other)
    if (is === 'none') throw new CliError('not_found', 'This site has no signing key yet.')
    if (is === 'wrong')
      throw new CliError(
        'refused',
        "That secret doesn't open the signing key. Nothing was changed.",
      )
    const changed = is === 'resealed'
    return { changed, answer: { changed, left: await unopenedHere(db, config) } }
  })

export interface NewKey {
  key: KeyPair
  siteName: string
  known: KnownSite[]
  left: Unopened[]
}

/** Makes a new key, and finds who may have to be given it. */
export const makeKey = (): Promise<NewKey> =>
  onKey('New', async (db, config) => {
    const key = await newSiteSigningKey(db, config)
    const linked = [...(await new LinkedWorkspaceRepository(db).openLinks()).values()]
    const known = knownSites(
      readProfiles(),
      linked.map(({ site }) => site),
      config.siteDir,
    )
    const left = await unopenedHere(db, config)
    return { changed: true, answer: { key, siteName: config.siteName, known, left } }
  })
