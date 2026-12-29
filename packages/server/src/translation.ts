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
  offeredTag,
  offersPair,
  type TranslatedText,
  type TranslationConnector,
  type TranslationLanguages,
  type TranslationOrder,
} from '@crombolo/core'
import {
  assertNodeMayWrite,
  BASELINE_NODE_STATE,
  ContentTypeRepository,
  DataTypeRepository,
  type Db,
  DbDate,
  DictionaryRepository,
  DocumentRepository,
  type DocumentRepositoryOptions,
  describeRefFailure,
  LanguageRepository,
  type SentUnit,
  type ServiceUpdate,
  type TranslationItemKind,
  type TranslationJob,
  type TranslationJobItem,
  type TranslationJobService,
  type TranslationProblem,
  TranslationRepository,
  type TranslationShare,
  type TranslationTry,
  UserGroupRepository,
  UserRepository,
  WORDS_UNIT,
  type Workspace,
  WorkspaceFileRepository,
  WorkspaceRepository,
  WriteRejectedError,
} from '@crombolo/data'
import {
  readXliff,
  writeXliff,
  XliffRefused,
  type XliffReturn,
  xliffJobs,
} from '@crombolo/transfer'
import { createNodeLookup } from './access.ts'
import { recordAudit } from './adapters/audit.ts'
import { translateWorkspaceDictionary } from './adapters/workspace-dictionary.ts'
import { resolveNamed } from './content-commands/reach.ts'
import { logger } from './logging.ts'
import { JobGivenUpError } from './owner-jobs.ts'
import { previewsOf } from './page-previews.ts'

/** Story 600: someone to share a job with, by key, e-mail, username or name, or a group by alias. */
export type ShareRef = string | { user: string } | { group: string }

/** Where the last choice of whom a language's jobs are shared with is kept, site-wide. */
export const SHARE_KEY_PREFIX = 'crombolo:translation:share:'

const MAX_ITEMS = 2000

/** How long after each try a service's job is tried again (story 600): 1, 5, 30 minutes, then hourly. */
export const SERVICE_RETRY_MINUTES = [1, 5, 30, 60] as const

/** How long a service may go on failing before its job stops being tried. */
export const SERVICE_FAILING_DAY_MS = 24 * 60 * 60_000

/** How many tries in a row a stop may cut off before a job stops being tried (story 965). */
export const MOST_CUT_OFF = 5

/** When a service's job is tried again after its `tries`th try. */
export function serviceRetryDelayMs(tries: number): number {
  const at = Math.min(Math.max(tries, 1), SERVICE_RETRY_MINUTES.length) - 1
  return (SERVICE_RETRY_MINUTES[at] as number) * 60_000
}

/** The background job that tries a service's job, on the node that runs them. */
export const TRANSLATION_SERVICE_JOB = 'translation.service'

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
  /** The translation service jobs may be sent to; null when the site names none. */
  service: ServiceOffer | null
  /** Whom each language's jobs were last shared with, by language: offered next time. */
  sharing: Record<string, TranslationShare[]>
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
  /** Where a job sent to a service stands with it; null for one that went out as a file. */
  service: ServiceView | null
  /** Who, beside its sender, are members of its workspace from the start. */
  sharedWith: TranslationShare[]
  /** When its translation last came back to review. */
  returnedAt: string | null
}

export interface ServiceView {
  name: string
  /** Why it waits, in words for a person. */
  says: string
  tries: number
  nextTry: string | null
  /** Since when every try has failed; null while the last one did not. */
  failingSince: string | null
  /** When it stopped being tried, until it is tried again. */
  stopped: string | null
}

/** The service a site names, and the languages it offers among the site's. */
export interface ServiceOffer {
  name: string
  /** The site's languages it translates into from the default one. */
  to: string[]
  /** Why its languages could not be read, when they could not. */
  problem?: string
}

export interface ServiceLanguages {
  service: (ServiceOffer & { languages: TranslationLanguages | null }) | null
  /** Each of the site's languages, and whether the service takes it from and into the source. */
  site: Array<{ isoCode: string; name: string; from: boolean; to: boolean }>
}

export interface JobDetail extends Omit<JobView, 'items'> {
  items: Array<{
    kind: TranslationItemKind
    key: string
    name: string
    texts: number
    returned: number
    /** A page the reader may preview (story 1003). */
    mayPreview: boolean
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
  /** How it leaves: as a file, the default, or through the site's translation service. */
  via?: 'file' | 'service'
  /** Whom it is shared with; left out, each language's last choice. */
  share?: ShareRef[]
}

/** A job back for review, as the Inbox lists it (story 600). */
export interface InboxTranslation {
  kind: 'translation'
  key: string
  name: string
  language: string
  languageName: string
  /** The service it came back from; null for a file. */
  service: string | null
  /** `review` until it is merged, discarded or cancelled. */
  state: TranslationJob['state']
  sentBy: { key: string; name: string }
  sharedWith: TranslationShare[]
  pages: number
  dictionary: number
  /** How many texts did not fit. */
  problems: number
  workspace: { key: string; name: string } | null
  at: string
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
  /** The site's translation service (story 600); absent when it names none. */
  service?: TranslationServiceOptions
}

export interface TranslationServiceOptions {
  /** Bounded: see `boundedTranslation`. */
  connector: TranslationConnector
  /** Queues the background job that tries a job's `tries`th try at `at`. */
  queue(job: string, tries: number, at: Date): Promise<void>
  /** Who sent a job, as they would be signed in; undefined when they no longer can be. */
  principal(key: string): Promise<Principal | undefined>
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

  const mayPlace = async () => {
    await assertNodeMayWrite(db, repository.nodeState ?? BASELINE_NODE_STATE)
  }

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
    if (!hasSection(principal, 'site')) return false
    const found = (await lookup.documents([key])).get(normaliseUuid(key))
    return !!found && !found.trashed && mayDocumentAt(principal, found.chain, [verb])
  }
  const mayWords = (principal: Principal) =>
    hasSection(principal, 'translation') || hasSection(principal, 'settings')

  async function pageNamed(principal: Principal, ref: string): Promise<DocumentAggregate> {
    const found = await resolveNamed(db, principal, [ObjectTypes.Document], ref)
    if (!found.ok && found.reason === 'ambiguous') throw refuse(400, describeRefFailure(ref, found))
    const page = found.ok ? await documents.byKey(found.node.key) : undefined
    if (!page || !(await mayOnPage(principal, page.key, D.Read)))
      throw refuse(404, `There is no page "${ref}" in Main.`)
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

  /** Whether a job is someone's: they sent it, or it is shared with them or a group of theirs. */
  function isFor(principal: Principal, job: TranslationJob): boolean {
    const me = normaliseUuid(principal.id)
    const groups = new Set(principal.groupKeys.map(normaliseUuid))
    return (
      job.sentBy.key === me ||
      job.sharedWith.some((s) =>
        s.kind === 'user' ? normaliseUuid(s.key) === me : groups.has(normaliseUuid(s.key)),
      )
    )
  }

  /**
   * Someone who could have sent a job may open it; so may who sent it, whom it is shared with,
   * and an administrator.
   */
  async function mayOpen(
    principal: Principal,
    job: TranslationJob,
    items: ReadonlyArray<{ kind: TranslationItemKind; key: string }>,
  ): Promise<boolean> {
    if (principal.isAdmin || isFor(principal, job)) return true
    if (!hasCultureAccess(principal, [job.language])) return false
    if (items.some((i) => i.kind === 'dictionary') && !mayWords(principal)) return false
    const pages = items.filter((i) => i.kind === 'page')
    if (pages.length > 0 && !hasSection(principal, 'site')) return false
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
          service: serviceView(job),
          sharedWith: job.sharedWith,
          returnedAt: iso(job.returnedAt),
        }
      }),
    )
  }

  const iso = (date: Date | null) => date?.toISOString() ?? null

  function serviceView(job: TranslationJob): ServiceView | null {
    const service = job.service
    if (!service) return null
    return {
      name: service.name,
      says: service.waiting ?? `Waiting for ${service.name}.`,
      tries: service.tries,
      nextTry: iso(service.nextTryAt),
      failingSince: iso(service.failingSince),
      stopped: iso(service.stoppedAt),
    }
  }

  /** What the service translates between, or why that could not be read. */
  async function serviceLanguages(): Promise<
    | { languages: TranslationLanguages; problem?: undefined }
    | { problem: string; languages?: undefined }
  > {
    const connector = options.service?.connector
    if (!connector) return { problem: 'No translation service is named on this site.' }
    try {
      return { languages: await connector.languages({ signal: new AbortController().signal }) }
    } catch (error) {
      return { problem: error instanceof Error ? error.message : String(error) }
    }
  }

  /** The site's service, and which of its languages it takes from the default one. */
  async function serviceOffer(): Promise<ServiceOffer | null> {
    const connector = options.service?.connector
    if (!connector) return null
    const [{ languages, problem }, { languages: site, source }] = await Promise.all([
      serviceLanguages(),
      sourceLanguage(undefined),
    ])
    return {
      name: connector.name,
      to: languages
        ? site
            .filter((l) => l !== source && offersPair(languages, source.isoCode, l.isoCode))
            .map((l) => l.isoCode)
        : [],
      ...(problem ? { problem } : {}),
    }
  }

  /** Story 600: which service the site names, and the languages it offers. */
  async function service(principal: Principal): Promise<ServiceLanguages> {
    if (!hasSection(principal, 'site') && !mayWords(principal))
      throw refuse(403, 'Translation needs access to Content or Translation.')
    const { languages: site, source } = await sourceLanguage(undefined)
    const connector = options.service?.connector
    if (!connector) return { service: null, site: [] }
    const { languages, problem } = await serviceLanguages()
    return {
      service: {
        name: connector.name,
        languages: languages ?? null,
        to: languages
          ? site
              .filter((l) => l !== source && offersPair(languages, source.isoCode, l.isoCode))
              .map((l) => l.isoCode)
          : [],
        ...(problem ? { problem } : {}),
      },
      site: site.map((l) => ({
        isoCode: l.isoCode,
        name: l.cultureName,
        from: !!languages && !!offeredTag(languages.from, l.isoCode),
        to: !!languages && !!offeredTag(languages.to, l.isoCode),
      })),
    }
  }

  /** Each ref as the person or group it names; refuses one that names none, or several. */
  async function sharesOf(refs: readonly ShareRef[]): Promise<TranslationShare[]> {
    const users = new UserRepository(db)
    const groups = new UserGroupRepository(db)
    let everyone: Awaited<ReturnType<UserRepository['all']>> | undefined
    let teams: Awaited<ReturnType<UserGroupRepository['all']>> | undefined
    const out = new Map<string, TranslationShare>()
    const person = (u: { key: string; name: string }): TranslationShare => ({
      kind: 'user',
      key: normaliseUuid(u.key),
      name: u.name,
    })
    const group = (g: { key: string; name: string }): TranslationShare => ({
      kind: 'group',
      key: normaliseUuid(g.key),
      name: g.name,
    })
    for (const ref of refs) {
      let found: TranslationShare[]
      if (typeof ref !== 'string') {
        const asked = 'user' in ref ? ref.user : ref.group
        const one = /^[0-9a-f-]{36}$/i.test(asked)
          ? 'user' in ref
            ? await users.byKey(asked)
            : await groups.byKey(asked)
          : undefined
        if (!one)
          throw refuse(404, `There is no ${'user' in ref ? 'user' : 'user group'} "${asked}".`)
        found = ['user' in ref ? person(one) : group(one)]
      } else {
        const text = lower(ref.trim())
        everyone ??= await users.all()
        teams ??= await groups.all()
        found = [
          ...everyone
            .filter((u) => [u.key, u.email, u.userName, u.name].some((v) => v && lower(v) === text))
            .map(person),
          ...teams
            .filter((g) => [g.key, g.alias, g.name].some((v) => v && lower(v) === text))
            .map(group),
        ]
        if (found.length === 0) throw refuse(404, `There is no user or user group "${ref}".`)
        if (found.length > 1)
          throw refuse(
            400,
            `"${ref}" names more than one: ${found.map((f) => `${f.name} (${f.kind === 'user' ? 'user' : 'user group'})`).join(', ')}. Name one by its e-mail, alias or key.`,
          )
      }
      for (const share of found) out.set(`${share.kind}:${share.key}`, share)
    }
    return [...out.values()]
  }

  /** Whom each language's jobs were last shared with, those still there, by their names now. */
  async function remembered(
    languages: readonly string[],
  ): Promise<Record<string, TranslationShare[]>> {
    if (languages.length === 0) return {}
    const rows = await db.q
      .selectFrom('key_value')
      .select(['key', 'value'])
      .where(
        'key',
        'in',
        languages.map((l) => `${SHARE_KEY_PREFIX}${lower(l)}`),
      )
      .execute()
    const stored = new Map<string, TranslationShare[]>()
    for (const row of rows) {
      try {
        const shares = JSON.parse(String(row.value ?? '[]'))
        if (Array.isArray(shares)) stored.set(String(row.key), shares as TranslationShare[])
      } catch {}
    }
    const all = [...stored.values()].flat()
    const keysOf = (kind: TranslationShare['kind']) => [
      ...new Set(all.filter((s) => s.kind === kind).map((s) => s.key)),
    ]
    const users = keysOf('user')
    const groups = keysOf('group')
    const names = new Map<string, string>([
      ...(users.length ? await new UserRepository(db).byKeys(users) : []).map(
        (u) => [`user:${normaliseUuid(u.key)}`, u.name] as const,
      ),
      ...(groups.length ? await new UserGroupRepository(db).byKeys(groups) : []).map(
        (g) => [`group:${normaliseUuid(g.key)}`, g.name] as const,
      ),
    ])
    const out: Record<string, TranslationShare[]> = {}
    for (const language of languages) {
      const shares = stored.get(`${SHARE_KEY_PREFIX}${lower(language)}`)
      if (!shares) continue
      out[language] = shares.flatMap((s) => {
        const name = names.get(`${s.kind}:${normaliseUuid(s.key)}`)
        return name === undefined ? [] : [{ kind: s.kind, key: normaliseUuid(s.key), name }]
      })
    }
    return out
  }

  /** Keeps whom a language's job was shared with, to offer next time. */
  async function remember(language: string, shares: readonly TranslationShare[]): Promise<void> {
    const key = `${SHARE_KEY_PREFIX}${lower(language)}`
    const value = JSON.stringify(shares)
    const update_date = DbDate.toDb(new Date())
    const updated = await db.q
      .updateTable('key_value')
      .set({ value, update_date })
      .where('key', '=', key)
      .executeTakeFirst()
    if (Number(updated.numUpdatedRows) === 0)
      await db.q.insertInto('key_value').values({ key, value, update_date }).execute()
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
      service: await serviceOffer(),
      sharing: await remembered(languages.filter((l) => l !== source).map((l) => l.isoCode)),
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

  /** Each item's texts in the source language as Main has them now. */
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
    const previews = await previewsOf(db, principal)
    const places = await lookup.documents(
      items.flatMap((i) => (now && i.kind === 'page' ? [i.key] : [])),
    )
    const mayPreview = (key: string) => {
      const place = places.get(key)
      return !!place && !place.trashed && previews(place.chain)
    }
    return {
      ...view,
      items: items.map((item) => ({
        kind: item.kind,
        key: item.key,
        name: item.name,
        texts: item.units.length,
        returned: Object.keys(item.returned ?? {}).length,
        mayPreview: item.kind === 'page' && mayPreview(item.key),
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
    const connector = asked.via === 'service' ? options.service?.connector : undefined
    if (asked.via === 'service') {
      if (!connector) throw refuse(409, 'No translation service is named on this site.')
      const { languages: offered, problem } = await serviceLanguages()
      if (!offered) throw refuse(503, problem)
      for (const target of targets)
        if (!offersPair(offered, source.isoCode, target.isoCode))
          throw refuse(
            400,
            offeredTag(offered.from, source.isoCode)
              ? `${connector.name} does not translate into ${target.cultureName}.`
              : `${connector.name} does not translate from ${source.cultureName}.`,
          )
    }

    const chosenShares = asked.share ? await sharesOf(asked.share) : undefined
    const lastShares = chosenShares
      ? {}
      : await remembered(targets.map((language) => language.isoCode))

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
      const sharedWith = (chosenShares ?? lastShares[language.isoCode] ?? []).filter(
        (s) => !(s.kind === 'user' && s.key === normaliseUuid(principal.id)),
      )
      const what =
        asked.name?.trim() ||
        (items.length === 1 ? first.name : `${first.name} and ${items.length - 1} more`)
      const job = await store.create(
        {
          name: `${what.slice(0, 200)}, ${language.cultureName}`,
          sourceLanguage: source.isoCode,
          language: language.isoCode,
          sentBy: { key: principal.id, name: principal.name },
          sharedWith,
          ...(connector ? { service: connector.name } : {}),
        },
        items,
      )
      made.push(job)
      if (chosenShares) await remember(language.isoCode, chosenShares)
      await audit(
        principal,
        'Send',
        job,
        `Sent ${items.length} item(s) to translate into ${language.cultureName}${connector ? ` through ${connector.name}` : ''}`,
      )
      // Story 600: the request never waits on the service; a background job asks it.
      if (connector) await options.service?.queue(job.id, 0, new Date())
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
    mayTake(principal, job, items)
    let back: XliffReturn
    try {
      back = readXliff(fileFor(job, items), source)
    } catch (error) {
      if (error instanceof XliffRefused) throw refuse(400, error.message)
      throw error
    }
    if (!back.items.some((units) => units.some((u) => u && 'text' in u)))
      throw refuse(400, 'The file has no translated text in it that can be used.')
    await place(principal, job, items, back, {
      source: 'request',
      missing: 'It is not translated in the file.',
      from: 'the file',
    })
    return show(principal, id)
  }

  function mayTake(
    principal: Principal,
    job: TranslationJob,
    items: readonly TranslationJobItem[],
  ) {
    if (!hasCultureAccess(principal, [job.language]))
      throw refuse(403, 'You do not work in this job’s language.')
    if (items.some((i) => i.kind === 'dictionary') && !mayWords(principal))
      throw refuse(403, 'Changing the dictionary needs access to Translation.')
  }

  /**
   * What came back, from a file or a service, put into a new workspace for the job: each page's
   * language as a draft there, the dictionary's words in its dictionary, and what did not fit
   * named on the job. Refuses, leaving the job waiting, when none of it could be used. `held`: the
   * service's try it is of, whose workspace is gone on with where a stop cut it off (story 965).
   */
  async function place(
    principal: Principal,
    job: TranslationJob,
    items: readonly TranslationJobItem[],
    back: XliffReturn,
    how: { source: 'request' | 'job'; missing: string; from: string; held?: TranslationTry },
  ): Promise<void> {
    const begun = how.held?.workspace ? await workspaces.byId(how.held.workspace) : undefined
    const workspace =
      begun?.state === 'open'
        ? begun
        : await workspaces.open({
            name: `Translation: ${job.name}`.slice(0, 255),
            ownerKey: job.sentBy.key,
          })
    if (how.held && workspace !== begun)
      await store.noteTry(job.id, { ...how.held, workspace: workspace.id })
    const goingOn = job.state === 'review'
    try {
      if (normaliseUuid(principal.id) !== job.sentBy.key)
        await workspaces.addMember(workspace.id, principal.id)
      // Story 600: whom it is shared with review it from the start.
      for (const share of job.sharedWith)
        if (share.kind === 'group') await workspaces.addGroup(workspace.id, share.key)
        else if (normaliseUuid(share.key) !== job.sentBy.key)
          await workspaces.addMember(workspace.id, share.key)
      if (!goingOn) {
        const files = new WorkspaceFileRepository(db)
        if (workspace !== begun || (await files.hashes(workspace.id)).size === 0)
          await options.snapshot(workspace.id)
        if (!(await store.move(job.id, 'sent', 'review', workspace.id)))
          throw refuse(409, 'This job has just been taken or cancelled by someone else.')
      }
      const within = {
        repo: documents.inWorkspace(workspace.id),
        operations: options.documentsIn(workspace),
        types: typeReader(workspace),
        workspace,
      }
      const placedBefore = (item: TranslationJobItem) =>
        goingOn && (item.returned !== null || item.problems.length > 0)
      const words = new Map<string, string>()
      for (const [i, item] of items.entries()) {
        if (placedBefore(item)) continue
        const found = item.kind === 'dictionary' ? back.items[i]?.[0] : undefined
        if (found && 'text' in found) words.set(item.key, found.text)
      }
      const translated = await translateWorkspaceDictionary(db, workspace.id, job.language, words)
      let taken = 0
      const reasons = new Set<string>()
      for (const [i, item] of items.entries()) {
        if (placedBefore(item)) {
          taken += Object.keys(item.returned ?? {}).length
          for (const { says } of item.problems) reasons.add(says)
          continue
        }
        const texts = new Map<string, SentUnit>()
        const problems: TranslationProblem[] = []
        for (const [u, unit] of item.units.entries()) {
          const found = back.items[i]?.[u]
          if (found && 'text' in found) texts.set(unit.id, { ...unit, text: found.text })
          else
            problems.push({
              label: unit.label,
              says: found ? found.problem : how.missing,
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
          if (placed.length === 0) await mayPlace()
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
      // It has been there to work in since the stop, so what is in it stays.
      if (goingOn) throw error
      // Discarding it puts the job back to waiting.
      await workspaces.discard(workspace.id, principal.id, { quiet: true })
      throw error
    }
    await recordAudit(db, {
      category: 'content',
      action: 'Import',
      source: how.source,
      userKey: principal.id,
      userName: principal.name,
      entityType: 'Translation',
      entityKey: job.id,
      entityName: job.name,
      detail: `Took the translation from ${how.from} into "${workspace.name}"`,
    })
    await store.cameBack(job.id)
  }

  /** A job as a service is given it: every text, each named by its item and unit. */
  function orderOf(job: TranslationJob, items: readonly TranslationJobItem[]): TranslationOrder {
    return {
      id: job.id,
      name: job.name,
      from: job.sourceLanguage,
      to: job.language,
      texts: items.flatMap((item) =>
        item.units.map((unit) => ({
          id: `${item.position}/${unit.id}`,
          kind: unit.kind,
          text: unit.text,
          context: `${item.name} › ${unit.label}`,
        })),
      ),
    }
  }

  /** What a service gave back, laid out as a file's is: by item, then by unit. */
  function returnOf(
    items: readonly TranslationJobItem[],
    texts: readonly TranslatedText[],
  ): XliffReturn {
    const given = new Map(texts.map((t) => [t.id, t.text]))
    return {
      items: items.map((item) =>
        item.units.map((unit) => {
          const text = given.get(`${item.position}/${unit.id}`)
          return typeof text === 'string' && text.trim() ? { text } : undefined
        }),
      ),
    }
  }

  /**
   * One try at a service's job (story 600), run by the background job: it translates, or
   * submits then collects, and takes what comes back as a file's is taken, as whoever sent the
   * job. A failure is tried again after 1, 5 and 30 minutes, then hourly, until it has failed
   * for a day; a slow service's "not yet" is asked again on the same schedule, and never stops.
   * `by`: the background job making it, which makes it again only where a stop cut it off.
   */
  async function attempt(id: string, tries: number, by = '', now = new Date()): Promise<void> {
    const job = await store.byId(id)
    if (!job?.service) return
    // Nothing is asked of the service that couldn't be put in place now (story 1028).
    await mayPlace()
    const before = await store.underWay(id)
    if (by && before?.by === by) return cutOff(job, before, now)
    if (job.state !== 'sent') return
    const held: TranslationTry = { ...before, by, cuts: before?.cuts ?? 0, asked: undefined }
    const claimed = await db.transaction(async () => {
      if (!(await store.claimTry(id, tries))) return false
      await store.noteTry(id, held)
      return true
    })
    if (!claimed) return
    const name = job.service.name
    const { stop, again } = endingsOf(id, tries + 1, now)
    const service = options.service
    if (!service) return stop('No translation service is named on this site now.')
    const connector = service.connector
    if (connector.name !== name)
      return stop(`${name} is no longer this site’s translation service.`)
    if (options.locked() || !options.enabled())
      return stop('This site takes no translation back now.')
    const principal = await service.principal(job.sentBy.key)
    if (!principal)
      return stop(`${job.sentBy.name} can no longer sign in, so nothing can be taken back.`)
    const items = await store.items(id)
    const call = { signal: new AbortController().signal }
    let texts: readonly TranslatedText[]
    try {
      if (!held.texts && !job.service.id) await store.noteTry(id, { ...held, asked: true })
      if (held.texts) texts = held.texts
      else if (connector.translate)
        texts = (await connector.translate(orderOf(job, items), call)).texts
      else if (!job.service.id) {
        const submitted = await (connector.submit as NonNullable<TranslationConnector['submit']>)(
          orderOf(job, items),
          call,
        )
        return again({ serviceId: submitted.id, waiting: `With ${name}.`, failingSince: null })
      } else {
        const got = await (connector.collect as NonNullable<TranslationConnector['collect']>)(
          job.service.id,
          call,
        )
        if (!got.ready)
          return again({
            waiting: got.says || `${name} has not finished it yet.`,
            failingSince: null,
          })
        texts = got.texts
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      const since = job.service.failingSince ?? now
      logger('translation').warning('{service} failed for the job {job}: {error}', {
        service: name,
        job: id,
        error: message,
      })
      if (now.getTime() - since.getTime() >= SERVICE_FAILING_DAY_MS)
        return stop(`${message} It has failed for a day, so it is no longer tried.`, since)
      return again({ waiting: message, failingSince: since })
    }
    if (!Array.isArray(texts)) texts = []
    const back = returnOf(items, texts)
    const answered: TranslationTry = { ...held, texts }
    await store.noteTry(id, answered)
    try {
      mayTake(principal, job, items)
      if (!back.items.some((units) => units.some((u) => u && 'text' in u)))
        throw refuse(409, `Nothing came back from ${name} that can be used.`)
      await place(principal, job, items, back, {
        source: 'job',
        missing: `It did not come back from ${name}.`,
        from: name,
        held: answered,
      })
    } catch (error) {
      if (!(error instanceof TranslationRefusal)) {
        const waiting = error instanceof Error ? error.message : String(error)
        await again({ waiting }, { by: '', cuts: held.cuts, texts })
        throw new JobGivenUpError(waiting, { cause: error })
      }
      await stop(error.message)
    }
  }

  /**
   * What a try comes to where nothing is put in place, each recorded whole: it stops, or is made
   * again. `left` is what the next has of this one.
   */
  function endingsOf(id: string, tries: number, now: Date) {
    const ended = (left: TranslationTry | undefined) =>
      left ? store.noteTry(id, left) : store.tryEnded(id)
    return {
      stop: (waiting: string, failingSince?: Date, left?: TranslationTry) =>
        db.transaction(async () => {
          await store.serviceSaid(id, { waiting, failingSince, nextTryAt: null, stoppedAt: now })
          await ended(left)
        }),
      again: (update: ServiceUpdate, left?: TranslationTry) =>
        db.transaction(async () => {
          const at = new Date(now.getTime() + serviceRetryDelayMs(tries))
          await store.serviceSaid(id, { ...update, nextTryAt: at, stoppedAt: null })
          await ended(left)
          await options.service?.queue(id, tries, at)
        }),
    }
  }

  /**
   * Story 965: a try whose server stopped is made again, or what came back is put in place where
   * it had begun to be. A service that may have the job is not given it again unasked.
   */
  async function cutOff(job: TranslationJob, held: TranslationTry, now: Date): Promise<void> {
    const service = job.service as TranslationJobService
    const cuts = held.cuts + 1
    if (job.state === 'review') return finishPlacing(job, { ...held, cuts })
    // Someone has tried it again since, or closed it.
    if (job.state !== 'sent' || service.nextTryAt || service.stoppedAt) return
    const { stop, again } = endingsOf(job.id, service.tries, now)
    const left: TranslationTry = { by: '', cuts, texts: held.texts, workspace: held.workspace }
    if (held.asked)
      return stop(
        `The site stopped before ${service.name} answered, so ${service.name} may already have this. If you try again it is sent again, and may be charged for twice.`,
      )
    if (cuts >= MOST_CUT_OFF)
      return stop(
        'The site stopped each of the five times this was tried, so it is no longer tried.',
        undefined,
        { ...left, cuts: 0 },
      )
    await again(
      {
        waiting: held.texts
          ? 'The site stopped before what came back was in place.'
          : service.id
            ? `The site stopped as ${service.name} was asked for it.`
            : 'The site stopped before it was sent.',
      },
      left,
    )
  }

  /** The rest of what came back put in the workspace a stop left it in, and it goes to review. */
  async function finishPlacing(job: TranslationJob, held: TranslationTry): Promise<void> {
    if (!held.texts || held.workspace !== job.workspaceId) return
    const items = await store.items(job.id)
    const name = (job.service as TranslationJobService).name
    try {
      if (held.cuts >= MOST_CUT_OFF)
        throw refuse(409, 'The site stopped each time this was put in place.')
      await store.noteTry(job.id, held)
      const principal = await options.service?.principal(job.sentBy.key)
      if (!principal) throw refuse(409, `${job.sentBy.name} can no longer sign in.`)
      await place(principal, job, items, returnOf(items, held.texts), {
        source: 'job',
        missing: `It did not come back from ${name}.`,
        from: name,
        held,
      })
    } catch (error) {
      if (error instanceof WriteRejectedError) throw error
      const says = error instanceof Error ? error.message : String(error)
      for (const item of await store.items(job.id))
        if (!item.returned && item.problems.length === 0)
          await store.returned(job.id, item.position, null, [{ label: item.name, says }])
      await store.cameBack(job.id)
    }
  }

  /**
   * Story 600: asks the service for a job now. The back office's "Try now" queues the try, so its
   * request never waits on the service; the command line, with `wait`, makes it and answers.
   */
  async function collect(
    principal: Principal,
    id: string,
    { wait = false }: { wait?: boolean } = {},
  ): Promise<JobDetail> {
    takesJobs()
    const { job } = await jobNamed(principal, id)
    if (!job.service) throw refuse(409, 'This job went out as a file: upload what comes back.')
    if (job.state === 'review') throw refuse(409, 'Its translation is already in a workspace.')
    if (job.state !== 'sent') throw refuse(409, 'This job is already closed.')
    if (!options.service) throw refuse(409, 'No translation service is named on this site.')
    const tries = await store.tryNow(job.id)
    if (tries === undefined) throw refuse(409, 'This job is already closed.')
    if (wait) await attempt(job.id, tries)
    else await options.service.queue(job.id, tries, new Date())
    return show(principal, id)
  }

  /**
   * Story 600: the jobs that came back for review, as the Inbox lists them. `you`: those in review
   * that were sent by this person or shared with them; `done`: theirs that have left review;
   * `everything`: every one they may open.
   */
  async function inbox(
    principal: Principal,
    show: 'you' | 'everything' | 'done',
  ): Promise<Array<{ key: string; at: Date; item: () => Promise<InboxTranslation> }>> {
    const back = (await store.all()).filter(
      (job): job is TranslationJob & { returnedAt: Date } =>
        job.returnedAt !== null &&
        (show === 'you'
          ? job.state === 'review' && isFor(principal, job)
          : show === 'done'
            ? job.state !== 'review' && isFor(principal, job)
            : true),
    )
    const shown: typeof back = []
    if (show === 'everything') {
      const outlines = await store.outline(back.map((j) => j.id))
      for (const job of back)
        if (await mayOpen(principal, job, outlines.get(job.id) ?? [])) shown.push(job)
    } else shown.push(...back)
    return shown.map((job) => ({
      key: job.id,
      at: job.returnedAt,
      item: async () => {
        const [view] = await views([job])
        const items = await store.items(job.id)
        return {
          kind: 'translation',
          key: job.id,
          name: job.name,
          language: job.language,
          languageName: view?.languageName ?? job.language,
          service: job.service?.name ?? null,
          state: job.state,
          sentBy: job.sentBy,
          sharedWith: job.sharedWith,
          pages: items.filter((i) => i.kind === 'page').length,
          dictionary: items.filter((i) => i.kind === 'dictionary').length,
          problems: items.reduce((n, i) => n + i.problems.length, 0),
          workspace: view?.workspace ?? null,
          at: job.returnedAt.toISOString(),
        }
      },
    }))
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

  return {
    ...{ status, list, show, showFor, jobFor, send, file, cancel, take, takeFile, mark },
    ...{ service, collect, attempt, inbox },
  }
}
