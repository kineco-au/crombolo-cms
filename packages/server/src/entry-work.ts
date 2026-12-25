/**
 * What one piece of work, a post, a request or a job, may hand an entry's answers to (story 764):
 * the jobs it queues are recorded as being about the entries it kept, or was itself queued for,
 * so that deleting one deletes them. docs/forms.md, "Deleting an entry".
 */
import {
  type Db,
  entriesAmong,
  JobRepository,
  type JobWork,
  recordEntryWork,
} from '@crombolo/data/store'

const UUIDS = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g

/** The keys a text has in it, any of which may be an entry's. Pure. */
export const keysIn = (text: string): string[] => [...new Set(text.match(UUIDS))]

/** `one`: all of it is one visitor's, and so is what it queues; otherwise each entry may be another's. */
type Extent = { one: string } | 'several' | 'gone'

export class EntryWork {
  readonly #own = crypto.randomUUID()
  readonly #kept = new Set<string>()
  /** The work of what names entries of its own, by those entries. */
  readonly #naming = new Map<string, string>()
  /** Jobs queued before the entry they may be about was kept. */
  #early: string[] = []
  #queued = false

  /** `form` is a form's post; `job` the job that is running, by its id. */
  constructor(private readonly from: { form?: boolean; job?: string } = {}) {}

  /** Whether it has kept an entry that still stands. */
  get keeps(): boolean {
    return this.#kept.size > 0
  }

  async #extent(db: Db): Promise<Extent> {
    if (this.from.form) return { one: this.#own }
    if (this.from.job === undefined) return 'several'
    const work = await new JobRepository(db).workOf(this.from.job)
    // The job went with its entry while it ran.
    if (work === undefined) return 'gone'
    return work === null ? 'several' : { one: work }
  }

  /** An entry this work has just stored. */
  async kept(db: Db, entry: string): Promise<void> {
    this.#kept.add(entry)
    const extent = await this.#extent(db)
    if (extent === 'gone') return
    const work = extent === 'several' ? this.#own : extent.one
    if (this.#early.length > 0)
      await new JobRepository(db).tie(this.#early.splice(0), { work, entries: [entry] })
    else if (this.#queued || (extent !== 'several' && this.from.job !== undefined))
      await recordEntryWork(db, { work, entries: [entry] })
    else return
    this.#queued = true
  }

  /** An entry it kept has been taken back, as its post was refused. */
  takenBack(entry: string): void {
    this.#kept.delete(entry)
  }

  /**
   * The work a job is to be queued as, `named` being the keys it has in it; undefined where no
   * entry is near it, and `gone` where its entry has been deleted, so that it is not queued.
   */
  async of(db: Db, named: readonly string[]): Promise<JobWork | undefined | 'gone'> {
    const extent = await this.#extent(db)
    if (extent === 'gone') return 'gone'
    const others = named.filter((key) => !this.#kept.has(key))
    const about = [
      ...named.filter((key) => this.#kept.has(key)),
      ...(others.length > 0 ? await entriesAmong(db, others) : []),
    ].sort()
    if (extent !== 'several') {
      this.#queued = true
      return { work: extent.one, entries: [...new Set([...this.#kept, ...about])] }
    }
    if (about.length > 0) {
      const key = about.join()
      const work = this.#naming.get(key) ?? crypto.randomUUID()
      this.#naming.set(key, work)
      return { work, entries: about }
    }
    if (this.#kept.size === 0) return undefined
    this.#queued = true
    return { work: this.#own, entries: [...this.#kept] }
  }

  /** A job queued with no entry near it: one kept later may be what it was given. */
  queuedEarly(job: string): void {
    this.#early.push(job)
  }
}
