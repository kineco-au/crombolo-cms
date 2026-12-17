/**
 * A stand-in for a Typesense server (story 596): enough of its API for `@crombolo/typesense`,
 * held to the same checks as the real one (`bun run docker:test:typesense`). Word forms are
 * a few endings, where the real one has a stemmer for each language.
 */
interface Field {
  name: string
  facet?: boolean
  index?: boolean
  locale?: string
  stem?: boolean
}
type Document = Record<string, unknown> & { id: string }
interface Held {
  name: string
  fields: Field[]
  documents: Map<string, Document>
}
interface Search {
  collection: string
  q: string
  query_by?: string
  query_by_weights?: string
  filter_by?: string
  facet_by?: string
  offset?: number
  limit?: number
  synonym_sets?: string
  highlight_start_tag?: string
  highlight_end_tag?: string
}
interface Synonym {
  id: string
  synonyms: string[]
  locale?: string
}

const STEMMED = new Set(['en', 'fr', 'da'])
const ENDINGS: Record<string, RegExp> = {
  en: /(ning|ing|ies|y|s)$/,
  fr: /(eons|er|aux|al)$/,
  da: /(erne|en)$/,
}

const fold = (text: string, locale: string) => {
  const low = text.normalize('NFC').toLowerCase()
  return locale === 'en' ? low.normalize('NFD').replace(/\p{M}+/gu, '') : low
}
const wordsOf = (text: string) => text.match(/[\p{L}\p{N}\p{M}]+/gu) ?? []
const stem = (word: string, locale: string) => {
  const cut = word.replace(ENDINGS[locale] ?? /$^/, '')
  return cut.length > 2 ? cut : word
}

function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++)
      next[j] = Math.min(
        (next[j - 1] as number) + 1,
        (row[j] as number) + 1,
        (row[j - 1] as number) + (a[i - 1] === b[j - 1] ? 0 : 1),
      )
    row = next
  }
  return row[b.length] as number
}

/** How much of `word` answers `asked`, or nothing. */
function matches(word: string, asked: string, locale: string, last: boolean, typos: boolean) {
  const here = fold(word, locale)
  if (here === asked) return word.length
  const stemmed = stem(asked, locale)
  if (stem(here, locale) === stemmed) return stemmed.length
  if (last && here.startsWith(asked)) return asked.length
  const allowed = asked.length >= 7 ? 2 : asked.length >= 4 ? 1 : 0
  return typos && distance(here, asked) <= allowed ? word.length : undefined
}

const valuesOf = (document: Document, field: string) => {
  const value = document[field]
  return (Array.isArray(value) ? value : value === undefined ? [] : [value]).map(String)
}

/** One clause: `field:=[…]`, `:!=[…]`, `:>=n`, `:<n`, or two of them as `(… || …)`. */
function keeps(document: Document, clause: string): boolean {
  if (clause.startsWith('('))
    return clause
      .slice(1, -1)
      .split(' || ')
      .some((part) => keeps(document, part))
  const [, field, op, given] = /^(\w+):(!=|>=|=|<)(.*)$/.exec(clause) ?? []
  if (!field || given === undefined) throw new Error(`Could not parse the filter: ${clause}`)
  const held = valuesOf(document, field)
  if (op === '>=') return held.some((value) => Number(value) >= Number(given))
  if (op === '<') return held.some((value) => Number(value) < Number(given))
  const wanted = given
    .replace(/^\[|\]$/g, '')
    .split(',')
    .map((value) => value.replaceAll('`', ''))
  const found = held.some((value) => wanted.includes(value))
  return op === '=' ? found : !found
}

const filtered = (held: Held, filter: string | undefined) =>
  [...held.documents.values()].filter(
    (document) => !filter || filter.split(' && ').every((clause) => keeps(document, clause)),
  )

export function typesenseStandIn(key = 'stand-in') {
  const collections = new Map<string, Held>()
  const aliases = new Map<string, string>()
  const synonyms = new Map<string, Synonym[]>()
  const state = { down: false, version: '30.2', requests: 0 }
  const named = (name: string) => collections.get(aliases.get(name) ?? name)

  function search(asked: Search): object {
    const held = named(asked.collection)
    if (!held) return { code: 404, error: 'Not found.' }
    const set = asked.synonym_sets ? synonyms.get(asked.synonym_sets) : []
    if (!set) return { code: 404, error: 'Synonym index not found' }
    const among = filtered(held, asked.filter_by)
    let hits = among.map((document) => ({ document, score: 0, snippets: [] as string[] }))
    if (asked.q !== '*') {
      const fields = (asked.query_by ?? '').split(',').map((name) => {
        const field = held.fields.find((each) => each.name === name)
        if (!field) throw new Error(`Could not find a field named \`${name}\` in the schema.`)
        return field
      })
      const weights = (asked.query_by_weights ?? '').split(',').map(Number)
      const locale = fields[0]?.locale || 'en'
      const typed = fold(asked.q, locale)
      const phrases = [
        typed,
        ...set
          .filter((group) => group.locale === locale && group.synonyms.includes(typed))
          .flatMap((group) => group.synonyms),
      ]
      const found = (typos: boolean) =>
        among.flatMap((document) => {
          const best = phrases.flatMap((phrase) => {
            const terms = phrase.split(' ')
            const marked = fields.map(() => '')
            let score = 0
            const every = terms.map((term, t) => {
              let any = false
              fields.forEach((field, f) => {
                const text = String(document[field.name] ?? '')
                for (const word of wordsOf(text)) {
                  const much = matches(word, term, locale, t === terms.length - 1, typos)
                  if (much === undefined) continue
                  any = true
                  score = Math.max(score, weights[f] ?? 0)
                  marked[f] +=
                    ` ${asked.highlight_start_tag}${word.slice(0, much)}${asked.highlight_end_tag}${word.slice(much)}`
                }
              })
              return any
            })
            return every.every(Boolean) ? [{ document, score, snippets: marked }] : []
          })
          return best.sort((a, b) => b.score - a.score).slice(0, 1)
        })
      hits = found(false)
      if (hits.length === 0) hits = found(true)
    }
    hits.sort((a, b) => b.score - a.score || Number(a.document.node) - Number(b.document.node))
    const facets = (asked.facet_by ?? '').split(',').filter(Boolean)
    for (const facet of facets)
      if (!held.fields.some((field) => field.name === facet))
        return { code: 404, error: `Could not find a facet field named \`${facet}\`.` }
    return {
      found: hits.length,
      hits: hits
        .slice(asked.offset ?? 0, (asked.offset ?? 0) + (asked.limit ?? 10))
        .map(({ document, score, snippets }) => ({
          document,
          text_match: score,
          highlights: snippets.filter(Boolean).map((snippet) => ({ snippet })),
        })),
      facet_counts: facets.map((field_name) => {
        const counted = new Map<string, number>()
        for (const { document } of hits)
          for (const value of valuesOf(document, field_name))
            counted.set(value, (counted.get(value) ?? 0) + 1)
        return {
          field_name,
          counts: [...counted]
            .map(([value, count]) => ({ value, count }))
            .sort((a, b) => b.count - a.count),
        }
      }),
    }
  }

  async function answer(request: Request): Promise<[number, unknown]> {
    const { pathname, searchParams } = new URL(request.url)
    const [kind, name = '', more, how] = pathname.slice(1).split('/')
    const at = `${request.method} ${kind}`
    if (kind === 'health') return [200, { ok: true }]
    if (request.headers.get('x-typesense-api-key') !== key)
      return [401, { message: 'Forbidden - a valid key must be sent.' }]
    if (kind === 'debug') return [200, { state: 1, version: state.version }]
    if (at === 'POST multi_search') {
      const { searches } = (await request.json()) as { searches: Search[] }
      return [200, { results: searches.map(search) }]
    }
    if (at === 'GET aliases' || at === 'DELETE aliases') {
      const target = aliases.get(name)
      if (!target) return [404, { message: 'Not Found' }]
      if (request.method === 'DELETE') aliases.delete(name)
      return [200, { name, collection_name: target }]
    }
    if (at === 'PUT aliases') {
      aliases.set(name, ((await request.json()) as { collection_name: string }).collection_name)
      return [200, {}]
    }
    if (at === 'PUT synonym_sets') {
      synonyms.set(name, ((await request.json()) as { items: Synonym[] }).items)
      return [200, {}]
    }
    if (at === 'GET synonym_sets') {
      const items = synonyms.get(name)
      return items ? [200, { name, items }] : [404, { message: 'Synonym set not found' }]
    }
    if (kind !== 'collections') return [404, { message: 'Not Found' }]
    if (!name && request.method === 'GET')
      return [200, [...collections.values()].map((held) => ({ name: held.name }))]
    if (!name) {
      const made = (await request.json()) as { name: string; fields: Field[] }
      collections.set(made.name, { ...made, documents: new Map() })
      return [201, made]
    }
    const held = named(name)
    if (!held) return [404, { message: 'Collection not found' }]
    if (more === 'documents' && how === 'import') {
      const lines = (await request.text()).split('\n').map((line) => JSON.parse(line) as Document)
      for (const document of lines) {
        held.documents.set(document.id, document)
        for (const field of Object.keys(document))
          if (field.startsWith('tags_') && !held.fields.some((each) => each.name === field))
            held.fields.push({ name: field, facet: true })
      }
      return [200, lines.map(() => JSON.stringify({ success: true })).join('\n')]
    }
    if (more === 'documents' && request.method === 'DELETE') {
      const gone = filtered(held, searchParams.get('filter_by') ?? '')
      for (const { id } of gone) held.documents.delete(id)
      return [200, { num_deleted: gone.length }]
    }
    if (request.method === 'PATCH') {
      const { fields } = (await request.json()) as { fields: Field[] }
      if (fields.some((field) => field.stem && !STEMMED.has(field.locale ?? '')))
        return [400, { message: 'The `locale` value is not supported for stem.' }]
      held.fields.push(...fields)
      return [200, { fields }]
    }
    if (request.method === 'DELETE') collections.delete(held.name)
    return [200, { name: held.name, num_documents: held.documents.size, fields: held.fields }]
  }

  const serve = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    state.requests++
    if (state.down) throw new Error('connect ECONNREFUSED')
    const [status, body] = await answer(new Request(input, init)).catch(
      (error: Error): [number, unknown] => [400, { message: error.message }],
    )
    return typeof body === 'string'
      ? new Response(body, { status })
      : Response.json(body, { status })
  }
  return { key, url: 'http://typesense.test', fetch: serve as typeof fetch, state, collections }
}
