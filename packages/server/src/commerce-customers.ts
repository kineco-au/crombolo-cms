/**
 * A customer's sign-in through the shop (story 573): the shop's tokens, sealed with the
 * site's secret key in `commerce_customer_sign_in`, one row a sign-in on one device, named
 * by the member's ticket. Refreshed when within a minute of running out; a refusal, or a
 * token that no longer opens, ends the shop's part and leaves the member signed in.
 * Deleted at sign-out, when the ticket's stamp changes, and once a sign-in has outlived
 * the member session. docs/commerce.md, "Customers".
 */
import { OidcClient, type OidcProviderOptions, type OidcTokens } from '@crombolo/auth'
import type { CommerceConnector, Customer } from '@crombolo/core'
import { CustomerSignInRepository, type Db } from '@crombolo/data'
import { requestValues } from '@crombolo/render'
import { openSecret, sealSecret } from './secrets.ts'

const REFRESH_WITHIN_MS = 60_000
const SWEEP_MS = 60 * 60 * 1000

export interface ShopCustomerSessionsOptions {
  db: Db
  secretKey: string
  connector: CommerceConnector
  provider: OidcProviderOptions
  /** How long a member's sign-in lasts: a row older than this names no live ticket. */
  sessionMinutes: number
  log: (message: string) => void
}

export class ShopCustomerSessions {
  readonly #o: ShopCustomerSessionsOptions
  readonly #rows: CustomerSignInRepository
  readonly #client: OidcClient
  #ticket: ((request: Request) => Promise<string | undefined>) | undefined
  #sweep: ReturnType<typeof setInterval> | undefined

  constructor(options: ShopCustomerSessionsOptions) {
    this.#o = options
    this.#rows = new CustomerSignInRepository(options.db)
    this.#client = new OidcClient(options.provider)
  }

  /** How the request's member ticket names its shop sign-in, given by the member sign-in. */
  attach(ticket: (request: Request) => Promise<string | undefined>): void {
    this.#ticket = ticket
  }

  #seal = (value: string) => sealSecret(value, this.#o.secretKey)

  /** Keeps a new sign-in's tokens, and makes a cart already held the customer's; its key. */
  async begin(memberKey: string, tokens: OidcTokens, cartId?: string): Promise<string> {
    const key = await this.#rows.create({
      memberKey,
      accessSealed: this.#seal(tokens.access),
      refreshSealed: tokens.refresh ? this.#seal(tokens.refresh) : undefined,
      idSealed: tokens.id ? this.#seal(tokens.id) : undefined,
      expiresAt: tokens.expiresAt ? new Date(tokens.expiresAt * 1000) : undefined,
    })
    if (cartId)
      await this.identify(cartId, tokens.access).catch((error: unknown) =>
        this.#o.log(`the cart could not be made the customer's: ${(error as Error).message}`),
      )
    return key
  }

  /** Makes a cart the customer's, its lines kept. */
  async identify(cartId: string, token: string): Promise<void> {
    await this.#o.connector.customerSignIn?.identifyCart(cartId, token, {
      context: { culture: '' },
      signal: new AbortController().signal,
    })
  }

  /** Forgets the sign-in; its ID token, with which the shop's own session is ended. */
  async end(key: string): Promise<string | undefined> {
    const sealed = (await this.#rows.byKey(key))?.idSealed
    await this.#rows.remove(key)
    try {
      return sealed ? openSecret(sealed, this.#o.secretKey) : undefined
    } catch {
      return undefined
    }
  }

  /** The sign-in's access token, refreshed when it is about to run out; undefined once it has ended. */
  async token(key: string): Promise<string | undefined> {
    const row = await this.#rows.byKey(key)
    if (!row) return undefined
    try {
      const fresh = !row.expiresAt || row.expiresAt.getTime() - Date.now() > REFRESH_WITHIN_MS
      if (fresh) return openSecret(row.accessSealed, this.#o.secretKey)
      if (!row.refreshSealed)
        throw new Error('its access ran out, and the shop gave no way to renew it')
      const tokens = await this.#client.refresh(openSecret(row.refreshSealed, this.#o.secretKey))
      await this.#rows.update(key, {
        accessSealed: this.#seal(tokens.access),
        refreshSealed: tokens.refresh ? this.#seal(tokens.refresh) : undefined,
        idSealed: tokens.id ? this.#seal(tokens.id) : undefined,
        expiresAt: tokens.expiresAt ? new Date(tokens.expiresAt * 1000) : undefined,
      })
      return tokens.access
    } catch (error) {
      this.#o.log(`a customer's sign-in with the shop ended: ${(error as Error).message}`)
      await this.#rows.remove(key)
      return undefined
    }
  }

  /** The token of the visitor whose page or action this is, if they signed in through the shop. */
  async current(): Promise<string | undefined> {
    const headers = requestValues()?.headers
    if (!headers || !this.#ticket) return undefined
    const key = await this.#ticket(new Request('http://localhost/', { headers }))
    return key ? this.token(key) : undefined
  }

  /** The visitor's customer from the shop, or null; read each time, never kept. */
  async customer(): Promise<Customer | null> {
    const token = await this.current()
    if (!token) return null
    return (
      (await this.#o.connector.customerSignIn?.customer(token, {
        context: { culture: '' },
        signal: new AbortController().signal,
      })) ?? null
    )
  }

  start(): void {
    this.#sweep ??= setInterval(() => void this.sweep().catch(() => {}), SWEEP_MS)
    this.#sweep.unref?.()
  }

  stop(): void {
    if (this.#sweep) clearInterval(this.#sweep)
    this.#sweep = undefined
  }

  /** Removes the sign-ins no ticket can still name. */
  sweep(): Promise<number> {
    return this.#rows.removeBefore(new Date(Date.now() - this.#o.sessionMinutes * 60_000))
  }
}
