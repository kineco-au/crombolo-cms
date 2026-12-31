# Forms

Form building in core, not as an add-on. Umbraco Forms is a paid product; the
features below are the ones that matter, placed the way the rest of this CMS
places things.

The strategic point is not price. It is that **a form definition is structure**,
and structure lives in files here. Umbraco Forms stores definitions in the
database only — the file option was removed in v9 and the migration is explicitly
irreversible — so an Umbraco site cannot diff a form in a pull request, cannot
review a change to one, and cannot deploy a form with the code that renders it.
That is the same gap `schema/` closed for content types, and the same gap uSync
and Deploy exist to paper over.

## Placement

The rule from [`schema-as-code.md`](schema-as-code.md) decides it: what
changes a thing?

| Part | Changes with | Lives in |
| --- | --- | --- |
| A form: what it asks, its markup, what it does | a deploy, or someone with Code where the code may change | **Files**: [a type](#a-forms-type-story-740), [a component](#a-form-as-a-component-story-741) `components/forms/**/<alias>.tsx` and [an action](#sending-a-form-to-its-action-story-742) |
| Entries (submissions) and their state | a visitor submitting, an editor approving | **Database** |
| Entry values | the same | **Database** |
| Uploaded files | the same | the media store's blob space |
| The words a page shows around a form | an editor | **Database**, in an element of the site's own type ([below](#a-form-an-editor-picks-story-749)) |

A form is code (story 527), and changes as the rest of the code does. Making or changing one in the
back office needs Code as well as Components (story 542), and a site whose code is locked
(`contentFilesLocked`, story 494) or a workspace (story 377) changes it only where code
changes. A schema store carries `schema/` alone, so on a site with one a form arrives with a
deploy, like a template.

Without Code, or where the code cannot change, a form opens read-only and says why
(`readOnlyBecause`: `code`, `locked`, `site` or `permission`) rather than failing a save.

## Folders

Forms are a node in Components' tree, below the types; whoever holds Components may open
them (story 542). They can sit in folders (story 289). A
folder is a real subfolder, `components/forms/contact/enquiry.tsx`, so it travels with the code
and shows in a diff, and it goes in bundles, `push` and `pull` like any other file.

- **A form is found by its key or alias, never its path.** What draws one imports its file, so a form is
  moved in the code; renaming a folder that holds one first names what draws it.
- **An alias is unique across folders.** Of two files with one alias neither is a form, and
  the check names both.
- **A new form goes in the folder it was made from.**
- **It may have any name a folder can have** (`docs/schema-as-code.md`, "What a folder may be called").
- **Only an empty folder can be deleted.**
- **On a site that cannot change its files,** the tree and the editors say so, and offer no way
  to add, save or delete.

A form's entries are in the Inbox, not beside its file: the editor's panel links to
that form's entries there (story 542, "Entries in the Inbox" below).

## A form's type (story 740)

What a visitor is asked, said as a type: `formType`, beside `pageType` and `blockType`, each of
its properties a field. It is the first part of the forms of stories 740 to 753, where a form is a
component over a type and an action ([proposal](proposals/forms-through-actions.md)): the next section
draws one, and [the one after](#sending-a-form-to-its-action-story-742) sends it. An action not of a
form stores an entry of one too ([below](#storing-an-entry-from-an-action-story-743)).

```ts
// components/content-types/tableBooking.type.ts
import { dropdown, email, formType, numeric, textstring, trueFalse } from '@crombolo/crombolo/schema'
import { contactDetails } from './contactDetails.type.ts'

export const tableBooking = formType({
  name: 'Table booking',
  minimumSubmitSeconds: 3,
  maxEntries: 500,
  compositions: [contactDetails],
  properties: {
    name: { type: textstring, name: 'Your name', mandatory: true, autocomplete: 'name' },
    email: { type: email, name: 'Your email', mandatory: true, autocomplete: 'email' },
    guests: { type: numeric, name: 'Guests', description: 'Children too', min: 1, max: 12 },
    occasion: { type: dropdown, name: 'Occasion', choices: ['Birthday', 'Business'] },
    company: {
      type: textstring,
      name: 'Company',
      mandatory: true,
      showWhen: { field: 'occasion', equals: 'Business' },
    },
    news: { type: trueFalse, name: 'Send me news' },
  },
})
```

The caption is the property's `name` and the help its `description`; `mandatory`,
`mandatoryMessage`, `regex` and `regexMessage` are what they are on any type. These, and the
messages, may name dictionary items as `{#key}`; one that is not in the site's dictionary file is
found by the check of its content files.

**What a visitor can fill in,** by the property's data type, and what each field may say:

| Input | Editor | Settings |
| --- | --- | --- |
| Text | `Umbraco.TextBox` | `maxlength` |
| Long text | `Umbraco.TextArea` | `maxlength` |
| Email address | `Umbraco.EmailAddress` | `maxlength` |
| Number | `Umbraco.Integer` (whole), `Umbraco.Decimal` | `min`, `max`, `step` |
| Date | `Umbraco.DateTime`, `DateOnly`, `DateTimeUnspecified` | `min`, `max`, as `'2026-12-31'` |
| True or false | `Umbraco.TrueFalse` | none |
| Dropdown | `Umbraco.DropDown.Single`, `.Flexible` for several | `choices` or `source` |
| Radio buttons | `Umbraco.RadioButtonList` | `choices` or `source` |
| Checkbox list | `Umbraco.CheckBoxList` | `choices` or `source` |
| Upload | `Umbraco.UploadField` | `accept`, `maxSizeKb`, `multiple` |

- **Any field** takes `autocomplete`, `sensitive`, and `showWhen` or `hideWhen`.
- **`source`** is a page's children or a dictionary item's, as in "Choices from a source".
- **A list several forms share is a data type,** named as the field's `type`. Its choices, limits
  and file types are the field's, and what the field says itself stands over them.
- **`email`** is built in from 0.109.0, on every site at its next start. A site with a data type of
  that alias keeps its own. A form's answer to it is checked as an address; what an editor types into
  a page's is not, as before.
- **On the type:** `minimumSubmitSeconds`, below which a post is judged spam, `maxEntries`, and
  `requiresApproval: true`, whose entries wait for someone to approve or reject them
  ([what runs then](#what-runs-when-an-entry-is-decided-story-745)).
- **Compositions** share fields between forms, and come first in the order. A page type is not one
  here, and a composition's own properties take none of a form's settings: a shared dropdown has its
  choices in a data type.
- **No tabs, groups, language variance or `default`.** Layout, placeholders, rows, hidden inputs and
  steps are the form's markup.

### Conditions on a form's type

```ts
showWhen: { field: 'accountType', equals: 'Business' }
showWhen: { all: [{ field: 'accountType', equals: 'Business' }, { field: 'country', notEquals: 'New Zealand' }] }
hideWhen: { any: [{ field: 'topic', equals: 'Sales' }, { field: 'topic', isEmpty: true }] }
```

The operators are `equals`, `notEquals`, `contains`, `notContains`, `startsWith`, `endsWith`, `greaterThan`,
`lessThan`, and `isEmpty` and `isNotEmpty`, which take `true`. A rule names one of them, and a field
that comes before.

- **True or false** is compared by `equals` or `notEquals` with `true` or `false`. An unticked box
  posts nothing, so `equals: false` is worked out as "not `true`".
- **A condition on a field that is itself hidden** reads whatever was posted for that field:
  the answer is not kept, but it is compared.

### Checking what was posted

`packages/core/src/form-answers.ts` holds the check, over the fields alone, with no form:

| Function | What it is for |
| --- | --- |
| `askedFields(set, type)` (`@crombolo/schema`) | A type's fields, in order, each an `AskedField`: its alias, kind of input, caption, help, messages, choices, limits and condition. For a type that is not a form's, the properties a visitor could fill in |
| `withFieldChoices(fields, resolve)` | The same with each `source`'s options filled in |
| `withFieldWords(fields, word)`, `fieldWordNames(fields)` | The same with the dictionary's words; the items they name |
| `checkAnswers(fields, posted, { only, sizes })` | Which fields apply, what is wrong with each, and what to keep. `only` names the fields of a step; `sizes` is each file's, in bytes |
| `typedAnswers(fields, values)` | What was kept, each by its kind |

An answer to a field that does not apply, and anything posted that is not a field, is never kept.
`PropertiesOfType<typeof tableBooking>` is what `typedAnswers` gives: a choice is one of its
choices, several are a list, and a mandatory field with a condition may be missing.

### What the check refuses of a form's type

`crombolo types check`, every save and the start of a site refuse, naming the property:

- an editor a visitor cannot fill in: rich text, a block list, a picker;
- a condition naming a property the type lacks or one after it, comparing no way or two ways, or
  comparing a list with something that is not one of its choices; and both `showWhen` and `hideWhen`;
- a list with no choices, the same choice twice, or both `choices` and a `source`;
- a setting its input does not take, a `min` above its `max`, a `regex` that does not compile;
- tabs, groups, and what only a page says;
- any of a form's settings on another kind of type, and `sensitive` anywhere but here and on a
  member type;
- two types of one alias.

The compiler refuses the same choices, limits, editors and operators where the file is written.

### A field from an extension (story 750)

An extension offers fields of its own, each with an input it draws and a check it makes. A form's type
names one in place of a data type, with its settings:

```ts
import { extensionField, formType } from '@crombolo/crombolo/schema'

postcode: { type: extensionField('acme-forms/postcode', { country: 'AU' }), name: 'Postcode' }
```

The markup draws it as any field, `{fields.postcode}`: its label, help and message are the form's, and
its input the extension's. `crombolo extension show acme-forms` lists what an extension offers, and
`crombolo types property add delivery postcode --type acme-forms/postcode --set country=AU` writes the
line above. How an extension declares one is in [`extensions.md`](extensions.md#fields-and-functions).

- **For a form's type alone.** A page's, a block's or a member's property is edited in the back office, which an
  extension brings no editor to. The compiler and `crombolo types check` refuse it there, and on a composition.
- **It says what every field may:** `mandatory`, `regex`, `sensitive`, `autocomplete` and a condition. It takes
  none of an input's limits: what limits it is its own settings.
- **What it stores is a built-in kind,** text, several texts, a number, or true or false, checked as that and
  by `mandatory` first, then by the extension. So entries, their columns, the search, an export and a
  condition on it read it with no call to the extension.
- **In `entry.values`** it is any of those kinds. Say which with `extensionField<number>('acme-forms/stars')`.
- **Not answered, not asked.** The extension checks an answer given; a box is always answered, `true` or `false`.

**Nothing is taken unchecked.** An answer whose check throws, does not come within five seconds, or says anything
but yes is refused beside its field, "This could not be checked. Please try again.", with what was
typed kept. The same check runs on a step, on an app's post, in a workspace and for `site().entries.store`.

**An extension that is gone, off or not granted `templates`,** or that no longer offers the field as the
type sets it:

- its form is not on the page for a visitor, nor offered to an app, and takes no post, not even one of a
  page drawn before: "This form cannot be sent at the moment. Please try again later."
- whoever is signed in to the back office sees the form, with "This field is unavailable." in the input's place;
- the log says why, once until it is put right, and the page is kept in no cache meanwhile;
- its entries read, filter and export as they did. What each field stored is kept in `key_value`
  (`Crombolo.Forms.ExtensionFields`) as its extension starts.

Turning an extension off, or removing it, names the forms that use its fields first, in Installed and from
`crombolo extension disable` and `uninstall`, which ask unless told `--yes`.

`crombolo types check` refuses a field or a setting that no extension here offers, by name. It starts
each extension named, apart from any that is running, to ask it. One that is not granted is not started, and the
check says that it could not be asked; with `--static`, which reads no database, only a grant in
`crombolo.config.ts` counts. The type designer lists each extension's fields under its name, after the data
types, and refuses the same. While an extension is off or gone, a field of its is still in its type there,
"Unavailable", and a save keeps what it says.

In the model a field an extension makes is a property of the data type `textstring` with
`formField.extension`, `{ name, settings }`, which the database, an export and a change carry as they carry the
rest of a field's settings (`EXTENSION_FIELD_TYPE`).

### Where it is kept

Its file is in `components/content-types/`, told apart by its call, so a workspace holds its own
copy and a change carries it, naming each field that is asked differently. The database holds what
it says as JSON beside the type (`content_type.form_type`, `property_type.form_field`, migration
158), null for every other type, so an export and a copy hold it too. Components lists it with the
content types, of the kind Form, with no template, and it becomes no other kind of type.

`crombolo types new tableBooking --kind form` writes one asking for a name and an email address;
`crombolo types list --kind form` and `crombolo types show tableBooking` list and show them, and
`types property` adds, changes, moves, renames and removes a field. A field renamed is followed by the
conditions that name it. All a field says is set there too (story 747):

```sh
crombolo types property add tableBooking seat --type dropdown --choice Window --choice Bar \
  --sensitive --show-when "guests>1" --workspace "My changes" --new
crombolo types property update tableBooking guests --min 1 --max 12 --workspace "My changes" --new
crombolo types property update tableBooking seat --show-always --workspace "My changes" --new
crombolo types update tableBooking --minimum-submit-seconds 3 --max-entries 500 --requires-approval \
  --workspace "My changes" --new
crombolo workspace publish "My changes" --yes
```

A rule is `<field>=<value>`, with `!=`, `>` or `<` as well, or `'<field> <operator> <value>'` with one of
the ten; several `--show-when` must all hold, or any with `--when-any`, and `--hide-when` is the other
way round. `--choices-from-page` and `--choices-from-dictionary` give a `source`. Another data type takes
away the settings its input has no use for.

### In the type designer

*New content type…* offers **Form**. Its Content tab lists the fields in the order a visitor meets them,
its compositions' first, each with whether it is required or sensitive and its kind of input; a field
opens its **Field settings**, and is moved or deleted from its row. The settings are those of the table
above: only the data types a visitor can fill in are offered, and only the choices or limits that kind of input
takes. *Show it when* names a field before it, and several rules hold together or any of them. A
`hideWhen` a file has is shown as *Hide it when*. Its Settings tab has `minimumSubmitSeconds` and
`maxEntries`. *Source* is its file. Without Code, or where code cannot be changed, it is read only and says why.

Umbraco's client hands a type back as it models it, dropping what it does not know. Two objects it keeps
whole: a type's `cleanup` and a property's `validation`. What a form's type says travels in them as `form`,
both ways, an extension's field and its settings included, over the Management API (`form-type-wire.ts`, `form-field-model.js`). A `cleanup.form` is what
makes a new type a form's; a save that says none keeps what the type had, and none makes a page one.

## A form as a component (story 741)

A form is one component that names its type and its action and draws its fields. It is a file in
`components/forms/`, in any folder of it, written by [*New form*](#new-form-story-747) or by hand:

```tsx
// components/forms/tableBookings.tsx
import { defineForm } from '@crombolo/crombolo'
import { book } from '../actions/bookings.ts'
import { tableBooking } from '../content-types/tableBooking.type.ts'

export const TableBookings = defineForm(
  { name: 'Table bookings', type: tableBooking, action: book },
  ({ fields, submit, sent }) =>
    sent ? (
      <p>Your table is booked.</p>
    ) : (
      <>
        <div class="row">
          {fields.name}
          {fields.email}
        </div>
        {fields.guests}
        {fields.occasion}
        {fields.company}
        {submit('Book')}
      </>
    ),
)
```

A page or a block draws it as any component, as often as it likes: each on a page has ids of its own, and
is told only what was sent from it.

```tsx
import { TableBookings } from '../forms/tableBookings.tsx'

<TableBookings />
```

**It is exported by name,** starting with a capital, so that its tag is the same on every page. A default
export is refused, and so is a second form in the file.

What a form says:

| | |
| --- | --- |
| `name` | What people call it |
| `type` | The type it is over, imported from the type's file |
| `fields` | Over a type editors also use, the properties a visitor may fill |
| `action` | What it is [sent to](#sending-a-form-to-its-action-story-742): one made by `formAction`, or another of the site's [actions](actions.md). Without one, its entries are kept |
| `values` | The names of the values [a page may hand it](#a-form-an-editor-picks-story-749) |
| `key` | A UUID, for a form that has always had one, or the [name it had before](#names-a-form-cannot-have-story-780) |

Its alias is its file's name. Two forms of one alias, or of one key, are refused.

### Names a form cannot have (story 780)

`add`, `all`, `delete`, `entry`, `forms`, `retry` and `state`, whatever their case: the
[remote protocol](remote-protocol.md#form-entries-form-entries-optional) has them where it also takes a form's
alias. A new form of one is refused, a file saved or renamed to one is too, and a site that has one does not start
(`FormNamesError`). The list is `TAKEN_FORM_NAMES` in `@crombolo/core`, and a word added to the routes under
`form-entries/` is added there.

A site of before 0.110.0 may have one. `crombolo upgrade check` names it, and `--fix` renames its file, `state.tsx` to
`stateForm.tsx`, with what it exports and what imports it, and writes `key: 'state'` in it. Its entries, and the
pages that show it, are kept by that name, so it stays: taking the key out would lose both.

### New form (story 747)

*New form*, on Forms in Components' tree or a folder of it, asks for a name, a type and an action, writes
the file and opens it in the code editor. `crombolo forms new` writes the same:

```sh
crombolo forms new tableBookings --type tableBooking --action bookings.book \
  --workspace "My changes" --new
crombolo forms new signUp --type member --field name --field email --field password --folder members \
  --workspace "My changes" --new
crombolo workspace publish "My changes" --yes
```

- **The name** gives the file's: "Table bookings" is `tableBookings.tsx`, exporting `TableBookings`. A name
  whose file is there, in any folder, is refused, naming it.
- **The types** are the forms' types, then the member and page types that are kept in a file. A form's type
  asks all it says. Over a type editors also use, its fields are listed to tick, none ticked to begin with,
  and the member type's name, e-mail address, sign-in name and password first.
- **The actions** are those made by `formAction` for the type and those made for none, read from their code and
  never run. *Keep the entries* is the first, and names none. An ordinary action may be named in the file, or
  with `--action`; one written for another type is refused.
- **What it writes** draws each field whole, in the type's order, then the button and "Thank you.": a
  start to change from. Nothing remembers that it was made so. It is formatted, and passes
  `crombolo components check` and the type check.

**In the editor** a panel at the right names the form's type and action, each a link, how many entries it has,
linked to them in the Inbox, and its fields. It follows the file as it is typed. A field the markup
leaves out is marked **Not placed**: that is read from the code (`fieldsLeftOut`), so markup that hands
`fields` on whole, or is written elsewhere, is never said to leave one out. A file that cannot be read says
why, at its line.

It needs Components and Code, where the code may change; anyone else with Components reads the file, and is
told why. In a workspace the types, the actions and the file are the workspace's own. A form's file is
deleted from its "…" or `crombolo forms remove`, which name what draws it; its entries are kept.

### What its markup is given

- **`fields`**, by name, typed from the type with nothing written by hand. `{fields.email}` is the whole
  field. Its parts are `label`, `help`, `input` and `error`, with `id`, `name`, `answer`, `values`,
  `choices`, `message` (what was wrong), `shown` and `field` (what the type says) for an input you write
  yourself.
- **`submit`**, the button: `{submit}`, or `{submit('Send')}` for its words. A `<button>` of your own does.
- **`sent`**, set on the page a sent form returns to, for the thank-you. `sent.message` is what its action
  accepted it with, where it said something. One judged spam has none, so give words of its own beside it:
  `{sent.message ?? 'Thank you'}`. Markup that draws its fields again beneath its thanks is a form again.
- **`values`**, what the page handed it, of the names it lists and no others.
- **`dictionary`**, as a page has it: an item's words in the page's language, then its fallbacks', and `''`
  for one there is none of.

Whatever the markup, `defineForm` draws the `<form>`, its signed field, the honeypot, the summary of what
was wrong, and, after the markup, **a mandatory field it leaves out** and a button where it has none.
`crombolo components check` reports the field.

**Markup may be left out.** The form is then drawn by `components/forms/default.tsx`, which is given the
same, where the site has one, else a field to a row in order. Once sent it says "Thank you".
`Object.values(fields)` is every field, for a `default.tsx`.

A field a condition hides is in the markup, `hidden`, with its condition for the browser's script
([Conditions in the browser](#conditions-in-the-browser)). Drawn from its parts, each part carries it. An
input you write yourself does not.

### Over a type editors also use

```tsx
export const TradeSignUp = defineForm({
  name: 'Trade sign-up',
  type: member,
  fields: ['name', 'email', 'password', { property: 'tradingName', caption: 'Your company' }],
  action: signUp,
})
```

- **`fields` is required** over a page, block or member type, so that nothing is asked, or taken, that the
  form does not name. A form's own type says what is asked, and takes no `fields`.
- **The longer form** takes `caption`, `help`, `mandatoryMessage` and `regexMessage`. The server's messages
  use them, and `{#key}` names a dictionary item, as in a form's type.
- **A member's `name`, `email`, `username` and `password`** are the account's and not properties of the
  type: a form over a member type may ask for them by those names. All but the sign-in name must be
  answered.
- **A password** is asked over a member type alone. It is held to the site's rules, its input is never
  drawn with a value, and it is not among the answers `checkAnswers` says to keep.

### Steps

```tsx
({ fields, submit }) => (
  <>
    <FormStep title="You" next="Continue">{fields.name}{fields.email}</FormStep>
    <FormStep title="Your visit">{fields.guests}</FormStep>
    {submit('Book')}
  </>
)
```

`<FormStep>`, from `@crombolo/crombolo`, wraps a step's fields, with `title`, and `next` and `back` for
its buttons' words. With the script of [Conditions in the browser](#conditions-in-the-browser) on the page:

- **One step shows at a time.** The button, and any field the markup left out, come with the last.
- ***Next* has the server check the fields in the step,** read from the page, against every answer so far:
  the check the whole post has, uploads by their name and size, a password by the site's rules. Nothing is
  stored or run. What is wrong is shown at each field.
- **A step whose fields are all hidden is skipped,** both ways. One that asks nothing is not.
- **Enter goes on** to the next step until the last.
- **Without JavaScript every step shows,** with one button.

### Read, never run

What a form says is read from its file, as a type's is, so that the back office, the command line, the
picker and the Delivery API know a form without drawing it (`site-forms.ts` in `@crombolo/schema`). So it
is written `export const TableBookings = defineForm({ … })`, its values written out: a name worked out by code is refused.
The rest of the file is ordinary code.

`crombolo components check` names each problem at its file and line. A page that draws a form that cannot
be read fails, saying the same; other pages are untouched.

- **The type's import is never followed as a page is drawn.** A generation of the views holds the form
  without it, its source kept beside in `.forms/`, as a member type's file is in `schema/` and not among
  the views.
- **The form is read from the views that draw it,** a workspace's own included, so its fields are those of
  the workspace's type. Member types are the site's.

`crombolo forms list` and `crombolo forms show <alias>` say each form's type, fields and action.

### What it posts

`POST /crombolo/actions/<id>`, or `/crombolo/actions/keep-entries` for a form with no action, with an
action form's own fields ([`actions.md`](actions.md), "The post, and its answer") and:

| Field | |
| --- | --- |
| `__form` | Signed: the form's alias, which of it on the page, when it was drawn and in which language |
| `_crombolo_hp` | The honeypot |
| `__step` | For a check alone: the name of each field to check. Answered in JSON, `{ ok: true }` or `422 { errors }` |

`__form` is signed together with `__place`, the field that says a workspace or a preview drew it, so
neither can be taken out or swapped for another's. A check on a workspace's site is not audited, as
nothing is done.

## Sending a form to its action (story 742)

A form's post is an action's post: run by the workspace whose page drew it, and answered as any
action's is ([`actions.md`](actions.md)). `formAction` makes an action that is given the **entry**, checked
and typed, in place of what was posted:

```ts
// components/actions/bookings.ts
import { formAction, interceptable } from '@crombolo/crombolo/server'
import { tableBooking } from '../content-types/tableBooking.type.ts'
import { hold } from '../lib/tables.ts'

export const book = interceptable(
  formAction(tableBooking, async (entry) => {
    const { name, guests = 2 } = entry.values
    if (!(await hold(name, guests))) return entry.refuse({ guests: 'We have no table for so many.' })
    return entry.accept()
  }),
)
```

| `entry` | |
| --- | --- |
| `values` | Each answer as its field's kind, as `typedAnswers` gives it. An upload is its file's name |
| `files` | The files sent, by field, each a `File` |
| `given` | What the page handed the form, by name: [below](#a-form-an-editor-picks-story-749) |
| `form` | The form's alias, for an action that several share |
| `password` | Over a member type, where the form asks for one |
| `accept()` | Stores the entry and answers with the thank-you, the form's own markup. `accept({ message: '…' })` gives the form's own markup words of the action's, as `sent.message`; `accept({ redirectTo: '/thanks' })` sends the visitor on |
| `refuse(errors)` | Answers with what is wrong: `{ email: '…' }`, a list of `{ field, message }`, or words for the whole form. The page shows it with what was typed |

`accept()` answers a `Result`, the entry's key and values or a refusal, so an action may go on after it.
The second argument is an action's own context, `{ site, member, … }`.

- **A form that names no action** keeps its entries: it accepts, and does nothing else.
- **Written for a type or for any.** `formAction(tableBooking, …)` types `values`, and a form over another
  type is refused by the compiler, by `crombolo components check` and as it is drawn. `formAction(…)` with
  no type serves any form: the answers are checked by that form's type, and `values` is loosely typed.
  Over a type editors also use, `values` has the type's properties, any of which the form may not ask.
- **An action that does not accept keeps nothing.** It may answer `ok()`, and the form says its thanks.
- **An ordinary action** may be named by a form too. The post is checked and judged the same, and its
  `FormData` then holds the answers as they were checked and nothing else. But anyone may post to it
  without the form, unchecked, as to any action: use `formAction` for one that relies on the check.

### What runs before its code

In order, all of it before any of the site's code, in whichever process that runs:

1. **It is a post of this form.** The signed `__form` names a form whose action is this one, drawn where
   the post says it was. Without the field, with one that was changed, or drawn by a workspace and posted
   to Main, it is refused, 403; for a form that is gone, or one sent to another action, 404. So an
   action made by `formAction` cannot be called by an island, a `<button formAction>` of another form, a
   script, or other code of the site. Given to `<form action={…}>` or an island it fails the render.
2. **`maxEntries`,** by the form: a full one is refused with a message.
3. **Every answer is checked** as a step's is, by the form's file, never by the post. An answer to a field
   that is hidden, and anything posted that the form does not ask, is dropped: over a member type
   a crafted `isApproved` or another property reaches neither the action nor the entry. What is wrong
   is a 422 with errors by field.
4. **What looks like spam is kept with its mark, and the action is not run:** the honeypot was filled in, or it
   was sent sooner after `__form` says it was drawn than `minimumSubmitSeconds`. It is kept whether or not the
   action stores entries, with its uploads, for someone to look at. The sender is answered as if it had
   been accepted, `{ ok: true }` or the form's thank-you.

So that the two answers cannot be told apart, a form's post is answered with no `value`, whatever its action
answered: `actionState()` of a form's action has none. An action that accepts with `redirectTo` or a
`message`, or answers with a `Response` or a cookie of its own, does say that it ran.

### What is kept, and when

- **An upload is written nowhere until `accept()`,** and goes then to the media store (or, off the live
  site, the visit's store). A post that is refused leaves no file.
- **Refusing, throwing or running over the time limit after `accept()`** takes the entry back, its
  files too, since the visitor is told that it was not sent. A redirect does not.
- **The entry is the form's:** `form_key` is the form's `key`, or its alias where it has none, and
  `form_alias` its alias. It has the page it was sent from, and that page's language, not the
  visitor's `Accept-Language`.
- **A password is kept nowhere.** It is not among `values`, is not listed when `entry` is logged or made JSON,
  and is in no entry, cookie, log or temporary record, nor drawn again. A property whose name ends in `password`
  is given to the action and kept in no entry.
- **Sending twice** runs the action twice, as for any action. A reload of the page returned to sends nothing.
- **Off the live site** the entry is the visit's temporary record, one marked as spam included, wrapped or not,
  unless an `interceptIn` performs there, the action's or the site's.

### Registering a member

`site().members.register` takes the type's properties, so a sign-up form is one call:

```ts
export const signUp = interceptable(
  formAction(trader, async (entry, { site }) => {
    const { name, email = '', tradingName } = entry.values
    const made = await site().members.register({
      type: 'trader', name, email, password: entry.password, properties: { tradingName },
    })
    return made.isOk() ? entry.accept() : made
  }),
)
```

They are held to what a member may change of themselves (`memberCanEdit`), as `update` holds them, and a
refusal is shown at its field ([`rendering.md`](rendering.md#members)).

### Trying one

`crombolo components intercept bookings.book name=Ada guests=4` runs it as a preview would, given its fields
as its form checks them, and `intercept()` in a site's own test does the same
([`actions.md`](actions.md#trying-an-action)). `--form <alias>` says which form, where several name it.


### From an app on another site (story 748)

An app reads a form from the Delivery API, by its key or alias, and posts it back there: the fields, how to
send it and what comes back are in [`delivery-api.md`](delivery-api.md#forms). The post is run as a page's is,
as above, with these differences:

- **It is the member's whose token came with it.** Its cookies are left out before anything reads them.
- **The entry has no page,** unless the app is on this site's own host, and its language is the one the form was
  drawn in.
- **A form only apps draw needs no markup.**
- **Every form can be fetched and sent,** wherever it is shown, so an action that is for some people checks who
  is asking.
- **An app hands over no values** (story `749`): an action that reads one has to do without.

## A form an editor picks (story 749)

An editor picks which form a page shows and writes the words around it. The words are an element type of
the site's own, with a `formPicker` and the fields the site wants, and a component that hands them to the
form by name. No type is made for each form, and none is built in.

```ts
// components/content-types/formBlock.type.ts
import { blockType, formPicker, textstring } from '@crombolo/crombolo/schema'

export const formBlock = blockType({
  name: 'Form',
  properties: {
    heading: { type: textstring, name: 'Heading' },
    form: { type: formPicker, name: 'Form' },
    button: { type: textstring, name: 'Submit button' },
    recipients: { type: textstring, name: 'E-mail entries to' },
  },
})
```

```tsx
// components/content-types/formBlock.tsx
import { type BlockProps, Form } from '@crombolo/crombolo'
import type { formBlock } from './formBlock.type.ts'

export default function FormBlock({ content }: BlockProps<typeof formBlock>) {
  return (
    <section>
      <h2>{content.text('heading')}</h2>
      <Form
        form={content.value('form')}
        values={{ button: content.text('button'), recipients: content.text('recipients') }}
      />
    </section>
  )
}
```

The form lists what it takes, and says what to use where an editor leaves a field empty:

```tsx
// components/forms/contact.tsx
import { defineForm } from '@crombolo/crombolo'
import { send } from '../actions/messages.ts'
import { contactMessage } from '../content-types/contactMessage.type.ts'

export const Contact = defineForm(
  { name: 'Contact', type: contactMessage, action: send, values: ['button', 'recipients'] },
  ({ fields, submit, values, dictionary }) => (
    <>
      {fields.email}
      {submit(values.button || dictionary('contact.send'))}
    </>
  ),
)
```

Its action has them beside the visitor's answers and never among them: `entry.given.recipients`. The demo
site's contact page is one: `formBlock` and `contact.tsx` in `sites/crombolo-demo/components/`.

**The picker** lists the forms of `components/forms/` by name, a workspace's own in a workspace, and stores
the form's `key`, or its alias where it has none. Read, it is the form's `alias`, `name` and `key`, for
`<Form>`, on a page, in a block or in a Library element. `crombolo content new` and `update` take
`--set form=contact`, and a content file `form: 'contact'`, by its alias. A form picked and gone draws
nothing, and the log says so once for each page.

**A page's own picker may hold a Library element** that shows a form, as one a Library form became does (story
751): the element is drawn, its words around the form, and an app is given the form. The back office names the
element a page holds, and offers forms alone.

**The values:**

- **The form lists them,** so another name is a compile error in its markup, and `crombolo components check`
  reports it. A page hands them to whichever form was picked, so one that form does not list is left out
  there, and logged once with the form, the page and its name. A form that lists none takes none.
- **Text, a number, or true or false, 4 KB in all.** More, or anything else, fails the render, naming the
  form. One that is `null` or `undefined` is not handed over, and is `undefined` in the markup and the action.
- **They go with the form in its signed field, sealed,** so an address an editor wrote can be neither read
  in the page's source nor changed. The key is made from the one the field is signed with, as a site need not
  have a `CROMBOLO_SECRET_KEY`. A value the markup draws is in the page, as anything drawn is.
- **They are there again** in a form drawn after a refusal, with a step's check and in the thank-you. The action
  has them as they were when the page was drawn.
- **A `{#key}` in one is already its words,** in the page's language. An action has no dictionary: hand it the
  words it needs.
- **A form drawn directly** takes them too, `<Contact values={{ button: 'Ask us' }} />`, typed by the names it
  lists.
- **An ordinary action,** one not made by `formAction`, is not given them. An app that draws a form itself
  ([Delivery API](delivery-api.md)) hands none over: `entry.given` is empty there.

`crombolo forms show <alias>` says which values a form takes, and `crombolo components intercept <action>
--given <name>=<value>` tries its action with them.

## Storing an entry from an action (story 743)

`site().entries.store(type, form)` keeps what a form posted as an entry of its type. It takes the
action's `FormData` whole, converts each answer by its property's kind, checks it as above, and
answers a `Result`, so an action that only stores is one line:

```ts
// components/actions/callback.ts
import { site } from '@crombolo/crombolo/server'
import { callbackRequest } from '../content-types/callbackRequest.type.ts'

export const callback = (form: FormData) => site().entries.store(callbackRequest, form)
```

- **It answers** `{ key, values }`: the entry's key, and each answer as `typedAnswers` gives it. Or a
  refusal: 422 with errors by field, which the page shows from `actionState` as any action's are; 403
  from a page's render, which stores nothing; 400 for a call written wrongly, saying what to write.
- **From** an action, a route, a job or an event handler.
- **Only the type's properties are read.** Crombolo's own fields in the form, and anything else
  posted, are left out. In development the log names a field that matches no property, never what it
  held.
- **An upload** goes through the media library's rules and is put in the media store once every answer
  is accepted, never before. In the entry it is its address. One posted as text is not one.
- **A password is never kept:** a property whose name ends in `password` is left out.
- **`maxEntries`** refuses with 422 and no field; entries under a `name` are counted apart. `minimumSubmitSeconds` and the hidden field are a
  [drawn form's](#sending-a-form-to-its-action-story-742): one written by hand has the action's own protection alone.

**Values instead of the form,** where the code has reshaped them, by property:

```ts
await site().entries.store(callbackRequest, { name, guests: 4, news: true, menu: file })
```

Text, a number, true or false, a `Date` (the day it is in UTC, for a property without a time), a
`File`, or a list. What is `null` or left out is not answered. Text for an upload is taken as the
address of a file the code has put somewhere itself.

**A type that is not a form's** says which of its properties to keep, and what its entries are called:

```ts
await site().entries.store(trader, form, {
  fields: ['name', 'email', 'tradingName'],
  name: 'Trade sign-up',
})
```

It is refused without both, by the compiler and with 400. Of a member type, `fields` takes the
account's `name`, `email` and `username` too, and never `password`. A form's type may be given a `name`
as well, to list some of its entries apart, and no `fields`.

**What it is kept under.** `form_entry.form_key` and `form_alias` are the type's key and alias. With a
`name`, `form_alias` is the name, and `form_key` the type's key, a dot and a hash of the name, so that
two names over one type are two lists; `entryTypeKey` (`site-entries.ts`) gives the type from either.
The Inbox lists each beside the forms, under the type's name or the one given, and opens it in the type's
words ([Entries](#entries)).

**Its page and language.** `page_key` is the page an action's form or island was posted from, and
`culture` that page's. Called from anywhere else there is no page, and the language is
`Accept-Language` where it names one of the site's.

**Off the live site** the entry is the visit's temporary record, whether or not the action is wrapped
in `interceptable`, unless an `interceptIn` performs there, the action's or the site's
([actions](actions.md#a-whole-action-and-its-scratch-store)).

**Which type it is.** A definition handed over is the object its file exports, which has no alias. It
is found by its `key`, else by its name and properties, in the files as they are now: in a workspace's
own action, the workspace's. Two types with no key that say the same are refused, asking for one. An
action may import a member type from `schema/member-types/`, which is outside `components/`.

`crombolo entries add` stores one the same way ([below](#from-the-command-line-story-243)).

## What runs when an entry is decided (story 745)

A form whose type says `requiresApproval: true` stores what was sent as submitted, and the Inbox lists it to
review. What approving it does is a function beside the form's action, `onApproved`, and rejecting it
`onRejected`, each only where a site has something to do:

```ts
// components/actions/trade.ts
import { formAction, onApproved, onRejected } from '@crombolo/crombolo/server'
import { tradeApplication } from '../content-types/tradeApplication.type.ts'

export const apply = formAction(tradeApplication, (entry) => entry.accept())

export const applyApproved = onApproved(tradeApplication, async (entry, { site }) => {
  const { name, email } = entry.values
  await site().email.send({ to: email, subject: 'Your account is open', template: 'emails/welcome', entry })
  return site().members.register({ name, email })
})

export const applyRejected = onRejected(tradeApplication, async (entry, { site }) => {
  await site().email.send({ to: entry.values.email, subject: 'Your application', template: 'emails/sorry', entry })
})
```

- **They go by the type,** whichever form over it an entry is of, or none, as one [an action
  stored](#storing-an-entry-from-an-action-story-743). A type has one of each at most: with two, the
  components are refused, as with any action that cannot serve. Only a form's type is reviewed, so one over
  a page, block or member type has neither.
- **They are no actions.** Nothing answers at their address, they are in no list of actions, a form or a
  `<form action>` given one fails, and called by other code they do nothing.
- **They are given** the entry as its action was, `entry.values` typed, from what it stored: an upload is
  its address, and a password was never kept. `entry.key` and `entry.form` say which it is, and it can be
  handed to `site().email.send` and `site().http.post`, which send it once the function has finished. Beside
  it, `site()`, `signal`, and `job`, with the `id` it has at every try, for a service that takes such a key,
  and `attempt`.
- **They run in the background,** as a job of the site that holds the entry, after the approval is answered:
  `site().members` and `site().content` need `members.actAs` and `content.actAs`
  ([configuration](configuration.md)), as in any job.
- **Once for each decision.** Approving what is approved already runs nothing; reopening an entry and
  deciding it again does. An entry deleted before its function ran has nothing to run from.
- **Neither runs for an entry marked as spam.** One that got past the mark is junk all the same: where a
  type has an `onRejected`, delete it rather than reject it, or its sender hears that they were turned down.

`crombolo components check` reports a function whose type does not say `requiresApproval: true`, which
nobody would be asked to decide, and one whose type is no form's.

### When it fails

A function fails by throwing, or by answering or throwing an `Outcome` that refuses, so **`return` what a
service answered**, as above: one that is only awaited has failed without anyone knowing. It is tried five
times in all, over some eight minutes, and then:

- **the entry says so** in the Inbox, *Approved, but the next step failed*, with the reason and *Try again*,
  and has a *Failed* tag beside its state in its form's table;
- **the reason is an `Outcome`'s own words,** those of its field errors before its message. Of anything
  thrown it is "Something went wrong.", and what was thrown is in Settings → Background jobs, under
  `crombolo:entry-decided`. Only someone who may review entries is told it, and no list has it;
- ***Try again* runs that step alone,** five tries again, audited as `Tried form entry again`. `crombolo
  entries retry <id>` does the same, `crombolo entries show <id>` says a failure and why, and so does
  running the job again in Background jobs.

What the function asked to send leaves only as it succeeds, so a failed one has sent nothing with
`site().email` or `site().http`. Anything else it did before it failed is done again at the next try. Once
an entry is decided again, the decision before is no longer tried or shown.

### Off the live site

An entry sent from a workspace or a preview is the tester's own and nobody approves it. Try either function
with `intercept()` or `crombolo components intercept trade.applyApproved name=Ada email=ada@example.test`
([actions](actions.md#trying-an-action)): the fields are checked by the type, or by the form `--form` names.
It reaches members as its job does, as the API user `members.actAs` names, and is refused where the config names none.
An entry that the site's [`interceptIn`](actions.md#where-to-intercept-a-rule-of-your-own) let be real is in
the Inbox with the others, and deciding it runs Main's function.

### How a failure is known

Nothing is stored of it on the entry. The job carries the entry's id, the decision and when it was made, and
no answer. A failed job is there as long as its entry is, so the entries shown are matched
with the failed jobs of exactly their latest decision (`JobRepository.failedCarrying`). One being tried
again, one decided since and one that succeeded are therefore not failed, however that came about.

## What a submission does (story 746)

A form's action sends an e-mail, tells another service and makes a page with one call each. So does any
other action, and a route, a job or an event handler:

```ts
// components/actions/enquiries.ts
import { formAction } from '@crombolo/crombolo/server'
import { enquiry } from '../content-types/enquiry.type.ts'

export const send = formAction(enquiry, async (entry, { site }) => {
  const { email } = entry.values
  await site().email.send({ to: 'sales@shop.example', subject: 'An enquiry', replyTo: email, entry })
  await site().email.send({ to: email, subject: 'Thank you', template: 'emails/receipt', entry })
  await site().http.post('https://crm.example/leads', entry, {
    headers: { authorization: `Bearer ${process.env.CRM_KEY}` },
  })
  return entry.accept()
})
```

Both answer a `Result`: `ok` once what was given can be sent, else a refusal saying why, 400 for a call
written wrongly, 422 for an address that is none or a site with no e-mail, 403 from a page's render.
Neither throws, so an action that ignores the answer keeps its entry whatever became of the e-mail.

### When it leaves

**Nothing leaves until the work that asked for it stands:** an action or a route has answered
without refusing (a status of 400 or more), throwing or running out of time; a job or an event handler has finished. So a
refused form sends nothing, and a job that fails after the call and is tried again sends once. A
redirect is an answer. `await` each call: one made after the work was answered is refused and logged.

It is then queued in the database, before the visitor is answered, and sent in the background: a restart
loses none of it, and a form is not kept waiting by a mail server.

| What happened | Tried again? |
| --- | --- |
| The service, or the e-mail provider, answered a 5xx or could not be reached | yes, after 1, 5, 15 and 60 minutes: five tries in all |
| It answered a 4xx, or a redirect, which is never followed | no |
| The e-mail provider answered 429, asking for fewer at once | yes |
| The site's e-mail was taken away since | no |

**Settings → Background jobs** lists each as `email.send` or `http.post`, from `crombolo:sends`, by the action,
route, job or event that asked. One that failed for good waits there to be run again, or for `crombolo jobs
retry`. Neither there, nor in the log, is anything of what was sent: the error is the status answered and the
service's host, never what it said, since that may quote an answer or an address.

What is to be sent is emptied from the queue once it has gone, and stays with one that has failed, until its entry is deleted
or, with no entry, for a week ([Deleting an entry](#deleting-an-entry-story-764)). The address and the headers of a post,
which may hold a token, are sealed with `CROMBOLO_SECRET_KEY` where the site has one. A service whose answer was
lost may be told twice, as with any retry: `entryId` says which entry it was.

### An e-mail

`site().email.send` goes through the site's own provider ([configuration](configuration.md#e-mail)).

| | |
| --- | --- |
| `to`, `cc`, `bcc` | An address, or a list of them |
| `replyTo`, `from` | An address. `from` replaces the site's sender |
| `subject` | Text |
| `entry` | The form's entry. Alone, the e-mail is a plain list of its captions and answers |
| `body` | The text, in place of the list |
| `template`, `props` | A component that draws it ([below](#an-e-mail-template)), and what it is given |
| `attachUploads` | Attaches the entry's uploads |
| `includeSensitive` | Sends the answers marked sensitive too |

- **An entry** is the action's own `entry`, or the value `accept()` or `site().entries.store` answered: hand it over whole, as a
  copy, or one read back from JSON, does not say what its fields are.
- **A template** is given an entry's `form`, `fields`, `value()` and `entry` as a form's e-mail always was, with `props` beside them, or
  `props` alone. `site` and `subject` it always has. It is drawn as the call is made, in the views of the code that asks (a
  workspace's own, in its action), so its `props` may hold anything, a `Date` or a function included. One that is
  missing or throws is a refusal, 422, with its line in the log, and is not tried again.
- **`{alias}` is not substituted.** The subject and the body are code's: `` `From ${entry.values.name}` ``.

### An address

`site().http.post(url, body, { headers, includeSensitive })` posts JSON. It tells a service something; to ask
one something, use `fetch`. The body is values, or an entry, which is sent as:

```json
{
  "form": "enquiries",
  "formName": "Enquiries",
  "entryId": "6f1c…",
  "submittedAt": "2026-12-23T09:30:00.000Z",
  "fields": { "name": "Ada", "guests": "4", "days": ["Monday", "Tuesday"], "menu": "/media/x/menu.pdf" }
}
```

Each answer is text as it is stored. Any address may be reached, a private one included, as an address in code always could.

### A function of an extension (story 750)

An action hands something to an extension by calling a function it offers:

```ts
await site().extension('acme-crm').handoff({ email: entry.values.email })
await site().extension('acme-crm').handoff(entry)
```

It leaves when an e-mail does ([above](#when-it-leaves)) and is tried again as one is: once the action has answered
without refusing, up to five times, 1, 5, 15 and 60 minutes apart. The extension may answer that trying again
is no use, and then it is not. In Background jobs it is `extension.call`, with the extension's own words for
what went wrong. The action cannot use what the function answers.

- **What it is given is plain data,** as JSON: a date is text, and a file or a `FormData` is refused, 400. An entry,
  given whole or anywhere in it, is what `site().http.post` sends of one: a sensitive answer only with
  `{ includeSensitive: true }` as the second argument, and a password never.
- **One that cannot be called** is a 404 naming it, before anything is queued: the extension is not here or is
  off, or offers no such function. An extension that goes once it is queued is tried again, as it may
  come back.
- **Off the live site** it is listed as `acme-crm.handoff` with what it was given, and not run, unless an `interceptIn` performs
  there. `crombolo components intercept` lists it too.
- **It shares the queue of the site's e-mails,** which runs one thing at a time on each server. A function is
  stopped after a minute, and has its answer to give in that time.

### What is left out

- **A sensitive answer,** and a sensitive upload, are in no e-mail, template or post without `includeSensitive: true`. The plain
  list says "(sensitive, not included)". Which are sensitive is what the form's type says as it is sent.
- **A password never goes,** nor does any property whose name ends in `password`, whatever is asked for.
- **`entry.values` is your own choice.** Given as a plain body, `http.post(url, entry.values)`, or to a template in `props`, it is sent as
  it is: every answer in it, the sensitive ones and a property whose name ends in `password` included.

### Before `accept()`, or after it

Either order sends the same list and the same post: an entry its action accepts has its id and its uploads'
addresses in both. One it does not accept has no id (`null`), and an upload is its file's name.

- **Attachments are the files themselves,** asked for before `accept()`, after it or with no `accept()` at all. For an entry that is kept they
  are read from the media store as the e-mail goes; for one that is not, the queue holds them until then.
- **A template is the exception,** drawn as it is asked for: before `accept()` its `entry.id` is `null` and an upload its
  file's name. Accept first where the design shows either:

  ```ts
  const kept = await entry.accept()
  if (kept.isOk())
    await site().email.send({ to, subject: 'Thank you', template: 'emails/receipt', entry })
  return kept
  ```

### A page

`site().content.create` makes one ([rendering](rendering.md#writing-content)). Where the page's properties have the form's aliases there
is nothing to map:

```ts
// components/actions/leads.ts
import { formAction } from '@crombolo/crombolo/server'
import { enquiry } from '../content-types/enquiry.type.ts'

export const keepAsPage = formAction(enquiry, async (entry, { site }) => {
  const made = await site().content.create({
    parent: null,
    contentType: 'lead',
    name: entry.values.name,
    values: entry.values,
  })
  if (!made.isOk()) return made
  const published = await site().content.publish(made.value.key)
  return published.isOk() ? entry.accept() : published
})
```

An answer the page has no property for is refused, 422, naming it: leave it out, `const { terms, ...values } =
entry.values`. Leave out `publish` for a draft. It is written at once, not in the background, as the API user `content.actAs` names; one
made before a later refusal stays.

### Off the live site

From a workspace's site or a preview each is listed on the card and not sent, whether or not the action is wrapped,
unless an `interceptIn` performs there, the action's or the site's. The e-mail opens as it would look, and a
post shows its host and body, never its headers. One the action goes on to refuse is not listed, as nothing would have
been sent. `crombolo components intercept` lists both, an e-mail with its text
([actions](actions.md#trying-an-action)). A site with no e-mail refuses there as it does live; an action being tried needs none.

## Forms from before 0.109.0

A site with a `.form.ts`, or a file in `handlers/`, does not start: `crombolo upgrade check` lists each and
`--fix` converts it ([`packaging-and-upgrades.md`](packaging-and-upgrades.md#forms-as-they-were-before)).

## A form in every language

A form is one form, whatever languages a site has (story 293). In what a form's type says, `{#key}` names a
dictionary item (story 297), and shows in the page's language, then its fallbacks, then as the item's name. It
can be the whole of a text or a part of one:

```ts
name: {
  type: textstring,
  name: '{#contact.name}',
  mandatory: true,
  mandatoryMessage: 'Please tell us {#contact.nameNeeded}',
},
```

Its markup is given [`dictionary`](#what-its-markup-is-given), for the words of its own.

- **What can name one:** a field's name and description, and its required and pattern messages; the same where
  a form gives words of its own over a type editors use. For a choice list, use a dictionary source.
- **A key that names no item shows as written,** and so does any `#` outside braces: "#1 choice"
  is only text. `crombolo site build --check` reports a `{#key}` that matches nothing in
  `content/dictionary.ts`, when a site has that file.
- **One resolution.** The published cache fills in a form's words as it fills in its choices, so
  the page, the Delivery API and the check of a post read the same text.
- **An entry has its page's language.** Entries shows it, and filters by it, once a form has entries in more
  than one. The CSV export and e-mails show words, not keys.
- **Why the dictionary:** it is where translators already work, with its fallbacks, so a form
  needs no list of languages of its own. Umbraco Forms' `#Key` works much the same way.

## What a bundle adds to forms (story 750)

A bundle offers forms two things, `fields` and `functions`: [a field](#a-field-from-an-extension-story-750) a
form's type names, and [a function](#a-function-of-an-extension-story-750) an action calls. Both are the same
from an installed extension, which runs in a process of its own, and from a bundle the site's config imports,
which runs in the site's. The contract is in `packages/server/src/bundle-fields.ts`.

**`forms` is refused.** Until 0.109.0 a bundle's `forms` added field and handler types. A bundle
that still declares it is not started, and one the site's config imports stops the site, each naming what is in
it and what to declare. `crombolo extension check` and `crombolo upgrade check` say so beforehand.

| Before | Now |
| --- | --- |
| `forms: { fields: [{ type: 'postcode', label, stores, settings, validate(values, settings), render }] }` | `fields: { postcode: { name, stores, settings, validate(value, settings), input } }`. `validate` is given the value as what it stores, and `stores: 'none'` is gone |
| `render({ field, values, id, name, shown })` | `input({ name, id, value, settings, required, invalid, describedBy, autocomplete })` |
| `forms: { handlers: [{ type: 'crmHandoff', settings, run({ values, settings, … }) }] }` | `functions: { crmHandoff: async (given, { fetch, sendEmail, log, signal, attempt }) => … }`. What was a setting is the action's to hand over |
| `forms.workflows`, `FormWorkflowTypeDefinition` | gone with the rest |

## Choices from a source

A choice field can take its options from a list kept once, instead of carrying
its own `choices` (Umbraco Forms calls this a prevalue source):

```ts
// a page's published children
department: { type: dropdown, name: 'Department', source: { kind: 'content', parent: '6f1d4a8e-…' } },
// a dictionary item's children
region: { type: radiobox, name: 'Region', source: { kind: 'dictionary', parent: 'Regions' } },
```

- **Each option has a key and a label.** The key is what is stored when it is
  chosen: the child page's key, or the dictionary item's key. The label is what
  a visitor sees: the page's name in the page's language, or the item's
  translation (its name when it has none). A rename therefore changes what new
  visitors read and not what earlier entries hold.
- **One resolution, three readers.** The published cache resolves a source
  (`resolveChoices`), so the form drawn, the check of a post and the picker's list of fields
  all read the same list, in the page's language. A key that is not in the list *now* is refused.
- **An entry keeps the label.** `form_entry_value.label` (migration 034) stores
  what the visitor saw beside the key, so an entry still reads after the page or
  item is renamed or removed. Entry views, the CSV export and e-mail text show
  labels; an action, and what it posts elsewhere, has the keys.
- Only published children are offered, in their sort order. A parent that does
  not exist offers nothing rather than failing the page. Sources that call a URL
  are out of scope.

## Validation

**Built**, in `@crombolo/core` — not in the server, because it is a rule about
what a form means rather than about HTTP. **The server is the only authority.** The client gets the same rules and uses them
for immediate feedback, but every post is checked again from the form's type
before anything is stored, and so is every condition — a hidden field's value is
discarded rather than trusted, because "hidden" is a client-side claim.

This is a deliberate divergence. Umbraco Forms leans on ASP.NET unobtrusive
validation and its conditional logic is a client-side concern tied to CSS classes.
Here conditions are evaluated twice and the server's answer wins.

## Entries

**Built.** Migration **023**, two tables, keyed by the form rather than a foreign key
to a row — a form is a file, so there is nothing to point at.

```
form_entry        id, form_key, state, culture, created, updated,
                  ip_hash, user_agent, page_key
form_entry_value  entry_id, field_alias, value (text), label, sort, sensitive
entry_work        entry_id, work: what was queued with it (migration 161)
```

### Which form an entry is of (story 744)

`form_key` is what an entry is kept under, and one function says what that is, `EntryForms.of`
(`packages/server/src/entry-forms.ts`): its name, its fields in their order and words, each with whether
it is sensitive and how its answer reads. Every list, entry, export, search and file goes through it.

| `form_key` | The form |
| --- | --- |
| a component's `key`, else its alias | a form of `components/forms/`; two over one type are two forms |
| a type's key, alone or with a name's hash | an entry no form sent, under its type's name or the one it was given |
| any other | one since deleted, under the last alias it had |

**A form over a type editors also use leaves an entry too,** kept, listed, filtered and exported by the
form's name, beside the member it registers. It has no approval, cap or minimum time, which are a form's
type's. **Deleting the member does not delete the entry their sign-up left:** delete that as well, by
`crombolo entries delete --all-forms --where email=…` or in the Inbox.

### States

`state` is `submitted` | `approved` | `rejected`. An entry of a type with `requiresApproval` waits for someone to
decide it, and either decision runs [what the type has for it](#what-runs-when-an-entry-is-decided-story-745).

`form_key` surviving the deletion of its definition file is intentional: the
entries are the business record and must not vanish because a developer removed a
form. The backoffice lists orphaned entries under the form's last known name.

### Sensitive answers (stories 744, 758)

**A sensitive answer is never displayed to someone without *See sensitive answers*,** and is in no table
or list for anyone, the permission held or not: it is read in the open entry alone. It is withheld on the
way out of the server, so it never reaches a browser that may not show it. This holds on every way in: the
Inbox, a form's list, another site's Inbox, the command line, an agent.

**An answer is marked as it is stored** (`form_entry_value.sensitive`, migration 159). `checkAnswers`
says it of each answer it accepts, `FormValueToStore.sensitive`, so whatever stores
what it accepted marks it. An entry outlives its field, its form and its type, and the mark with it.

An answer is held back (`heldBack`, `entry-forms.ts`) where

- it was sensitive as it was stored, whatever its field says now;
- or its field is sensitive now: one newly marked is held back in the entries from before;
- or nothing says, its entry being from before 0.109.0, and its field or form is gone.

Every other is shown, those of a deleted form among them. To someone without the permission:

- **an open entry** says *Withheld*;
- **a search** passes over it and its label, so neither the entries found nor the total says that one
  matched. The database is given the fields by form (`FormEntryQuery.searchable`) for the answers that
  nothing is stored of, and those sensitive now;
- **the CSV** is refused rather than exporting blanks, for a sensitive field or one answer held back;
- **its file** is 404, as one that is not there;
- **deleting entries by it** is refused, a dry run too, whether or not one matches; so is by a field the
  form no longer has. Deleting by id is not.

The audit log names no sensitive field's file. A temporary record and the card say the form's name and no
answer.

An inbox is outside that permission altogether, so an e-mail leaves sensitive answers out unless its call says
otherwise ([What is left out](#what-is-left-out)).

`ip_hash` is a salted hash, not an address: enough to rate-limit and spot abuse,
not enough to be a personal-data liability by accident.

**Deleting is audited** (story `243`): every deletion, from the Inbox, the command
line or a hosted site, is one audit entry (`content`, `Deleted form entries`, entity type
`FormEntry`) naming who, the forms, how many and their ids, never what they held.

### Deleting an entry (story 764)

Deleting an entry, from the Inbox, by `crombolo entries delete`, by id or many at once, here or on a hosted
site, deletes every copy Crombolo made of its answers:

| What held an answer | What becomes of it |
| --- | --- |
| The entry, `form_entry` and `form_entry_value` | deleted |
| Its uploads, in the media store | deleted, first: one that cannot be leaves the entry there to delete again |
| What was queued with it: an e-mail, a post, a call of an extension's function, a job of the site's, what its approval runs | its job is deleted, waiting, failed or done, with its error: nothing still waiting is sent |
| An e-mail a tester was shown of it off the live site | deleted |

An upload that another entry, a page, a member or a media item has too is left. The entries of a form that has been
deleted go only by id or by the form's name, as `--all-forms` does not look in them.

**A job is tied to the entry by the work that queued it.** `job.work` is one id for a post, a request or a job, and
`entry_work` says which entries that work was about (migration 161):

- **a form's post** and what it queues, in either order beside `accept()`, and whatever those jobs queue in their
  turn, go with the entry it kept and any other the same action stored;
- **a route, an action no form is sent to or a job** that stores an entry with `site().entries.store` has what it queues go
  with it. One that stores several has a send or a payload that names an entry, by handing it over or by its key, go
  with that entry alone; one that names none goes with the first of them deleted, as it may hold any one's answers;
- **a payload with an entry's key in it** goes with that entry, whoever queued it.

**Before it is deleted,** a job that is done has given up what it was given, its error and the note of its progress, and
keeps its row for a week: its name, when, and how many it had done of how many. One that failed keeps what it was given
while its entry is there, to be tried again. One a form's post queued that kept no entry, and any e-mail, post or call that is no
entry's, is dropped a week after it failed for good.

**One that is running** as its entry is deleted cannot be called back: an e-mail may have gone. That run goes on to its
end, is not tried again, and what it asks to send or queue is not queued.

**A post refused after `accept()`** has its entry taken back, not deleted: its sends are dropped as ever, and a job its
action had queued still runs, then gives up what it was given.

What Crombolo cannot find, and so does not delete:

- **what has left:** an e-mail sent, what a service or an extension was told;
- **what the site's code kept itself:** a page or a member made from the entry, a row of its own tables or an
  extension's, a file someone added to Media from it. Delete each as well;
- **a job handed answers in any other way,** with no entry's key in its payload: queued by a request that stored no
  entry and was no form's post, or one that stores the entry itself from what such a request handed it. The second gives
  them up once it is done. Put the entry's key in the payload (`kept.value.key`), or the key alone where the job can do
  without the rest;
- **the log's files,** where the site's code or an extension throws an error that quotes an answer. Do not quote one;
- **a backup** taken before.

### Entries in the Inbox (story 542)

Entries are reviewed in the Inbox (docs/workflows.md, "In the backoffice"), beside the pages waiting
for approval, not in Components with the forms. Its *Form entries* pill lists them from every form:
those waiting for review under *For you*, all of them under *Everything*, and those decided under
*Done*. Filters narrow them by form, state, language, the page they were sent from (story 749) and what the answers say; with a
form chosen, *Export CSV* exports it, unless it is deleted. With every form, each row has the start of what
was sent, never a sensitive answer (story 632), and the one chosen opens beside the list.

**With one form chosen its entries are a table** (story 744; design board "Forms rework: screens for
0.109.0"). Its columns are the form's first four short answers, in its own order and words, then *State* and
*Received*, newest first. Long text, files, hidden inputs and sensitive answers are never columns; a field
marked since is not one either, and an answer held back in a column reads *Withheld* for everyone. Of a type
that is not a form's, the columns are of the fields its entries keep. A deleted form's are what every entry
on the page has marked as not sensitive and is short. The server says which (`entryColumns`), as `columns`
beside the entries.

A row opens the entry whole, in the form's order and words, on a screen of its own: `item` in the address.
*Back to the list* returns to the same filters and page. A date reads as a date and a box as *Yes* or *No*;
the CSV has what was stored.

These are this site's own entries. Where a live site is named, its entries are on the live
side's Inbox (story 547, below).

An entry shows its answers, each by what its form calls it, its state, its language, the page it was sent
from, or for one from before 0.109.0 its Library form, and the files sent with it as links. A deleted form no longer says which answers were files, so it has none. A file is read through `entries/<id>/file?src=`, which serves only a file that
entry was sent with, never any other address the media store holds. Approving runs its type's
`onApproved`. Approving, rejecting and reopening are audited (`content`,
`Approved form entry`, `Rejected form entry`, `Reopened form entry`, entity type
`FormEntry`), as deleting is, and as trying again what failed is (`Tried form entry again`).

The routes are `<backoffice>/crombolo/api/form-entries/…`
(`server/src/form-entries-routes.ts`): the overview (`''`: the forms with their counts and
what the person may do), `review`, `forms/<key>`, `forms/<key>/csv`, `entries/<id>` (read,
delete), `entries/<id>/state`, `entries/<id>/retry` and `entries/<id>/file`, with `entries?show&form&…` for the Inbox's list.
They always answer this site's own
entries; `here=true`, from before story 547, is ignored. Old addresses of the Forms place and
of Components' Entries go to the Inbox.

### The live site's entries, on the live side (stories 542, 547)

A working copy's visitors don't send forms, the live site's do. `liveSite` names that site
(story 545, [configuration](configuration.md#form-entries-on-the-live-site)), and the Inbox is
then on both sides of the back office, each holding what that side received:

- **This side** (`section/inbox`): approvals, form entries and comments, all this site's own: the requests made here and the
  entries sent to this site's forms, for testing a form and what it does. Its counts are its
  own, and nothing here calls the live site.
- **The live side** (`live/section/approvals`): the live site's Entries to review and each
  form's entries, approved, rejected, deleted and exported there at once, and the files it
  received (story 548, below). It shows to whoever holds Form entries; Page
  approvals alone don't open it. A live site that stops answering, or runs a release without
  `form-entries-worded`, one before 0.109.0, is said for the whole section, as on the live side's other
  sections.
- **The address says the site:** `…/entries?form=K` is this site's, and
  `live/section/approvals/view/entries?form=K` the live site's. A link from before that meant
  the live site's entries opens this site's of the same form.
- **The switcher's mark:** the live site's status answer carries `toReview`, the entries
  waiting there for this site's account (0 where it may not read them), and the live entry
  of the switcher shows that count while it is above 0. It is learned only from a real call
  (opening a live-side section, Try again, the live side's Inbox): nothing calls the live
  site for it.

The live side's routes are `<backoffice>/crombolo/api/live/form-entries/…`, the same paths as
this side's, passed to the live site:

- **Read live, never copied.** Each list, entry, CSV and file is read from the other site's
  `form-entries-held` routes ([remote protocol](remote-protocol.md)) as it is asked for. A
  file is read through that site and never stored here.
- **As the person.** Every call, reads too, carries `Crombolo-Acting-For`, so the other
  site audits changes as the person who made them, when it trusts this site's account in
  `forms.actorsFrom` (or `members.actorsFrom`). What a person sees there is no more than this
  site lets them: without sensitive answers here, none are asked for.
- **Approving runs the other site's `onApproved`**, where the entry and its form are.
  Someone who may not review entries here is told by neither side why one failed, and decides none there.
- **While that site doesn't answer**, the live side's page says so with Try again (story
  545); this side's Inbox is as it was. A failed call answers as the live side's other
  reads do: 503 `not-answering`, 409 `needs-newer-release`, or the refusal.

### Files sent with entries, added to the Library (story 548)

A file sent with an entry stays in the live site's media store, linked from its entry, and is
never copied to the working copy by itself. The live side's Inbox lists those files under
Received, Files, with the media members made there, newest first: which form and entry each
came from, when, its size and type, and a preview for a picture. A sensitive field's file is
listed only to someone with See sensitive answers here.

**Add to Media** makes a copy as a media item on this site, in the folder the person picks,
in their workspace where they work in one: from then on it is media like any other and reaches
the live site in a change. The received file is left where it was, still linked from its entry,
and the copy keeps no tie to it. Both sites audit the copy, naming the person; a file added
before says when, by whom and to which folder, and may be added again. Nothing is copied
without that action, and no setting copies them. Download is offered beside it. The routes are
in [backoffice-hosting](backoffice-hosting.md#the-two-sides) and the
[remote protocol](remote-protocol.md).

### From the command line (story 243)

- `crombolo forms list` counts each form's entries where the site has a database.
- `crombolo entries list [<form>] [--state] [--language] [--page <path or key>] [--library <name>] [--search <text>] [--since]
  [--until] [--spam] [--skip] [--take]` (story 744) lists every form's entries, or one's, newest first.
  `<form>` is its alias, its key, or the name its entries are listed under. `--page none` is those sent from
  no page; `--library` finds entries from before 0.109.0 by their Library form. No sensitive answer is in it,
  whoever asks.
- `crombolo entries show <id>` shows one in full, in its form's words, a sensitive answer withheld without
  the permission to see it.
- `crombolo entries export <form> [--page] [--library] [--since] [--until] [--out <file>]` writes every matching
  entry as the back office's CSV, with no limit on how many.
- `crombolo entries delete (<form> | --all-forms) (--id <id>… | --where <field>=<value>…) [--dry-run]
  [--yes]` deletes entries:
  - `--where` matches a field of that alias holding that value, ignoring case and the
    spaces around it, so an e-mail address matches however it was typed;
  - every `--where` must hold;
  - `--all-forms` looks in every form with those fields, for a request to delete someone's
    data, and in the entries no form sent. A deleted form is not among them: name it;
  - one whose answers are held back needs *See sensitive answers* (story `758`);
  - it lists what it takes first, and without a terminal it needs `--yes`;
  - every copy goes with it ([Deleting an entry](#deleting-an-entry-story-764)).
- `crombolo entries approve --id <id>…` and `reject --id <id>…` decide entries as the Inbox does: approving
  runs the type's `onApproved`, and each is audited as the person.
- `crombolo entries retry <id>` (story 745) tries again what failed once an entry was decided, and refuses one
  with nothing failed. `show` says a failure, with the reason for someone who may review entries, and `list` marks it `(failed)`.
- **`crombolo forms entries …`,** what these were called before 0.109.0, is gone in 0.110.0, and says what to use.

- `crombolo entries add <type> <field>=<value>… [--file <field>=<path>]… [--fields <field,…>]
  [--name <name>] [--language <iso>]` (story 743) keeps an entry of a type as `site().entries.store`
  does, with the same refusals. A field given again is another choice. It says which fields it was
  given and did not keep. Audited (`Added form entry`), and it needs what reviewing does.

They act as the person signed in, with the Form entries permissions: reading entries,
reviewing them, and seeing sensitive values. A site's command line never reads entries with
nobody signed in, and CI is refused. With `--profile` they act on a hosted site, through
the same routes (`form-entries`, [remote protocol](remote-protocol.md)); `list`, `show` and `export` need
a site that offers `form-entry-reads`.

## An e-mail template

**Built** (story `091`). `site().email.send({ template, props })` ([An e-mail](#an-e-mail)) names a
component under `components/`, by its path there: `template: 'emails/receipt'` is
`components/emails/receipt.tsx`. It is rendered to HTML, and sent with a
plain-text part derived from that HTML beside it, so the template is the only
thing anybody writes. [`writing-components.md`](writing-components.md#an-e-mail)
has a worked example.

```tsx
import type { EmailProps } from '@crombolo/crombolo'

export const layout = 'emails/shell'

export default function Receipt({ form, fields, value, site }: EmailProps) { … }
```

**What it is given** for an entry (`EmailProps`, exported from `@crombolo/crombolo`):

| Prop | What it holds |
| --- | --- |
| `form` | the form's `alias` and `name`, and its fields as `pages[].groups[].fields[]`, all on one page in one group, for a template written before 0.109.0 |
| `fields` | every field that is stored, in the form's order: `alias`, `caption`, `type`, `values` (a choice's label before its stored value), `answered`, `sensitive`, `leftOut` |
| `value(alias)` | what was entered, joined; empty for nothing or a field left out |
| `entry` | `id` (null for an entry not accepted) and `submittedAt` |
| `site` | `name` (the SEO site name, else `siteName`) and `url` (`applicationUrl`) |
| `subject` | the subject line |
| *its own* | what the call gave in `props`, each by its own name, beside these |
| `signal` | aborts when the render runs out of time |

- **A layout** — `export const layout` works as it does for a page. The layout
  gets the same props plus `children`, typed `EmailLayoutProps`, so one branded
  shell serves every e-mail.
- **No page** — an e-mail has no route, member or navigation. `usePage()` and
  `search()` throw "an e-mail template has no page; read what it needs from its
  props". `useId()` and context work.
- **`Renderer.renderEmail`** resolves the component in the views being served, applies the
  render time limit and the layout chain, and never throws: a failure comes back as a message.
- **The text part** — `htmlToText` (`packages/server/src/email-text.ts`):
  headings, paragraphs and table rows as lines, a row's cells two spaces apart,
  list items as "- ", links as "text (address)", `head`, `style`, `script` and
  comments dropped, entities decoded.
- **`crombolo components new emails/receipt`** writes one, typed by `EmailProps`.

## The email port

One port sends every e-mail the CMS sends: `site().email.send`, a bundle
function's `sendEmail`, and invitation and password-reset links.

```ts
interface EmailPort {
  send(message: EmailMessage): Promise<EmailResult>
}
```

**Built** — see [`configuration.md`](configuration.md#e-mail). Adapters over
plain `fetch`: `resendEmail`, `postmarkEmail`, `sesEmail` and `customEmail`. No
new runtime dependency, and no hand-rolled SMTP — outbound 25/587 is blocked on
most container hosts, so an SMTP client would be protocol risk in exchange for a
path that often cannot be used.

SES needs SigV4, so the signing is ours. It is checked against AWS's published
key-derivation example *and* against Bun's own SigV4, which signs the same
canonical request to the same bytes — two known answers rather than a hope.

The console stand-in is the development default, which keeps the test suite
offline, and reports as unavailable so nobody mistakes it for delivery. A site
with no provider has invitations, password resets and `site().email.send` *unavailable
with a reason* rather than failing when someone presses the button.

## Spam

**Built.** Honeypot and timing in core: a field real users never fill, and a minimum elapsed
time between render and submit. Both are free, invisible, and need no third party.
`marked-as-spam` entries are stored and flagged rather than dropped, because a
false positive that silently discards an enquiry is worse than one to review.

A challenge such as Turnstile, for when that is not enough, is not built. reCAPTCHA is
deliberately not built in either — three variants of it is Umbraco carrying history, and
sending every visitor to Google is a decision a site should take knowingly.

## Backoffice

**Built.** None of this exists upstream to borrow. The vendored backoffice ships 44 packages
and Forms is not among them; `OpenApi.json` mentions "forms" twice, both about the
installer. Umbraco Forms' UI is a separate npm package, `@umbraco-forms/backoffice`.

That is freedom rather than a problem. Everywhere else the vendored contract is
the constraint — operation ids, response shapes, `overwrites` on core extensions.
Here there is no contract to match, so the API is designed for this CMS.

- **Forms in Components** (story 542): a node in Components' tree, whose list, *New form* and code editor are
  [above](#new-form-story-747). A form's type is made in the [type designer](#in-the-type-designer)
- Operations under `${paths.pluginPath}/api/forms/*` and `api/site-forms/*`, following the marketplace
  precedent from the packages work — outside the contract-first router, because an
  operation not in `OpenApi.json` has no place in it
- The Forms section (`Crombolo.Section.Forms`, story 289) is retired (story 542): a form is Components', its
  entries are the Inbox's, and the stored `forms` alias is dropped (migration 119)
- A page's **Form picker** shows its saved form and offers **View form fields** (story `202`): each field's
  name, required marker, help and fixed choices, in place. Changing or clearing the dropdown changes only the
  page's reference to a form. An unavailable saved form stays visible until deliberately cleared
- The **Inbox's form entries** (stories 542, 632, 744), a table for one form, with state filtering, search,
  a spam toggle, approve/reject/delete, and CSV export of a form

### Exporting

CSV, one row per entry, a column per stored field in the form's order. Two
details worth stating:

- A value starting `=`, `+`, `-` or `@` is prefixed with a quote. Without that a
  spreadsheet treats an exported answer as a **formula and runs it**.
- A form with a sensitive field, or an answer that was one's, **refuses the whole export** without
  sensitive-data access, rather than exporting blanks. A file that looks
  complete and quietly is not is worse than an error, because somebody will act
  on it.
- **Every entry**, read in pages, not only the first 10,000 (story 243).

## Permissions

**Built.** Making a form is Code's (story 854). Its
entries have three verbs, joining the existing group-permission machinery rather than
inventing a parallel one:

| Verb | Allows |
| --- | --- |
| `Crombolo.FormEntry.Read` | reading submissions |
| `Crombolo.FormEntry.Manage` | approving, rejecting, deleting them, with `Sensitive` |
| `Crombolo.FormEntry.Sensitive` | seeing sensitive answers, in an entry opened |

The group editor has a **Form entries** switch on *Access*: on, the group reads them, and may be given **See sensitive
answers** and, with that, **Approve, reject and delete** (story 854). Every route that changes an entry asks for both
(`entryAccess`, `form-entries-api.ts`); an extension acting as itself needs `formEntries.write` alone. The Inbox shows to
whoever may read entries ([permissions](permissions.md#the-inbox)). `Crombolo.Form.Read` and `Crombolo.Form.Manage` (stories 025–026) are retired:
migration 119 takes them and the `forms` section from every group, and a group file naming
them still loads, without them.

`Crombolo.`-prefixed, not `Umb.`: Umbraco has no forms in core, so these name
nothing upstream and the prefix says who defined them. Migration 026 rewrites
the `Umb.`-spelled rows that migration 025 wrote.

They are separate because the jobs are. **Making a form is a developer's
job and reading what people sent it is not**, so an editor gets the entry verbs
and not Components; an administrator gets all three. The `sensitiveData` group now
carries the sensitive verb, and its group alias still counts too, because that is
how Umbraco carries it and how members already work.

Which forms there are is readable by any signed-in backoffice user, as document
types are — the form picker in the Content section needs it.

Granted by the seed, and to databases seeded earlier by **migration 025**, the
way migration 007 did.

## Conditions in the browser

**Built.** `/crombolo/forms.js`, served by the server and added to a layout by
the site — nothing emits it automatically, because a form works without it and
two forms on a page would otherwise run it twice.

It mirrors `ruleHolds` and `conditionApplies` from core, and the two are **held against
each other** by `tests/site-forms.test.tsx`: every operator, over several
answers, through both implementations with the results compared. If they
drifted, a visitor would watch a field appear and then be told it should not
have been there.

One subtlety worth recording: a conditionally-hidden field is **never rendered
`required`**. A browser with no JavaScript would otherwise refuse to submit over
a field nobody can see. The markup carries `data-required` instead, and the
script puts the attribute back when it reveals the field.

## What is not built

| What | Story |
| --- | --- |
| Entry retention and automatic deletion | `092` |
