/** Story 585: what the translation screens say and offer, and when they are there at all. */
import { describe, expect, test } from 'bun:test'
import { manifestsFor } from '../packages/backoffice-host/plugin/translation.js'
import {
  jobActions,
  jobHolds,
  languageSays,
  mayMark,
  maySend,
  orderFrom,
  skippedLines,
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

  test('offer what a job’s state allows', () => {
    const items = [{ kind: 'page' }, { kind: 'page' }, { kind: 'dictionary' }]
    expect(jobHolds({ items })).toBe('2 pages, 1 dictionary item')
    const offers = (state: string, workspace: object | null = null) =>
      Object.entries(jobActions({ state, workspace })).flatMap(([name, on]) => (on ? [name] : []))
    expect(offers('sent')).toEqual(['download', 'upload', 'cancel'])
    expect(offers('review', {})).toEqual(['download', 'review'])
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
})
