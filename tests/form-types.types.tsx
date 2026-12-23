/**
 * Story 740: what a form's type may say, and the answers it is typed with. Nothing here
 * runs; `tsc --noEmit` (in `bun run check`) is the test: an unused `@ts-expect-error` fails it.
 */
import {
  checkboxList,
  composition,
  dataType,
  datePicker,
  dropdown,
  dropdownMultiple,
  email,
  formType,
  mediaPicker,
  memberType,
  numeric,
  type PropertiesOfType,
  pageType,
  radiobox,
  richtext,
  textarea,
  textstring,
  trueFalse,
  upload,
} from '@crombolo/crombolo/schema'

type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false
const same = <A, B>(_same: Equal<A, B>) => {}

const contactDetails = composition({
  name: 'Contact details',
  properties: { phone: { type: textstring, name: 'Phone' } },
})

const decimal = dataType({ name: 'Price', editor: 'Umbraco.Decimal' })
const departments = dataType({
  name: 'Departments',
  editor: 'Umbraco.DropDown.Single',
  config: { items: ['Sales', 'Support'] },
})

const application = formType({
  name: 'Trade application',
  compositions: [contactDetails],
  minimumSubmitSeconds: 3,
  maxEntries: 500,
  properties: {
    name: { type: textstring, name: 'Your name', mandatory: true, maxlength: 80 },
    email: { type: email, name: 'Your email', mandatory: true, autocomplete: 'email' },
    accountType: {
      type: dropdown,
      name: 'Account type',
      mandatory: true,
      choices: ['Business', 'Sole trader'],
    },
    company: {
      type: textstring,
      name: 'Company',
      mandatory: true,
      showWhen: { field: 'accountType', equals: 'Business' },
    },
    vatNumber: {
      type: textstring,
      name: 'VAT number',
      sensitive: true,
      showWhen: {
        all: [
          { field: 'accountType', equals: 'Business' },
          { field: 'country', notEquals: 'New Zealand' },
        ],
      },
    },
    country: {
      type: radiobox,
      name: 'Country',
      source: { kind: 'dictionary', parent: 'countries' },
    },
    interests: { type: checkboxList, name: 'Interests', choices: ['Tools', 'Paint'] },
    days: { type: dropdownMultiple, name: 'Days', choices: ['Monday'] },
    department: { type: departments, name: 'Department' },
    staff: { type: numeric, name: 'Staff', min: 1, max: 500, step: 1 },
    spend: { type: decimal, name: 'Spend', min: 0.5 },
    from: { type: datePicker, name: 'From', min: '2026-01-01' },
    notes: { type: textarea, name: 'Notes', hideWhen: { field: 'staff', isEmpty: true } },
    consent: { type: trueFalse, name: 'You may contact me' },
    proof: { type: upload, name: 'Proof', accept: ['.pdf'], maxSizeKb: 2048 },
    photos: { type: upload, name: 'Photos', multiple: true },
  },
})

type Answers = PropertiesOfType<typeof application>
declare const answers: Answers
same<typeof answers.name, string>(true)
same<typeof answers.accountType, 'Business' | 'Sole trader'>(true)
// Mandatory only where it is asked, so it may be missing.
same<typeof answers.company, string | undefined>(true)
same<typeof answers.phone, string | undefined>(true)
same<typeof answers.interests, ('Tools' | 'Paint')[]>(true)
same<typeof answers.days, 'Monday'[]>(true)
same<typeof answers.department, string | undefined>(true)
same<typeof answers.staff, number | undefined>(true)
same<typeof answers.consent, boolean>(true)
same<typeof answers.proof, string | undefined>(true)
same<typeof answers.photos, string[] | undefined>(true)
// @ts-expect-error: the type asks for no such thing
answers.fax

// @ts-expect-error: a number is not chosen from a list
formType({ name: 'F', properties: { n: { type: numeric, name: 'N', choices: ['1'] } } })
// @ts-expect-error: true or false takes no limit
formType({ name: 'F', properties: { t: { type: trueFalse, name: 'T', max: 3 } } })
// @ts-expect-error: a dropdown has no length
formType({ name: 'F', properties: { d: { type: dropdown, name: 'D', maxlength: 3 } } })
// @ts-expect-error: an email address is not an upload
formType({ name: 'F', properties: { e: { type: email, name: 'E', accept: ['.pdf'] } } })
// @ts-expect-error: a site's own data type is known by its editor
formType({ name: 'F', properties: { p: { type: decimal, name: 'P', choices: ['1'] } } })
formType({
  name: 'F',
  // @ts-expect-error: text has no source of choices
  properties: { t: { type: textstring, name: 'T', source: { kind: 'content', parent: '' } } },
})
// @ts-expect-error: a number's limit is a number
formType({ name: 'F', properties: { n: { type: numeric, name: 'N', min: '1' } } })
// @ts-expect-error: a date's limit is a date
formType({ name: 'F', properties: { d: { type: datePicker, name: 'D', min: 1 } } })
// @ts-expect-error: a visitor cannot write rich text
formType({ name: 'F', properties: { r: { type: richtext, name: 'R' } } })
// @ts-expect-error: a visitor cannot pick media
formType({ name: 'F', properties: { m: { type: mediaPicker, name: 'M' } } })
formType({
  name: 'F',
  // @ts-expect-error: there is no such operator
  properties: { t: { type: textstring, name: 'T', showWhen: { field: 'a', is: 'b' } } },
})
formType({
  name: 'F',
  properties: {
    a: { type: textstring, name: 'A' },
    b: {
      type: textstring,
      name: 'B',
      showWhen: { field: 'a', equals: 'x' },
      // @ts-expect-error: a field takes one of the two
      hideWhen: { field: 'a', equals: 'y' },
    },
  },
})
// @ts-expect-error: a form's type has no tabs
formType({ name: 'F', tabs: [] })
// @ts-expect-error: nor is one at the root
formType({ name: 'F', allowAtRoot: true })
// @ts-expect-error: a form's type is not composed of a page type
formType({ name: 'F', compositions: [pageType({ name: 'P' })] })

// @ts-expect-error: only a form's type gives a property its choices
pageType({ name: 'P', properties: { d: { type: dropdown, name: 'D', choices: ['a'] } } })
composition({
  name: 'C',
  // @ts-expect-error: nor a condition
  properties: { d: { type: textstring, name: 'D', showWhen: { field: 'a', equals: 'b' } } },
})
// @ts-expect-error: nor a member type a limit
memberType({ name: 'M', properties: { d: { type: textstring, name: 'D', maxlength: 3 } } })
// @ts-expect-error: only a form's type has a cap
pageType({ name: 'P', maxEntries: 3 })
// @ts-expect-error: a page's property is not sensitive
pageType({ name: 'P', properties: { d: { type: textstring, name: 'D', sensitive: true } } })
memberType({ name: 'M', properties: { d: { type: textstring, name: 'D', sensitive: true } } })
