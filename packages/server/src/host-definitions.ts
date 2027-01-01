/**
 * What the code that runs a site sets of it while it is in use, from a process of its own (stories
 * 946, 1256): member types by name, and languages. docs/api.md, "Setting member types and languages".
 */
import {
  type AnswersLost,
  type Db,
  type LanguageModel,
  LanguageRepository,
  type LanguageUse,
  Locks,
  languageHeldWords,
  languageUseWords,
  sameIso,
} from '@crombolo/data'
import { recordAudit } from './adapters/audit.ts'
import { createSchemaFileWriter, savedWhole, schemaFiles } from './adapters/schema-files.ts'
import type { CromboloConfig } from './config.ts'
import { languageDeleter, languageInFiles } from './language-deletion.ts'
import { DEFAULT, FALLEN_BACK_TO } from './language-refusals.ts'
import { MediaFileStore, mediaStoreFor } from './media-files.ts'
import { bootSchema } from './schema.ts'
import { createSchemaTransfer, type SchemaWrites } from './schema-transfer.ts'

/** What a site offers a host's own process under. */
export const HOST_DEFINITIONS = 'host-definitions'

const HOST = 'The host'

export interface SetDefinitionsInput {
  /** Each member type by its path in the site, `schema/member-types/customer.type.ts`: its text, or null to remove it. */
  files: SchemaWrites
  /** Says what members would lose, and changes nothing. */
  check?: boolean
  /** The `id` of each thing in `lost` that may go, as a check answered it. */
  accept?: readonly string[]
}

export interface SetDefinitionsResult {
  /** Whether the site is otherwise than before. */
  changed: boolean
  /** Why nothing was changed; none where it was done, or could be. */
  problems: string[]
  /** What members have filled in that goes, or that stopped it. */
  lost: readonly AnswersLost[]
  /** What else it does to the site. */
  notes: string[]
  /** The version of the site's definitions after it. */
  version: string | null
}

/** Sets member types on the site at `db`, whole or not at all. */
export async function setHostDefinitions(
  db: Db,
  config: CromboloConfig,
  input: SetDefinitionsInput,
): Promise<SetDefinitionsResult> {
  const boot = await bootSchema(db, { ...config, syncSchemaAtBoot: false }, { listed: false })
  const done = await createSchemaTransfer(db, config, { boot }).edit(
    { id: null, name: HOST },
    {
      edits: Object.fromEntries(
        Object.entries(input.files).map(([path, text]) => [path.replace(/^schema\//, ''), text]),
      ),
      accept: input.accept ?? [],
      force: true,
      ...(input.check ? { check: true, dryRun: true } : {}),
    },
    'host',
  )
  return done.ok
    ? {
        changed: done.changed,
        problems: [],
        lost: done.lost,
        notes: done.findings,
        version: done.version,
      }
    : {
        changed: false,
        problems: [done.message, ...(done.problems ?? [])],
        lost: done.lost ?? [],
        notes: [],
        version: null,
      }
}

/** A language as a host gives it: what is left out stays as it is, or is off for a new one. */
export interface SetLanguageInput {
  isoCode: string
  name?: string
  /** The language shown where this one has nothing; null for none. */
  fallback?: string | null
  mandatory?: boolean
  default?: boolean
}

export interface SetLanguageResult {
  changed: boolean
  problems: string[]
}

const nameOf = (isoCode: string): string => {
  try {
    return new Intl.DisplayNames(['en'], { type: 'language' }).of(isoCode) ?? isoCode
  } catch {
    return isoCode
  }
}

/** The language as it would be, or why it can't be. Pure. */
export function languageAsked(
  all: readonly LanguageModel[],
  input: SetLanguageInput,
): { language: LanguageModel; changed: boolean } | { problem: string } {
  let isoCode: string
  try {
    isoCode = Intl.getCanonicalLocales(input.isoCode)[0] ?? ''
  } catch {
    isoCode = ''
  }
  if (!isoCode) return { problem: `"${input.isoCode}" is no language code.` }
  const was = all.find((one) => sameIso(one.isoCode, isoCode))
  if (was?.isDefault && input.default === false)
    return { problem: `${was.cultureName} is the default language. Make another the default.` }
  const fallback = input.fallback
    ? all.find((one) => sameIso(one.isoCode, input.fallback as string))
    : undefined
  if (input.fallback && (!fallback || sameIso(fallback.isoCode, isoCode)))
    return { problem: `The site has no language ${input.fallback} for ${isoCode} to fall back to.` }
  const passed = new Set<LanguageModel>()
  for (let at = fallback; at && !passed.has(at); ) {
    if (sameIso(at.isoCode, isoCode))
      return { problem: `${input.fallback} falls back to ${isoCode} already.` }
    passed.add(at)
    const next: string | null = at.fallbackIsoCode
    at = next === null ? undefined : all.find((one) => sameIso(one.isoCode, next))
  }
  const language: LanguageModel = {
    isoCode: was?.isoCode ?? isoCode,
    cultureName: input.name ?? was?.cultureName ?? nameOf(isoCode),
    isDefault: input.default ?? was?.isDefault ?? false,
    isMandatory: input.mandatory ?? was?.isMandatory ?? false,
    fallbackIsoCode:
      input.fallback === undefined ? (was?.fallbackIsoCode ?? null) : (fallback?.isoCode ?? null),
  }
  return { language, changed: JSON.stringify(was) !== JSON.stringify(language) }
}

const audited = (db: Db, action: string, language: LanguageModel, detail: string | null) =>
  recordAudit(db, {
    category: 'settings',
    action,
    source: 'job',
    userKey: null,
    userName: HOST,
    entityType: 'Language',
    entityKey: language.isoCode,
    entityName: language.cultureName,
    detail,
    ipAddress: null,
    forwardedFor: null,
  })

/** Adds a language to the site at `db`, or changes the one there is. */
export const setHostLanguage = (
  db: Db,
  config: CromboloConfig,
  input: SetLanguageInput,
): Promise<SetLanguageResult> =>
  db.locks.withLock(Locks.Schema, async () => {
    const asked = languageAsked(await new LanguageRepository(db).all(), input)
    if ('problem' in asked) return { changed: false, problems: [asked.problem] }
    if (!asked.changed) return { changed: false, problems: [] }
    const files = schemaFiles(config)
    await createSchemaFileWriter(db, files).assertNotHeld()
    const saved = await savedWhole(db, files, async (tx, on) => {
      await new LanguageRepository(tx).save(asked.language)
      if (on) await createSchemaFileWriter(tx, on).writeLanguages()
      return { ok: true as const }
    })
    if (!saved.ok) return { changed: false, problems: [saved.reason] }
    await audited(db, 'Save', asked.language, null)
    return { changed: true, problems: [] }
  })

export interface RemoveLanguageInput {
  isoCode: string
  /** Says what is in it, and removes nothing. */
  check?: boolean
  /** What a check answered as `accept`: it goes only while what is in it is as it was shown. */
  accept?: string
}

export interface RemoveLanguageResult {
  changed: boolean
  problems: string[]
  /** The language with what is in it, by kind; none where the site doesn't have it. */
  language: { isoCode: string; name: string; use: LanguageUse } | null
  /** What to pass on to remove it with all of that; null where nothing is in it. */
  accept: string | null
  /** Whether the site's own files, which this may not write, still have it: a start adds it back, empty. */
  inFiles: boolean
  /** The workspaces that keep it from being removed yet, by name. */
  heldBy: string[]
}

/** Removes a language from the site at `db` with all that is in it, once that was accepted. */
export async function removeHostLanguage(
  db: Db,
  config: CromboloConfig,
  { isoCode, check, accept }: RemoveLanguageInput,
): Promise<RemoveLanguageResult> {
  const languages = new LanguageRepository(db)
  const found = await languages.deletion(isoCode)
  if (!found)
    return {
      changed: false,
      problems: [],
      language: null,
      accept: null,
      inFiles: false,
      heldBy: [],
    }
  const { language, use, seen, heldBy } = found
  const name = language.cultureName
  const words = languageUseWords(name, use)
  const answer = (problems: string[], changed = false): RemoveLanguageResult => ({
    changed,
    problems,
    language: { isoCode: language.isoCode, name, use },
    accept: words ? seen : null,
    inFiles: changed && languageInFiles(config, language.isoCode),
    heldBy: heldBy.map((one) => one.name),
  })
  if (language.isDefault) return answer([DEFAULT])
  if ((await languages.all()).some((one) => sameIso(one.fallbackIsoCode, language.isoCode)))
    return answer([FALLEN_BACK_TO])
  if (heldBy.length > 0) return answer([languageHeldWords(name, heldBy)])
  if (check) return answer([])
  const remove = languageDeleter({
    db,
    config,
    media: new MediaFileStore(await mediaStoreFor(config)),
    changed: () => {},
  })
  const done = await remove(language.isoCode, accept === undefined ? {} : { seen: accept })
  if (done === 'deleted') {
    await audited(db, 'Delete', language, words ? `Deleted for good. ${words}` : null)
    return answer([], true)
  }
  if (done === 'not-found') return { ...answer([]), language: null, accept: null }
  if (done === 'default') return answer([DEFAULT])
  if (done === 'in-use') return answer([FALLEN_BACK_TO])
  if ('refused' in done) return answer([done.refused])
  if ('heldBy' in done) return answer([languageHeldWords(name, done.heldBy)])
  return {
    ...answer([`What is in ${name} has changed.`]),
    language: { isoCode: language.isoCode, name, use: done.changed.use },
    accept: done.changed.seen,
  }
}
