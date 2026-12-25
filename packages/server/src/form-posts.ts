/**
 * A form's post, sent to the action it names (story 742): held to its form, checked and judged
 * in full before any of the site's code runs, in whichever process that code is. An action made
 * by `formAction` is given the entry; any other is given what the form asks for and no more.
 * `docs/forms.md`, "Sending a form to its action".
 */
import {
  type ActionContext,
  type ActionForm,
  KEEP_ENTRIES_ACTION,
  Outcome,
  ok,
  type ServerAction,
} from '@crombolo/common'
import {
  type AskedField,
  FORM_HONEYPOT_FIELD,
  type SiteForm,
  type SiteForms,
  typedAnswers,
  type UploadSettings,
  withFieldChoices,
  withFieldWords,
} from '@crombolo/core'
import {
  type ExtensionFieldsPort,
  formActionProblem,
  handEntry,
  interceptsFor,
  interceptsHere,
  isFormAction,
  type PostedMemberEntry,
  type PublishedCache,
  refusalOf,
  sayEntry,
} from '@crombolo/render'
import { checkSent, entrySent, FULL, PASSWORD } from './entry-answers.ts'
import { askable, extensionErrors, NOT_OFFERED } from './extension-fields.ts'
import type { HeldSends, LetGo } from './held-sends.ts'
import { logger } from './logging.ts'
import type { FormEntries, FormEntryToKeep, KeptFormEntry } from './site-entries.ts'
import { ACTION_FORGED, FORM_GONE, FormPostRefused } from './workspace-posts.ts'

const log = logger('forms')

/** What a post's form says beside its answers. */
export interface ActionPost {
  form: ActionForm
  /** The fields to check, for a step going forward; nothing is sent. */
  step?: string[]
}

// ------------------------------------------------------------------ its entries

/** What one post keeps its entry through: no more once it is answered. */
export type PostEntries = Pick<FormEntries, 'full'> & {
  /** `message` is what its sender is told, wherever the action that says so is running. */
  keep(entry: FormEntryToKeep & { message?: string }): ReturnType<FormEntries['keep']>
}

/**
 * One post's way to keep an entry. `settle` ends it: where the post was refused, or failed, what
 * its action had accepted is taken back.
 */
export function entriesOfPost(entries: FormEntries) {
  const asked: Array<ReturnType<FormEntries['keep']>> = []
  let settled: Promise<void> | undefined
  let accepted: { key: string; message?: string } | undefined
  const end = async (stands: boolean) => {
    for (const one of await Promise.allSettled(asked)) {
      if (stands || one.status === 'rejected' || !one.value.isOk()) continue
      const kept: KeptFormEntry = one.value.value
      await entries.drop(kept).catch((error: unknown) =>
        log.error('An entry of a post that was refused could not be taken back: {error}', {
          error: (error as Error).message,
        }),
      )
    }
  }
  return {
    full: entries.full,
    async keep({ message, ...entry }: FormEntryToKeep & { message?: string }) {
      if (settled) throw new Error('This form’s post has been answered, so its entry is not kept.')
      const kept = entries.keep(entry)
      asked.push(kept)
      const answer = await kept
      if (answer.isOk()) accepted = { key: answer.value.key, ...(message ? { message } : {}) }
      return answer
    },
    /** The entry it has kept, if it has. */
    async kept(): Promise<KeptFormEntry | undefined> {
      for (const one of await Promise.allSettled(asked))
        if (one.status === 'fulfilled' && one.value.isOk()) return one.value.value
      return undefined
    },
    /** The entry kept and what its sender is told; undefined where none is. */
    accepted: () => accepted,
    /** Only the first call counts. */
    settle(stands: boolean): Promise<void> {
      settled ??= end(stands)
      return settled
    },
  }
}

/**
 * What ends a post, the first time it is called: what its action accepted is kept, and what it
 * asked to send let go, or neither. One whose sends cannot be queued is taken back.
 */
export function settlingPost(
  entries: ReturnType<typeof entriesOfPost>,
  sends: HeldSends,
  letGo: LetGo,
): (stands: boolean) => Promise<void> {
  let ended: Promise<void> | undefined
  const end = async (stands: boolean) => {
    const takeBack = async () => {
      const settled = entries.settle(false)
      const kept = await entries.kept()
      if (kept) sends.work.takenBack(kept.key)
      await settled
    }
    if (!stands) {
      await Promise.all([sends.end(false), takeBack()])
      return
    }
    try {
      await letGo(await sends.end(true, await entries.kept()), sends.work)
    } catch (error) {
      await takeBack()
      throw error
    }
    await entries.settle(true)
  }
  return (stands) => {
    ended ??= end(stands)
    return ended
  }
}

// ------------------------------------------------------------------ the post

export interface FormPostDeps {
  /** What the forms of the views that drew it say. */
  said: SiteForms
  cache: PublishedCache
  entries: PostEntries
  uploads?: UploadSettings
  /** What checks the fields an extension makes (story 750). */
  extensionFields: ExtensionFieldsPort
}

/** One post to an action, as it arrived: its form, where a form drew it, held to its signature. */
export interface PostedToAction {
  id: string
  /** Undefined for a form that names none, and for one the site no longer has. */
  action: ServerAction | undefined
  form: FormData
  context: ActionContext
  post?: ActionPost
}

const lists = (files: ReadonlyMap<string, File[]>, applies: readonly string[]) =>
  [...files].filter(([field]) => applies.includes(field))

/** The form a post says it is of, where that form is sent to this action. */
function formOfPost(said: SiteForms, { id, action, post }: PostedToAction): SiteForm {
  const form = said.forms.find((one) => one.alias === post?.form.form)
  if (!form || (form.action ?? KEEP_ENTRIES_ACTION) !== id || (form.action && !action))
    throw new FormPostRefused(404, FORM_GONE)
  const problem = formActionProblem(form, action)
  if (problem) throw new Error(problem)
  return form
}

/** What a watched post is told of its form (story 802): its component, and which answers are sensitive. */
export interface PostAsks {
  component: string
  sensitive: string[]
}

/** What the form a post says it is of asks; undefined for one these forms do not have. Pure. */
export function postAsks(said: SiteForms, post: ActionPost | undefined): PostAsks | undefined {
  const form = post && said.forms.find((one) => one.alias === post.form.form)
  return (
    form && {
      component: form.component,
      sensitive: form.fields.filter((field) => field.sensitive).map((field) => field.alias),
    }
  )
}

/** Its fields as the page that drew it asked them. */
async function asked(
  { cache }: FormPostDeps,
  form: SiteForm,
  post: ActionPost,
): Promise<AskedField[]> {
  const tools = await cache.fieldTools(post.form.culture)
  return withFieldWords(withFieldChoices(form.fields, tools.choices), tools.word)
}

/**
 * Runs an action for a post, wherever its code is. Throws a `FormPostRefused` for one that is
 * not of a form sent to it.
 */
export async function runPosted(
  deps: FormPostDeps,
  posted: PostedToAction,
  now = Date.now(),
): Promise<unknown> {
  const { action, form: data, context, post } = posted
  if (!post) {
    if (!action || isFormAction(action)) throw new FormPostRefused(403, ACTION_FORGED)
    return action(data, context)
  }
  const form = formOfPost(deps.said, posted)
  const { extensionFields } = deps
  const fields = await askable(extensionFields, await asked(deps, form, post))
  if (!fields) return Outcome.unprocessableContent([], NOT_OFFERED)
  const sent = { answers: [...data.entries()], from: 'form' as const }
  if (post.step) {
    const checked = checkSent(fields, sent, { uploads: deps.uploads, only: post.step })
    const errors = [
      ...checked.errors,
      ...(await extensionErrors(extensionFields, fields, checked, post.step)),
    ]
    return errors.length > 0 ? Outcome.unprocessableContent(errors) : ok(undefined)
  }

  const { minimumSubmitSeconds: least, maxEntries: most } = form.type
  const spam =
    data.getAll(FORM_HONEYPOT_FIELD).some((value) => typeof value !== 'string' || value.trim()) ||
    (least !== undefined && now - post.form.at < least * 1000)
  const key = form.key ?? form.alias
  const intercepted = await interceptsFor(action)
  if (most !== undefined && (await deps.entries.full({ key, most, intercepted })))
    return Outcome.unprocessableContent([], FULL)

  const checked = checkSent(fields, sent, { uploads: deps.uploads })
  const errors = [...checked.errors, ...(await extensionErrors(extensionFields, fields, checked))]
  if (errors.length > 0) return Outcome.unprocessableContent(errors)

  const { applies, values } = checked
  const files = lists(checked.files, applies)
  const sentFiles = files.flatMap(([field, all]) =>
    all.map((file): [string, File] => [field, file]),
  )
  const keep = (extra: Pick<FormEntryToKeep, 'intercepted' | 'spam'> & { message?: string }) =>
    deps.entries.keep({
      form: { key, alias: form.alias, name: form.name },
      culture: post.form.culture,
      values: values.filter(({ fieldAlias }) => !PASSWORD.test(fieldAlias)),
      files: sentFiles,
      ...extra,
    })
  // Kept for someone to look at, whatever the action does, and answered as any other.
  if (spam) {
    await keep({ intercepted, spam: true })
    return ok(undefined)
  }

  let kept: ReturnType<typeof keep> | undefined
  let stored: KeptFormEntry | undefined
  const submittedAt = new Date(now).toISOString()
  /** The entry as a call sends it, its id and its uploads' addresses with it once it is kept. */
  const said = () => ({
    ...entrySent(
      {
        form: form.alias,
        formName: form.name,
        id: stored?.key ?? null,
        submittedAt,
        ofPost: true,
      },
      fields,
      stored?.values ?? values,
    ),
    files: sentFiles,
  })
  const entry: PostedMemberEntry = {
    form: form.alias,
    values: typedAnswers(fields, values),
    files: Object.fromEntries(files),
    given: post.form.values ?? {},
    async accept(options = {}) {
      const { message } = options
      kept ??= interceptsHere().then((here) =>
        keep({ intercepted: here, ...(message === undefined ? {} : { message: String(message) }) }),
      )
      const answer = await kept
      if (!answer.isOk()) return answer
      stored = answer.value
      if (options.redirectTo !== undefined) return Outcome.seeOther(options.redirectTo)
      const { key, values } = answer.value
      return ok(sayEntry({ key, values: typedAnswers(fields, values) }, said))
    },
    refuse: refusalOf,
  }
  sayEntry(entry, said)
  const password = fields.find(
    ({ alias, input }) => input === 'password' && applies.includes(alias),
  )
  // Not enumerable, so that it is not in the entry logged, copied or made JSON.
  if (password && checked.submitted[password.alias]?.[0])
    Object.defineProperty(entry, 'password', { value: checked.submitted[password.alias]?.[0] })

  if (!action) return entry.accept()
  if (isFormAction(action)) return handEntry(action, entry, context)
  return action(checkedForm(fields, checked, data), context)
}

/** What an ordinary action is given: the answers as they were checked, and nothing else that was posted. */
function checkedForm(
  fields: readonly AskedField[],
  { applies, values, submitted, files }: ReturnType<typeof checkSent>,
  data: FormData,
): FormData {
  const form = new FormData()
  for (const { alias, input, kind } of fields) {
    if (!applies.includes(alias)) continue
    if (input === 'upload') for (const file of files.get(alias) ?? []) form.append(alias, file)
    else {
      const kept =
        input === 'password'
          ? (submitted[alias] ?? []).slice(0, 1)
          : (values.find(({ fieldAlias }) => fieldAlias === alias)?.values ?? [])
      const answers = kind === 'boolean' ? kept.filter((value) => value === 'true') : kept
      for (const answer of answers) form.append(alias, answer)
      if (kept.length === 0 && data.has(alias)) form.append(alias, '')
    }
  }
  return form
}
