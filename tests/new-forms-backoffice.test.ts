/**
 * Story 747: what the back office's own screens decide of a form and a form's type: what *New
 * form* offers and sends, and a field's settings to and from what the client carries.
 */
import { describe, expect, test } from 'bun:test'
import { INPUT_SETTINGS } from '@crombolo/core'
import {
  asFormType,
  autocompleteFor,
  compositionsAsked,
  draftOf,
  fieldNotes,
  INPUT_NAMES,
  inputOf,
  isFormType,
  kindOf,
  LIMITS,
  maySubmit,
  moved,
  newProperty,
  operatorsFor,
  pickedLabel,
  propertyOf,
  renamedIn,
  ruleField,
  settingsDraft,
  takesChoices,
  valuesFor,
  withApproval,
  withTypeLimit,
} from '../packages/backoffice-host/plugin/form-field-model.js'
import {
  actionsFor,
  askedOf,
  askedOfForms,
  deletingWords,
  entriesCount,
  fieldName,
  formTypeHref,
  mayMake,
  refusalLine,
  siteFormHref,
} from '../packages/backoffice-host/plugin/site-forms-model.js'
import {
  kindOfNewTypeHref,
  newTypeHref,
} from '../packages/backoffice-host/plugin/type-tree-model.js'

const BOOKING = { alias: 'tableBooking', name: 'Table booking', kind: 'form', fields: [] }
const MEMBER = {
  alias: 'member',
  name: 'Member',
  kind: 'member',
  fields: [{ alias: 'email', name: 'Email address' }],
}

describe('New form', () => {
  test('offers the actions written for the type and those written for none', () => {
    const actions = [
      { id: 'bookings.book', type: 'tableBooking' },
      { id: 'trade.signUp', type: 'member' },
      { id: 'all.keep', type: null },
    ]
    expect(actionsFor(actions, BOOKING).map((a: { id: string }) => a.id)).toEqual([
      'bookings.book',
      'all.keep',
    ])
    expect(actionsFor(actions, MEMBER).map((a: { id: string }) => a.id)).toEqual([
      'trade.signUp',
      'all.keep',
    ])
  })

  test('waits for a name, and over a type editors use for a field', () => {
    const asked = { name: 'Trade sign-up', type: MEMBER, fields: [] as string[] }
    expect(mayMake(asked)).toBe(false)
    expect(mayMake({ ...asked, fields: ['email'] })).toBe(true)
    expect(mayMake({ ...asked, type: BOOKING })).toBe(true)
    for (const name of ['', '  ', '123'])
      expect(mayMake({ ...asked, type: BOOKING, name }), name).toBe(false)
  })

  test('sends the alias its name makes, and fields only where they are ticked', () => {
    const asked = { name: ' Table bookings ', type: BOOKING, fields: [], action: '', folder: 'x' }
    expect(askedOf(asked)).toEqual({
      name: 'Table bookings',
      alias: 'tableBookings',
      type: 'tableBooking',
      folder: 'x',
    })
    expect(
      askedOf({ ...asked, type: MEMBER, fields: ['email'], action: 'trade.signUp' }),
    ).toMatchObject({ fields: ['email'], action: 'trade.signUp' })
    expect(fieldName(MEMBER, MEMBER.fields[0])).toBe('E-mail')
  })

  test('a form opens by its file, and its panel links its type and counts its entries', () => {
    expect(siteFormHref('forms/a/b.tsx')).toBe(
      'section/content/structure/forms?file=forms%2Fa%2Fb.tsx',
    )
    expect(formTypeHref({ kind: 'member', key: 'k' })).toContain('member-type/edit/k')
    expect(formTypeHref({ kind: 'form', key: 'k' })).toContain('document-type/edit/k')
    expect([entriesCount(0), entriesCount(1), entriesCount(14)]).toEqual([
      '0 entries',
      '1 entry',
      '14 entries',
    ])
    expect(refusalLine('Unexpected } on line 7: }')?.line).toBe(7)
    expect(refusalLine('It could not be saved.')).toBeUndefined()
    expect(deletingWords({ file: 'a.tsx' }, ['content-types/home.tsx']).content).toBe(
      'Used by home.tsx. Its entries are kept.',
    )
  })
})

describe('a field’s settings', () => {
  const inputs = [
    { key: 'd', alias: 'dropdown', name: 'Dropdown', input: 'dropdown' },
    { key: 'n', alias: 'numeric', name: 'Numeric', input: 'number' },
    { key: 'c', alias: 'trueFalse', name: 'True/false', input: 'checkbox' },
    { key: 't', alias: 'textstring', name: 'Textstring', input: 'text' },
    { key: 'u', alias: 'upload', name: 'Upload', input: 'upload' },
  ]
  const property = (alias: string, dataType: string, form: object = {}, sortOrder = 0) => {
    const base = newProperty(alias, sortOrder)
    return {
      ...base,
      alias,
      name: alias,
      dataType: { unique: dataType },
      validation: { ...base.validation, form: form as Record<string, unknown> },
    }
  }
  const before = [property('guests', 'n'), property('news', 'c')].map((p) => ruleField(p, inputs))
  const through = (of: ReturnType<typeof property>, change: object, input: string) =>
    propertyOf(of, { ...draftOf(of), ...change }, input, before)

  test('every input has a name, and the limits its kind takes', () => {
    for (const [input, takes] of Object.entries(INPUT_SETTINGS)) {
      if (input === 'password') continue
      expect(INPUT_NAMES, input).toHaveProperty(input)
      const limits = (LIMITS as Record<string, Array<{ key: string }>>)[input] ?? []
      expect(limits.map((limit) => limit.key).sort()).toEqual(
        takes.filter((key) => key !== 'choices' && key !== 'source').sort(),
      )
      expect(takesChoices(input)).toBe(takes.includes('choices'))
    }
  })

  test.each([
    ['choices', 'dropdown', { choices: ['Window', 'Bar'], sensitive: true, autocomplete: 'off' }],
    ['a source', 'dropdown', { source: { kind: 'dictionary', parent: 'seats' } }],
    ['limits', 'number', { min: 1, max: 12, step: 0.5 }],
    ['dates', 'date', { min: '2026-01-01' }],
    ['an upload’s', 'upload', { accept: ['.pdf', '.doc'], maxSizeKb: 500, multiple: true }],
    ['a rule', 'text', { showWhen: { field: 'guests', greaterThan: 1 } }],
    ['a rule of a tick', 'text', { hideWhen: { field: 'news', equals: false } }],
    [
      'two rules',
      'text',
      {
        showWhen: {
          any: [
            { field: 'guests', isEmpty: true },
            { field: 'news', equals: true },
          ],
        },
      },
    ],
  ])('what is said is kept as it is written: %s', (_, input, form) => {
    const of = property('seat', 'x', form)
    expect(through(of, {}, input)).toEqual({ ...of, description: null } as never)
  })

  test('only what the input takes is kept, and nothing empty', () => {
    const of = property('seat', 'd', { choices: ['Window'], min: 3 })
    expect(through(of, { dataType: 't' }, 'text').validation.form).toEqual({})
    const choices = ' Window \n\nBar\n'
    expect(through(of, { choices }, 'dropdown').validation.form).toEqual({
      choices: ['Window', 'Bar'],
    })
    const rules = [{ field: 'guests', operator: 'equals', value: '2' }]
    expect(through(of, { rules, choices: '' }, 'dropdown').validation.form).toEqual({
      showWhen: { field: 'guests', equals: 2 },
    })
  })

  /** Story 750: a field an extension makes, as the server offers it. */
  describe('of an extension', () => {
    const postcode = {
      key: 'acme-forms/postcode',
      alias: 'acme-forms/postcode',
      name: 'Postcode',
      input: 'text',
      extension: 'Acme Forms',
      dataType: 't',
      settings: [
        { key: 'country', label: 'Country', kind: 'text', required: true },
        { key: 'lookup', label: 'Lookup', kind: 'boolean' },
        { key: 'digits', label: 'Digits', kind: 'number' },
        { key: 'zones', label: 'Zones', kind: 'list' },
      ],
    }
    const offered = [...inputs, postcode]
    const extension = {
      name: 'acme-forms/postcode',
      settings: { zones: ['NSW', 'ACT'], country: 'AU', lookup: false, digits: 4 },
    }
    const its = property('postcode', 't', { extension, sensitive: true })
    const left = (change: object, given = postcode as typeof postcode | undefined, of = its) =>
      propertyOf(of, { ...draftOf(of, offered), ...change }, 'text', before, given).validation.form

    test('it is kept as it is written, its extension here or not', () => {
      expect(JSON.stringify(left({}))).toBe(JSON.stringify({ sensitive: true, extension }))
      expect(left({}, undefined)).toEqual({ sensitive: true, extension })
      expect(ruleField(its, offered)).toMatchObject({ input: 'text', choices: [] })
      expect(inputOf(its, offered)?.name).toBe('Postcode')
      expect(inputOf(its, inputs)).toBeUndefined()
    })

    test('its extension off, it says that it is unavailable and keeps what it has', () => {
      const { settings: _, ...rest } = postcode
      const off = { ...rest, name: postcode.key, unavailable: true, settings: [] }
      expect(kindOf(its, offered)).toBe('Postcode')
      expect(kindOf(its, [...inputs, off])).toBe('Unavailable')
      expect(kindOf(property('a', 'n'), offered)).toBe('Number')
      expect(pickedLabel(off)).toBe('acme-forms/postcode (unavailable)')
      const draft = { ...draftOf(its, [...inputs, off]), name: 'Post code' }
      const kept = propertyOf(its, draft, 'text', before, undefined)
      expect(kept).toMatchObject({ name: 'Post code', dataType: { unique: 't' } })
      expect(kept.validation.form).toEqual({ sensitive: true, extension })
    })

    test('its settings are changed each by its kind, and one emptied is taken away', () => {
      const { settings } = draftOf(its, offered)
      expect(settings).toEqual({ country: 'AU', lookup: false, digits: '4', zones: 'NSW, ACT' })
      expect(
        left({ settings: { country: ' GB ', lookup: true, digits: '', zones: 'a,, b' } }).extension,
      ).toEqual({
        name: 'acme-forms/postcode',
        settings: { zones: ['a', 'b'], country: 'GB', lookup: true },
      })
    })

    test('a field becomes one, and one becomes a field, neither keeping what the other had', () => {
      const text = property('postcode', 't', { maxlength: 4 })
      const settings = { ...settingsDraft(postcode.settings), country: 'AU' }
      const draft = { ...draftOf(text, offered), dataType: postcode.key, settings }
      expect(propertyOf(text, draft, 'text', before, postcode)).toMatchObject({
        dataType: { unique: 't' },
        validation: { form: { extension: { name: postcode.key, settings: { country: 'AU' } } } },
      })
      expect(left({ dataType: postcode.key, settings }, postcode, text)).not.toHaveProperty(
        'maxlength',
      )
      expect(left({ dataType: 't' }, undefined)).toEqual({ sensitive: true })
    })

    test('it is not submitted without a setting it must have', () => {
      const draft = { ...draftOf(its, offered), name: 'Postcode' }
      expect(maySubmit(draft, [], postcode.settings)).toBe(true)
      const none = { ...draft, settings: { ...draft.settings, country: ' ' } }
      expect(maySubmit(none, [], postcode.settings)).toBe(false)
    })
  })

  test('it is submitted once named, of a data type and unlike the rest', () => {
    const draft = { ...draftOf(property('seat', 'd')), name: 'Seat' }
    expect(maySubmit(draft, ['guests'])).toBe(true)
    expect(maySubmit(draft, ['Seat'])).toBe(false)
    expect(maySubmit({ ...draft, dataType: '' }, [])).toBe(false)
    expect(maySubmit({ ...draft, name: ' ' }, [])).toBe(false)
  })

  test('a rule offers what its field can be compared with', () => {
    expect(operatorsFor('checkbox').map((one) => one.label)).toEqual(['is', 'is not'])
    expect(operatorsFor('number')).toHaveLength(10)
    const seat = ruleField(property('seat', 'd', { choices: ['Bar'] }), inputs)
    expect(valuesFor(seat, 'equals')).toEqual([{ value: 'Bar', label: 'Bar' }])
    expect(valuesFor(seat, 'contains')).toBeUndefined()
    expect(autocompleteFor('cc-name').at(-1)).toEqual({ value: 'cc-name', label: 'cc-name' })
  })

  test('fields are moved, and a rule follows its field to its new alias', () => {
    const fields = [
      property('a', 't', {}, 0),
      property('b', 't', { showWhen: { all: [{ field: 'a', equals: 'x' }] } }, 1),
    ]
    expect(
      moved(fields, 'b', -1).map((p: { alias: string; sortOrder: number }) => [
        p.alias,
        p.sortOrder,
      ]),
    ).toEqual([
      ['b', 0],
      ['a', 1],
    ])
    expect(moved(fields, 'a', -1)).toBe(fields)
    expect(renamedIn(fields, 'a', 'first')[1]?.validation.form).toEqual({
      showWhen: { all: [{ field: 'first', equals: 'x' }] },
    })
    expect(fieldNotes(property('a', 't', { sensitive: true }))).toBe('Sensitive')
  })
})

test('a new form’s type is one by its address, and says so as it is first saved', () => {
  const path = `/umbraco/${newTypeHref('form', 'enquiries')}`
  expect(kindOfNewTypeHref(path)).toBe('formTypes')
  const type = { icon: 'icon-document', cleanup: { preventCleanup: false } }
  expect(isFormType(type, path)).toBe(true)
  expect(isFormType(type, `/umbraco/${newTypeHref('page')}`)).toBe(false)
  expect(asFormType(type)).toEqual({
    icon: 'icon-notepad',
    cleanup: { preventCleanup: false, form: {} },
  })
  const limited = withTypeLimit(type.cleanup, 'maxEntries', '200')
  expect(limited).toEqual({ preventCleanup: false, form: { maxEntries: 200 } })
  const waits = withApproval(limited, true)
  expect(waits.form).toEqual({ maxEntries: 200, requiresApproval: true })
  expect(withApproval(waits, false)).toEqual(limited)
  expect(withTypeLimit(limited, 'maxEntries', '0')).toEqual({ preventCleanup: false, form: {} })
})

test('the list of forms reads its own address, and no page’s it is kept behind', () => {
  const at = (pathname: string, search: string) => askedOfForms({ pathname, search })
  const list = '/crombolo/section/content/structure/forms'
  expect(at(list, '?file=forms%2FtableBookings.tsx')).toEqual({ file: 'forms/tableBookings.tsx' })
  expect(at(`${list}/`, '?new=events')).toEqual({ folder: 'events' })
  expect(at(list, '')).toEqual({})
  // The Inbox's `form` is a form's key, and its `file` none of a form's.
  expect(at('/crombolo/section/inbox/view/items', '?kind=entry&form=x&file=y')).toBeUndefined()
})

test('compositions are asked for as the open type is edited, saved or not (story 923)', () => {
  const args = {
    unique: null,
    isElement: false,
    currentCompositeUniques: ['one'],
    currentPropertyAliases: ['title'],
  }
  const type = { variesByCulture: true, cleanup: {} }
  expect(compositionsAsked(args, type, `/umbraco/${newTypeHref('form')}`)).toEqual({
    id: null,
    isElement: false,
    currentCompositeIds: ['one'],
    currentPropertyAliases: ['title'],
    variesByCulture: true,
    isForm: true,
  })
  expect(compositionsAsked(args, {}, `/umbraco/${newTypeHref('page')}`)).toMatchObject({
    variesByCulture: false,
    isForm: false,
  })
})
