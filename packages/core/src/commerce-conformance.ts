/**
 * The checks every commerce connector is held to (story 565), run against a
 * connector by its own tests: search, items, products, collections, finding,
 * handles, cancellation, the cart (story 572) and webhooks. It needs no test framework and answers a
 * report, as the search providers' suite does. docs/commerce.md, "Connectors".
 */
import {
  boundedCommerce,
  COMMERCE_TIMEOUT_MS,
  type CommerceCall,
  type CommerceConnector,
  type CommerceContext,
  type CommerceWebhookRequest,
  type Product,
} from './commerce.ts'
import type { Catalogue } from './commerce-catalogue.ts'

export interface CommerceConformanceCheck {
  name: string
  ok: boolean
  detail?: string
}

export interface CommerceConformanceReport {
  passed: boolean
  checks: CommerceConformanceCheck[]
}

/** What the connector's catalogue is known to hold, for the checks to ask for. */
export interface CommerceConformanceOptions {
  connector: CommerceConnector
  /** A product's handle, in `collection`, whose title holds `word`. */
  product: string
  /** A collection's handle, holding more than one product. */
  collection: string
  /** A word in the titles of more than one product. */
  word: string
  /** The context every call is made in; '' culture and no country when unset. */
  context?: CommerceContext
  /**
   * A variant that can be bought, and a discount code that applies to it, for the
   * cart's checks (story 572); skipped without them.
   */
  cart?: { variant: string; discountCode?: string }
  /**
   * Story 573: a customer's token from the platform's sign-in, for the customer checks;
   * skipped without it, and refused where the connector offers no sign-in.
   */
  customer?: { token: string }
  /** A SKU of `product`'s, for the SKU check (story 575); skipped without it. */
  sku?: string
  /** A notice the platform signed, and one it did not; the webhook checks are skipped without them. */
  webhook?: { signed: CommerceWebhookRequest; forged: CommerceWebhookRequest }
  /**
   * Story 578: a catalogue of products the platform does not have yet, for the stock
   * checks; skipped without it. It is written into the platform.
   */
  stock?: Catalogue
}

class Failed extends Error {}

function expect(condition: boolean, detail: string): void {
  if (!condition) throw new Failed(detail)
}

const MISSING = 'crombolo-conformance-none-by-this-name'

/** Runs every check against the connector, each call bounded as Crombolo bounds it. */
export async function commerceConnectorConformance(
  options: CommerceConformanceOptions,
): Promise<CommerceConformanceReport> {
  const checks: CommerceConformanceCheck[] = []
  const check = async (name: string, run: () => Promise<void>) => {
    try {
      await run()
      checks.push({ name, ok: true })
    } catch (error) {
      checks.push({
        name,
        ok: false,
        detail: error instanceof Error ? error.message : String(error),
      })
    }
  }
  const raw = options.connector
  const platform = boundedCommerce(raw)
  const context = options.context ?? { culture: '' }
  const call = (): CommerceCall => ({ context, signal: new AbortController().signal })

  await check('names its platform', async () => {
    expect(typeof raw.name === 'string' && raw.name.trim() !== '', 'name is empty')
  })

  await check('search: matches titles, by kind, at most first', async () => {
    const found = await platform.search(options.word, { first: 50 }, call())
    const products = found.items.filter((item) => item.kind === 'product')
    expect(products.length >= 2, `${products.length} products match "${options.word}"`)
    expect(
      found.items.every((item) => item.id && item.handle && item.title),
      'an item without its id, handle or title',
    )
    expect(
      found.items.every((item) => ['active', 'draft', 'unlisted'].includes(item.status)),
      'an item whose status is not active, draft or unlisted',
    )
    expect(
      products.every(
        (item) => item.price === undefined || /^-?\d+(\.\d+)?$/.test(item.price.amount),
      ),
      'a product whose price is not a decimal',
    )
    const only = await platform.search(options.word, { first: 50, kinds: ['collection'] }, call())
    expect(
      only.items.every((item) => item.kind === 'collection'),
      'a product among collections only',
    )
    const one = await platform.search(options.word, { first: 1 }, call())
    expect(one.items.length === 1, `first: 1 gave ${one.items.length}`)
    expect(one.next !== undefined, 'more matches, but no cursor for them')
    const two = await platform.search(options.word, { first: 1, after: one.next }, call())
    expect(
      two.items.length === 1 && two.items[0]?.id !== one.items[0]?.id,
      'the next page repeats the first',
    )
    const none = await platform.search(MISSING, { first: 10 }, call())
    expect(none.items.length === 0 && none.next === undefined, 'a word nothing holds matched')
  })

  await check('products: by handle and by id, the same product, whole', async () => {
    const [byHandle] = await platform.products(
      [{ kind: 'product', handle: options.product }],
      call(),
    )
    expect(byHandle?.handle === options.product, `no product "${options.product}"`)
    const product = byHandle as Product
    const [byId] = await platform.products([{ kind: 'product', id: product.id }], call())
    expect(byId?.id === product.id && byId.handle === product.handle, 'by id is another product')
    expect(product.variants.length > 0, 'a product with no variants')
    expect(
      product.images.every((image) => image.url !== ''),
      'an image without its address',
    )
    for (const variant of product.variants) {
      expect(/^-?\d+(\.\d+)?$/.test(variant.price.amount), `price "${variant.price.amount}"`)
      expect(/^[A-Z]{3}$/.test(variant.price.currency), `currency "${variant.price.currency}"`)
    }
    const amounts = product.variants.map((variant) => Number(variant.price.amount))
    expect(
      Number(product.priceRange.min.amount) === Math.min(...amounts) &&
        Number(product.priceRange.max.amount) === Math.max(...amounts),
      "the price range is not its variants' prices",
    )
    expect(
      product.available === product.variants.some((variant) => variant.available),
      "available does not follow its variants'",
    )
    expect(typeof product.extra === 'object' && product.extra !== null, 'extra is not an object')
    expect(['active', 'draft', 'unlisted'].includes(product.status), `status "${product.status}"`)
  })

  await check(
    'items and products: in the order asked, one the platform lacks left out',
    async () => {
      const found = await platform.search(options.word, { first: 2, kinds: ['product'] }, call())
      const [a, b] = found.items
      expect(a !== undefined && b !== undefined, 'two products to ask for')
      if (!a || !b) return
      const refs = [
        { kind: 'product' as const, id: b.id },
        { kind: 'product' as const, handle: MISSING },
        { kind: 'product' as const, handle: a.handle },
      ]
      const items = await platform.items(refs, call())
      expect(items.map((i) => i.id).join() === [b.id, a.id].join(), 'items out of order')
      const products = await platform.products(refs, call())
      expect(products.map((p) => p.id).join() === [b.id, a.id].join(), 'products out of order')
      const both = await platform.items([{ kind: 'product', id: a.id, handle: MISSING }], call())
      expect(both[0]?.id === a.id, 'an id and a stale handle: the id should win')
    },
  )

  await check('collection: itself and its products, paged; none by a name it lacks', async () => {
    const ref = { kind: 'collection' as const, handle: options.collection }
    const first = await platform.collection(ref, { first: 1 }, call())
    expect(first?.collection.handle === options.collection, `no collection "${options.collection}"`)
    expect(first?.products.items.length === 1, 'first: 1 gave more or less than one product')
    expect(first?.products.next !== undefined, 'more products, but no cursor for them')
    const next = await platform.collection(ref, { first: 1, after: first?.products.next }, call())
    expect(
      next?.products.items[0]?.id !== first?.products.items[0]?.id,
      'the next page repeats the first',
    )
    const all = await platform.collection(ref, { first: 250 }, call())
    expect(
      all?.products.items.some((p) => p.handle === options.product) === true,
      `"${options.product}" is not in "${options.collection}"`,
    )
    const missing = await platform.collection(
      { kind: 'collection', handle: MISSING },
      { first: 1 },
      call(),
    )
    expect(missing === null, 'a collection the platform lacks was found')
  })

  // Story 571: a platform offering filters keeps what it counts; one offering none skips this.
  await check(
    'filters: a value chosen keeps as many as it counts; a choice nothing offers changes nothing',
    async () => {
      const ref = { kind: 'collection' as const, handle: options.collection }
      const all = await platform.collection(ref, { first: 250 }, call())
      const filters = all?.products.filters
      if (!all || !filters) return
      const total = all.products.items.length
      const values = filters.flatMap((f) =>
        f.kind === 'values' ? (f.values ?? []).map((v) => ({ name: f.name, ...v })) : [],
      )
      const picked = values.find((v) => v.count > 0 && v.count < total) ?? values[0]
      expect(picked !== undefined, 'filters, but no value to choose')
      if (!picked) return
      const narrowed = await platform.collection(
        ref,
        { first: 250, filters: { [picked.name]: [picked.value] } },
        call(),
      )
      expect(
        narrowed?.products.items.length === picked.count,
        `${picked.name}=${picked.value} kept ${narrowed?.products.items.length}, but counts ${picked.count}`,
      )
      const unknown = await platform.collection(
        ref,
        { first: 250, filters: { [MISSING]: ['none'] } },
        call(),
      )
      expect(
        unknown?.products.items.length === total,
        'a filter the platform does not offer changed the listing',
      )
    },
  )

  await check('find: by words and by collection, paged', async () => {
    const byText = await platform.find({ text: options.word, first: 50 }, call())
    expect(byText.items.length >= 2, `${byText.items.length} products found for the word`)
    const inCollection = await platform.find({ collection: options.collection, first: 50 }, call())
    expect(
      inCollection.items.some((p) => p.handle === options.product),
      'the collection’s product is not found in it',
    )
    const one = await platform.find({ text: options.word, first: 1 }, call())
    const two = await platform.find({ text: options.word, first: 1, after: one.next }, call())
    expect(one.next !== undefined && two.items[0]?.id !== one.items[0]?.id, 'find does not page')
  })

  await check('handles: every product once, paged to the end', async () => {
    const seen: string[] = []
    let after: string | undefined
    for (let pages = 0; pages < 1000; pages++) {
      const page = await platform.handles('product', { first: 2, after }, call())
      expect(page.items.length <= 2, 'more than first')
      seen.push(...page.items.map((h) => h.handle))
      after = page.next
      if (after === undefined) break
    }
    expect(after === undefined, 'the handles never end')
    expect(new Set(seen).size === seen.length, 'a handle twice')
    expect(seen.includes(options.product), `"${options.product}" is not among the handles`)
    const collections = await platform.handles('collection', { first: 250 }, call())
    expect(
      collections.items.some((h) => h.handle === options.collection),
      `"${options.collection}" is not among the collections`,
    )
  })

  await check('honours a cancelled signal', async () => {
    const controller = new AbortController()
    controller.abort()
    const ms = raw.timeoutMs ?? COMMERCE_TIMEOUT_MS
    let timer: ReturnType<typeof setTimeout> | undefined
    const outcome = await Promise.race([
      Promise.resolve()
        .then(() => raw.search(options.word, { first: 1 }, { context, signal: controller.signal }))
        .then(
          () => 'answered',
          () => 'rejected',
        ),
      new Promise<string>((resolve) => {
        timer = setTimeout(() => resolve('hung'), ms)
      }),
    ])
    clearTimeout(timer)
    expect(outcome === 'rejected', `a search with a cancelled signal ${outcome}`)
  })

  const cart = options.cart
  if (cart) {
    await check('cart: made with a line, read back, added to, changed and emptied', async () => {
      const made = await platform.createCart([{ variantId: cart.variant, quantity: 1 }], call())
      expect(made.id !== '' && made.quantity === 1, `a new cart holds ${made.quantity} items`)
      expect(/^https:\/\//.test(made.checkoutUrl), `the checkout is "${made.checkoutUrl}"`)
      const read = await platform.cart(made.id, call())
      expect(read?.id === made.id && read.quantity === 1, 'the cart read back is not the one made')
      const added = await platform.addLines(
        made.id,
        [{ variantId: cart.variant, quantity: 2 }],
        call(),
      )
      expect(added?.quantity === 3, `after adding two, it holds ${added?.quantity}`)
      const line = added?.lines[0]
      expect(line?.available === true, 'its line is not available')
      const changed = await platform.updateLines(
        made.id,
        [{ id: line?.id ?? '', quantity: 1 }],
        call(),
      )
      expect(changed?.quantity === 1, `after setting one, it holds ${changed?.quantity}`)
      const emptied = await platform.removeLines(made.id, [line?.id ?? ''], call())
      expect(emptied?.lines.length === 0, 'a removed line is still there')
    })

    const customer = options.customer
    if (customer)
      await check(
        'customers: the token names a customer; a cart becomes theirs, kept whole',
        async () => {
          const signIn = platform.customerSignIn
          expect(signIn !== undefined, 'a customer token was given, but there is no customerSignIn')
          if (!signIn) return
          const provider = signIn.provider()
          expect(
            Boolean(provider.issuer && provider.clientId),
            'its provider names no issuer or client',
          )
          const who = await signIn.customer(customer.token, call())
          expect(Boolean(who?.email), 'the token named no customer')
          expect(
            Array.isArray(who?.orders.items) && Array.isArray(who?.addresses),
            'no orders or addresses',
          )
          expect(
            (await signIn.customer('crombolo-conformance-not-a-token', call())) === null,
            'a made-up token named a customer',
          )
          const made = await platform.createCart([{ variantId: cart.variant, quantity: 1 }], call())
          const theirs = await signIn.identifyCart(made.id, customer.token, call())
          expect(
            theirs?.lines.some((l) => l.variant.id === cart.variant) === true,
            "the cart made the customer's lost its line",
          )
          expect(
            (await signIn.identifyCart(MISSING, customer.token, call())) === null,
            "a made-up cart was made the customer's",
          )
        },
      )

    await check('cart: one it does not have is null', async () => {
      expect((await platform.cart(MISSING, call())) === null, 'a cart was read by a made-up id')
      expect(
        (await platform.addLines(MISSING, [{ variantId: cart.variant, quantity: 1 }], call())) ===
          null,
        'a made-up cart was added to',
      )
    })

    const code = cart.discountCode
    if (code)
      await check('cart: a discount code applies; one that does not is kept, marked', async () => {
        const made = await platform.createCart([{ variantId: cart.variant, quantity: 2 }], call())
        const applied = await platform.applyDiscountCodes(made.id, [code], call())
        expect(
          applied?.discountCodes.some((c) => c.code === code && c.applicable) === true,
          `${code} did not apply`,
        )
        expect(
          Number(applied?.total.amount) < Number(applied?.subtotal.amount),
          'the total is not less than the subtotal',
        )
        const wrong = await platform.applyDiscountCodes(made.id, [MISSING], call())
        expect(
          wrong?.discountCodes.some((c) => c.code === MISSING && !c.applicable) === true,
          'a code that does not apply was not kept as not applying',
        )
      })
  }

  const stocked = options.stock
  if (stocked && typeof raw.stock === 'function')
    await check(
      'stock: a catalogue written reads back, and writing it again changes nothing',
      async () => {
        const signal = new AbortController().signal
        const first = await platform.stock?.(stocked, {}, { signal })
        expect(
          first?.products.every((p) => p.outcome === 'created') === true,
          'a product new to the platform was not reported created',
        )
        const [wanted] = stocked.products
        if (wanted) {
          const [read] = await platform.products(
            [{ kind: 'product', handle: wanted.handle }],
            call(),
          )
          expect(read?.title === wanted.title, `"${wanted.handle}" did not read back by its handle`)
          const price = wanted.variants[0]?.price
          expect(
            read?.variants.some((v) => Number(v.price.amount) === price) === true,
            `"${wanted.handle}" did not read back at its price`,
          )
        }
        const again = await platform.stock?.(stocked, {}, { signal })
        expect(
          again?.products.every((p) => p.outcome === 'unchanged') === true,
          `writing the same catalogue again changed ${again?.products
            .filter((p) => p.outcome !== 'unchanged')
            .map((p) => `"${p.handle}" (${p.changed.join(', ')})`)
            .join(', ')}`,
        )
      },
    )

  const sku = options.sku
  if (sku && typeof raw.bySkus === 'function')
    await check('bySkus: a SKU names its product; one nothing holds names none', async () => {
      const found = await platform.bySkus?.([sku, MISSING], call())
      expect(
        found
          ?.get(sku)
          ?.some((item) => item.kind === 'product' && item.handle === options.product) === true,
        `"${sku}" does not name "${options.product}"`,
      )
      expect(found?.get(MISSING)?.length === 0, 'a SKU nothing holds named a product')
    })

  if (typeof raw.about === 'function')
    await check('about: the version asked for, and when it ends', async () => {
      const about = await platform.about?.({ signal: new AbortController().signal })
      expect(typeof about?.version === 'string' && about.version !== '', 'no version')
      expect(
        about?.supportedUntil === undefined || /^\d{4}-\d{2}-\d{2}$/.test(about.supportedUntil),
        `supportedUntil "${about?.supportedUntil}" is not a day`,
      )
    })

  if (typeof raw.webhooks === 'function')
    await check('webhooks: the topics needed, and those sent where', async () => {
      const hooks = await platform.webhooks?.({ signal: new AbortController().signal })
      expect(
        Array.isArray(hooks?.needed) &&
          hooks.needed.length > 0 &&
          hooks.needed.every((t) => typeof t === 'string' && t !== ''),
        'no topics needed',
      )
      expect(
        Array.isArray(hooks?.subscribed) &&
          hooks.subscribed.every(
            (s) => typeof s.topic === 'string' && typeof s.address === 'string',
          ),
        'a subscription without its topic or address',
      )
    })

  const webhook = options.webhook
  if (webhook) {
    await check('webhooks: a signed notice is read, a forged one refused', async () => {
      const signal = new AbortController().signal
      const signed = await platform.verifyWebhook(webhook.signed, { signal })
      expect(signed !== null && signed.topic !== '', 'the signed notice was refused')
      const forged = await platform.verifyWebhook(webhook.forged, { signal })
      expect(forged === null, 'the forged notice was read')
    })
  }

  return { passed: checks.every((c) => c.ok), checks }
}
