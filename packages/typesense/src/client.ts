/**
 * Typesense's HTTP API over `fetch`, each call with a time limit. Whatever keeps an answer
 * from coming back is `SiteSearchUnavailable`; the key is in no message.
 */
import { SiteSearchUnavailable } from '@crombolo/core'

export interface TypesenseConnection {
  /** Where the server answers, such as `http://typesense:8108`. */
  url?: string
  /** An API key of the server's. Keep it in the environment. */
  key?: string
  fetch?: typeof fetch
}

export interface Answer<T> {
  status: number
  body: T
}

const READ_MS = 4_000
const WRITE_MS = 30_000

export class TypesenseClient {
  readonly #connection: TypesenseConnection

  constructor(connection: TypesenseConnection) {
    this.#connection = connection
  }

  /** The answer as JSON, whichever status it has below 500. */
  async ask<T>(method: string, path: string, body?: unknown): Promise<Answer<T>> {
    const { status, text } = await this.#send(method, path, body)
    try {
      return { status, body: JSON.parse(text) as T }
    } catch {
      throw new SiteSearchUnavailable(`Typesense answered ${status}, and not in JSON.`)
    }
  }

  /** As `ask`, and anything but success is a failure, except a 404 as undefined. */
  async find<T>(path: string): Promise<T | undefined> {
    const answer = await this.ask<T & { message?: string }>('GET', path)
    if (answer.status === 404) return undefined
    return this.#succeeded(answer)
  }

  async must<T>(method: string, path: string, body?: unknown): Promise<T> {
    return this.#succeeded(await this.ask<T & { message?: string }>(method, path, body))
  }

  /** Deletes what is there; nothing there is as good. */
  async drop(path: string): Promise<void> {
    const answer = await this.ask<{ message?: string }>('DELETE', path)
    if (answer.status !== 404) this.#succeeded(answer)
  }

  /** Lines of JSON, each answered with one. */
  async lines(path: string, documents: readonly string[]): Promise<ImportLine[]> {
    const { status, text } = await this.#send('POST', path, documents.join('\n'))
    if (status !== 200) throw new SiteSearchUnavailable(`Typesense answered ${status}: ${text}`)
    return text.split('\n').map((line) => JSON.parse(line) as ImportLine)
  }

  #succeeded<T>(answer: Answer<T & { message?: string }>): T {
    if (answer.status < 300) return answer.body
    throw new SiteSearchUnavailable(
      answer.status === 401
        ? 'Typesense refuses the key.'
        : `Typesense answered ${answer.status}: ${answer.body.message ?? ''}`,
    )
  }

  async #send(method: string, path: string, body?: unknown) {
    const { url, key, fetch: send = fetch } = this.#connection
    if (!url || !key) throw new SiteSearchUnavailable('Typesense has no url or key set.')
    try {
      const response = await send(`${url.replace(/\/+$/, '')}${path}`, {
        method,
        headers: { 'x-typesense-api-key': key, 'content-type': 'application/json' },
        body: body === undefined || typeof body === 'string' ? body : JSON.stringify(body),
        signal: AbortSignal.timeout(
          method === 'GET' || path === '/multi_search' ? READ_MS : WRITE_MS,
        ),
      })
      const text = await response.text()
      if (response.status >= 500)
        throw new SiteSearchUnavailable(`Typesense answered ${response.status}.`)
      return { status: response.status, text }
    } catch (error) {
      if (error instanceof SiteSearchUnavailable) throw error
      throw new SiteSearchUnavailable(
        (error as Error)?.name === 'TimeoutError'
          ? 'Typesense did not answer in time.'
          : 'Typesense could not be reached.',
        { cause: error },
      )
    }
  }
}

export interface ImportLine {
  success: boolean
  error?: string
}
