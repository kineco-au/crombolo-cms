/** Languages, keyed by ISO code. */
import { appendCacheInstruction } from '../cluster.ts'
import type { Db } from '../database.ts'
import { fromDbBool } from '../dialect.ts'
import { Locks } from '../locks.ts'
import { rowLock } from '../query.ts'
import { queuePagesForSearch } from '../search.ts'
import { searchesOutsideDatabase } from '../search-providers.ts'
import { dropLanguage } from './language-removal.ts'
import {
  type LanguageHeldBy,
  type LanguageUse,
  languageHeldBy,
  languageHeldWords,
  languageHoldings,
  languageUseWords,
} from './language-use.ts'

export interface LanguageModel {
  isoCode: string
  cultureName: string
  isDefault: boolean
  isMandatory: boolean
  fallbackIsoCode: string | null
}

/** What deleting a language takes with it, for whoever is asked. */
export interface LanguageDeletion {
  language: LanguageModel
  use: LanguageUse
  /** Sent back to confirm it: another, once anything it stands for has changed. */
  seen: string
  heldBy: LanguageHeldBy[]
}

export type LanguageDeleted =
  | 'deleted'
  | 'default'
  | 'in-use'
  | 'not-found'
  /** Used, and nobody confirmed it. */
  | { refused: string }
  /** Confirmed, and not what is there now. */
  | { changed: LanguageDeletion }
  | { heldBy: LanguageHeldBy[] }

export class LanguageRepository {
  #db: Db
  constructor(db: Db) {
    this.#db = db
  }

  async all(): Promise<LanguageModel[]> {
    const rows = await this.#db.q
      .selectFrom('language as l')
      .leftJoin('language as f', 'f.id', 'l.fallback_language_id')
      .select([
        'l.iso_code',
        'l.culture_name',
        'l.is_default',
        'l.is_mandatory',
        'f.iso_code as fallback',
      ])
      .orderBy('l.id')
      .execute()
    return rows.map((row) => ({
      isoCode: String(row.iso_code),
      cultureName: String(row.culture_name),
      isDefault: fromDbBool(row.is_default),
      isMandatory: fromDbBool(row.is_mandatory),
      fallbackIsoCode: (row.fallback as string | null) ?? null,
    }))
  }

  async byIso(isoCode: string): Promise<LanguageModel | undefined> {
    return (await this.all()).find((l) => l.isoCode.toLowerCase() === isoCode.toLowerCase())
  }

  /** Saves one language; making it the default unmakes the previous one. */
  async save(language: LanguageModel): Promise<LanguageModel> {
    const bool = (v: boolean) => this.#db.dialect.boolValue(v)
    const known = await this.byIso(language.isoCode)
    if (language.isDefault)
      await this.#db.q
        .updateTable('language')
        .set({ is_default: bool(false) })
        .where('iso_code', '<>', language.isoCode)
        .execute()
    await this.upsertAll([language])
    // Each server keeps the languages with its content, and media missing from one is shown in the default.
    if (!known || JSON.stringify(known) !== JSON.stringify(language))
      await appendCacheInstruction(this.#db, { kind: 'content', payload: { types: true } })
    if (!known) await this.#searchedInOthers()
    return (await this.byIso(language.isoCode)) as LanguageModel
  }

  async #row(isoCode: string, mode?: 'update') {
    const row = await this.#db.q
      .selectFrom('language')
      .select('id')
      .where('iso_code', '=', isoCode)
      .$if(mode !== undefined, (q) => q.$call(rowLock(this.#db, 'update')))
      .executeTakeFirst()
    return row && { id: Number(row.id), isoCode }
  }

  /**
   * What would go with one, and what keeps it from going; undefined for no such language.
   * `lock` keeps anything else from being written in it until the transaction ends.
   */
  async deletion(
    isoCode: string,
    options: { lock?: boolean } = {},
  ): Promise<LanguageDeletion | undefined> {
    const language = await this.byIso(isoCode)
    const row = language && (await this.#row(language.isoCode, options.lock ? 'update' : undefined))
    if (!row) return undefined
    const { use, seen } = await languageHoldings(this.#db, row.id)
    return { language, use, seen, heldBy: await languageHeldBy(this.#db, row) }
  }

  /**
   * Deletes one with all it holds, on the caller's transaction and under its locks: what may not
   * go is the caller's to refuse. Answers the files to remove once that is committed.
   */
  async drop(isoCode: string): Promise<string[]> {
    const language = await this.byIso(isoCode)
    const row = language && (await this.#row(language.isoCode, 'update'))
    if (!row) return []
    await this.#db.q
      .updateTable('language')
      .set({ fallback_language_id: null })
      .where('fallback_language_id', '=', row.id)
      .execute()
    const held = await languageHoldings(this.#db, row.id)
    await dropLanguage(this.#db, row, held)
    await appendCacheInstruction(this.#db, { kind: 'content', payload: { types: true } })
    await this.#searchedInOthers()
    return held.files
  }

  /** A provider outside the database keeps invariant pages in each of the site's languages (story 596). */
  async #searchedInOthers(): Promise<void> {
    if (searchesOutsideDatabase(this.#db)) await queuePagesForSearch(this.#db)
  }

  /**
   * Never the default or one another language falls back to. One in use goes with all it holds,
   * for good, only where `seen` is what `deletion` answered and still stands; `files` is where
   * the files that go with it are, and `left` is told of one that could not be removed.
   */
  async delete(
    isoCode: string,
    options: {
      files?: { remove(src: string): Promise<void> }
      seen?: string
      left?: (src: string, error: unknown) => void
    } = {},
  ): Promise<LanguageDeleted> {
    const gone = await this.#underLocks(() =>
      this.#db.transaction(async (tx) => {
        const languages = new LanguageRepository(tx)
        const language = await languages.byIso(isoCode)
        // Locked, so nothing else can be written in it until this ends.
        const row = language && (await languages.#row(language.isoCode, 'update'))
        if (!row) return 'not-found'
        if (language.isDefault) return 'default'
        if ((await languages.all()).some((l) => l.fallbackIsoCode === language.isoCode))
          return 'in-use'
        const held = await languageHoldings(tx, row.id)
        const refused = languageUseWords(language.cultureName, held.use)
        if (refused && options.seen === undefined) return { refused }
        const heldBy = await languageHeldBy(tx, row)
        if (heldBy.length > 0)
          return options.seen === undefined
            ? { refused: languageHeldWords(language.cultureName) }
            : { heldBy }
        if (refused && options.seen !== held.seen)
          return { changed: { language, use: held.use, seen: held.seen, heldBy } }
        const { nodeIds } = await dropLanguage(tx, row, held)
        if (refused || nodeIds.length > 0)
          await appendCacheInstruction(tx, { kind: 'content', payload: { types: true } })
        return { files: held.files }
      }),
    )
    if (typeof gone === 'string' || !('files' in gone) || !gone.files) return gone
    await this.#searchedInOthers()
    for (const src of options.files ? gone.files : [])
      await options.files?.remove(src).catch((error) => options.left?.(src, error))
    return 'deleted'
  }

  /** Every lock a write to Main or a workspace takes, in the order they are taken in. */
  #underLocks<T>(work: () => Promise<T>): Promise<T> {
    const { locks } = this.#db
    return locks.withLock(Locks.Schema, () =>
      locks.withLock(Locks.MediaTree, () => locks.withLock(Locks.ContentTree, work)),
    )
  }

  /** Inserts or updates by ISO code; fallbacks are resolved after every row exists. */
  async upsertAll(
    languages: readonly LanguageModel[],
  ): Promise<{ created: number; updated: number }> {
    let created = 0
    let updated = 0
    const bool = (v: boolean) => this.#db.dialect.boolValue(v)
    for (const language of languages) {
      const existing = await this.#db.q
        .selectFrom('language')
        .select('id')
        .where('iso_code', '=', language.isoCode)
        .execute()
      if (existing[0]) {
        await this.#db.q
          .updateTable('language')
          .set({
            culture_name: language.cultureName,
            is_default: bool(language.isDefault),
            is_mandatory: bool(language.isMandatory),
          })
          .where('id', '=', Number(existing[0].id))
          .execute()
        updated += 1
      } else {
        await this.#db.q
          .insertInto('language')
          .values({
            iso_code: language.isoCode,
            culture_name: language.cultureName,
            is_default: bool(language.isDefault),
            is_mandatory: bool(language.isMandatory),
          })
          .execute()
        created += 1
      }
    }
    for (const language of languages) {
      const fallback = language.fallbackIsoCode
        ? await this.#db.q
            .selectFrom('language')
            .select('id')
            .where('iso_code', '=', language.fallbackIsoCode)
            .execute()
        : []
      await this.#db.q
        .updateTable('language')
        .set({ fallback_language_id: fallback[0] ? Number(fallback[0].id) : null })
        .where('iso_code', '=', language.isoCode)
        .execute()
    }
    return { created, updated }
  }
}
