/**
 * Words that mean the same in site search (story 596), and the sending of them to what
 * answers it. docs/search.md, "Synonyms".
 */
import { normaliseUuid, type SynonymGroup, searchWords } from '@crombolo/core'
import type { Db } from '../database.ts'
import { now } from '../query.ts'
import { searchProvidersOf } from '../search-providers.ts'
import { LanguageRepository } from './languages.ts'

/** A word as two are compared: case, accents and marks left out. Pure. */
export const synonymWord = (word: string): string =>
  searchWords(word.normalize('NFC').toLowerCase()).join(' ')

/** The group other than `id` that has `word`, if one does: a word is in one only. Pure. */
export const groupWith = <G extends SynonymGroup>(
  groups: readonly G[],
  word: string,
  id?: string,
): G | undefined => {
  const folded = synonymWord(word)
  return groups.find((g) => g.id !== id && g.words.some((w) => synonymWord(w) === folded))
}

export class SearchSynonymRepository {
  #db: Db

  constructor(db: Db) {
    this.#db = db
  }

  async all(): Promise<SynonymGroup[]> {
    const rows = await this.#db.q
      .selectFrom('search_synonym')
      .select(['key', 'culture', 'words'])
      .orderBy('key')
      .execute()
    return rows.map((row) => ({
      id: normaliseUuid(String(row.key)),
      words: JSON.parse(String(row.words)) as string[],
      culture: row.culture ?? null,
    }))
  }

  async put(group: SynonymGroup): Promise<void> {
    const values = { culture: group.culture, words: JSON.stringify(group.words) }
    await this.#db.q
      .insertInto('search_synonym')
      .values({ key: normaliseUuid(group.id), ...values })
      .onConflict((oc) => oc.column('key').doUpdateSet(values))
      .execute()
  }

  async remove(id: string): Promise<void> {
    await this.#db.q.deleteFrom('search_synonym').where('key', '=', normaliseUuid(id)).execute()
  }
}

const SENT_KEY = 'Crombolo.SynonymsSent'

/** The site's synonyms and languages, as a provider is given them. */
export async function synonymsToSend(
  db: Db,
): Promise<{ groups: SynonymGroup[]; cultures: string[] }> {
  const [groups, languages] = await Promise.all([
    new SearchSynonymRepository(db).all(),
    new LanguageRepository(db).all(),
  ])
  return { groups, cultures: languages.map((l) => l.isoCode).sort() }
}

/**
 * Gives Shared's synonyms to a provider that takes them, when they or the site's languages
 * differ from what it was last given, or whatever it was given with `again`. Answers whether
 * it was asked; throws when it fails, and the next call sends them again.
 */
export async function sendSynonyms(db: Db, options: { again?: boolean } = {}): Promise<boolean> {
  const { site } = searchProvidersOf(db)
  if (!site.synonyms) return false
  const { groups, cultures } = await synonymsToSend(db)
  const value = new Bun.CryptoHasher('sha256')
    .update(JSON.stringify([site.name, groups, cultures]))
    .digest('hex')
  if (!options.again) {
    const sent = await db.q
      .selectFrom('key_value')
      .select('value')
      .where('key', '=', SENT_KEY)
      .executeTakeFirst()
    if (sent?.value === value) return false
  }
  await site.synonyms(groups, cultures)
  await db.q
    .insertInto('key_value')
    .values({ key: SENT_KEY, value, update_date: now(db) })
    .onConflict((oc) => oc.column('key').doUpdateSet({ value, update_date: now(db) }))
    .execute()
  return true
}
