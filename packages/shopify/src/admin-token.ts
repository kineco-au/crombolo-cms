/**
 * The Admin API's token (story 578): a permanent one, as an app made in a store's own admin
 * before 2026 has, or one asked for with an app's client id and secret, which lasts a day and
 * is asked for again before it runs out.
 */
import { CommerceError, commerceBusy } from '@crombolo/core'
import { PLATFORM, storeDomain } from './store.ts'

/** An app made in Shopify's Dev Dashboard, in the same organisation as the store. */
export interface ShopifyApp {
  clientId: string
  clientSecret: string
}

const CALL = 'sign-in'
/** Asked for again this long before Shopify ends it. */
const EARLY_MS = 10 * 60_000
/** Its own limit: one request answers every call waiting, whichever of them gives up. */
const TIMEOUT_MS = 15_000

const REFUSALS: Record<string, string> = {
  shop_not_permitted: 'the app and the store are not in the same Shopify organisation',
  app_not_installed: 'the app is not installed on the store',
  application_cannot_be_found: 'there is no app with that client id',
}

export class AdminToken {
  readonly #store: string
  readonly #from: string | ShopifyApp
  readonly #fetch: typeof fetch
  readonly #now: () => number
  #held: { token: string; until: number } | undefined
  #asking: Promise<string> | undefined

  constructor(
    store: string,
    from: string | ShopifyApp,
    options: { fetch?: typeof fetch; now?: () => number } = {},
  ) {
    this.#store = store
    this.#from = from
    this.#fetch = options.fetch ?? fetch
    this.#now = options.now ?? Date.now
  }

  async get(signal: AbortSignal): Promise<string> {
    if (typeof this.#from === 'string') return this.#from
    if (this.#held && this.#now() < this.#held.until) return this.#held.token
    const app = this.#from
    this.#asking ??= this.#ask(app).finally(() => {
      this.#asking = undefined
    })
    return beforeAborted(this.#asking, signal)
  }

  /** Forgets a token the store refused; true when another can be asked for. */
  refused(token: string): boolean {
    if (typeof this.#from === 'string') return false
    if (this.#held?.token === token) this.#held = undefined
    return true
  }

  async #ask(app: ShopifyApp): Promise<string> {
    const response = await this.#fetch(
      `https://${storeDomain(this.#store)}/admin/oauth/access_token`,
      {
        method: 'POST',
        headers: { accept: 'application/json' },
        body: new URLSearchParams({
          grant_type: 'client_credentials',
          client_id: app.clientId,
          client_secret: app.clientSecret,
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      },
    )
    if (response.status === 429) {
      const after = Number(response.headers.get('retry-after'))
      throw commerceBusy(PLATFORM, CALL, after > 0 ? after * 1000 : 1000)
    }
    const text = await response.text()
    const answer = parsed(text)
    if (!response.ok || typeof answer.access_token !== 'string') {
      // Some refusals are a page, which names its reason in its text.
      const code =
        typeof answer.error === 'string'
          ? answer.error
          : Object.keys(REFUSALS).find((known) => text.includes(known))
      const said = typeof answer.error_description === 'string' ? answer.error_description : code
      const why = (code && REFUSALS[code]) ?? said ?? `Shopify answered ${response.status}`
      throw new CommerceError(PLATFORM, CALL, `was refused: ${why}`)
    }
    const lasts = Number(answer.expires_in) * 1000
    const token = answer.access_token
    if (lasts > 0)
      this.#held = { token, until: this.#now() + Math.max(lasts - EARLY_MS, lasts / 2) }
    return token
  }
}

const parsed = (text: string): Record<string, unknown> => {
  try {
    return (JSON.parse(text) ?? {}) as Record<string, unknown>
  } catch {
    return {}
  }
}

function beforeAborted<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  // A caller that gave up leaves nobody to hear it fail.
  work.catch(() => {})
  if (signal.aborted) return Promise.reject(signal.reason)
  return new Promise((resolve, reject) => {
    const aborted = () => reject(signal.reason)
    signal.addEventListener('abort', aborted, { once: true })
    work.then(resolve, reject).finally(() => signal.removeEventListener('abort', aborted))
  })
}
