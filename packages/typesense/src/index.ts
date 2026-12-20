/**
 * Site search by a Typesense server the site runs (story 596): typos, word forms, synonyms and
 * counts. Two aliases name the collections a site has there: the one searches are answered
 * from, and one being filled to take its place. docs/search.md, "Typesense".
 */
import {
  type SiteSearchPage,
  type SiteSearchProvider,
  type SiteSearchRejection,
  SiteSearchUnavailable,
} from '@crombolo/core'
import { TypesenseClient, type TypesenseConnection } from './client.ts'
import { documentsOf, FIELDS, fieldsOf, type HeldDocument, storedOf } from './documents.ts'
import { answerOf, searchesFor, wantsFields } from './query.ts'
import { type SynonymItem, synonymDifference, synonymItems } from './synonyms.ts'

export interface TypesenseOptions extends TypesenseConnection {
  /** What this site's pages are kept under, where several share a server. Default `crombolo`. */
  collection?: string
}

/** The first version synonyms are sets of their own in. */
const OLDEST = 30
const FIELDS_KEPT_MS = 30_000
const MOST_BYTES = 4 * 1024 * 1024

interface Collection {
  name: string
  num_documents: number
  fields: Array<{ name: string }>
}

type Results = { results: Array<Parameters<typeof answerOf>[1][number] & { error?: string }> }

type StoredResults = { results: Array<{ hits?: Array<{ document: HeldDocument }> }> }

export function typesenseSiteSearch(options: TypesenseOptions): SiteSearchProvider {
  const collection = options.collection ?? 'crombolo'
  if (!/^[a-z0-9][a-z0-9_-]*$/i.test(collection))
    throw new Error(
      `Typesense's collection "${collection}" is letters, digits, dashes and underscores.`,
    )
  const client = new TypesenseClient(options)
  const filling = `${collection}-filling`
  const prefix = `${collection}__`
  const known = new Map<string, { at: number; fields: Set<string> }>()

  const aliased = async (alias: string) =>
    (await client.find<{ collection_name: string }>(`/aliases/${alias}`))?.collection_name
  const point = (alias: string, name: string) =>
    client.must('PUT', `/aliases/${alias}`, { collection_name: name })
  const drop = async (name: string) => {
    known.delete(name)
    await client.drop(`/collections/${name}`)
  }

  /** The fields a collection has, read again when too old to trust; undefined when it is gone. */
  async function fieldsHeld(name: string, keptMs = FIELDS_KEPT_MS) {
    const kept = known.get(name)
    if (kept && Date.now() - kept.at < keptMs) return kept.fields
    const found = await client.find<Collection>(`/collections/${name}`)
    if (!found) {
      known.delete(name)
      return undefined
    }
    const fields = new Set(found.fields.map((field) => field.name))
    known.set(name, { at: Date.now(), fields })
    return fields
  }

  async function create(): Promise<string> {
    const name = `${prefix}${Date.now().toString(36)}${crypto.randomUUID().slice(0, 4)}`
    await client.must('POST', '/collections', { name, fields: FIELDS })
    return name
  }

  /** Drops this site's collections that nothing names: those an index before left behind. */
  async function sweep(keep: ReadonlyArray<string | undefined>): Promise<void> {
    const all = await client.must<Collection[]>('GET', '/collections?exclude_fields=fields')
    for (const { name } of all)
      if (name.startsWith(prefix) && !keep.includes(name)) await drop(name)
  }

  /** Adds a language's fields, with its word forms where Typesense has them. */
  async function addLanguage(name: string, language: string): Promise<void> {
    const add = (stem: boolean) =>
      client.ask<{ message?: string }>('PATCH', `/collections/${name}`, {
        fields: fieldsOf(language).map((field) => ({
          name: field,
          type: 'string',
          optional: true,
          locale: language,
          stem,
        })),
      })
    const stemmed = await add(true)
    const answer = stemmed.status === 400 ? await add(false) : stemmed
    if (answer.status >= 300 && !(await fieldsHeld(name, 0))?.has(`name_${language}`))
      throw new SiteSearchUnavailable(
        `Typesense could not add ${language}: ${answer.body.message ?? answer.status}`,
      )
    known.delete(name)
  }

  async function writeTo(
    name: string,
    pages: readonly SiteSearchPage[],
  ): Promise<SiteSearchRejection[]> {
    const documents = pages.flatMap(documentsOf)
    for (const language of new Set(documents.flatMap((document) => document.languages)))
      if (!(await fieldsHeld(name))?.has(`name_${language}`)) await addLanguage(name, language)
    const refused = new Map<number, string>()
    const send = async (some: typeof documents) => {
      if (some.length === 0) return
      const lines = await client.lines(
        `/collections/${name}/documents/import?action=upsert`,
        some.map((document) => document.json),
      )
      for (const [i, line] of lines.entries())
        if (!line.success) refused.set(some[i]?.node as number, line.error ?? 'refused')
    }
    let batch: typeof documents = []
    let bytes = 0
    for (const document of documents) {
      if (bytes + document.json.length > MOST_BYTES) {
        await send(batch)
        batch = []
        bytes = 0
      }
      batch.push(document)
      bytes += document.json.length
    }
    await send(batch)
    // A language taken down, or a page with nothing to find now.
    const kept = documents.filter((document) => !refused.has(document.node))
    const filter = [
      `node:=[${pages.map((page) => page.item.id).join(',')}]`,
      ...(kept.length > 0 ? [`id:!=[${kept.map((document) => document.id).join(',')}]`] : []),
    ].join(' && ')
    await client.must(
      'DELETE',
      `/collections/${name}/documents?filter_by=${encodeURIComponent(filter)}`,
    )
    return [...refused].map(([id, error]) => ({ id, error }))
  }

  async function writeAll(pages: readonly SiteSearchPage[]): Promise<SiteSearchRejection[]> {
    if (pages.length === 0) return []
    const targets: string[] = []
    for (const alias of [collection, filling]) {
      const name = await aliased(alias)
      // An alias can outlive its collection, on a server that lost what it held.
      if (name && !targets.includes(name) && (await fieldsHeld(name))) targets.push(name)
    }
    if (targets.length === 0)
      throw new SiteSearchUnavailable('Typesense has no index for this site yet.')
    const refused = new Map<number, SiteSearchRejection>()
    for (const name of targets)
      for (const rejection of await writeTo(name, pages)) refused.set(rejection.id, rejection)
    return [...refused.values()]
  }

  async function writeOne(page: SiteSearchPage): Promise<void> {
    const [refused] = await writeAll([page])
    if (refused) throw new Error(`Typesense refused the page: ${refused.error}`)
  }

  /** Whether the server has a set of synonyms for this site; asked once it was found without. */
  let synonymsKnown = true

  return {
    name: 'Typesense',
    missing: () => (options.key?.trim() ? undefined : 'Search needs an API key'),
    filters: ['tags', 'published'],
    counts: true,
    countsPublished: true,
    writeAll,
    write: (item, entries) => writeOne({ item, entries }),
    async remove(item) {
      await writeOne({
        item: { ...item, contentTypeAlias: '', path: [], trashed: true },
        entries: [],
      })
    },
    async query(query, asked) {
      const ask = async (keptMs?: number) => {
        let fields = await fieldsHeld(collection, keptMs)
        if (fields && wantsFields(asked, fields)) fields = await fieldsHeld(collection, 0)
        if (!fields) throw new SiteSearchUnavailable('Typesense is being filled.')
        const searches = searchesFor(
          collection,
          query,
          asked,
          fields,
          synonymsKnown ? collection : undefined,
        )
        if (!searches) return []
        return (await client.must<Results>('POST', '/multi_search', { searches })).results
      }
      let results = await ask()
      let error = results.find((result) => result.error)?.error
      if (error) {
        if (/synonym/i.test(error)) synonymsKnown = false
        results = await ask(0)
        error = results.find((result) => result.error)?.error
      }
      if (error) throw new SiteSearchUnavailable(`Typesense could not search: ${error}`)
      return answerOf(asked, results)
    },
    async stored(item) {
      const { results } = await client.must<StoredResults>('POST', '/multi_search', {
        searches: [
          {
            collection,
            q: '*',
            filter_by: `node:=${item.id}`,
            include_fields: 'culture,text,published,tags_*',
            limit: 250,
          },
        ],
      })
      return storedOf((results[0]?.hits ?? []).map((hit) => hit.document))
    },
    async stats() {
      const { results } = await client.must<Results>('POST', '/multi_search', {
        searches: [{ collection, q: '*', filter_by: 'first:=true', limit: 0 }],
      })
      return { documentCount: results[0]?.found ?? 0 }
    },
    async health() {
      const ok = await client.ask<{ ok?: boolean }>('GET', '/health')
      if (!ok.body.ok) return { ok: false, detail: 'Typesense says it is not well.' }
      const { status, body } = await client.ask<{ version?: string }>('GET', '/debug')
      const version = Number.parseInt(body.version ?? '', 10)
      if (status === 200 && version < OLDEST)
        return {
          ok: false,
          detail: `Typesense ${body.version} is too old: ${OLDEST} or later is needed.`,
        }
      // A key kept to collections may not ask the version, so it is tried on one.
      await client.find(`/collections/${collection}`)
      return { ok: true }
    },
    async prepared() {
      if (await fieldsHeld(collection, 0)) return 'ready'
      return (await fieldsHeld(filling, 0)) ? 'filling' : 'missing'
    },
    async refill() {
      const name = await create()
      await point(filling, name)
      known.delete(filling)
      await sweep([name, await aliased(collection)])
    },
    async filled() {
      const name = await aliased(filling)
      if (!name) return
      await point(collection, name)
      await client.drop(`/aliases/${filling}`)
      known.clear()
      await sweep([name])
    },
    async clear() {
      const name = await create()
      await point(collection, name)
      await client.drop(`/aliases/${filling}`)
      known.clear()
      await sweep([name])
    },
    async synonyms(groups, cultures) {
      await client.must('PUT', `/synonym_sets/${collection}`, {
        items: synonymItems(groups, cultures),
      })
      synonymsKnown = true
    },
    async synonymsDiffer(groups, cultures) {
      const held = await client.find<{ items: SynonymItem[] }>(`/synonym_sets/${collection}`)
      return synonymDifference(synonymItems(groups, cultures), held?.items ?? [])
    },
  }
}
