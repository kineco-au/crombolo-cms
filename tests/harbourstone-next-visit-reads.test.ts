/**
 * Story 712: the Harbourstone's Next.js app reads what a visit asks for (the shop's listings, the
 * search's results, the contact form) in its own route handlers, which the browser asks, so the
 * pages under the catch-all stay built ahead on Next.js 15 as on 16.
 */
import { beforeEach, describe, expect, mock, test } from 'bun:test'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const WEB = join(import.meta.dir, '..', 'sites/harbourstone-next/web')

/** What the stand-in for the app's `crombolo` was asked, and answers. */
const asked: Array<[string, ...unknown[]]> = []
const answers = {
  page: undefined as unknown,
  form: undefined as unknown,
  search: undefined as unknown,
}

mock.module('next/headers', () => ({
  draftMode: async () => ({ isEnabled: false, enable() {}, disable() {} }),
  cookies: async () => ({ get: () => undefined }),
}))
mock.module(join(WEB, 'lib/crombolo.ts'), () => ({
  crombolo: {
    page: async (path: string) => {
      asked.push(['page', path])
      return answers.page
    },
    sendForm: async (id: string, posted: FormData) => {
      asked.push(['sendForm', id, Object.fromEntries(posted)])
      return { ok: true, message: 'Received.' }
    },
    fresh: {
      form: async (id: string) => {
        asked.push(['form', id])
        return answers.form
      },
      search: async (query: string, options: unknown) => {
        asked.push(['search', query, options])
        if (answers.search instanceof Error) throw answers.search
        return answers.search
      },
      client: {
        listing: async (collection: string, options: unknown) => {
          asked.push(['listing', collection, options])
          return collection === 'gifts' ? undefined : { collection: { title: 'Single malts' } }
        },
        productSearch: async (query: string, options: unknown) => {
          asked.push(['productSearch', query, options])
          return { products: [] }
        },
      },
    },
  },
}))

type Route = Record<'GET' | 'POST', (request: Request) => Promise<Response>>
const route = async (path: string): Promise<Route> =>
  (await import(join(WEB, 'app/api', path, 'route.ts'))) as Route
const get = async (path: string, query: string) =>
  (await route(path)).GET(new Request(`http://app.example/api/${path}${query}`))

beforeEach(() => {
  asked.length = 0
  answers.page = undefined
  answers.form = undefined
  answers.search = { total: 0, items: [] }
})

describe('/api/shop', () => {
  test('reads the single malts as the address chooses, and the gifts, and keeps neither', async () => {
    const response = await get('shop', '?region=islay&region=skye&cask=sherry&sort=title&after=c2')
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(await response.json()).toEqual({
      malts: { collection: { title: 'Single malts' } },
      gifts: null,
    })
    expect(asked).toEqual([
      [
        'listing',
        'single-malts',
        {
          choice: { region: ['islay', 'skye'], cask: ['sherry'] },
          sort: 'title',
          after: 'c2',
          first: 12,
        },
      ],
      ['listing', 'gifts', { first: 6 }],
    ])
  })

  test('with no choice in the address, the listing as it comes', async () => {
    await get('shop', '')
    expect(asked[0]).toEqual([
      'listing',
      'single-malts',
      { choice: {}, sort: undefined, after: undefined, first: 12 },
    ])
  })
})

describe('/api/search', () => {
  test('nothing asked for no words', async () => {
    const response = await get('search', '?q=%20%20')
    expect(await response.json()).toEqual({ results: { total: 0, items: [] }, products: null })
    expect(asked).toEqual([])
  })

  test("the first page's results, with the shop's products for the same words", async () => {
    const response = await get('search', '?q=%20haar%20')
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(await response.json()).toEqual({
      results: { total: 0, items: [] },
      products: { products: [] },
    })
    expect(asked).toEqual([
      ['search', 'haar', { skip: 0, take: 10 }],
      ['productSearch', 'haar', { first: 6 }],
    ])
  })

  test('a later page, without the products', async () => {
    const response = await get('search', '?q=haar&page=3')
    expect((await response.json()).products).toBeNull()
    expect(asked).toEqual([['search', 'haar', { skip: 20, take: 10 }]])
  })

  test('while the site search is down, no results marked so', async () => {
    answers.search = Object.assign(new Error('down'), { status: 503 })
    const response = await get('search', '?q=haar')
    expect((await response.json()).results).toEqual({ total: 0, items: [], unavailable: true })
  })
})

describe('/api/enquiry-form', () => {
  const contact = { ok: true, value: { properties: { enquiryForm: { id: 'f1' } } } }

  test('the form the page places, drawn fresh and never kept', async () => {
    answers.page = contact
    answers.form = { name: 'Contact' }
    const response = await get('enquiry-form', '?path=%2Fcontact')
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(await response.json()).toEqual({ name: 'Contact' })
    expect(asked).toEqual([
      ['page', '/contact'],
      ['form', 'f1'],
    ])
  })

  test('no form for a page placing none, or no page', async () => {
    answers.page = { ok: true, value: { properties: {} } }
    expect((await get('enquiry-form', '?path=%2Fabout')).status).toBe(404)
    answers.page = { ok: false, status: 404 }
    expect((await get('enquiry-form', '?path=%2Fgone')).status).toBe(404)
    expect(asked.filter(([name]) => name === 'form')).toEqual([])
  })

  test('sends the form the page places, and says what the site did (story 748)', async () => {
    const post = async (query: string) => {
      const body = new FormData()
      body.set('__form', 'signed')
      body.set('visitorName', 'Ada')
      const url = `http://app.example/api/enquiry-form${query}`
      return (await route('enquiry-form')).POST(new Request(url, { method: 'POST', body }))
    }
    answers.page = contact
    const response = await post('?path=%2Fcontact')
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(await response.json()).toEqual({ ok: true, message: 'Received.' })
    expect(asked).toEqual([
      ['page', '/contact'],
      ['sendForm', 'f1', { __form: 'signed', visitorName: 'Ada' }],
    ])
    answers.page = { ok: true, value: { properties: {} } }
    expect((await post('?path=%2Fabout')).status).toBe(404)
    expect(asked.filter(([name]) => name === 'sendForm')).toHaveLength(1)
  })

  test('only a path on this app is looked up', async () => {
    answers.page = contact
    await get('enquiry-form', '?path=%2F%2Fother.example%2Fcontact')
    expect(asked[0]).toEqual(['page', '/'])
  })
})

describe('the pages under the catch-all', () => {
  test('no server component reads the request, which Next.js 15 refuses a page built ahead', () => {
    const files = readdirSync(join(WEB, 'components'))
      .map((name) => join(WEB, 'components', name))
      .concat(join(WEB, 'app/[[...slug]]/page.tsx'), join(WEB, 'app/layout.tsx'))
    const reading = files.filter((file) => {
      const source = readFileSync(file, 'utf8')
      if (source.startsWith("'use client'")) return false
      return /searchParams|cookies\(|headers\(|connection\(|crombolo\.fresh|crombolo\.member/.test(
        source,
      )
    })
    expect(reading).toEqual([])
  })
})
