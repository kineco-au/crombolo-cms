/**
 * A sample translation service (story 600): it marks each text with the language it was
 * "translated" into, `[de-DE] Harbour`, keeping rich text's tags. A site names it as
 * `translation` to try sending jobs to a service before it has one; the suite makes it slow,
 * failing or a service that takes days. docs/translation.md, "The sample service".
 */
import {
  type TranslatedText,
  type TranslationCall,
  type TranslationCollected,
  type TranslationConnector,
  TranslationError,
  type TranslationLanguages,
  type TranslationOrder,
  type TranslationResult,
  type TranslationSubmitted,
} from '@crombolo/core'

export interface SampleTranslationOptions {
  /** Its name, as editors see it; "Sample translation" when unset. */
  name?: string
  /** What it translates between; English into the main European languages and Japanese when unset. */
  languages?: TranslationLanguages
  /** Asked before every call, given its name: a message makes the call fail with it. */
  fail?: (call: 'languages' | 'translate' | 'submit' | 'collect') => string | undefined
  /** Asked before every call: a number of milliseconds it waits first. */
  slow?: () => number | undefined
  /**
   * A slow service: orders are submitted, and collected once ready. Each order is ready once
   * `ready` says so, after `collects` asks when that is a number, or at the first ask when unset.
   */
  submitted?: { ready?: (id: string) => boolean; collects?: number; says?: string }
  timeoutMs?: number
}

export const SAMPLE_LANGUAGES: TranslationLanguages = {
  from: ['en'],
  to: ['de', 'es', 'fr', 'it', 'ja', 'nl', 'pt'],
}

/** A text as the sample translates it: marked with the language, each run of words between tags. */
export function sampleTranslated(text: string, kind: 'text' | 'html', to: string): string {
  if (kind === 'text') return `[${to}] ${text}`
  let marked = false
  const out = text.replace(/(^|>)([^<]+)/g, (whole, open: string, words: string) => {
    if (!words.trim()) return whole
    marked = true
    return `${open}[${to}] ${words}`
  })
  return marked ? out : `[${to}] ${text}`
}

const translatedAll = (order: TranslationOrder): TranslatedText[] =>
  order.texts.map(({ id, text, kind }) => ({ id, text: sampleTranslated(text, kind, order.to) }))

export function sampleTranslation(options: SampleTranslationOptions = {}): TranslationConnector {
  const name = options.name ?? 'Sample translation'
  const orders = new Map<string, { order: TranslationOrder; asked: number }>()

  async function before(
    call: 'languages' | 'translate' | 'submit' | 'collect',
    signal: AbortSignal,
  ): Promise<void> {
    const wait = options.slow?.()
    if (wait)
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(resolve, wait)
        signal.addEventListener('abort', () => {
          clearTimeout(timer)
          reject(signal.reason)
        })
      })
    const failure = options.fail?.(call)
    if (failure) throw new TranslationError(name, call, failure)
  }

  const connector: TranslationConnector = {
    name,
    ...(options.timeoutMs ? { timeoutMs: options.timeoutMs } : {}),
    async languages(call: TranslationCall) {
      await before('languages', call.signal)
      return options.languages ?? SAMPLE_LANGUAGES
    },
  }
  if (!options.submitted)
    return {
      ...connector,
      async translate(order: TranslationOrder, call: TranslationCall): Promise<TranslationResult> {
        await before('translate', call.signal)
        return { texts: translatedAll(order) }
      },
    }
  const slow = options.submitted
  return {
    ...connector,
    async submit(order: TranslationOrder, call: TranslationCall): Promise<TranslationSubmitted> {
      await before('submit', call.signal)
      const id = `sample-${order.id}`
      orders.set(id, { order, asked: 0 })
      return { id }
    },
    async collect(id: string, call: TranslationCall): Promise<TranslationCollected> {
      await before('collect', call.signal)
      const held = orders.get(id)
      if (!held) throw new TranslationError(name, 'collect', `${name} has no order ${id}.`)
      held.asked++
      const ready = slow.ready ? slow.ready(id) : held.asked > (slow.collects ?? 0)
      return ready
        ? { ready: true, texts: translatedAll(held.order) }
        : { ready: false, ...(slow.says ? { says: slow.says } : {}) }
    },
  }
}
