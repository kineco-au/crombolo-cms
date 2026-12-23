import { describe, expect, test } from 'bun:test'
import {
  formPickerOptions,
  NO_FORM_VALUE,
  pickedForm,
} from '../packages/backoffice-host/plugin/form-picker-options.js'

// Story 749: the site's forms, each by its key, or its alias where it has none.
const made = [
  { key: 'tableBookings', alias: 'tableBookings', name: 'Table bookings' },
  { key: '9c4a7d1e-0742-4b2a-9f31-6d8e2c5a7b40', alias: 'enquiries', name: 'Enquiries' },
]
// Library elements a page has picked since before 0.109.0 (story 751).
const elements = [
  { key: 'sales', name: 'Contact – Sales', form: 'enquiries', published: true },
  { key: 'support', name: 'Contact – Support', form: 'enquiries', published: false },
]
const all = { made, elements }
const chosen = (value: string | undefined) =>
  formPickerOptions(all, value).filter((option) => option.selected)

describe('the form picker choices', () => {
  test('are the site’s forms by name, with the Library element a page picked before', () => {
    const forms = [
      { name: 'No form', value: NO_FORM_VALUE, selected: false },
      { name: 'Enquiries', value: made[1]?.key as string, selected: false },
      { name: 'Table bookings', value: 'tableBookings', selected: false },
    ]
    expect(formPickerOptions(all, 'sales')).toEqual([
      ...forms,
      { name: 'Contact – Sales', value: 'sales', selected: true },
    ])
    expect(formPickerOptions(all, 'support')).toEqual([
      ...forms,
      { name: 'Contact – Support (not published)', value: 'support', selected: true },
    ])
  })

  test('a form is chosen by the key or the alias stored', () => {
    for (const value of ['enquiries', made[1]?.key.toUpperCase()])
      expect(chosen(value)).toEqual([
        { name: 'Enquiries', value: made[1]?.key as string, selected: true },
      ])
    expect(chosen('tableBookings')[0]?.name).toBe('Table bookings')
  })

  test('clearing the selection selects No form and preserves the other choices', () => {
    for (const empty of ['', undefined]) {
      expect(chosen(empty).map((option) => option.value)).toEqual([NO_FORM_VALUE])
      expect(formPickerOptions(all, empty)).toHaveLength(3)
    }
  })

  test('retains a missing saved choice without selecting another in its place', () => {
    expect(chosen('removed')).toEqual([
      { name: 'Unavailable form', value: 'removed', selected: true },
    ])
    expect(formPickerOptions({}, undefined)).toEqual([
      { name: 'No form', value: NO_FORM_VALUE, selected: true },
    ])
  })

  test('the fields shown are those of the form chosen', () => {
    expect(pickedForm(all, 'enquiries')?.made).toBe(made[1])
    expect(pickedForm(all, 'support')).toEqual({ made: made[1], element: elements[1] })
    expect(pickedForm(all, 'removed')).toBeUndefined()
  })
})
