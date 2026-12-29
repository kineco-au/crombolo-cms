/**
 * Translation jobs (story 585): what each text of a language was translated from, the jobs
 * sent, and what came back. Who may do what is the caller's to decide. docs/translation.md.
 */
import { normaliseUuid, type TranslatedText } from '@crombolo/core'
import { inboxChanged } from '../cluster.ts'
import type { Db } from '../database.ts'
import { DbDate } from '../dialect.ts'
import { deleteKeyValue, readKeyValue, writeKeyValue } from '../migrations.ts'
import { DictionaryRepository } from './dictionary.ts'

/** `review`: what came back is in its workspace; `done`: that workspace was merged. */
export type TranslationJobState = 'sent' | 'review' | 'done' | 'cancelled'
export type TranslationItemKind = 'page' | 'dictionary'

/** One text as it was sent, with the hash of what it said. */
export interface SentUnit {
  id: string
  label: string
  kind: 'text' | 'html'
  text: string
  hash: string
}

/** A text that did not come back, or did not fit, and why. */
export interface TranslationProblem {
  label: string
  says: string
}

export interface TranslationJobItem {
  position: number
  kind: TranslationItemKind
  key: string
  name: string
  units: SentUnit[]
  /** The translated texts that had a place, by unit; null until something came back. */
  returned: Record<string, string> | null
  problems: TranslationProblem[]
}

/** Where a job sent to a translation service stands with it (story 600). */
export interface TranslationJobService {
  /** The service's name, as its connector gives it. */
  name: string
  /** The id a slow service gave the job, once it was submitted. */
  id: string | null
  /** Why it waits, once something has been said. */
  waiting: string | null
  tries: number
  /** When it is tried next; null while it is being tried, or once it stopped. */
  nextTryAt: Date | null
  /** Since when every try has failed; null while the last one did not. */
  failingSince: Date | null
  /** When it stopped being tried, until someone tries it again. */
  stoppedAt: Date | null
}

/** Someone a job is shared with (story 600): a person or a user group, by key, with its name. */
export interface TranslationShare {
  kind: 'user' | 'group'
  key: string
  name: string
}

export interface TranslationJob {
  id: string
  name: string
  sourceLanguage: string
  language: string
  state: TranslationJobState
  sentBy: { key: string; name: string }
  sentAt: Date
  workspaceId: number | null
  closedAt: Date | null
  /** Null for a job that went out as a file. */
  service: TranslationJobService | null
  /** Who are members of its workspace from the start, beside who sent it. */
  sharedWith: TranslationShare[]
  /** When its translation last came back to review; null until it has. */
  returnedAt: Date | null
}

/** What a try at a service changes of a job. */
export type ServiceUpdate = Partial<
  Pick<TranslationJobService, 'waiting' | 'nextTryAt' | 'failingSince' | 'stoppedAt'> & {
    serviceId: string
  }
>

/** A try at a service, until it ends: what one that a stop cuts off is taken up from (story 965). */
export interface TranslationTry {
  /** The background job making it; empty once it is to be made anew. */
  by: string
  /** How many in a row a stop has cut off. */
  cuts: number
  /** The service was given the job, and has not answered. */
  asked?: true
  /** What it answered, until all of it is in place. */
  texts?: readonly TranslatedText[]
  /** The workspace opened for it. */
  workspace?: number
}

const TRY = 'Crombolo.TranslationTry:'

export interface TranslationSource {
  sourceLanguage: string
  /** The hash of each text's source as it was translated, by unit. */
  units: Record<string, string>
}

/** The one text a dictionary item is. */
export const WORDS_UNIT = 'words'

const read = <T>(text: unknown, otherwise: T): T =>
  text === null || text === undefined ? otherwise : (JSON.parse(String(text)) as T)

export class TranslationRepository {
  #db: Db

  constructor(db: Db) {
    this.#db = db
  }

  /** What each language of these items was translated from, by `<key>|<language>` in lower case. */
  async sources(keys: readonly string[]): Promise<Map<string, TranslationSource>> {
    const out = new Map<string, TranslationSource>()
    for (let at = 0; at < keys.length; at += 500)
      for (const row of await this.#db.q
        .selectFrom('translation_source')
        .selectAll()
        .where('item_key', 'in', keys.slice(at, at + 500).map(normaliseUuid))
        .execute())
        out.set(`${normaliseUuid(String(row.item_key))}|${String(row.language).toLowerCase()}`, {
          sourceLanguage: String(row.source_language),
          units: read<Record<string, string>>(row.units, {}),
        })
    return out
  }

  /** Records what texts were translated from, over what was recorded before. */
  async record(
    key: string,
    language: string,
    sourceLanguage: string,
    units: Readonly<Record<string, string>>,
  ): Promise<void> {
    const before = (await this.sources([key])).get(
      `${normaliseUuid(key)}|${language.toLowerCase()}`,
    )
    const kept =
      before?.sourceLanguage.toLowerCase() === sourceLanguage.toLowerCase() ? before.units : {}
    const row = {
      source_language: sourceLanguage,
      units: JSON.stringify({ ...kept, ...units }),
      updated_at: DbDate.toDb(new Date()),
    }
    await this.#db.q
      .insertInto('translation_source')
      .values({ item_key: normaliseUuid(key), language: language.toLowerCase(), ...row })
      .onConflict((oc) => oc.columns(['item_key', 'language']).doUpdateSet(row))
      .execute()
  }

  /** A new job, waiting; one for a service is due to be tried at once. */
  async create(
    job: Pick<TranslationJob, 'name' | 'sourceLanguage' | 'language' | 'sentBy'> & {
      service?: string
      sharedWith?: readonly TranslationShare[]
    },
    items: ReadonlyArray<Pick<TranslationJobItem, 'kind' | 'key' | 'name' | 'units'>>,
  ): Promise<TranslationJob> {
    const id = crypto.randomUUID()
    await this.#db.transaction(async (tx) => {
      await tx.q
        .insertInto('translation_job')
        .values({
          id,
          name: job.name.slice(0, 255),
          source_language: job.sourceLanguage,
          language: job.language,
          state: 'sent',
          sent_by: normaliseUuid(job.sentBy.key),
          sent_by_name: job.sentBy.name.slice(0, 255),
          sent_at: DbDate.toDb(new Date()),
          ...(job.sharedWith?.length ? { shared_with: JSON.stringify(job.sharedWith) } : {}),
          ...(job.service
            ? { service: job.service.slice(0, 100), next_try_at: DbDate.toDb(new Date()) }
            : {}),
        })
        .execute()
      for (const [position, item] of items.entries())
        await tx.q
          .insertInto('translation_job_item')
          .values({
            job_id: id,
            position,
            kind: item.kind,
            item_key: normaliseUuid(item.key),
            name: item.name.slice(0, 255),
            units: JSON.stringify(item.units),
          })
          .execute()
    })
    return (await this.byId(id)) as TranslationJob
  }

  #jobOf(row: Record<string, unknown>): TranslationJob {
    return {
      id: String(row.id),
      name: String(row.name),
      sourceLanguage: String(row.source_language),
      language: String(row.language),
      state: String(row.state) as TranslationJobState,
      sentBy: { key: normaliseUuid(String(row.sent_by)), name: String(row.sent_by_name) },
      sentAt: DbDate.fromDb(row.sent_at) ?? new Date(0),
      workspaceId: row.workspace_id === null ? null : Number(row.workspace_id),
      closedAt: DbDate.fromDb(row.closed_at) ?? null,
      service:
        row.service === null || row.service === undefined
          ? null
          : {
              name: String(row.service),
              id: row.service_id === null ? null : String(row.service_id),
              waiting: row.waiting === null ? null : String(row.waiting),
              tries: Number(row.tries ?? 0),
              nextTryAt: DbDate.fromDb(row.next_try_at) ?? null,
              failingSince: DbDate.fromDb(row.failing_since) ?? null,
              stoppedAt: DbDate.fromDb(row.stopped_at) ?? null,
            },
      sharedWith: read<TranslationShare[]>(row.shared_with, []),
      returnedAt: DbDate.fromDb(row.returned_at) ?? null,
    }
  }

  /** The try under way at a service's job, or cut off. */
  async underWay(id: string): Promise<TranslationTry | undefined> {
    return read<TranslationTry | undefined>(await readKeyValue(this.#db, TRY + id), undefined)
  }

  noteTry = (id: string, held: TranslationTry): Promise<void> =>
    writeKeyValue(this.#db, TRY + id, JSON.stringify(held))

  tryEnded = (id: string): Promise<void> => deleteKeyValue(this.#db, TRY + id)

  /** Its translation is back for review: in the Inbox of who sent it and who it is shared with. */
  async cameBack(id: string): Promise<void> {
    await this.#db.transaction(async (tx) => {
      await tx.q
        .updateTable('translation_job')
        .set({ returned_at: DbDate.toDb(new Date()) })
        .where('id', '=', id)
        .execute()
      await new TranslationRepository(tx).tryEnded(id)
    })
    await inboxChanged(this.#db)
  }

  /**
   * Takes a service's try at a job: only one of the background jobs naming the same try lands,
   * and only while the job waits for one.
   */
  async claimTry(id: string, tries: number): Promise<boolean> {
    const result = await this.#db.q
      .updateTable('translation_job')
      .set({ tries: tries + 1, next_try_at: null })
      .where('id', '=', id)
      .where('state', '=', 'sent')
      .where('service', 'is not', null)
      .where('tries', '=', tries)
      .where('next_try_at', 'is not', null)
      .executeTakeFirst()
    return Number(result.numUpdatedRows) > 0
  }

  /** Records what a try said, while the job still waits. */
  async serviceSaid(id: string, update: ServiceUpdate): Promise<void> {
    const date = (value: Date | null | undefined) =>
      value === undefined ? undefined : value === null ? null : DbDate.toDb(value)
    const set = Object.fromEntries(
      Object.entries({
        waiting:
          update.waiting === undefined ? undefined : (update.waiting?.slice(0, 4000) ?? null),
        service_id: update.serviceId,
        next_try_at: date(update.nextTryAt),
        failing_since: date(update.failingSince),
        stopped_at: date(update.stoppedAt),
      }).filter(([, value]) => value !== undefined),
    )
    if (Object.keys(set).length === 0) return
    await this.#db.q
      .updateTable('translation_job')
      .set(set)
      .where('id', '=', id)
      .where('state', '=', 'sent')
      .execute()
  }

  /** A waiting service job due at once, its day started again; the try it is due as, or undefined. */
  async tryNow(id: string): Promise<number | undefined> {
    const result = await this.#db.q
      .updateTable('translation_job')
      .set({ next_try_at: DbDate.toDb(new Date()), stopped_at: null, failing_since: null })
      .where('id', '=', id)
      .where('state', '=', 'sent')
      .where('service', 'is not', null)
      .executeTakeFirst()
    if (Number(result.numUpdatedRows) === 0) return undefined
    return (await this.byId(id))?.service?.tries
  }

  /** Every job, newest first. */
  async all(): Promise<TranslationJob[]> {
    const rows = await this.#db.q
      .selectFrom('translation_job')
      .selectAll()
      .orderBy('sent_at', 'desc')
      .orderBy('id')
      .execute()
    return rows.map((row) => this.#jobOf(row))
  }

  async byId(id: string): Promise<TranslationJob | undefined> {
    const row = await this.#db.q
      .selectFrom('translation_job')
      .selectAll()
      .where('id', '=', id.toLowerCase())
      .executeTakeFirst()
    return row ? this.#jobOf(row) : undefined
  }

  /** The items of these jobs without their texts, by job. */
  async outline(
    jobs: readonly string[],
  ): Promise<Map<string, Array<{ kind: TranslationItemKind; key: string; name: string }>>> {
    const out = new Map<string, Array<{ kind: TranslationItemKind; key: string; name: string }>>()
    for (let at = 0; at < jobs.length; at += 500)
      for (const row of await this.#db.q
        .selectFrom('translation_job_item')
        .select(['job_id', 'kind', 'item_key', 'name'])
        .where('job_id', 'in', jobs.slice(at, at + 500))
        .orderBy('job_id')
        .orderBy('position')
        .execute()) {
        const id = String(row.job_id)
        out.set(id, [
          ...(out.get(id) ?? []),
          {
            kind: String(row.kind) as TranslationItemKind,
            key: normaliseUuid(String(row.item_key)),
            name: String(row.name),
          },
        ])
      }
    return out
  }

  async items(job: string): Promise<TranslationJobItem[]> {
    const rows = await this.#db.q
      .selectFrom('translation_job_item')
      .selectAll()
      .where('job_id', '=', job)
      .orderBy('position')
      .execute()
    return rows.map((row) => ({
      position: Number(row.position),
      kind: String(row.kind) as TranslationItemKind,
      key: normaliseUuid(String(row.item_key)),
      name: String(row.name),
      units: read<SentUnit[]>(row.units, []),
      returned: read<Record<string, string> | null>(row.returned, null),
      problems: read<TranslationProblem[]>(row.problems, []),
    }))
  }

  /** The pages in the jobs still out or in review that are shared with someone; named, of one workspace's job. */
  async pagesSharedWith(
    who: { user: string; groups: readonly string[] },
    workspaceId?: number,
  ): Promise<ReadonlySet<string>> {
    let asked = this.#db.q
      .selectFrom('translation_job')
      .select(['id', 'shared_with'])
      .where('state', 'in', ['sent', 'review'])
    if (workspaceId !== undefined) asked = asked.where('workspace_id', '=', workspaceId)
    const user = normaliseUuid(who.user)
    const groups = new Set(who.groups.map(normaliseUuid))
    const theirs = (await asked.execute()).filter((row) =>
      read<TranslationShare[]>(row.shared_with, []).some(({ kind, key }) =>
        kind === 'user' ? normaliseUuid(key) === user : groups.has(normaliseUuid(key)),
      ),
    )
    const items = await this.outline(theirs.map((row) => String(row.id)))
    return new Set(
      [...items.values()].flat().flatMap((item) => (item.kind === 'page' ? [item.key] : [])),
    )
  }

  /** The jobs still out or in review that hold an item, by `<key>|<language>` in lower case. */
  async open(keys: readonly string[]): Promise<Map<string, { id: string; name: string }>> {
    const out = new Map<string, { id: string; name: string }>()
    for (let at = 0; at < keys.length; at += 500)
      for (const row of await this.#db.q
        .selectFrom('translation_job_item as i')
        .innerJoin('translation_job as j', 'j.id', 'i.job_id')
        .select(['i.item_key', 'j.language', 'j.id', 'j.name'])
        .where('j.state', 'in', ['sent', 'review'])
        .where('i.item_key', 'in', keys.slice(at, at + 500).map(normaliseUuid))
        .execute())
        out.set(`${normaliseUuid(String(row.item_key))}|${String(row.language).toLowerCase()}`, {
          id: String(row.id),
          name: String(row.name),
        })
    return out
  }

  /** Takes a job from one state to another; false when it had already left it. */
  async move(
    id: string,
    from: TranslationJobState,
    to: TranslationJobState,
    workspaceId: number | null = null,
  ): Promise<boolean> {
    const result = await this.#db.q
      .updateTable('translation_job')
      .set({
        state: to,
        workspace_id: workspaceId,
        closed_at: to === 'done' || to === 'cancelled' ? DbDate.toDb(new Date()) : null,
      })
      .where('id', '=', id)
      .where('state', '=', from)
      .executeTakeFirst()
    const moved = Number(result.numUpdatedRows) > 0
    if (moved && (to === 'done' || to === 'cancelled')) await this.tryEnded(id)
    // Leaving review takes it out of the Inbox; coming into it is told once it is all there.
    if (moved && from === 'review') await inboxChanged(this.#db)
    return moved
  }

  /** What came back for one item. */
  async returned(
    job: string,
    position: number,
    texts: Readonly<Record<string, string>> | null,
    problems: readonly TranslationProblem[],
  ): Promise<void> {
    await this.#db.q
      .updateTable('translation_job_item')
      .set({
        returned: texts ? JSON.stringify(texts) : null,
        problems: problems.length > 0 ? JSON.stringify(problems) : null,
      })
      .where('job_id', '=', job)
      .where('position', '=', position)
      .execute()
  }
}

const jobIn = async (tx: Db, workspaceId: number): Promise<string | undefined> => {
  const row = await tx.q
    .selectFrom('translation_job')
    .select('id')
    .where('workspace_id', '=', workspaceId)
    .where('state', '=', 'review')
    .executeTakeFirst()
  return row ? String(row.id) : undefined
}

/**
 * The job a merged workspace held is done: each text that came back recorded
 * as translated from the source it was sent with. Inside the merge's transaction, before the workspace's rows go.
 */
export async function settleTranslationJob(tx: Db, workspaceId: number): Promise<void> {
  const id = await jobIn(tx, workspaceId)
  if (!id) return
  const jobs = new TranslationRepository(tx)
  const job = (await jobs.byId(id)) as TranslationJob
  // A page taken out of the workspace was not accepted, so says nothing of its translation.
  const held = new Set(
    (
      await tx.q
        .selectFrom('workspace_document as w')
        .innerJoin('node as n', 'n.id', 'w.node_id')
        .select('n.unique_id')
        .where('w.workspace_id', '=', workspaceId)
        .execute()
    ).map((row) => normaliseUuid(String(row.unique_id))),
  )
  const holdsDictionary = await tx.q
    .selectFrom('workspace_file')
    .select('path')
    .where('workspace_id', '=', workspaceId)
    .where('path', '=', 'content/dictionary.jsonl')
    .executeTakeFirst()
  const dictionary = new DictionaryRepository(tx)
  const inDictionary = async (key: string) =>
    (await dictionary.get(key))?.translations.some(
      (t) => t.isoCode.toLowerCase() === job.language.toLowerCase() && t.translation,
    )
  for (const item of await jobs.items(id)) {
    if (!item.returned) continue
    const accepted =
      item.kind === 'page' ? held.has(item.key) : holdsDictionary && (await inDictionary(item.key))
    if (!accepted) continue
    const back = item.returned
    await jobs.record(
      item.key,
      job.language,
      job.sourceLanguage,
      Object.fromEntries(
        item.units.filter((unit) => unit.id in back).map((unit) => [unit.id, unit.hash]),
      ),
    )
  }
  await jobs.move(id, 'review', 'done', workspaceId)
}

/** The job a discarded workspace held waits for its translation again. */
export async function reopenTranslationJob(tx: Db, workspaceId: number): Promise<void> {
  const id = await jobIn(tx, workspaceId)
  if (!id) return
  await tx.q
    .updateTable('translation_job_item')
    .set({ returned: null, problems: null })
    .where('job_id', '=', id)
    .execute()
  const jobs = new TranslationRepository(tx)
  await jobs.move(id, 'review', 'sent')
  // A service's job is not asked again by itself: someone tries it again, or uploads a file.
  if ((await jobs.byId(id))?.service)
    await jobs.serviceSaid(id, {
      waiting: 'What came back was discarded.',
      nextTryAt: null,
      stoppedAt: new Date(),
    })
}
