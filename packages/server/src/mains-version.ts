/**
 * Story 927: a `schema.ts` from a workspace, a checkout or another site, read at Main's version.
 * docs/schema-as-code.md, "The version is Main's".
 */
import { join } from 'node:path'
import { atVersionOf, SITE_SETTINGS_FILE, sameButVersion, versionSaid } from '@crombolo/core'
import { compareVersions } from '@crombolo/data'
import { type SchemaUpgradedFrom, type SchemaUrls, setupText } from '@crombolo/schema'

export interface AtMainsVersion {
  /** Main's `schema.ts` now; null where it has none, and files are then as they came. */
  main: string | null
  text<T extends string | null>(path: string, text: T): T
  /** Files by path, in place. */
  record<T extends string | null>(files: Record<string, T>): Record<string, T>
  /** A change's files, less one that differs in its version alone. */
  files<T extends { path: string; before: string | null; after: string | null }>(
    files: readonly T[],
  ): T[]
}

export async function atMainsVersion(
  textNow: ((key: string) => Promise<string | null>) | undefined,
): Promise<AtMainsVersion> {
  const main = (await textNow?.(SITE_SETTINGS_FILE)) ?? null
  const text = <T extends string | null>(path: string, own: T) => atVersionOf(path, own, main)
  return {
    main,
    text,
    record(files) {
      const own = files[SITE_SETTINGS_FILE]
      if (own !== undefined) files[SITE_SETTINGS_FILE] = text(SITE_SETTINGS_FILE, own)
      return files
    },
    files: (files) =>
      files
        .filter((f) => !versionAlone(f))
        .map((f) => ({ ...f, before: text(f.path, f.before), after: text(f.path, f.after) })),
  }
}

/** Whether a file's change is of its `schema.ts` version and nothing else. */
export const versionAlone = (file: {
  path: string
  before: string | null
  after: string | null
  lost?: readonly string[]
}): boolean =>
  file.path === SITE_SETTINGS_FILE &&
  !file.lost?.length &&
  file.before !== file.after &&
  sameButVersion(file.path, file.before, file.after)

/** What someone is told whose `schema.ts` says a later version than Main's; undefined for any other. */
export function versionNotTaken(sent: string | null, main: string | null): string | undefined {
  const [own, mains] = [versionSaid(sent), versionSaid(main)]
  return own && mains && compareVersions(own, mains) > 0
    ? `The version in schema.ts, ${own}, is not taken: Main has its own, which each publish raises.`
    : undefined
}

/** Main's `schema.ts` at the version a change raises it to: every raise writes it by this. */
export const settingsAt = (
  schemaDir: string,
  text: string | undefined,
  {
    version,
    urls,
    environments,
    upgradedFrom,
  }: {
    version: string
    urls?: SchemaUrls | undefined
    environments?: string[] | undefined
    upgradedFrom?: SchemaUpgradedFrom | undefined
  },
): string =>
  setupText(
    join(schemaDir, 'schema.ts'),
    text,
    {
      kind: 'site',
      settings: {
        version,
        ...(urls ? { urls } : {}),
        ...(environments ? { environments } : {}),
        ...(upgradedFrom ? { upgradedFrom } : {}),
      },
    },
    { schemaDir },
  )
