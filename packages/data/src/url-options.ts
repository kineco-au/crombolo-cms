/**
 * How this site's URLs are built, as Umbraco's `HideTopLevelNodeFromPath`
 * sets it. Synced from `schema/schema.ts` and changed in Settings; read by
 * the published cache. docs/rendering.md, "URLs".
 */
import type { Db } from './database.ts'
import { putKeyValue } from './key-value.ts'
import { deleteKeyValue, readKeyValue } from './migrations.ts'

export const URL_OPTIONS_KEY = 'crombolo:urls'

export interface UrlOptions {
  /** Leave the top-level page's segment out of every path below it. Umbraco's default. */
  hideTopLevel: boolean
}

export const DEFAULT_URL_OPTIONS: UrlOptions = { hideTopLevel: true }

/** Whether two settings build the same URLs. Pure. */
export const sameUrlOptions = (a: UrlOptions, b: UrlOptions): boolean =>
  a.hideTopLevel === b.hideTopLevel

/** A stored value read leniently: anything unreadable is the default. Pure. */
export function parseUrlOptions(value: string | undefined): UrlOptions {
  if (!value) return { ...DEFAULT_URL_OPTIONS }
  try {
    const parsed = JSON.parse(value) as Partial<UrlOptions>
    return {
      hideTopLevel:
        typeof parsed.hideTopLevel === 'boolean'
          ? parsed.hideTopLevel
          : DEFAULT_URL_OPTIONS.hideTopLevel,
    }
  } catch {
    return { ...DEFAULT_URL_OPTIONS }
  }
}

export async function readUrlOptions(db: Db): Promise<UrlOptions> {
  const rows = await db.q
    .selectFrom('key_value')
    .select('value')
    .where('key', '=', URL_OPTIONS_KEY)
    .execute()
  return parseUrlOptions(rows[0]?.value ?? undefined)
}

const TO_REDIRECT_KEY = 'Crombolo.AddressesToRedirect'

/** How addresses were built before a change of it whose redirects aren't there yet (story 952). */
export async function addressesToRedirect(db: Db): Promise<UrlOptions | undefined> {
  const value = await readKeyValue(db, TO_REDIRECT_KEY)
  return value === undefined ? undefined : parseUrlOptions(value)
}

/** Notes it in the transaction of the change; with nothing, the redirects are there. */
export const noteAddressesToRedirect = (tx: Db, before?: UrlOptions): Promise<void> =>
  before
    ? putKeyValue(tx, TO_REDIRECT_KEY, JSON.stringify(before))
    : deleteKeyValue(tx, TO_REDIRECT_KEY)

/** Stores the setting; answers what it was before. */
export async function writeUrlOptions(db: Db, options: UrlOptions): Promise<UrlOptions> {
  return db.transaction(async (tx) => {
    const before = await readUrlOptions(tx)
    const value = JSON.stringify({ hideTopLevel: options.hideTopLevel })
    await putKeyValue(tx, URL_OPTIONS_KEY, value)
    return before
  })
}
