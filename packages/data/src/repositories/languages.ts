/** Languages, keyed by ISO code. */
import { appendCacheInstruction } from '../cluster.ts'
import type { Db } from '../database.ts'
import { fromDbBool } from '../dialect.ts'
import { Locks } from '../locks.ts'
import { queuePagesForSearch } from '../search.ts'
import { searchesOutsideDatabase } from '../search-providers.ts'
import { languageUse, languageUseWords } from './language-use.ts'
import { filesNotNeeded, forgetFiles } from './media-access.ts'
import { dropMediaLanguage } from './media-language-removal.ts'

export interface LanguageModel {
  isoCode: string
  cultureName: string
  isDefault: boolean
  isMandatory: boolean
  fallbackIsoCode: string | null
}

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
    // Media missing from a language is shown as in the default.
    if (language.isDefault && known && !known.isDefault)
      await appendCacheInstruction(this.#db, { kind: 'content', payload: { types: true } })
    if (!known) await this.#searchedInOthers()
    return (await this.byIso(language.isoCode)) as LanguageModel
  }

  /** Why one may not be deleted, said by what uses it; undefined where nothing does. */
  async usedBy(isoCode: string): Promise<string | undefined> {
    const language = await this.byIso(isoCode)
    if (!language) return undefined
    const row = await this.#db.q
      .selectFrom('language')
      .select('id')
      .where('iso_code', '=', language.isoCode)
      .executeTakeFirstOrThrow()
    return languageUseWords(language.cultureName, await languageUse(this.#db, Number(row.id)))
  }

  /** A provider outside the database keeps invariant pages in each of the site's languages (story 596). */
  async #searchedInOthers(): Promise<void> {
    if (searchesOutsideDatabase(this.#db)) await queuePagesForSearch(this.#db)
  }

  /**
   * Never the default, one another language falls back to, or one anything uses. What media kept
   * in it, of a type that no longer varies, goes with it; `files` is where its files are.
   */
  async delete(
    isoCode: string,
    files?: { remove(src: string): Promise<void> },
  ): Promise<'deleted' | 'default' | 'in-use' | 'not-found' | { refused: string }> {
    const language = await this.byIso(isoCode)
    if (!language) return 'not-found'
    if (language.isDefault) return 'default'
    if ((await this.all()).some((l) => l.fallbackIsoCode === language.isoCode)) return 'in-use'
    const gone = await this.#db.locks.withLock(Locks.MediaTree, () =>
      this.#db.transaction(async (tx) => {
        const row = await tx.q
          .selectFrom('language')
          .select('id')
          .where('iso_code', '=', language.isoCode)
          .executeTakeFirstOrThrow()
        const id = Number(row.id)
        const refused = await new LanguageRepository(tx).usedBy(language.isoCode)
        if (refused) return { refused }
        const held = await dropMediaLanguage(tx, id)
        // Empty translations, saved with the words they are of.
        await tx.q.deleteFrom('dictionary_text').where('language_id', '=', id).execute()
        await tx.q.deleteFrom('language').where('id', '=', id).execute()
        if (held.nodeIds.length > 0)
          await appendCacheInstruction(tx, { kind: 'content', payload: { types: true } })
        return held
      }),
    )
    if ('refused' in gone) return gone
    if (files && gone.files.length > 0) {
      const unneeded = await filesNotNeeded(this.#db, gone.files, gone.nodeIds)
      for (const src of unneeded) await files.remove(src)
      await forgetFiles(this.#db, unneeded)
    }
    await this.#searchedInOthers()
    return 'deleted'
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
