/**
 * Making, publishing and undoing a change on a hosted site, waited for as a job (story 1257): asked
 * for again and again, so that no proxy between cuts it off, and through the site's restart.
 */
import type { ChangeJobShown } from '@crombolo/server'
import { Flags } from '@oclif/core'
import { CliError } from '../errors.ts'
import { problemOf, RemoteError } from '../remote/client.ts'

/** How long a command waits for one, in seconds. */
const TIMEOUT_SECONDS = 1800
/** How long a site is asked on that knows of no such job: another server of it may be older. */
const UNKNOWN_MS = 60_000
/** The answers of a site that restarts, or of what stands before it. */
const PASSING = new Set([408, 429, 502, 503, 504, 520, 521, 522, 523, 524])

export const jobTimeoutFlag = {
  timeout: Flags.integer({
    summary: 'with --profile, seconds to wait for a hosted site; it carries on after that',
    default: TIMEOUT_SECONDS,
    min: 1,
  }),
}

/** Whether to ask again: the site is restarting, or the connection was lost on the way. */
export const passing = (failure: unknown): boolean =>
  failure instanceof Response
    ? PASSING.has(failure.status)
    : failure instanceof RemoteError
      ? PASSING.has(failure.problem.status)
      : failure instanceof TypeError ||
        (failure instanceof Error &&
          /ConnectionRefused|ConnectionClosed|ConnectionReset|ECONN|FailedToOpenSocket|TimeoutError/.test(
            `${failure.name} ${(failure as { code?: string }).code ?? ''}`,
          ))

const STAGES = {
  staging: 'staging',
  publishing: 'publishing',
  undoing: 'reverting',
  finishing: 'finishing',
} as const

const LOST = 'The connection was lost. Asking the site how it went…'

export interface JobSends {
  /** The request itself, as a job of this key. */
  begin(headers: Record<string, string>): Promise<Response>
  /** `changes/jobs/{id}`, or all of them with no id. */
  look(id?: string): Promise<Response>
  /** `production on riverside`, and the flags that name it again. */
  where: string
  flags: string
  tell(line: string): void
  /** What a workspace there is called. */
  nameOf(workspace: string): Promise<string>
  timeout?: number | undefined
  /** Shorter in a test. */
  every?: number | undefined
}

/** What the request would have been answered, or why that isn't known. */
export async function throughJob(sends: JobSends): Promise<Response> {
  const key = crypto.randomUUID()
  const deadline = Date.now() + (sends.timeout ?? TIMEOUT_SECONDS) * 1000
  const headers = { prefer: 'respond-async', 'crombolo-job': key }
  let job: ChangeJobShown | undefined
  const goesOn = () =>
    `It is still going on at ${sends.where}. See how it went: crombolo jobs show ${job?.id.slice(0, 8)}${sends.flags}`
  const interrupted = () => {
    if (job) process.stderr.write(`\n${goesOn()}\n`)
    process.exit(130)
  }
  process.once('SIGINT', interrupted)
  const pause = (seconds = 2) =>
    Bun.sleep(Math.min(sends.every ?? seconds * 1000, Math.max(0, deadline - Date.now())))
  let lost = false
  const tellLost = () => {
    if (!lost) sends.tell(LOST)
    lost = true
  }
  try {
    // The key makes it one job however often it is sent.
    while (!job) {
      let answered: Response | undefined
      try {
        answered = await sends.begin(headers)
      } catch (error) {
        if (!passing(error)) throw error
      }
      if (answered?.status === 202) job = (await answered.json()) as ChangeJobShown
      else if (answered && !(passing(answered) && !(await saysWhy(answered)))) return answered
      else {
        tellLost()
        if (Date.now() >= deadline)
          throw new CliError('timeout', `${sends.where} has not answered yet.`, {
            hint: `See whether it began: crombolo jobs list${sends.flags}`,
          })
        await pause()
      }
    }
    let unknownSince: number | undefined
    let said = ''
    while (job.state === 'running' || job.stage === 'finishing') {
      if (job.stage && job.stage !== said) sends.tell(`  ${STAGES[job.stage]}…`)
      said = job.stage ?? said
      if (Date.now() >= deadline) throw new CliError('timeout', goesOn())
      await pause(job.pollAfter)
      try {
        const answered = await sends.look(job.id)
        if (answered.ok) {
          job = (await answered.json()) as ChangeJobShown
          unknownSince = undefined
          lost = false
        } else if (answered.status === 404) {
          unknownSince ??= Date.now()
          if (Date.now() - unknownSince > UNKNOWN_MS) throw await problemOf(answered)
        } else if (passing(answered)) tellLost()
        else throw await problemOf(answered)
      } catch (error) {
        if (!passing(error)) throw error
        tellLost()
      }
    }
    return await answerOf(job, sends.nameOf)
  } finally {
    process.off('SIGINT', interrupted)
  }
}

/** Whether the site itself refused: a proxy has no words of the site's. */
const saysWhy = async (answered: Response): Promise<boolean> => {
  const body = (await answered
    .clone()
    .json()
    .catch(() => undefined)) as { code?: unknown; message?: unknown; title?: unknown } | undefined
  return typeof (body?.code ?? body?.message ?? body?.title) === 'string'
}

/** Its answer; of one whose server stopped after its change was in Main, what is known of it. */
export async function answerOf(job: ChangeJobShown, nameOf: JobSends['nameOf']): Promise<Response> {
  const { body, status } = job.answer ?? {}
  if (job.state === 'failed' && !body)
    throw new CliError('unavailable', job.problem?.title ?? 'The job failed')
  // Answered with no body, it is as empty here.
  if (job.answer)
    return body === null ? new Response(null, { status }) : Response.json(body, { status })
  const { change, workspace } = job
  if (job.kind === 'undo') {
    const made = workspace && { key: workspace, name: await nameOf(workspace) }
    return Response.json(made ? { change: made, undoWorkspace: made } : {})
  }
  return Response.json({
    ...(workspace ? { workspace } : {}),
    ...(change ? { changeId: change, request: { changeKey: change } } : {}),
  })
}
