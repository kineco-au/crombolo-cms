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
const forms = [
  { key: 'contact', name: 'Write to the cove' },
  { key: 'visit', name: 'Book a visit' },
]
// Story 239, until story 752: made from a form's file.
const libraryForms = [
  { key: 'sales', name: 'Contact – Sales', formKey: 'contact', published: true },
  { key: 'support', name: 'Contact – Support', formKey: 'contact', published: false },
]
const all = { made, forms, libraryForms }
const chosen = (value: string | undefined) =>
  formPickerOptions(all, value).filter((option) => option.selected)

describe('the form picker choices', () => {
  test('are the site’s forms by name, then the Library forms, with no headings', () => {
    expect(formPickerOptions(all, 'sales')).toEqual([
      { name: 'No form', value: NO_FORM_VALUE, selected: false },
      { name: 'Enquiries', value: made[1]?.key as string, selected: false },
      { name: 'Table bookings', value: 'tableBookings', selected: false },
      { name: 'Contact – Sales', value: 'sales', selected: true },
      { name: 'Contact – Support (not published)', value: 'support', selected: false },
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
      expect(formPickerOptions(all, empty)).toHaveLength(5)
    }
  })

  test('a page that names a form’s file itself keeps it, in the form’s own words', () => {
    expect(chosen('visit')).toEqual([
      { name: "Book a visit (the form's own words)", value: 'visit', selected: true },
    ])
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
    expect(pickedForm(all, 'support')).toMatchObject({
      form: { key: 'contact' },
      library: { published: false },
    })
    expect(pickedForm(all, 'visit')).toEqual({ form: forms[1], library: undefined } as never)
    expect(pickedForm(all, 'removed')).toBeUndefined()
  })
})
