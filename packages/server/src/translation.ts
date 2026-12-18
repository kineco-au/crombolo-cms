/**
 * Pages sent for translation (story 585): which languages are behind their source, the jobs
 * sent, and what comes back, put into a workspace for review. Everything that sends or takes a
 * job goes through here: the back office and the remote protocol. docs/translation.md.
 */
import {
  hasCultureAccess,
  hasSection,
  mayDocumentAt,
  type Principal,
} from '@crombolo/api-management/domain'
import {
  applyTranslation,
  blockTypesIn,
  type DocumentOperations,
  deniedPropertyWrite,
  sourceHash,
  type TranslatableProperty,
  type TranslationUnit,
  type TypeProperties,
  translationUnits,
  unitsBehind,
  writesEveryProperty,
} from '@crombolo/content'
import {
  DocumentPermissions as D,
  type DocumentAggregate,
  normaliseUuid,
  ObjectTypes,
} from '@crombolo/core'
import {
  ContentTypeRepository,
  DataTypeRepository,
  type Db,
  DictionaryRepository,
  DocumentRepository,
  type DocumentRepositoryOptions,
  describeRefFailure,
  LanguageRepository,
  resolveNodeRef,
  type SentUnit,
  type TranslationItemKind,
  type TranslationJob,
  type TranslationJobItem,
  type TranslationProblem,
  TranslationRepository,
  WORDS_UNIT,
  type Workspace,
  WorkspaceRepository,
} from '@crombolo/data'
import { readXliff, writeXliff, XliffRefused, xliffJobs } from '@crombolo/transfer'
import { createNodeLookup } from './access.ts'
import { recordAudit } from './adapters/audit.ts'
import { translateWorkspaceDictionary } from './adapters/workspace-dictionary.ts'

const MAX_ITEMS = 2000

export class TranslationRefusal extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export interface LanguageStatus {
  language: string
  name: string
  /** `none`: no text of it is recorded as translated from the source. */
  state: 'current' | 'behind' | 'none'
  /** Whether the page has this language at all. */
  exists: boolean
  source: string
  /** What changed in the source since: each text's place, and whether it is new. */
  behind: Array<{ label: string; change: 'new' | 'changed' }>
  /** The job it is out with, where there is one, and whether the source changed since it was sent. */
  job: { id: string; name: string; sourceChanged: boolean } | null
  /** Whether the person asking works in this language. */
  mayEdit: boolean
}

export interface PageTranslations {
  page: { key: string; name: string }
  source: string
  /** Whether the site takes jobs: it needs workspaces, and content that can be changed. */
  maySend: boolean
  /** Whether a language can be marked up to date here. */
  mayMark: boolean
  languages: LanguageStatus[]
}

export interface JobList {
  source: string
  maySend: boolean
  /** What can be translated into, and whether the person asking works in it. */
  languages: Array<{ isoCode: string; name: string; mayEdit: boolean }>
  items: JobView[]
}

export interface JobView {
  id: string
  name: string
  source: string
  language: string
  languageName: string
  state: TranslationJob['state']
  sentBy: { key: string; name: string }
  sentAt: string
  closedAt: string | null
  workspace: { key: string; name: string } | null
  items: Array<{ kind: TranslationItemKind; key: string; name: string }>
}

export interface JobDetail extends Omit<JobView, 'items'> {
  items: Array<{
    kind: TranslationItemKind
    key: string
    name: string
    texts: number
    returned: number
    /** Whether the source says something else since it was sent. */
    sourceChanged: boolean
    problems: TranslationProblem[]
  }>
}

export interface SendRequest {
  pages: string[]
  descendants: boolean
  dictionary: string[]
  allDictionary: boolean
  to: string[]
  from?: string
  all: boolean
  name?: string
}

export interface Sent {
  jobs: JobView[]
  /** What was asked for and not sent, and why. */
  skipped: Array<{ name: string; language: string; says: string }>
}

export interface TranslationOptions {
  db: Db
  repository: DocumentRepositoryOptions
  enabled: () => boolean
  locked: () => boolean
  documentsIn: (workspace: Workspace) => DocumentOperations
  /** Copies the schema files a workspace starts from. */
  snapshot: (workspaceId: number) => Promise<unknown>
}

export type Translations = ReturnType<typeof createTranslations>

const lower = (text: string) => text.toLowerCase()
const at = (key: string, language: string) => `${normaliseUuid(key)}|${lower(language)}`

export function createTranslations(options: TranslationOptions) {
  const { db, repository } = options
  const store = new TranslationRepository(db)
  const workspaces = new WorkspaceRepository(db)
  const documents = new DocumentRepository(db, repository)
  const lookup = createNodeLookup(db)
  const refuse = (status: number, message: string) => new TranslationRefusal(status, message)

  const languagesNow = () => new LanguageRepository(db).all()

  /** The properties of every type in some pages, read once each. */
  function typeReader(workspace?: Workspace) {
    const types = new ContentTypeRepository(db, {
      nodeState: repository.nodeState,
      ...(workspace ? { workspace } : {}),
    })
    const known = new Map<string, TranslatableProperty[]>()
    let editors: Promise<Map<string, string>> | undefined
    const editorOf = () => {
      editors ??= new DataTypeRepository(db, workspace ? { workspace } : {})
        .all()
        .then((all) => new Map(all.map((d) => [normaliseUuid(d.key), d.editorAlias])))
      return editors
    }
    return async (pages: readonly DocumentAggregate[]): Promise<TypeProperties> => {
      const wanted = new Set<string>()
      for (const page of pages) {
        wanted.add(normaliseUuid(page.contentTypeKey))
        for (const { value } of page.values) blockTypesIn(value, wanted)
      }
      const editor = await editorOf()
      for (const key of wanted)
        if (!known.has(key))
          known.set(
            key,
            (await types.resolveProperties(key))
              .filter((p) => !p.pending)
              .map((p) => ({
                alias: p.alias,
                name: p.name,
                variesByCulture: p.variesByCulture,
                editorAlias: editor.get(normaliseUuid(p.dataTypeKey)) ?? '',
              })),
          )
      return (key) => known.get(normaliseUuid(key)) ?? []
    }
  }

  const nameIn = (page: DocumentAggregate, culture: string) =>
    (
      page.variants.find((v) => v.culture && lower(v.culture) === lower(culture) && v.name) ??
      page.variants.find((v) => v.name)
    )?.name ?? page.key

  async function mayOnPage(principal: Principal, key: string, verb: string): Promise<boolean> {
    if (!hasSection(principal, 'content')) return false
    const found = (await lookup.documents([key])).get(normaliseUuid(key))
    return !!found && !found.trashed && mayDocumentAt(principal, found.chain, [verb])
  }
  const mayWords = (principal: Principal) =>
    hasSection(principal, 'translation') || hasSection(principal, 'settings')

  async function pageNamed(principal: Principal, ref: string): Promise<DocumentAggregate> {
    const found = await resolveNodeRef(db, [ObjectTypes.Document], ref)
    if (!found.ok && found.reason === 'ambiguous') throw refuse(400, describeRefFailure(ref, found))
    const page = found.ok ? await documents.byKey(found.node.key) : undefined
    if (!page || !(await mayOnPage(principal, page.key, D.Read)))
      throw refuse(404, `There is no page "${ref}" in Shared.`)
    return page
  }

  async function sourceLanguage(asked: string | undefined) {
    const languages = await languagesNow()
    const source = asked
      ? languages.find((l) => lower(l.isoCode) === lower(asked))
      : languages.find((l) => l.isDefault)
    if (!source) throw refuse(400, `There is no language "${asked ?? ''}" on this site.`)
    return { languages, source }
  }

  /** A site whose content is changed elsewhere, or has no workspaces, takes no jobs. */
  function takesJobs() {
    if (options.locked())
      throw refuse(409, 'This site’s content is changed on another site: send it from there.')
    if (!options.enabled())
      throw refuse(409, 'Translation needs workspaces, which are switched off on this site.')
  }

  async function status(principal: Principal, ref: string): Promise<PageTranslations> {
    const page = await pageNamed(principal, ref)
    const { languages, source } = await sourceLanguage(undefined)
    const types = await typeReader()([page])
    const [from, out] = await Promise.all([store.sources([page.key]), store.open([page.key])])
    const units = new Map<string, TranslationUnit[]>()
    const unitsIn = (culture: string) => {
      const known = units.get(culture) ?? translationUnits(page, culture, types)
      units.set(culture, known)
      return known
    }
    const varies = page.variants.some((v) => v.culture !== null)
    const jobs = new Map<string, { id: string; name: string; sourceChanged: boolean }>()
    for (const [place, { id, name }] of out) {
      const job = await store.byId(id)
      const item = (await store.items(id)).find((i) => i.key === normaliseUuid(page.key))
      if (!job || !item) continue
      const now = new Map(unitsIn(job.sourceLanguage).map((u) => [u.id, sourceHash(u.text)]))
      jobs.set(place, { id, name, sourceChanged: item.units.some((u) => now.get(u.id) !== u.hash) })
    }
    return {
      page: { key: page.key, name: nameIn(page, source.isoCode) },
      source: source.isoCode,
      maySend: options.enabled() && !options.locked(),
      mayMark: !options.locked(),
      languages: (varies ? languages : [])
        .filter((l) => l.isoCode !== source.isoCode)
        .map((l) => {
          const recorded = from.get(at(page.key, l.isoCode))
          const of = recorded?.sourceLanguage ?? source.isoCode
          const behind = recorded ? unitsBehind(unitsIn(of), recorded.units) : []
          return {
            language: l.isoCode,
            name: l.cultureName,
            state: !recorded ? 'none' : behind.length > 0 ? 'behind' : 'current',
            exists: page.variants.some(
              (v) => v.culture && lower(v.culture) === lower(l.isoCode) && v.name,
            ),
            source: of,
            behind: behind
              .map(({ label, change }) => ({ label, change }))
              .filter((b, i, all) => all.findIndex((x) => x.label === b.label) === i),
            job: jobs.get(at(page.key, l.isoCode)) ?? null,
            mayEdit: hasCultureAccess(principal, [l.isoCode]),
          }
        }),
    }
  }

  const audit = (principal: Principal, action: string, job: TranslationJob, detail: string) =>
    recordAudit(db, {
      category: 'content',
      action,
      source: 'request',
      userKey: principal.id,
      userName: principal.name,
      entityType: 'Translation',
      entityKey: job.id,
      entityName: job.name,
      detail,
    })

  /** Someone who could have sent a job may open it; so may who sent it, and an administrator. */
  async function mayOpen(
    principal: Principal,
    job: TranslationJob,
    items: ReadonlyArray<{ kind: TranslationItemKind; key: string }>,
  ): Promise<boolean> {
    if (principal.isAdmin || normaliseUuid(principal.id) === job.sentBy.key) return true
    if (!hasCultureAccess(principal, [job.language])) return false
    if (items.some((i) => i.kind === 'dictionary') && !mayWords(principal)) return false
    const pages = items.filter((i) => i.kind === 'page')
    if (pages.length > 0 && !hasSection(principal, 'content')) return false
    const places = await lookup.documents(pages.map((i) => i.key))
    return pages.every(({ key }) => {
      const place = places.get(key)
      return place && !place.trashed && mayDocumentAt(principal, place.chain, [D.Read])
    })
  }

  async function views(jobs: readonly TranslationJob[]): Promise<JobView[]> {
    const [items, languages] = await Promise.all([
      store.outline(jobs.map((j) => j.id)),
      languagesNow(),
    ])
    return Promise.all(
      jobs.map(async (job) => {
        const held = job.workspaceId === null ? undefined : await workspaces.byId(job.workspaceId)
        return {
          id: job.id,
          name: job.name,
          source: job.sourceLanguage,
          language: job.language,
          languageName:
            languages.find((l) => lower(l.isoCode) === lower(job.language))?.cultureName ??
            job.language,
          state: job.state,
          sentBy: job.sentBy,
          sentAt: job.sentAt.toISOString(),
          closedAt: job.closedAt?.toISOString() ?? null,
          workspace: held ? { key: held.key, name: held.name } : null,
          items: items.get(job.id) ?? [],
        }
      }),
    )
  }

  async function list(principal: Principal): Promise<JobList> {
    const { languages, source } = await sourceLanguage(undefined)
    const jobs = await store.all()
    const items = await store.outline(jobs.map((j) => j.id))
    const mine: TranslationJob[] = []
    for (const job of jobs)
      if (await mayOpen(principal, job, items.get(job.id) ?? [])) mine.push(job)
    return {
      source: source.isoCode,
      maySend: options.enabled() && !options.locked(),
      languages: languages
        .filter((l) => l !== source)
        .map((l) => ({
          isoCode: l.isoCode,
          name: l.cultureName,
          mayEdit: hasCultureAccess(principal, [l.isoCode]),
        })),
      items: await views(mine),
    }
  }

  async function jobNamed(principal: Principal, id: string) {
    const job = /^[0-9a-f-]{36}$/i.test(id) ? await store.byId(id) : undefined
    const items = job ? await store.items(job.id) : []
    if (!job || !(await mayOpen(principal, job, items)))
      throw refuse(404, 'There is no such translation job.')
    return { job, items }
  }

  /** The one open job holding a page in a language (story 640); refuses none, or several. */
  async function jobFor(principal: Principal, ref: string, language: string) {
    const page = await pageNamed(principal, ref)
    const languages = await languagesNow()
    const target = languages.find((l) => lower(l.isoCode) === lower(language))
    if (!target) throw refuse(400, `There is no language "${language}" on this site.`)
    const open = (await store.all()).filter(
      (j) => (j.state === 'sent' || j.state === 'review') && lower(j.language) === lower(language),
    )
    const outlines = await store.outline(open.map((j) => j.id))
    const found: TranslationJob[] = []
    for (const job of open) {
      const items = outlines.get(job.id) ?? []
      if (
        items.some((i) => i.key === normaliseUuid(page.key)) &&
        (await mayOpen(principal, job, items))
      )
        found.push(job)
    }
    const source = languages.find((l) => l.isDefault)?.isoCode ?? target.isoCode
    const name = `"${nameIn(page, source)}" in ${target.cultureName}`
    const [only, ...more] = found
    if (!only) throw refuse(404, `There is no open translation job for ${name}.`)
    if (more.length > 0)
      throw refuse(
        409,
        `More than one open job holds ${name}: ${found.map((j) => `${j.id} "${j.name}"`).join(', ')}. Name one by its id.`,
      )
    return only.id
  }

  const showFor = async (principal: Principal, ref: string, language: string) =>
    show(principal, await jobFor(principal, ref, language))

  /** Takes a file back into the job its `original` names (story 640). */
  async function takeFile(principal: Principal, source: string): Promise<JobDetail> {
    let jobs: string[]
    try {
      jobs = xliffJobs(source)
    } catch (error) {
      if (error instanceof XliffRefused) throw refuse(400, error.message)
      throw error
    }
    const [only, ...more] = jobs
    if (!only) throw refuse(400, 'The file does not say which job it is for: name the job.')
    if (more.length > 0) throw refuse(400, 'The file is for more than one job: name the job.')
    const { job } = await jobNamed(principal, only)
    if (job.state === 'done' || job.state === 'cancelled')
      throw refuse(409, `The file is for "${job.name}", which is ${job.state}.`)
    return take(principal, job.id, source)
  }

  /** Each item's texts in the source language as Shared has them now. */
  async function sourceNow(
    job: TranslationJob,
    items: readonly TranslationJobItem[],
  ): Promise<Map<string, Map<string, string>>> {
    const reader = typeReader()
    const words = new DictionaryRepository(db)
    const out = new Map<string, Map<string, string>>()
    for (const item of items) {
      if (item.kind === 'dictionary') {
        const found = await words.get(item.key)
        const text = found?.translations.find(
          (t) => lower(t.isoCode) === lower(job.sourceLanguage),
        )?.translation
        out.set(item.key, new Map(text ? [[WORDS_UNIT, sourceHash(text)]] : []))
        continue
      }
      const page = await documents.byKey(item.key)
      const units = page ? translationUnits(page, job.sourceLanguage, await reader([page])) : []
      out.set(item.key, new Map(units.map((u) => [u.id, sourceHash(u.text)])))
    }
    return out
  }

  async function show(principal: Principal, id: string): Promise<JobDetail> {
    const { job, items } = await jobNamed(principal, id)
    const { items: _outline, ...view } = (await views([job]))[0] as JobView
    const now =
      job.state === 'sent' || job.state === 'review' ? await sourceNow(job, items) : undefined
    return {
      ...view,
      items: items.map((item) => ({
        kind: item.kind,
        key: item.key,
        name: item.name,
        texts: item.units.length,
        returned: Object.keys(item.returned ?? {}).length,
        sourceChanged:
          now !== undefined && item.units.some((u) => now.get(item.key)?.get(u.id) !== u.hash),
        problems: item.problems,
      })),
    }
  }

  async function send(principal: Principal, asked: SendRequest): Promise<Sent> {
    takesJobs()
    const { languages, source } = await sourceLanguage(asked.from)
    if (asked.to.length === 0) throw refuse(400, 'Say which languages to translate into.')
    const targets = [...new Set(asked.to.map(lower))].map((iso) => {
      const language = languages.find((l) => lower(l.isoCode) === iso)
      if (!language) throw refuse(400, `There is no language "${iso}" on this site.`)
      if (language === source)
        throw refuse(400, `${language.cultureName} is the language it is translated from.`)
      if (!hasCultureAccess(principal, [language.isoCode]))
        throw refuse(403, `You do not work in ${language.cultureName}.`)
      return language
    })

    const pages = new Map<string, DocumentAggregate>()
    for (const ref of asked.pages) {
      const page = await pageNamed(principal, ref)
      pages.set(page.key, page)
      if (!asked.descendants) continue
      for (const below of await lookup.documentDescendants(page.key)) {
        const key = below.chain.at(-1) as string
        if (below.trashed || pages.has(key) || !mayDocumentAt(principal, below.chain, [D.Read]))
          continue
        if (pages.size >= MAX_ITEMS)
          throw refuse(400, `A job holds up to ${MAX_ITEMS} pages: send a smaller branch.`)
        const child = await documents.byKey(key)
        if (child) pages.set(key, child)
      }
    }
    const dictionary = new DictionaryRepository(db)
    const words = new Map<string, { key: string; name: string; text: string }>()
    if (asked.dictionary.length > 0 || asked.allDictionary) {
      if (!mayWords(principal))
        throw refuse(403, 'Sending the dictionary needs access to Translation.')
      const chosen = asked.allDictionary ? await dictionary.all() : []
      for (const ref of asked.dictionary) {
        const item = (await dictionary.byName(ref)) ?? (await dictionary.many([ref]))[0]
        if (!item) throw refuse(404, `There is no dictionary item "${ref}".`)
        chosen.push(item)
      }
      for (const item of chosen)
        words.set(item.key, {
          key: item.key,
          name: item.name,
          text:
            item.translations.find((t) => lower(t.isoCode) === lower(source.isoCode))
              ?.translation ?? '',
        })
    }
    if (pages.size + words.size === 0) throw refuse(400, 'Say what to send.')
    if (pages.size + words.size > MAX_ITEMS)
      throw refuse(400, `A job holds up to ${MAX_ITEMS} items: send fewer.`)

    const types = await typeReader()([...pages.values()])
    const keys = [...pages.keys(), ...words.keys()]
    const [recorded, out] = await Promise.all([store.sources(keys), store.open(keys)])
    const sources: Array<{
      kind: TranslationItemKind
      key: string
      name: string
      units: TranslationUnit[]
      varies: boolean
    }> = [
      ...[...pages.values()].map((page) => ({
        kind: 'page' as const,
        key: page.key,
        name: nameIn(page, source.isoCode),
        units: translationUnits(page, source.isoCode, types),
        varies: page.variants.some((v) => v.culture !== null),
      })),
      ...[...words.values()].map(({ key, name, text }) => ({
        kind: 'dictionary' as const,
        key,
        name,
        units: text.trim() ? [{ id: WORDS_UNIT, label: 'Words', kind: 'text' as const, text }] : [],
        varies: true,
      })),
    ]
    const skipped: Sent['skipped'] = []
    const made: TranslationJob[] = []
    const planned = targets.map((language) => {
      const items = sources.flatMap((item) => {
        const skip = (says: string) => {
          skipped.push({ name: item.name, language: language.isoCode, says })
          return []
        }
        if (!item.varies) return skip('It is the same in every language.')
        const job = out.get(at(item.key, language.isoCode))
        if (job) return skip(`It is already out, in "${job.name}".`)
        if (item.units.length === 0) return skip(`It has no text in ${source.cultureName}.`)
        const from = recorded.get(at(item.key, language.isoCode))
        const same = from && lower(from.sourceLanguage) === lower(source.isoCode)
        const units = asked.all
          ? item.units
          : unitsBehind(item.units, same ? from.units : undefined)
        if (units.length === 0) return skip('It is up to date.')
        return [
          {
            kind: item.kind,
            key: item.key,
            name: item.name,
            units: units.map(
              ({ id, label, kind, text }): SentUnit => ({
                id,
                label,
                kind,
                text,
                hash: sourceHash(text),
              }),
            ),
          },
        ]
      })
      return { language, items }
    })
    for (const { language, items } of planned) {
      const [first] = items
      if (!first) continue
      const what =
        asked.name?.trim() ||
        (items.length === 1 ? first.name : `${first.name} and ${items.length - 1} more`)
      const job = await store.create(
        {
          name: `${what.slice(0, 200)}, ${language.cultureName}`,
          sourceLanguage: source.isoCode,
          language: language.isoCode,
          sentBy: { key: principal.id, name: principal.name },
        },
        items,
      )
      made.push(job)
      await audit(
        principal,
        'Send',
        job,
        `Sent ${items.length} item(s) to translate into ${language.cultureName}`,
      )
    }
    if (made.length === 0) {
      const reasons = [...new Set(skipped.map((s) => s.says))]
      throw refuse(409, `There is nothing to send. ${reasons.join(' ')}`)
    }
    return { jobs: await views(made), skipped }
  }

  const fileFor = (job: TranslationJob, items: readonly TranslationJobItem[]) => ({
    id: job.id,
    sourceLanguage: job.sourceLanguage,
    language: job.language,
    items,
  })

  async function file(principal: Principal, id: string) {
    const { job, items } = await jobNamed(principal, id)
    if (job.state === 'cancelled') throw refuse(409, 'This job was cancelled.')
    const name = job.name.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'translation'
    return { name: `${name}.xlf`, text: writeXliff(fileFor(job, items)) }
  }

  async function cancel(principal: Principal, id: string): Promise<JobDetail> {
    const { job } = await jobNamed(principal, id)
    if (job.state === 'review')
      throw refuse(409, 'Its translation is in a workspace: discard that first.')
    if (!(await store.move(job.id, 'sent', 'cancelled')))
      throw refuse(409, 'This job is already closed.')
    await audit(principal, 'Cancel', job, `Cancelled "${job.name}"`)
    return show(principal, id)
  }

  /** One page's translated texts saved as its draft in the job's workspace. */
  async function savePage(
    principal: Principal,
    job: TranslationJob,
    item: TranslationJobItem,
    texts: ReadonlyMap<string, SentUnit>,
    within: {
      repo: DocumentRepository
      operations: DocumentOperations
      types: ReturnType<typeof typeReader>
      workspace: Workspace
    },
  ): Promise<{ placed: string[]; problems: TranslationProblem[] }> {
    const all = (says: string) => ({ placed: [], problems: [{ label: item.name, says }] })
    const page = await within.repo.byKey(item.key)
    if (!page || page.isTrashed) return all('The page is no longer there.')
    if (!(await mayOnPage(principal, page.key, D.Update)))
      return all('You may not change this page.')
    const types = await within.types([page])
    const applied = applyTranslation(
      page,
      { source: job.sourceLanguage, target: job.language },
      texts,
      types,
    )
    const problems: TranslationProblem[] = [...texts.values()]
      .filter((unit) => !applied.placed.has(unit.id))
      .map(({ label }) => ({ label, says: 'It is no longer on the page.' }))
    if (applied.placed.size === 0) return { placed: [], problems }
    if (!writesEveryProperty(principal)) {
      const properties = (await within.repo.propertyTypeKeys(page.key)) ?? []
      const denied = deniedPropertyWrite(principal, properties, page.values, applied.values)
      if (denied) return all(`You may not change "${denied.name}".`)
    }
    // Checked above for the one language it writes: a save sends every language's values.
    const saved = await within.operations.save(
      {
        kind: 'system',
        name: 'Translation',
        origin: { source: 'request' },
        user: { id: principal.id, name: principal.name },
      },
      page.key,
      {
        key: page.key,
        contentTypeKey: page.contentTypeKey,
        parentKey: page.parentKey,
        values: applied.values,
        variants: applied.variants,
      },
      { overwrite: true },
    )
    if (!saved.ok)
      return all(
        [saved.reason, ...(saved.errors ?? []).flatMap((e) => e.messages)]
          .filter(Boolean)
          .join(' '),
      )
    const labels = new Map(types(page.contentTypeKey).map((p) => [p.alias, p.name]))
    const invalid = await within.repo.validate(
      { key: page.key, values: applied.values, variants: applied.variants },
      [job.language],
    )
    for (const error of invalid)
      problems.push({
        label: labels.get(error.alias) ?? error.alias,
        says: error.messages.join(' '),
      })
    const sent = new Set(item.units.map((u) => u.id))
    for (const unit of applied.missing)
      if (!sent.has(unit.id))
        problems.push({ label: unit.label, says: 'Added since it was sent, so not translated.' })
    return { placed: [...applied.placed], problems }
  }

  async function take(principal: Principal, id: string, source: string): Promise<JobDetail> {
    takesJobs()
    const { job, items } = await jobNamed(principal, id)
    if (job.state === 'review')
      throw refuse(409, 'Its translation is already in a workspace: discard that to take another.')
    if (job.state !== 'sent') throw refuse(409, 'This job is already closed.')
    if (!hasCultureAccess(principal, [job.language]))
      throw refuse(403, 'You do not work in this job’s language.')
    if (items.some((i) => i.kind === 'dictionary') && !mayWords(principal))
      throw refuse(403, 'Changing the dictionary needs access to Translation.')
    let back: ReturnType<typeof readXliff>
    try {
      back = readXliff(fileFor(job, items), source)
    } catch (error) {
      if (error instanceof XliffRefused) throw refuse(400, error.message)
      throw error
    }
    if (!back.items.some((units) => units.some((u) => u && 'text' in u)))
      throw refuse(400, 'The file has no translated text in it that can be used.')

    const workspace = await workspaces.open({
      name: `Translation: ${job.name}`.slice(0, 255),
      ownerKey: job.sentBy.key,
    })
    try {
      if (normaliseUuid(principal.id) !== job.sentBy.key)
        await workspaces.addMember(workspace.id, principal.id)
      await options.snapshot(workspace.id)
      if (!(await store.move(job.id, 'sent', 'review', workspace.id)))
        throw refuse(409, 'This job has just been taken or cancelled by someone else.')
      const within = {
        repo: documents.inWorkspace(workspace.id),
        operations: options.documentsIn(workspace),
        types: typeReader(workspace),
        workspace,
      }
      const words = new Map<string, string>()
      for (const [i, item] of items.entries()) {
        const found = item.kind === 'dictionary' ? back.items[i]?.[0] : undefined
        if (found && 'text' in found) words.set(item.key, found.text)
      }
      const translated = await translateWorkspaceDictionary(db, workspace.id, job.language, words)
      let taken = 0
      const reasons = new Set<string>()
      for (const [i, item] of items.entries()) {
        const texts = new Map<string, SentUnit>()
        const problems: TranslationProblem[] = []
        for (const [u, unit] of item.units.entries()) {
          const found = back.items[i]?.[u]
          if (found && 'text' in found) texts.set(unit.id, { ...unit, text: found.text })
          else
            problems.push({
              label: unit.label,
              says: found ? found.problem : 'It is not translated in the file.',
            })
        }
        let placed: string[] = []
        if (item.kind === 'dictionary') {
          if (words.has(item.key) && !translated.has(item.key))
            problems.push({ label: item.name, says: 'It is no longer in the dictionary.' })
          else placed = [...texts.keys()]
        } else if (texts.size > 0) {
          const saved = await savePage(principal, job, item, texts, within)
          placed = saved.placed
          problems.push(...saved.problems)
        }
        taken += placed.length
        for (const { says } of problems) reasons.add(says)
        await store.returned(
          job.id,
          item.position,
          placed.length > 0
            ? Object.fromEntries(placed.map((unit) => [unit, texts.get(unit)?.text ?? '']))
            : null,
          problems,
        )
      }
      if (taken === 0)
        throw refuse(409, `None of it could be used. ${[...reasons].slice(0, 5).join(' ')}`)
    } catch (error) {
      // Discarding it puts the job back to waiting.
      await workspaces.discard(workspace.id, principal.id, { quiet: true })
      throw error
    }
    await audit(principal, 'Import', job, `Took the translation into "${workspace.name}"`)
    return show(principal, id)
  }

  /** Says a language is a translation of the page as its source now is. */
  async function mark(
    principal: Principal,
    ref: string,
    language: string,
  ): Promise<PageTranslations> {
    const page = await pageNamed(principal, ref)
    const { languages, source } = await sourceLanguage(undefined)
    const target = languages.find((l) => lower(l.isoCode) === lower(language))
    if (!target) throw refuse(400, `There is no language "${language}" on this site.`)
    if (target === source)
      throw refuse(400, `${target.cultureName} is the language it is translated from.`)
    if (
      !hasCultureAccess(principal, [target.isoCode]) ||
      !(await mayOnPage(principal, page.key, D.Update))
    )
      throw refuse(403, `You may not change this page in ${target.cultureName}.`)
    if (
      !page.variants.some((v) => v.culture && lower(v.culture) === lower(target.isoCode) && v.name)
    )
      throw refuse(409, `The page is not in ${target.cultureName} yet.`)
    const from =
      (await store.sources([page.key])).get(at(page.key, target.isoCode))?.sourceLanguage ??
      source.isoCode
    const units = translationUnits(page, from, await typeReader()([page]))
    await store.record(
      page.key,
      target.isoCode,
      from,
      Object.fromEntries(units.map((u) => [u.id, sourceHash(u.text)])),
    )
    await recordAudit(db, {
      category: 'content',
      action: 'MarkTranslated',
      source: 'request',
      userKey: principal.id,
      userName: principal.name,
      entityType: 'Document',
      entityKey: page.key,
      entityName: nameIn(page, source.isoCode),
      detail: `Marked ${target.cultureName} up to date`,
    })
    return status(principal, page.key)
  }

  return { status, list, show, showFor, jobFor, send, file, cancel, take, takeFile, mark }
}
