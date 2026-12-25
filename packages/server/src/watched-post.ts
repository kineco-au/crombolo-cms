/**
 * A preview's post while it is answered (story 802): what the code answering it tells of what it
 * does, where the person posting has the developer tools on. `post-activity.ts` keeps it.
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import { type InterceptedOperation, isOutcome, type ReportPost } from '@crombolo/common'
import type { ScratchKind } from '@crombolo/data'
import { LineRecorder } from '@crombolo/render'
import type { PostAsks } from './form-posts.ts'

/** What it answered, in the action's own words. */
export type PostAnswer = Pick<ReportPost, 'answer' | 'status'> & {
  location?: string
  message?: string
  errors?: ReadonlyArray<{ field: string; message: string }>
}

const answerOf = (status: number): ReportPost['answer'] =>
  status >= 500 ? 'threw' : status >= 400 ? 'refused' : 'accepted'

function ofResponse(response: Response): PostAnswer {
  const { status } = response
  const location = status >= 300 && status < 400 ? response.headers.get('location') : null
  return { answer: answerOf(status), status, ...(location ? { location } : {}) }
}

/** What the lines of one post come to, in characters (story 803). */
const MOST_LINES = 40_000

/** One post, told of what it does as it does it. */
export class WatchedPost {
  /** The key of its record, which is there once it has been answered. */
  readonly id = crypto.randomUUID()
  /** What its form asks; undefined for an action's own form, and one that could not be told. */
  asks: PostAsks | undefined
  /** Whether it is a form's as a component, whose fields say which are sensitive. */
  ofForm = false
  intercepted: readonly InterceptedOperation[] = []
  readonly made: Array<{ kind: ScratchKind; key: string }> = []
  readonly queued: string[] = []
  /** What it writes, what it gives `after()` included. */
  readonly lines = new LineRecorder(MOST_LINES)
  #answer: PostAnswer | undefined

  answered(answer: unknown): void {
    if (answer instanceof Response) this.#answer = ofResponse(answer)
    else if (!isOutcome(answer)) this.#answer = { answer: 'accepted', status: 200 }
    else {
      const { status, message, errors, location } = answer
      this.#answer = {
        answer: answer.isRedirect ? 'accepted' : answerOf(status),
        status,
        ...(answer.isRedirect && location ? { location } : { message, errors }),
      }
    }
  }

  threw(error: unknown): void {
    const message = error instanceof Error ? error.message : String(error)
    this.#answer = { answer: 'threw', status: 500, message }
  }

  /** What it answered: its action's own words, unless the site answered without it. */
  answerWith(response: Response): PostAnswer {
    const said = this.#answer
    return said && (said.answer === 'threw' || response.status < 400 || said.status >= 400)
      ? said
      : ofResponse(response)
  }
}

export const watchingPost = new AsyncLocalStorage<WatchedPost>()

/** The post being answered, where it is watched. */
export const watchedPost = (): WatchedPost | undefined => watchingPost.getStore()
