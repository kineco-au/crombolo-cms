/**
 * DeepL as a site's translation service (story 600): `deepl({ key: process.env.DEEPL_API_KEY })`
 * in `crombolo.config.ts`. Translates a job at once through DeepL's v2 API, rich text with its tag
 * handling so the tags are kept, and maps the site's cultures to DeepL's codes. Nothing is asked
 * of DeepL until a job is sent. docs/translation.md, "DeepL".
 */
import {
  type TranslatedText,
  type TranslationCall,
  type TranslationConnector,
  TranslationError,
  type TranslationLanguages,
  type TranslationOrder,
  type TranslationResult,
} from '@crombolo/core'

export interface DeepLOptions {
  /**
   * The DeepL API key, as the site's config reads it: `process.env.DEEPL_API_KEY`. Never read
   * from the environment here, so nothing reaches DeepL unless a site names it with its key.
   */
  key: string | undefined
  /** The API's address; from the key when unset: a Free key's ends `:fx`. */
  url?: string
  /** How long a call may take, in milliseconds; a minute when unset. */
  timeoutMs?: number
  /** How long the languages DeepL offers are kept before it is asked again; an hour when unset. */
  languagesForMs?: number
  /** For tests: the `fetch` calls are made with. */
  fetch?: typeof fetch
}

const NAME = 'DeepL'
export const DEEPL_FREE_URL = 'https://api-free.deepl.com'
export const DEEPL_PRO_URL = 'https://api.deepl.com'

/** The most texts sent in one request, and roughly the most bytes, under DeepL's 128 KiB. */
const BATCH_TEXTS = 50
const BATCH_BYTES = 100 * 1024

/** Where a key is used: a Free plan's key ends `:fx`. */
export const deeplUrl = (key: string): string =>
  key.trim().endsWith(':fx') ? DEEPL_FREE_URL : DEEPL_PRO_URL

/** DeepL's code for a culture translated from: its language alone, `EN`. */
export const deeplSource = (culture: string): string =>
  (culture.split('-')[0] ?? culture).toUpperCase()

const ENGLISH_US = new Set(['US', 'PR', 'UM', 'VI', 'AS', 'GU', 'MP'])
const CHINESE_TRADITIONAL = new Set(['HANT', 'TW', 'HK', 'MO'])

/**
 * DeepL's code for a culture translated into, among the targets it offers: the variant where
 * DeepL needs one (`EN-US`, `EN-GB`, `PT-BR`, `PT-PT`, `ZH-HANS`, `ZH-HANT`), else the language.
 * Undefined when DeepL does not offer it.
 */
export function deeplTarget(culture: string, targets: readonly string[]): string | undefined {
  const offered = new Set(targets.map((t) => t.toUpperCase()))
  const [language = '', ...rest] = culture.toUpperCase().split('-')
  const has = (code: string) => (offered.has(code) ? code : undefined)
  const exact = has([language, ...rest].join('-'))
  if (exact) return exact
  if (language === 'EN')
    return (
      (rest.length === 0 || rest.some((p) => ENGLISH_US.has(p)) ? has('EN-US') : has('EN-GB')) ??
      has('EN-US') ??
      has('EN-GB') ??
      has('EN')
    )
  if (language === 'PT')
    return (rest.includes('BR') ? has('PT-BR') : has('PT-PT')) ?? has('PT-PT') ?? has('PT')
  if (language === 'ZH')
    return (
      (rest.some((p) => CHINESE_TRADITIONAL.has(p)) ? has('ZH-HANT') : has('ZH-HANS')) ??
      has('ZH-HANS') ??
      has('ZH')
    )
  if (language === 'ES' && rest.length > 0 && !rest.includes('ES') && has('ES-419')) return 'ES-419'
  return has(language)
}

/** A DeepL code as a BCP 47 tag: `EN-GB` is `en-GB`, `ZH-HANS` is `zh-Hans`. */
export function deeplTag(code: string): string {
  const [language = '', ...rest] = code.split('-')
  return [
    language.toLowerCase(),
    ...rest.map((part) =>
      part.length === 4
        ? `${part[0]?.toUpperCase()}${part.slice(1).toLowerCase()}`
        : part.toUpperCase(),
    ),
  ].join('-')
}

interface DeepLLanguage {
  language: string
  name?: string
}

/** Why DeepL refused, in words for an editor; never the key. */
function refusal(status: number, said: string): string {
  if (status === 403) return 'DeepL refused the key it was given.'
  if (status === 456) return 'DeepL’s allowance for this key is used up.'
  if (status === 429 || status === 529) return 'DeepL is busy.'
  if (status >= 500) return `DeepL is not answering (${status}).`
  return `DeepL refused the request (${status})${said ? `: ${said}` : '.'}`
}

export function deepl(options: DeepLOptions): TranslationConnector {
  const send = options.fetch ?? fetch
  const keep = options.languagesForMs ?? 60 * 60_000
  let known: { at: number; source: string[]; target: string[] } | undefined

  const keyNow = () => (options.key ?? '').trim()

  async function ask(call: string, path: string, signal: AbortSignal, body?: unknown) {
    const key = keyNow()
    if (!key) throw new TranslationError(NAME, call, 'DeepL has no key on this site.')
    const base = (options.url ?? deeplUrl(key)).replace(/\/$/, '')
    let response: Response
    try {
      response = await send(`${base}${path}`, {
        method: body === undefined ? 'GET' : 'POST',
        headers: {
          authorization: `DeepL-Auth-Key ${key}`,
          accept: 'application/json',
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal,
      })
    } catch (error) {
      if (signal.aborted) throw error
      throw new TranslationError(NAME, call, 'DeepL could not be reached.', { cause: error })
    }
    if (!response.ok) {
      const said = await response
        .json()
        .then((b: { message?: string; error?: { message?: string } }) =>
          String(b?.message ?? b?.error?.message ?? ''),
        )
        .catch(() => '')
      throw new TranslationError(NAME, call, refusal(response.status, said.slice(0, 300)))
    }
    return response.json() as Promise<unknown>
  }

  async function offered(signal: AbortSignal) {
    if (known && Date.now() - known.at < keep) return known
    const list = async (type: string) =>
      ((await ask('languages', `/v2/languages?type=${type}`, signal)) as DeepLLanguage[])
        .map((l) => String(l.language ?? ''))
        .filter(Boolean)
    const [source, target] = await Promise.all([list('source'), list('target')])
    known = { at: Date.now(), source, target }
    return known
  }

  /** DeepL's codes for an order's cultures, from the languages it offers. */
  async function codes(from: string, to: string, call: TranslationCall) {
    const { source, target } = await offered(call.signal)
    const sourceCode = deeplSource(from)
    const targetCode = deeplTarget(to, target)
    if (!source.some((s) => s.toUpperCase() === sourceCode))
      throw new TranslationError(NAME, 'translate', `DeepL does not translate from ${from}.`)
    if (!targetCode)
      throw new TranslationError(NAME, 'translate', `DeepL does not translate into ${to}.`)
    return { from: sourceCode, to: targetCode }
  }

  return {
    name: NAME,
    ...(options.timeoutMs ? { timeoutMs: options.timeoutMs } : {}),

    async languages(call: TranslationCall): Promise<TranslationLanguages> {
      const { source, target } = await offered(call.signal)
      const to = target.map(deeplTag)
      // A language DeepL has only in variants offers every culture of it: `en-AU` is sent as EN-GB.
      for (const tag of [...to]) {
        const language = tag.split('-')[0] as string
        if (!to.includes(language)) to.push(language)
      }
      return { from: source.map(deeplTag), to }
    },

    async translate(order: TranslationOrder, call: TranslationCall): Promise<TranslationResult> {
      const languages = await codes(order.from, order.to, call)
      const texts: TranslatedText[] = []
      for (const kind of ['text', 'html'] as const) {
        const batch: TranslationOrder['texts'] = []
        let bytes = 0
        const flush = async () => {
          if (batch.length === 0) return
          const answer = (await ask('translate', '/v2/translate', call.signal, {
            text: batch.map((t) => t.text),
            source_lang: languages.from,
            target_lang: languages.to,
            ...(kind === 'html' ? { tag_handling: 'html' } : {}),
          })) as { translations?: Array<{ text?: string }> }
          const back = answer.translations ?? []
          if (back.length !== batch.length)
            throw new TranslationError(NAME, 'translate', 'DeepL answered with too few texts.')
          for (const [i, unit] of batch.entries())
            texts.push({ id: unit.id, text: String(back[i]?.text ?? '') })
          batch.length = 0
          bytes = 0
        }
        for (const unit of order.texts.filter((t) => t.kind === kind)) {
          const size = Buffer.byteLength(unit.text)
          if (batch.length >= BATCH_TEXTS || (batch.length > 0 && bytes + size > BATCH_BYTES))
            await flush()
          batch.push(unit)
          bytes += size
        }
        await flush()
      }
      return { texts }
    },
  }
}
