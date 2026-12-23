/**
 * What runs when an entry is approved or rejected (story 745): the function its type was given
 * by `onApproved` or `onRejected`, run as a job of the site's from the answers it holds; what a
 * failure says on the entry, and trying it again. docs/forms.md, "What runs when an entry is
 * decided".
 */
import {
  type AskedField,
  type FormValueToStore,
  isOutcome,
  type SiteForm,
  type SiteForms,
  type StoresOf,
  typedAnswers,
  withExtensionStores,
  withFieldWords,
} from '@crombolo/core'
import { type Db, type FormEntry, FormEntryRepository, JobRepository } from '@crombolo/data'
import {
  type DecidedContext,
  type DecidedEntry,
  type DecisionFunction,
  type EntryDecision,
  handEntry,
  type PublishedCache,
  refusesPost,
  type SiteServices,
  sayEntry,
  type TypeSaid,
} from '@crombolo/render'
import type { SchemaSet } from '@crombolo/schema'
import { entryFormKey } from './entry-forms.ts'
import { logger } from './logging.ts'
import { DEFAULT_ATTEMPTS, type JobHandler, type JobInfo } from './owner-jobs.ts'
import { CODE_CHANGES_NO_CONTENT, withSiteWrites } from './site-content.ts'
import {
  entryFields,
  entrySent,
  entryTypeKey,
  type FoundType,
  keyOf,
  typesIn,
  typesSaid,
} from './site-entries.ts'
import { JOBS_REACH_NO_MEMBERS } from './site-members.ts'

const log = logger('forms')

/** The job it runs as. Not a `module.export`, so no site job can take it. */
export const ENTRY_DECIDED_JOB = 'crombolo:entry-decided'

/** Said of a failure the code did not say the reason of. */
export const SOMETHING_WRONG = 'Something went wrong.'

/** What a job's error begins with where its words are the code's own, for whoever reviews. */
const REFUSED = 'Refused: '

/** A decision as its job carries it: which, and when, so that one made since is another. */
interface Decided {
  entry: string
  state: EntryDecision
  at: string
}

/** What the job of an entry's latest decision carries, and no other's. */
export const decisionCarried = (entry: Pick<FormEntry, 'id' | 'state' | 'updateDate'>): string =>
  JSON.stringify({
    entry: entry.id,
    state: entry.state as EntryDecision,
    at: entry.updateDate.toISOString(),
  } satisfies Decided)

const isDecided = (state: FormEntry['state']): state is EntryDecision =>
  state === 'approved' || state === 'rejected'

/** What is wrong, as a job's error keeps it. Pure. */
export function refusal(answer: unknown): string {
  if (!isOutcome(answer)) return `Answered ${(answer as Response).status}.`
  const { message, errors, status } = answer
  // The site's own setting to make, which is nothing to whoever reviews.
  if (message === JOBS_REACH_NO_MEMBERS || message === CODE_CHANGES_NO_CONTENT) return message
  // What is wrong with a field says more than what was refused.
  const words = errors.map((error) => error.message).join(' ') || message
  return words ? `${REFUSED}${words}` : `Answered ${status}.`
}

/** The same of what was thrown, which never reads as the code's own words. */
function thrown(error: unknown): string {
  const words = error instanceof Error ? error.message : String(error)
  return words.startsWith(REFUSED) ? `Error: ${words}` : words
}

/** Why a job failed, as the entry says it. Pure. */
export const failureReason = (error: string | null): string =>
  error?.startsWith(REFUSED) ? error.slice(REFUSED.length) : SOMETHING_WRONG

/** The type an entry is of, with its fields in its form's words. */
interface EntryType {
  alias: string
  /** What an entry of it is listed under. */
  form: string
  formName: string
  fields: readonly AskedField[]
}

export interface EntryDecisionsDeps {
  db: Db
  /** What the forms of the generation serving now say. */
  forms(): SiteForms
  definitions(): SchemaSet
  /** What the actions' modules of that generation give to run. */
  functions(): readonly DecisionFunction[]
  cache: Pick<PublishedCache, 'fieldTools'>
  /** What an extension's field stores, its extension here or gone (story 750). */
  storesOf: StoresOf
  /** Has the site's jobs looked at now. */
  wake(): void
}

export interface EntryDecisions {
  /**
   * Queues what a decision runs, in the transaction that made it: nothing for an entry marked as
   * spam, or of a type with nothing to run.
   */
  queue(tx: Db, entry: FormEntry, by: string): Promise<boolean>
  wake(): void
  /** The entries whose decision, as it stands, failed on its last try, with why. */
  failures(entries: readonly FormEntry[]): Promise<Map<string, string>>
  /** Runs what failed again; false where nothing has. */
  retry(entry: FormEntry): Promise<boolean>
  /** The site's job that runs it. */
  job: JobHandler
  /** A form's type by what its definition says, or in the words of a form over it, by alias. */
  typeSaid(said: TypeSaid, form?: string): EntryType | undefined
}

/** An answer kept with nothing in it is one empty text. */
const answered = (value: FormValueToStore): FormValueToStore => {
  const values = value.values.filter((text) => text !== '')
  return values.length === value.values.length ? value : { ...value, values, labels: undefined }
}

/** An entry as a decision's function is given it, which `site()` can send on. Pure. */
export function decidedEntry(
  of: { key: string; form: string; formName: string; submittedAt: string },
  fields: readonly AskedField[],
  stored: readonly FormValueToStore[],
): DecidedEntry {
  const values = stored.map(answered)
  const { key, form, formName, submittedAt } = of
  return sayEntry({ key, form, values: typedAnswers(fields, values) }, () =>
    entrySent({ form, formName, id: key, submittedAt }, fields, values),
  )
}

export function createEntryDecisions(deps: EntryDecisionsDeps): EntryDecisions {
  const { db } = deps

  const ofForm = ({ alias, name, type, fields }: SiteForm): EntryType | undefined =>
    type.kind === 'form'
      ? {
          alias: type.alias,
          form: alias,
          formName: name,
          fields: withExtensionStores(fields, deps.storesOf),
        }
      : undefined

  const ofType = (found: FoundType | undefined, named?: string): EntryType | undefined => {
    const fields = found?.type.formType && entryFields(deps.definitions(), found, undefined)
    if (!found || typeof fields !== 'object') return undefined
    const { alias, name } = found.type
    return {
      alias,
      form: named ?? alias,
      formName: named ?? name,
      fields: withExtensionStores(fields, deps.storesOf),
    }
  }

  function typeOf(entry: Pick<FormEntry, 'formKey' | 'formAlias'>): EntryType | undefined {
    const form = deps.forms().forms.find((one) => entryFormKey(one) === entry.formKey)
    if (form) return ofForm(form)
    const typeKey = entryTypeKey(entry.formKey)
    return typeKey === undefined
      ? undefined
      : ofType(
          typesIn(deps.definitions()).find((one) => keyOf(one) === typeKey),
          entry.formKey === typeKey ? undefined : entry.formAlias,
        )
  }

  /** What runs for an entry of a type, where a decision has anything to. */
  function runs(entry: Pick<FormEntry, 'formKey' | 'formAlias'>, state: EntryDecision) {
    const functions = deps.functions().filter((one) => one.on === state)
    if (functions.length === 0) return undefined
    const type = typeOf(entry)
    if (!type) return undefined
    const set = deps.definitions()
    const its = functions.find((one) =>
      typesSaid(set, one.type).some((found) => found.type.alias === type.alias),
    )
    return its && { ...its, type }
  }

  const failed = async (entries: readonly FormEntry[]) => {
    const decided = new Map(
      entries
        .filter(({ state }) => isDecided(state))
        .map((entry) => [decisionCarried(entry), entry.id]),
    )
    const jobs = await new JobRepository(db).failedCarrying('site', ENTRY_DECIDED_JOB, [
      ...decided.keys(),
    ])
    return new Map(jobs.map((job) => [decided.get(JSON.stringify(job.payload)), job] as const))
  }

  return {
    typeSaid(said, form) {
      const found = typesSaid(deps.definitions(), said).find((one) => one.type.formType)
      if (form === undefined) return ofType(found)
      const its = deps.forms().forms.find((one) => one.alias === form)
      const type = its && ofForm(its)
      return type?.alias === found?.type.alias ? type : undefined
    },

    async queue(tx, entry, by) {
      if (!isDecided(entry.state) || entry.spam || !runs(entry, entry.state)) return false
      await new JobRepository(tx).enqueue({
        owner: 'site',
        name: ENTRY_DECIDED_JOB,
        payload: decisionCarried(entry),
        maxAttempts: DEFAULT_ATTEMPTS,
        queuedBy: by,
        of: { work: crypto.randomUUID(), entries: [entry.id] },
      })
      return true
    },
    wake: deps.wake,

    async failures(entries) {
      const out = new Map<string, string>()
      for (const [id, job] of await failed(entries))
        if (id) out.set(id, failureReason(job.lastError))
      return out
    },

    async retry(entry) {
      const job = (await failed([entry])).get(entry.id)
      if (!job || !(await new JobRepository(db).retry(job.id))) return false
      deps.wake()
      return true
    },

    async job(decided: Decided, { job, site }: { job: JobInfo; site: SiteServices }) {
      const entry = await new FormEntryRepository(db).byId(decided.entry)
      if (!entry) return
      // Each decision runs once; it is not tried again once another was made in its place.
      if (job.attempt > 1 && decisionCarried(entry) !== JSON.stringify(decided)) {
        log.info('What was {state} of an entry has been decided again, so it is not tried again', {
          state: decided.state,
        })
        return
      }
      const found = runs(entry, decided.state)
      if (!found) return
      const { word } = await deps.cache.fieldTools(entry.culture)
      const given = decidedEntry(
        {
          key: entry.id,
          form: entry.formAlias,
          formName: found.type.formName,
          submittedAt: entry.createDate.toISOString(),
        },
        withFieldWords(found.type.fields, word),
        entry.values,
      )
      const context: DecidedContext = {
        site: () => site,
        signal: job.signal,
        job: { id: job.id, attempt: job.attempt },
      }
      let answer: unknown
      try {
        answer = await withSiteWrites({ via: `action ${found.id}`, source: 'job' }, async () =>
          handEntry(found.run, given, context),
        )
      } catch (error) {
        if (!isOutcome(error)) throw new Error(thrown(error), { cause: error })
        answer = error
      }
      if (refusesPost(answer)) throw new Error(refusal(answer))
    },
  }
}

/** Every reason a decision's function has nothing to run on: its type, and whether it is reviewed. */
export function decisionProblems(
  set: SchemaSet,
  functions: readonly DecisionFunction[],
): Array<{ file: string; message: string }> {
  return functions.flatMap(({ id, file, on, type }) => {
    const its = typesSaid(set, type).filter((found) => found.type.formType)
    const message =
      its.length === 0
        ? `"${id}" runs when an entry of "${type.name}" is ${on}, which is no form's type of this site.`
        : its.some((found) => found.type.formType?.requiresApproval)
          ? undefined
          : `"${id}" runs when an entry of "${type.name}" is ${on}, and that type does not say \`requiresApproval: true\`.`
    return message ? [{ file, message }] : []
  })
}
