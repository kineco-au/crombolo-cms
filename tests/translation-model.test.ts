/** Story 585: what the translation screens say and offer, and when they are there at all. */
import { describe, expect, test } from 'bun:test'
import { manifestsFor } from '../packages/backoffice-host/plugin/translation.js'
import {
  jobActions,
  jobHolds,
  jobPreviews,
  jobState,
  languageSays,
  languagesFor,
  mayMark,
  maySend,
  newJobPath,
  newJobStart,
  opensWorkspace,
  orderFrom,
  pageName,
  serviceSays,
  sharedWithWords,
  skippedLines,
  startingShares,
  tick,
  withShares,
} from '../packages/backoffice-host/plugin/translation-model.js'

const language = (more: Record<string, unknown> = {}) => ({
  state: 'none',
  exists: true,
  behind: [] as Array<{ label: string }>,
  mayEdit: true,
  job: null as object | null,
  ...more,
})

describe('the translation screens', () => {
  test('are there with another language, sending only where the site takes jobs', () => {
    const aliases = (found: Parameters<typeof manifestsFor>[0]) =>
      manifestsFor(found).map((m) => m.alias.split('.').slice(1).join('.'))
    expect(aliases({ languages: [], maySend: true, items: [] })).toEqual([])
    expect(aliases({ languages: [{}], maySend: false, items: [] })).toEqual([
      'WorkspaceInfoApp.Document.Translation',
    ])
    expect(aliases({ languages: [{}], maySend: false, items: [{}] })).toContain(
      'Dashboard.Translations.Content',
    )
    expect(aliases({ languages: [{}], maySend: true, items: [] })).toContain(
      'EntityBulkAction.Document.Translate',
    )
  })

  test('say where a language stands and offer to mark it', () => {
    expect(languageSays(language({ exists: false }))).toBe('Not translated')
    expect(languageSays(language())).toBe('Not tracked')
    expect(languageSays(language({ state: 'current' }))).toBe('Up to date')
    expect(
      languageSays(language({ state: 'behind', behind: [{ label: 'Title' }, { label: 'Body' }] })),
    ).toBe('Behind: Title, Body')
    const status = { mayMark: true, maySend: true, languages: [language({ job: {} })] }
    expect(mayMark(status, language())).toBe(true)
    expect(mayMark(status, language({ state: 'current' }))).toBe(false)
    expect(mayMark({ ...status, mayMark: false }, language())).toBe(false)
    expect(maySend(status)).toBe(false)
    expect(maySend({ ...status, languages: [language()] })).toBe(true)
  })

  test('a page that may be previewed is, as sent and, once back, in its workspace', () => {
    const item = { key: 'p', mayPreview: true }
    const job = { source: 'en-US', language: 'fr-FR', state: 'sent', workspace: null }
    const sent = { label: 'Preview', document: 'p', culture: 'en-US' }
    expect(jobPreviews(job, item)).toEqual([sent])
    expect(jobPreviews({ ...job, state: 'review', workspace: { key: 'w' } }, item)).toEqual([
      sent,
      { label: 'Preview translation', document: 'p', culture: 'fr-FR', workspace: 'w' },
    ])
    expect(jobPreviews(job, { ...item, mayPreview: false })).toEqual([])
  })

  test('offer what a job’s state allows', () => {
    const items = [{ kind: 'page' }, { kind: 'page' }, { kind: 'dictionary' }]
    expect(jobHolds({ items })).toBe('2 pages, 1 dictionary item')
    const offers = (state: string, workspace: object | null = null) =>
      Object.entries(jobActions({ state, workspace })).flatMap(([name, on]) => (on ? [name] : []))
    expect(offers('sent')).toEqual(['download', 'upload', 'cancel'])
    expect(offers('review', {})).toEqual(['download'])
    expect(offers('done')).toEqual(['download'])
    expect(offers('cancelled')).toEqual([])
  })

  test('send nothing until there is something to send, and somewhere', () => {
    const form = {
      pages: ['p'],
      dictionary: [] as string[],
      allDictionary: false,
      descendants: true,
      to: ['fr-FR'],
      all: false,
    }
    expect(orderFrom(form)).toEqual(form)
    expect(orderFrom({ ...form, to: [] })).toBeUndefined()
    expect(orderFrom({ ...form, pages: [] })).toBeUndefined()
    expect(orderFrom({ ...form, pages: [], allDictionary: true })?.descendants).toBe(false)
    const line = { name: 'Home', language: 'fr-FR', says: 'It is up to date.' }
    expect(skippedLines([line, line])).toEqual(['Home (fr-FR): It is up to date.'])
  })

  test('a job sent to a service: waiting for it, why, Try now, and a file by hand (story 600)', () => {
    const service = {
      name: 'DeepL',
      says: 'DeepL is busy.',
      tries: 2,
      nextTry: '2026-12-18T10:05:00Z',
      stopped: null,
    }
    const job = { state: 'sent', workspace: null, service }
    expect(jobState(job)).toBe('Waiting for DeepL')
    expect(jobState({ ...job, state: 'review' })).toBe('In review, from DeepL')
    expect(jobState({ ...job, state: 'done' })).toBe('Done, from DeepL')
    expect(jobState({ ...job, state: 'cancelled' })).toBe('Cancelled')
    expect(jobState({ state: 'review', service: null })).toBe('In review')
    expect(jobState({ state: 'done', service: null })).toBe('Done')
    expect(serviceSays(job)).toBe('DeepL is busy. Next try 2026-12-18T10:05:00Z.')
    expect(serviceSays({ ...job, service: { ...service, stopped: 'x' } })).toBe('DeepL is busy.')
    expect(serviceSays({ state: 'sent', service: null })).toBe('')
    const offers = Object.entries(jobActions(job)).flatMap(([name, on]) => (on ? [name] : []))
    expect(offers).toEqual(['tryNow', 'upload', 'cancel'])
    const languages = [{ isoCode: 'fr-FR' }, { isoCode: 'de-DE' }]
    expect(languagesFor(languages, { to: ['de-DE'] }, 'service')).toEqual([{ isoCode: 'de-DE' }])
    expect(languagesFor(languages, { to: ['de-DE'] }, 'file')).toEqual(languages)
    expect(languagesFor(languages, null, 'service')).toEqual(languages)
    const form = { pages: ['p'], dictionary: [], allDictionary: false, descendants: false }
    expect(orderFrom({ ...form, to: ['de-DE'], all: false, via: 'service' })?.via).toBe('service')
    expect(orderFrom({ ...form, to: ['de-DE'], all: false, via: 'file' })).not.toHaveProperty('via')
  })
})

describe('New translation job (story 600)', () => {
  test('its state opens the workspace while it is in review', () => {
    expect(opensWorkspace({ state: 'review', workspace: { key: 'w' } })).toBe(true)
    expect(opensWorkspace({ state: 'review', workspace: null })).toBe(false)
    expect(opensWorkspace({ state: 'done', workspace: { key: 'w' } })).toBe(false)
  })

  test('opens under Translations, with the pages or dictionary item it started from', () => {
    expect(newJobPath()).toBe('section/content/dashboard/translations/new')
    expect(newJobPath({ pages: ['a', 'b'] })).toBe(
      'section/content/dashboard/translations/new/pages/a,b',
    )
    expect(newJobPath({ dictionary: ['d'] }, 'translation')).toBe(
      'section/translation/dashboard/translations/new/dictionary/d',
    )
    expect(newJobStart('pages', 'a,b')).toEqual({ pages: ['a', 'b'], dictionary: [] })
    expect(newJobStart('dictionary', 'd')).toEqual({ pages: [], dictionary: ['d'] })
    expect(newJobStart(undefined, undefined)).toEqual({ pages: [], dictionary: [] })
  })

  test('starts shared with whom each language chosen last was, once each', () => {
    const editors = { kind: 'group', key: 'g', name: 'German editors' }
    const grace = { kind: 'user', key: 'u', name: 'Grace Hopper' }
    const sharing = { 'de-DE': [editors, grace], 'fr-FR': [grace] }
    expect(startingShares(sharing, ['de-DE', 'fr-FR'])).toEqual([editors, grace])
    expect(startingShares(sharing, ['fr-FR'])).toEqual([grace])
    expect(startingShares(sharing, ['es-ES'])).toEqual([])
    expect(withShares([grace], [grace, editors])).toEqual([grace, editors])
    expect(sharedWithWords([editors, grace])).toBe('German editors and Grace Hopper')
    expect(sharedWithWords([grace])).toBe('Grace Hopper')
    expect(sharedWithWords([])).toBe('')
  })

  test('sends whom it is shared with as people and user groups', () => {
    const order = orderFrom({
      pages: ['p'],
      dictionary: [],
      allDictionary: false,
      descendants: false,
      to: ['de-DE'],
      all: false,
      share: [
        { kind: 'group', key: 'g', name: 'German editors' },
        { kind: 'user', key: 'u', name: 'Grace Hopper' },
      ],
    })
    expect(order?.share).toEqual([{ group: 'g' }, { user: 'u' }])
  })

  test('ticks pages, and names them in the language they are sent from', () => {
    expect(tick([], 'a', true)).toEqual(['a'])
    expect(tick(['a'], 'a', true)).toEqual(['a'])
    expect(tick(['a', 'b'], 'a', false)).toEqual(['b'])
    const item = {
      variants: [
        { culture: 'da-DK', name: 'Hjem' },
        { culture: 'en-US', name: 'Home' },
      ],
    }
    expect(pageName(item, 'en-US')).toBe('Home')
    expect(pageName(item, 'fr-FR')).toBe('Hjem')
  })
})
