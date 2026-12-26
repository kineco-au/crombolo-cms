/**
 * Story 581: the back office's one language for Content, Media and Library: the picker, an open
 * item following it, names of items missing from a language, what a save of media sends, and how
 * Umbraco's own media parts are extended.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import {
  ALL_LANGUAGES,
  addressIn,
  agree,
  editedOnly,
  fileFacts,
  fileLine,
  fileNameOf,
  heldByMain,
  languagePicker,
  notIn,
  opensUnnamed,
  pickedRow,
  shownName,
  takenAway,
} from '../packages/backoffice-host/plugin/language-model.js'
import {
  changeLanguage,
  opened,
  unsaved,
} from '../packages/backoffice-host/plugin/language-open-items.js'
import { changesLanguages, rereadLanguages } from '../packages/backoffice-host/plugin/languages.js'
import {
  keepField,
  withField,
} from '../packages/backoffice-host/plugin/media-language-type-model.js'
import { EXTENDED, extended } from '../packages/backoffice-host/plugin/media-languages.js'

const LANGUAGES = [
  { unique: 'ja-JP', name: 'Japanese' },
  { unique: 'en-US', name: 'English (United States)', isDefault: true },
  { unique: 'de-DE', name: 'German (Germany)' },
]
const nameOf = (culture: string) => LANGUAGES.find((l) => l.unique === culture)?.name ?? culture
const at = (place: string | undefined, more = {}) =>
  languagePicker({ place, languages: LANGUAGES, chosen: 'de-DE', ...more })

describe('the picker under Site', () => {
  test.each(['Content', 'Media', 'Library'])('offers a choice in %s', (place) => {
    expect(at(place)).toMatchObject({ disabled: false, label: 'German (Germany)', chosen: 'de-DE' })
  })

  test.each(['Components', 'Translation', 'Workspaces'])(
    'says All languages in %s, keeping the choice',
    (place) => {
      expect(at(place)).toMatchObject({ disabled: true, label: ALL_LANGUAGES, chosen: 'de-DE' })
    },
  )

  test('is on no page of its own outside Site, nor on a site with one language', () => {
    expect(at(undefined)).toBeUndefined()
    expect(at('Media', { languages: LANGUAGES.slice(1, 2) })).toBeUndefined()
    expect(at('Media', { languages: undefined })).toBeUndefined()
  })

  test('a language added is offered, and with the last but one deleted the picker goes', () => {
    expect(at('Media', { languages: LANGUAGES.slice(1) })?.options).toHaveLength(2)
    expect(at('Media', { languages: LANGUAGES.slice(1, 2) })).toBeUndefined()
  })

  test.each([undefined, 'fr-FR'])('with %s remembered it is the default', (chosen) => {
    expect(at('Content', { chosen })?.chosen).toBe('en-US')
  })

  test('lists the default first, the rest by name, saying which are read-only', () => {
    const user = { hasAccessToAllLanguages: false, languages: ['de-DE'] }
    const says = at('Content', { user })?.options.map((o) => [o.culture, o.isDefault, o.readOnly])
    expect(says).toEqual([
      ['en-US', true, true],
      ['de-DE', false, false],
      ['ja-JP', false, true],
    ])
    expect(at('Content', { user })?.readOnly).toBe(false)
    expect(at('Content', { user, chosen: 'ja-JP' })?.readOnly).toBe(true)
  })
})

describe('an open item and the picker', () => {
  test('an address naming a language moves the picker; one naming none opens in its', () => {
    const sides = [{ culture: 'en-US' }]
    expect(agree({ sides, chosen: 'de-DE', named: true })).toEqual({ choose: 'en-US' })
    expect(agree({ sides, chosen: 'de-DE', named: false })).toEqual({ open: 'de-DE' })
    expect(agree({ sides, chosen: 'en-US', named: true })).toBeUndefined()
  })

  test('split view, and an item in no language, leave the picker alone', () => {
    const sides = [{ culture: 'en-US' }, { culture: 'ja-JP' }]
    expect(agree({ sides, chosen: 'de-DE', named: true })).toBeUndefined()
    expect(agree({ sides: [{ culture: null }], chosen: 'de-DE', named: true })).toBeUndefined()
  })

  test('its address in another language keeps the tab; split view has none', () => {
    const route = '/crombolo/section/content/media/workspace/media/edit/1'
    expect(addressIn(`${route}/en-US/view/info`, route, 'de-DE')).toBe(`${route}/de-DE/view/info`)
    expect(addressIn(`${route}/en-US_&_ja-JP`, route, 'de-DE')).toBeUndefined()
    expect(addressIn('/crombolo/elsewhere', route, 'de-DE')).toBeUndefined()
  })

  test('knows an address without a language', () => {
    const key = '73610e0a-4a73-4de5-93d3-e76ff2e151b4'
    expect(opensUnnamed(`/crombolo/section/content/workspace/document/edit/${key}`)).toBe(true)
    expect(opensUnnamed(`/crombolo/section/content/workspace/document/edit/${key}/de-DE`)).toBe(
      false,
    )
  })
})

describe('changing language with something unsaved', () => {
  let close = () => {}
  afterEach(() => close())
  const item = (changed: boolean, isNew = false) => {
    const said = { reloads: 0 }
    const shut = opened({
      getIsNew: () => isNew,
      getHasUnpersistedChanges: () => changed,
      reload: async () => {
        said.reloads += 1
      },
    })
    close = () => {
      shut()
    }
    return said
  }

  test('asks, and staying changes nothing', async () => {
    const said = item(true)
    let changed = 0
    expect(
      await changeLanguage(
        async () => false,
        () => (changed += 1),
      ),
    ).toBe(false)
    expect([changed, said.reloads]).toEqual([0, 0])
  })

  test('discarding reads the item again, then changes', async () => {
    const said = item(true)
    let changed = 0
    expect(
      await changeLanguage(
        async () => true,
        () => (changed += 1),
      ),
    ).toBe(true)
    expect([changed, said.reloads]).toEqual([1, 1])
  })

  test('does not ask with nothing unsaved, for one still being made, or once it is closed', async () => {
    const never = async () => {
      throw new Error('asked')
    }
    item(false)
    expect(await changeLanguage(never, () => {})).toBe(true)
    close()
    item(true, true)
    expect(await changeLanguage(never, () => {})).toBe(true)
    close()
    item(true)
    close()
    expect(unsaved()).toEqual([])
  })
})

describe('the languages read again', () => {
  test.each([
    ['POST', '/umbraco/management/api/v1/language', true],
    ['PUT', '/umbraco/management/api/v1/language/de-DE', true],
    ['DELETE', '/umbraco/management/api/v1/language/de-DE', true],
    ['GET', '/umbraco/management/api/v1/language', false],
    ['POST', '/umbraco/management/api/v1/languages-used', false],
  ])('%s %s: %s', (method, url, expected) => {
    expect(changesLanguages(method, url)).toBe(expected)
  })

  test('Umbraco’s languages are started afresh', () => {
    const calls: string[] = []
    const manifest = { alias: 'Umb.GlobalContext.AppLanguage' }
    rereadLanguages({
      getByAlias: () => manifest,
      unregister: (alias: string) => calls.push(`off ${alias}`),
      register: (made: { alias: string }) => calls.push(`on ${made.alias}`),
    })
    expect(calls).toEqual([`off ${manifest.alias}`, `on ${manifest.alias}`])
  })
})

test('content is written in the languages Main has, whatever a workspace adds (897)', () => {
  const [en, fr] = [{ unique: 'en-US' }, { unique: 'fr-FR' }]
  expect(heldByMain([en, fr], [{ isoCode: 'en-us' }, { isoCode: 'da-DK' }])).toEqual([en])
  expect(heldByMain([en, fr], undefined)).toEqual([en, fr])
})

const inTwo = [
  { culture: 'en-US', name: 'Opening hours' },
  { culture: 'de-DE', name: 'Öffnungszeiten' },
]

describe('an item’s name in a language', () => {
  test('is its own there, or the default’s in brackets where it has none', () => {
    expect(shownName(inTwo, 'de-DE', 'en-US')).toEqual({ name: 'Öffnungszeiten', missing: false })
    expect(shownName(inTwo, 'ja-JP', 'en-US')).toEqual({ name: '(Opening hours)', missing: true })
  })

  test('is plain for one in no language, brackets of its own kept as they are', () => {
    const plain = [{ culture: null, name: '(Draft) logo' }]
    expect(shownName(plain, 'de-DE', 'en-US')).toEqual({ name: '(Draft) logo', missing: false })
    const own = [{ culture: 'en-US', name: '(Draft) map' }]
    expect(shownName(own, 'en-US', 'en-US')).toEqual({ name: '(Draft) map', missing: false })
    expect(shownName(own, 'de-DE', 'en-US')).toEqual({ name: '((Draft) map)', missing: true })
  })

  test('with none in the default either, another’s is shown', () => {
    const only = [{ culture: 'ja-JP', name: '地図' }]
    expect(shownName(only, 'de-DE', 'en-US').name).toBe('(地図)')
  })

  test('media says which language it is not in, without the region', () => {
    expect(notIn('German (Germany)')).toBe('Not in German')
  })
})

describe('media picked on a page', () => {
  const row = (more: object) =>
    pickedRow({
      variants: inTwo.slice(0, 1),
      urls: [{ culture: 'en-US', url: '/media/1/opening-hours.pdf' }],
      leavesOut: false,
      culture: 'de-DE',
      defaultCulture: 'en-US',
      nameOf,
      ...more,
    })

  test('says its file in the page’s language', () => {
    const urls = [{ culture: 'de-DE', url: '/media/2/%C3%B6ffnungszeiten.pdf' }]
    expect(row({ variants: inTwo, urls })).toEqual({
      name: 'Öffnungszeiten',
      missing: false,
      line: 'öffnungszeiten.pdf',
    })
  })

  test('without one, says what the page does', () => {
    expect(row({})).toEqual({
      name: '(Opening hours)',
      missing: true,
      line: 'The English file shows',
    })
    expect(row({ leavesOut: true }).line).toBe('Left out of this page in German')
    expect(row({ urls: [] }).line).toBe('No file')
  })

  test('media in no language says its one file', () => {
    const variants = [{ culture: null, name: 'Logo' }]
    const urls = [{ culture: null, url: '/media/3/logo.png' }]
    expect(row({ variants, urls })).toEqual({ name: 'Logo', missing: false, line: 'logo.png' })
  })
})

describe('a media item', () => {
  test('its Languages list says which have a file', () => {
    expect(fileLine({ created: true, hasFile: true, readOnly: false })).toBe('Has a file')
    expect(fileLine({ created: true, hasFile: true, readOnly: true })).toBe('Has a file, read-only')
    expect(fileLine({ created: true, hasFile: false, readOnly: false })).toBe('No file')
    expect(fileLine({ created: false, hasFile: false, readOnly: false })).toBe('Not created')
  })

  test('its file says its name, kind and size', () => {
    expect(fileNameOf('/media/1/hours%202027.pdf?v=2')).toBe('hours 2027.pdf')
    expect(fileNameOf('/media/1/100%.pdf')).toBe('100%.pdf')
    expect(fileNameOf(undefined)).toBeUndefined()
    expect(fileFacts('a.pdf', 421_888)).toBe('PDF, 412 KB')
    expect(fileFacts('a.mp4', '3145728')).toBe('MP4, 3.0 MB')
    expect(fileFacts('a.pdf', undefined)).toBe('PDF')
  })

  test('a language in a file’s name is part of its name', () => {
    expect(fileNameOf('/media/1/hours.de-de.pdf')).toBe('hours.de-de.pdf')
    expect(fileFacts('hours.de-de.pdf', 2048)).toBe('PDF, 2 KB')
  })

  test('a save sends the languages edited and what all share', () => {
    const media = {
      variants: inTwo,
      values: [
        { alias: 'umbracoFile', culture: 'en-US', value: 1 },
        { alias: 'umbracoFile', culture: 'de-DE', value: 2 },
        { alias: 'credit', culture: null, value: 'Baker' },
      ],
    }
    const sent = editedOnly(media, ['de-DE'])
    expect(sent.variants.map((v: { culture: string }) => v.culture)).toEqual(['de-DE'])
    expect(sent.values.map((v: { value: unknown }) => v.value)).toEqual([2, 'Baker'])
  })

  test('a name cleared takes the language away, but never one every item needs', () => {
    const cleared = inTwo.map((variant) => ({ ...variant, name: ' ' }))
    expect(takenAway(inTwo, cleared, ['en-US'])).toEqual(['de-DE'])
    expect(takenAway(inTwo.slice(0, 1), cleared, ['en-US'])).toEqual([])
    expect(takenAway(inTwo, inTwo, ['en-US'])).toEqual([])
  })
})

describe('a media type’s choice where a language has no file', () => {
  const TYPE = '73610e0a-4a73-4de5-93d3-e76ff2e151b4'
  const API = 'http://localhost/umbraco/management/api/v1'
  const save = (method: string, path: string, body: object = { name: 'Brochure' }) =>
    new Request(`${API}${path}`, {
      method,
      headers: { 'content-type': 'application/json', 'x-kept': 'yes' },
      body: JSON.stringify(body),
    })

  test('goes with the save of that type, and only that one', async () => {
    const waiting = new Map([[TYPE, true]])
    const sent = await withField(save('PUT', `/media-type/${TYPE}`), waiting)
    expect(await sent.json()).toEqual({ name: 'Brochure', leaveOutWhereMissing: true })
    expect([sent.method, sent.headers.get('x-kept')]).toEqual(['PUT', 'yes'])
    const made = await withField(save('POST', '/media-type', { id: TYPE }), waiting)
    expect(await made.json()).toEqual({ id: TYPE, leaveOutWhereMissing: true })
    for (const other of [
      save('PUT', '/media-type/00000000-0000-4000-8000-000000000001'),
      save('PUT', `/document-type/${TYPE}`),
    ])
      expect(await withField(other, waiting)).toBe(other)
  })

  test('is kept from what the server answers, the answer still there to read', async () => {
    const known = new Map<string, boolean>()
    const answer = (path: string, body: object, status = 200) => {
      const response = Response.json(body, { status })
      Object.defineProperty(response, 'url', { value: `${API}${path}` })
      return response
    }
    const read = await keepField(
      answer(`/media-type/${TYPE}`, { id: TYPE, leaveOutWhereMissing: true }),
      known,
    )
    expect(known.get(TYPE)).toBe(true)
    expect(await read.json()).toMatchObject({ id: TYPE })
    await keepField(answer(`/media-type/${TYPE}`, { id: TYPE }, 404), known)
    await keepField(answer('/media-type/folder', { id: 'x', leaveOutWhereMissing: true }), known)
    expect([...known]).toEqual([[TYPE, true]])
  })
})

describe('Umbraco’s parts extended', () => {
  test('a manifest keeps what it had, its class extended once however often it is asked', async () => {
    class Plain {
      says = 'plain'
    }
    let asked = 0
    const manifest = {
      alias: 'A',
      weight: 3,
      meta: { label: 'L' },
      api: async () => {
        asked += 1
        return { default: Plain }
      },
    }
    const made = extended(manifest, {
      part: 'api',
      extend: async () => (Base: typeof Plain) =>
        class extends Base {
          more = true
        },
      meta: { supportsReadOnly: true },
    })
    expect(made).toMatchObject({
      alias: 'A',
      weight: 3,
      meta: { label: 'L', supportsReadOnly: true },
    })
    const [first, second] = await Promise.all([made.api(), made.api()])
    expect(first.api).toBe(second.api)
    expect(asked).toBe(1)
    expect(new first.api()).toMatchObject({ says: 'plain', more: true })
  })

  test('each part is one of Umbraco’s, once', () => {
    const aliases = EXTENDED.map((part) => part.alias)
    expect(new Set(aliases).size).toBe(aliases.length)
    expect(aliases.every((alias) => alias.startsWith('Umb.'))).toBe(true)
  })
})
