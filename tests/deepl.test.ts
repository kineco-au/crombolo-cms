/**
 * Story 600: `@crombolo/deepl` against a stand-in of DeepL's v2 API: the site's cultures mapped to
 * DeepL's codes, rich text sent with its tag handling, the Free and Pro addresses, and each refusal
 * DeepL gives in words for an editor. No test reaches the real DeepL: every one points at the
 * stand-in or a fetch of its own, with a key of its own.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { boundedTranslation, type TranslationOrder } from '@crombolo/core'
import {
  DEEPL_FREE_URL,
  DEEPL_PRO_URL,
  deepl,
  deeplSource,
  deeplTag,
  deeplTarget,
  deeplUrl,
} from '@crombolo/deepl'

const KEY = 'stand-in-key-0000:fx'
const SOURCES = ['DE', 'EN', 'ES', 'FR', 'JA', 'PT', 'ZH']
const TARGETS = [
  'DE',
  'EN-GB',
  'EN-US',
  'ES',
  'ES-419',
  'FR',
  'JA',
  'PT-BR',
  'PT-PT',
  'ZH-HANS',
  'ZH-HANT',
]

interface Asked {
  path: string
  authorization: string | null
  body: { text?: string[]; source_lang?: string; target_lang?: string; tag_handling?: string }
}

const asked: Asked[] = []
let refuse: number | undefined
let server: ReturnType<typeof Bun.serve>

beforeAll(() => {
  server = Bun.serve({
    port: 0,
    async fetch(request) {
      const url = new URL(request.url)
      const body = request.method === 'POST' ? await request.json() : {}
      asked.push({
        path: `${url.pathname}${url.search}`,
        authorization: request.headers.get('authorization'),
        body,
      })
      if (refuse) return Response.json({ message: 'Refused by the stand-in' }, { status: refuse })
      if (url.pathname === '/v2/languages')
        return Response.json(
          (url.searchParams.get('type') === 'target' ? TARGETS : SOURCES).map((language) => ({
            language,
            name: language,
          })),
        )
      if (url.pathname === '/v2/translate') {
        const mark = `[${body.target_lang}]`
        return Response.json({
          translations: (body.text as string[]).map((text) => ({
            detected_source_language: body.source_lang,
            text:
              body.tag_handling === 'html'
                ? text.replace(/(^|>)([^<]+)/g, (_, open, words) => `${open}${mark} ${words}`)
                : `${mark} ${text}`,
          })),
        })
      }
      return new Response('not found', { status: 404 })
    },
  })
})
afterAll(() => server.stop(true))

const call = () => ({ signal: new AbortController().signal })
const standIn = () => deepl({ key: KEY, url: server.url.toString() })
const order = (to: string, texts: TranslationOrder['texts'], from = 'en-US'): TranslationOrder => ({
  id: 'job-1',
  name: 'Ferries, German',
  from,
  to,
  texts,
})
const text = (id: string, words: string, kind: 'text' | 'html' = 'text') => ({
  id,
  kind,
  text: words,
  context: `Ferries › ${id}`,
})

describe("DeepL's codes", () => {
  test('a Free key goes to the free address, any other to Pro', () => {
    expect(deeplUrl('abc-123:fx')).toBe(DEEPL_FREE_URL)
    expect(deeplUrl('abc-123')).toBe(DEEPL_PRO_URL)
  })

  test('a source is its language alone; a target its variant where DeepL needs one', () => {
    expect(deeplSource('en-US')).toBe('EN')
    expect(deeplSource('pt-BR')).toBe('PT')
    const target = (culture: string) => deeplTarget(culture, TARGETS)
    expect(target('de-DE')).toBe('DE')
    expect(target('de-AT')).toBe('DE')
    expect(target('en-US')).toBe('EN-US')
    expect(target('en')).toBe('EN-US')
    expect(target('en-GB')).toBe('EN-GB')
    expect(target('en-AU')).toBe('EN-GB')
    expect(target('pt-BR')).toBe('PT-BR')
    expect(target('pt-PT')).toBe('PT-PT')
    expect(target('pt')).toBe('PT-PT')
    expect(target('zh-CN')).toBe('ZH-HANS')
    expect(target('zh-Hans-CN')).toBe('ZH-HANS')
    expect(target('zh-TW')).toBe('ZH-HANT')
    expect(target('zh-Hant-HK')).toBe('ZH-HANT')
    expect(target('es-ES')).toBe('ES')
    expect(target('es-MX')).toBe('ES-419')
    expect(target('ja-JP')).toBe('JA')
    expect(target('cy-GB')).toBeUndefined()
    expect(deeplTarget('es-MX', ['ES'])).toBe('ES')
    expect(deeplTarget('en-GB', ['EN'])).toBe('EN')
    expect(deeplTag('ZH-HANS')).toBe('zh-Hans')
    expect(deeplTag('EN-GB')).toBe('en-GB')
    expect(deeplTag('ES-419')).toBe('es-419')
  })
})

describe('DeepL against a stand-in of its API', () => {
  test('offers its languages as tags, each language too where it has only variants', async () => {
    asked.length = 0
    const languages = await standIn().languages(call())
    expect(languages.from).toEqual(['de', 'en', 'es', 'fr', 'ja', 'pt', 'zh'])
    expect(languages.to).toContain('en-GB')
    expect(languages.to).toContain('zh-Hant')
    expect(languages.to).toContain('en')
    expect(languages.to).toContain('zh')
    expect(asked.map((a) => a.path).sort()).toEqual([
      '/v2/languages?type=source',
      '/v2/languages?type=target',
    ])
    expect(asked[0]?.authorization).toBe(`DeepL-Auth-Key ${KEY}`)
  })

  test('translates plain text plainly and rich text with its tags kept', async () => {
    asked.length = 0
    const service = standIn()
    const result = await service.translate?.(
      order('en-AU', [
        text('0/title', 'Harbour'),
        text('0/body', '<p>Sail <strong>out</strong></p>', 'html'),
        text('1/words', 'Hello'),
      ]),
      call(),
    )
    expect(result?.texts).toEqual([
      { id: '0/title', text: '[EN-GB] Harbour' },
      { id: '1/words', text: '[EN-GB] Hello' },
      { id: '0/body', text: '<p>[EN-GB] Sail <strong>[EN-GB] out</strong></p>' },
    ])
    const sent = asked.filter((a) => a.path === '/v2/translate').map((a) => a.body)
    expect(sent).toEqual([
      { text: ['Harbour', 'Hello'], source_lang: 'EN', target_lang: 'EN-GB' },
      {
        text: ['<p>Sail <strong>out</strong></p>'],
        source_lang: 'EN',
        target_lang: 'EN-GB',
        tag_handling: 'html',
      },
    ])
    // Its languages were asked once, and kept.
    await service.translate?.(order('de-DE', [text('0/title', 'Harbour')]), call())
    expect(asked.filter((a) => a.path.startsWith('/v2/languages'))).toHaveLength(2)
  })

  test('sends at most 50 texts a request', async () => {
    asked.length = 0
    const many = Array.from({ length: 120 }, (_, i) => text(`0/${i}`, `Line ${i}`))
    const result = await standIn().translate?.(order('de-DE', many), call())
    expect(result?.texts).toHaveLength(120)
    expect(result?.texts[119]).toEqual({ id: '0/119', text: '[DE] Line 119' })
    expect(asked.filter((a) => a.path === '/v2/translate').map((a) => a.body.text?.length)).toEqual(
      [50, 50, 20],
    )
  })

  test('refuses a language it does not offer', async () => {
    const service = standIn()
    await expect(service.translate?.(order('cy-GB', [text('0/t', 'Hi')]), call())).rejects.toThrow(
      'DeepL does not translate into cy-GB.',
    )
    await expect(
      service.translate?.(order('de-DE', [text('0/t', 'Hi')], 'cy-GB'), call()),
    ).rejects.toThrow('DeepL does not translate from cy-GB.')
  })

  test('says why DeepL refused, in words for an editor, never with the key', async () => {
    const cases: Array<[number, string]> = [
      [403, 'DeepL refused the key it was given.'],
      [456, 'DeepL’s allowance for this key is used up.'],
      [429, 'DeepL is busy.'],
      [503, 'DeepL is not answering (503).'],
      [400, 'DeepL refused the request (400): Refused by the stand-in'],
    ]
    for (const [status, says] of cases) {
      refuse = status
      try {
        const error = await standIn()
          .languages(call())
          .catch((e: unknown) => e as Error)
        expect(error).toMatchObject({ name: 'TranslationError', message: says })
        expect(String((error as Error).message)).not.toContain(KEY)
      } finally {
        refuse = undefined
      }
    }
  })

  test('a Free key is used at the free address, a Pro key at Pro, when no address is given', async () => {
    const urls: string[] = []
    const fake = (async (input: string | URL | Request) => {
      urls.push(String(input))
      return Response.json([{ language: 'EN' }])
    }) as typeof fetch
    await deepl({ key: 'free-0000:fx', fetch: fake }).languages(call())
    await deepl({ key: 'pro-0000', fetch: fake }).languages(call())
    expect(urls.map((u) => new URL(u).origin)).toEqual([
      DEEPL_FREE_URL,
      DEEPL_FREE_URL,
      DEEPL_PRO_URL,
      DEEPL_PRO_URL,
    ])
  })

  test('asks nothing without a key of its own, whatever the environment holds', async () => {
    const before = process.env.DEEPL_API_KEY
    process.env.DEEPL_API_KEY = 'guard-not-a-key'
    let fetched = 0
    const fake = (async () => {
      fetched++
      return Response.json([])
    }) as unknown as typeof fetch
    try {
      const service = boundedTranslation(deepl({ key: undefined, fetch: fake }))
      await expect(service.languages(call())).rejects.toThrow('DeepL has no key on this site.')
      await expect(
        service.translate?.(order('de-DE', [text('0/t', 'Hi')]), call()),
      ).rejects.toThrow('DeepL has no key on this site.')
      expect(fetched).toBe(0)
    } finally {
      if (before === undefined) delete process.env.DEEPL_API_KEY
      else process.env.DEEPL_API_KEY = before
    }
  })
})
