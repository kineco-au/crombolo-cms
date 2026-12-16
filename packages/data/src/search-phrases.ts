/**
 * What visitors search for (story 603): a count for each phrase, language and day, and
 * nothing of who searched. docs/search.md, "What visitors search for".
 */
import type { Db } from './database.ts'
import { sql } from './query.ts'
import { inChunks } from './read-ahead.ts'
import { escapeLike } from './search-text.ts'

/** The longest phrase kept, in characters. */
export const PHRASE_LENGTH = 100

/** The most phrases kept for a day; the rest are only counted. */
export const PHRASES_A_DAY = 5_000

/** The phrase the rest of a day's searches are counted under, which no search can have. */
const THE_REST = ''

/** A phrase as it was typed, and as it is grouped by. */
export interface SearchPhrase {
  typed: string
  folded: string
}

const LONG_NUMBER = /\d{7,}/
const EMAIL = /\S@\S/

const cut = (text: string) => [...text].slice(0, PHRASE_LENGTH).join('').trim()

/**
 * What is kept of a search, or undefined where nothing may be: what looks like an e-mail
 * address, or holds seven digits or more however they are spaced. Judged before it is cut. Pure.
 */
export function searchPhrase(text: string): SearchPhrase | undefined {
  const typed = text
    .normalize('NFKC')
    .replace(/[\p{C}\s]+/gu, ' ')
    .trim()
  if (!typed || EMAIL.test(typed)) return undefined
  if (LONG_NUMBER.test(typed.replace(/\p{Nd}/gu, '0').replace(/[\s.()/+\p{Pd}]/gu, '')))
    return undefined
  const folded = cut(typed.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase())
  return folded ? { typed: cut(typed), folded } : undefined
}

/** Searches for one phrase in one language on one day. */
export interface CountedPhrase extends SearchPhrase {
  /** `2026-12-16`, in UTC. */
  day: string
  culture: string
  searched: number
  /** How many pages it last found. */
  results: number
  nothing: number
  /** Of `nothing`, those with a filter on. */
  nothingFiltered: number
}

/**
 * Adds counts to those already kept, so several servers make one count. Past
 * `PHRASES_A_DAY` a phrase the day does not have yet joins the rest. `rest` is how many
 * more were counted for a day with no phrase kept.
 */
export async function addSearchPhrases(
  db: Db,
  phrases: readonly CountedPhrase[],
  rest: ReadonlyMap<string, number> = new Map(),
  most = PHRASES_A_DAY,
): Promise<void> {
  const days = new Map<string, CountedPhrase[]>()
  for (const day of rest.keys()) days.set(day, [])
  for (const phrase of phrases) {
    const of = days.get(phrase.day)
    if (of) of.push(phrase)
    else days.set(phrase.day, [phrase])
  }
  await db.transaction(async (tx) => {
    for (const day of [...days.keys()].sort()) {
      const asked = days.get(day) ?? []
      const held = new Set<string>()
      for (const some of inChunks(new Set(asked.map((p) => p.folded))))
        for (const row of await tx.q
          .selectFrom('site_search_phrase')
          .select(['culture', 'phrase'])
          .where('day', '=', day)
          .where('phrase', 'in', some)
          .execute())
          held.add(`${row.culture}\n${row.phrase}`)
      const kept = await tx.q
        .selectFrom('site_search_phrase')
        .select((eb) => eb.fn.countAll().as('n'))
        .where('day', '=', day)
        .where('phrase', '<>', THE_REST)
        .executeTakeFirst()
      let room = most - Number(kept?.n ?? 0)
      let others = rest.get(day) ?? 0
      const rows = []
      for (const p of asked) {
        if (!held.has(`${p.culture}\n${p.folded}`) && room-- <= 0) {
          others += p.searched
          continue
        }
        rows.push({
          day,
          culture: p.culture,
          phrase: p.folded,
          typed: p.typed,
          searched: p.searched,
          results: p.results,
          nothing: p.nothing,
          nothing_filtered: p.nothingFiltered,
        })
      }
      if (others > 0)
        rows.push({
          day,
          culture: '',
          phrase: THE_REST,
          typed: '',
          searched: others,
          results: 0,
          nothing: 0,
          nothing_filtered: 0,
        })
      // One order for every server, so two writing at once never wait on each other's rows.
      rows.sort((a, b) => (`${a.phrase}\n${a.culture}` < `${b.phrase}\n${b.culture}` ? -1 : 1))
      for (let from = 0; from < rows.length; from += 100)
        await tx.q
          .insertInto('site_search_phrase')
          .values(rows.slice(from, from + 100))
          .onConflict((oc) =>
            oc.columns(['day', 'culture', 'phrase']).doUpdateSet((eb) => ({
              typed: eb.ref('excluded.typed'),
              searched: eb('site_search_phrase.searched', '+', eb.ref('excluded.searched')),
              results: eb.ref('excluded.results'),
              nothing: eb('site_search_phrase.nothing', '+', eb.ref('excluded.nothing')),
              nothing_filtered: eb(
                'site_search_phrase.nothing_filtered',
                '+',
                eb.ref('excluded.nothing_filtered'),
              ),
            })),
          )
          .execute()
    }
  })
}

export interface SearchPhraseQuery {
  /** The first and last day, `2026-12-16`, each included. */
  from: string
  to: string
  culture?: string
  /** Only those that found nothing when last searched for. */
  nothing?: boolean
  /** Only those with these words in them. */
  text?: string
  skip: number
  take: number
}

export interface SearchedFor {
  phrase: string
  culture: string
  times: number
  /** How many pages it last found. */
  results: number
  /** It last found nothing, and never without a filter on. */
  filtered: boolean
}

export interface SearchedForList {
  /** How many phrases match, and how many searches they come to. */
  total: number
  searches: number
  /** Searches past what a day keeps, whose words were not. */
  others: number
  /** Every language searched in, over the same days. */
  cultures: string[]
  items: SearchedFor[]
}

/** The phrases searched for over some days, most first. */
export async function searchedFor(db: Db, query: SearchPhraseQuery): Promise<SearchedForList> {
  const text = query.text
    ? cut(query.text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase())
    : ''
  const within = () =>
    db.q
      .selectFrom('site_search_phrase')
      .where('day', '>=', query.from)
      .where('day', '<=', query.to)
  const summed = within()
    .where('phrase', '<>', THE_REST)
    .$if(query.culture !== undefined, (q) => q.where('culture', '=', query.culture ?? ''))
    .$if(text !== '', (q) =>
      q.where(sql<boolean>`phrase LIKE ${`%${escapeLike(text)}%`} ESCAPE '\\'`),
    )
    .select((eb) => [
      'culture',
      'phrase',
      eb.fn.sum('searched').as('times'),
      eb.fn.sum('nothing').as('nothing'),
      eb.fn.sum('nothing_filtered').as('nothing_filtered'),
      eb.fn.max('day').as('day'),
    ])
    .groupBy(['culture', 'phrase'])
  const found = db.q
    .selectFrom(summed.as('s'))
    .innerJoin('site_search_phrase as last', (join) =>
      join
        .onRef('last.day', '=', 's.day')
        .onRef('last.culture', '=', 's.culture')
        .onRef('last.phrase', '=', 's.phrase'),
    )
    .$if(query.nothing === true, (q) => q.where('last.results', '=', 0))
  const [totals, items, rest, cultures] = [
    await found
      .select((eb) => [eb.fn.countAll().as('total'), eb.fn.sum('s.times').as('searches')])
      .executeTakeFirst(),
    await found
      .select([
        'last.typed',
        'last.results',
        's.culture',
        's.times',
        's.nothing',
        's.nothing_filtered',
      ])
      .orderBy('s.times', 'desc')
      .orderBy('s.phrase')
      .orderBy('s.culture')
      .limit(query.take)
      .offset(query.skip)
      .execute(),
    await within()
      .where('phrase', '=', THE_REST)
      .select((eb) => eb.fn.sum('searched').as('n'))
      .executeTakeFirst(),
    await within()
      .where('phrase', '<>', THE_REST)
      .select('culture')
      .distinct()
      .orderBy('culture')
      .execute(),
  ]
  return {
    total: Number(totals?.total ?? 0),
    searches: Number(totals?.searches ?? 0),
    others: Number(rest?.n ?? 0),
    cultures: cultures.map((row) => row.culture),
    items: items.map((row) => ({
      phrase: row.typed,
      culture: row.culture,
      times: Number(row.times),
      results: Number(row.results),
      filtered: Number(row.results) === 0 && Number(row.nothing) === Number(row.nothing_filtered),
    })),
  }
}

/** Removes the days before `day`, or every one, and answers how many searches they counted. */
export async function removeSearchPhrases(db: Db, before?: string): Promise<number> {
  return db.transaction(async (tx) => {
    const counted = await tx.q
      .selectFrom('site_search_phrase')
      .select((eb) => eb.fn.sum('searched').as('n'))
      .$if(before !== undefined, (q) => q.where('day', '<', before ?? ''))
      .executeTakeFirst()
    await tx.q
      .deleteFrom('site_search_phrase')
      .$if(before !== undefined, (q) => q.where('day', '<', before ?? ''))
      .execute()
    return Number(counted?.n ?? 0)
  })
}
