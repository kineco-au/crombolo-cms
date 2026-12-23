# 740 — A form's type says what a visitor is asked

**Epic:** J — Forms · **Priority:** must · **Size:** M · **Release:** 0.109.0
**Depends on:** none

## Story

As a developer, I want to say what a form asks as a type, so that its fields, its checks and the
shape of what is sent are declared once, in the words every other type uses.

## Context

From the proposal
[`forms-through-actions.md`](../../proposals/forms-through-actions.md), rewritten and accepted
2026-12-22: a form is a component over a type and an action.

`formType` is a kind of type beside `pageType`, `blockType`, `mediaType` and `memberType`
(`packages/crombolo/src/schema.ts`): one made to be filled in by a visitor, every property a
field. A property gives a field its alias, its kind of input, its caption (the name), its help
(the description), mandatory, its pattern and its choices.

The server enforces the condition under which a field applies, its choices and its limits, so the
type says them and not the markup. A form's type using an editor a visitor cannot fill (rich
text, a block list, a picker) is refused by the check.

Nothing draws or posts it yet: stories `741` and `742`.

## Decisions

Taken 2026-12-22, the first two asked on their own:

1. **A field's choices and limits are written on the field:** `choices`, `min`, `max`, `step`,
   `maxlength`, `accept`, `maxSizeKb` and `multiple`, each only where its kind of input takes it.
   A list several forms share may still be a data type, named as the field's `type`. Choices may
   come from a page's children or a dictionary item, as today (`source`).
2. **A condition is `showWhen` or `hideWhen`,** a rule or several:

   ```ts
   company:   { …, showWhen: { field: 'accountType', equals: 'Business' } },
   vatNumber: { …, showWhen: { all: [
     { field: 'accountType', equals: 'Business' },
     { field: 'country', notEquals: 'New Zealand' },
   ] } },
   reason:    { …, hideWhen: { field: 'topic', equals: 'Sales' } },
   ```

   `all` or `any` holds several. The operators are today's ten, three renamed in the maintainer's
   words: `equals` (`is`), `notEquals` (`isNot`), `contains`, `notContains` (`doesNotContain`),
   `startsWith`, `endsWith`, `greaterThan`, `lessThan`, and `isEmpty` and `isNotEmpty`, which take
   `true`. A field takes one of `showWhen` and `hideWhen`, naming fields before it, as today.

Settled from the code, told to the maintainer:

3. **The file** is in `components/content-types/` with the other types, told apart by its call, as a
   block's is. `components/forms/` holds forms (story `741`).
4. **Captions in other languages:** the property's name, its description and its messages take
   `{#key}`, as a form's words do today (story `293`). A type's property name is free text, so
   nothing else changes.
5. **The words types already have are used:** `mandatory`, `mandatoryMessage`, `regex` and
   `regexMessage`. `sensitive` is on a member type's properties already, and a form's take it too.
6. **`autocomplete` is on the field,** since it says what the answer is; placeholder, rows and every
   other matter of layout is the form's markup's (story `741`), so a form's type has no tabs or
   groups. It may use
   compositions, so that several forms share fields.
7. **What a visitor can fill:** text, long text, e-mail, number, date, true/false, dropdown, radio
   buttons, checkbox list and upload. A built-in e-mail data type is added, as none exists.
   Today's `dataConsent` is a mandatory true/false; `hidden` is a text property the markup
   draws hidden; `titleAndDescription` and `richText` are markup.
8. **On the type itself,** since the server enforces them: `minimumSubmitSeconds`, the timing guard,
   and `maxEntries`, the cap on entries, as a form's file has them today.
9. **In the back office** a form's type is listed with the content types, of the kind *Form*, and
   edited in the type designer, whose settings for a form's field are story `747`'s.

## Acceptance criteria

- [x] `formType` is exported from `@crombolo/crombolo/schema`, read as a type is and never run, with
      a key of its own.
- [x] A form's type's properties take `showWhen`, `hideWhen`, `autocomplete`, `choices`, `source`
      and the limits of decision 1; any other kind of type refuses them, naming the property.
      `sensitive` is taken on a form's and a member type's.
- [x] A form's type takes `minimumSubmitSeconds` and `maxEntries`; no other kind of type does.
- [x] The compiler refuses a choice or a limit on a kind of input that has none.
- [x] A condition with each of the ten operators, `all`, `any` and `hideWhen` answers as today's
      does; a test of each, and of a condition on a hidden field.
- [x] A built-in e-mail data type, checked as an address, with no migration of a site's own.
- [x] `crombolo types check` refuses a form's type using an editor a visitor cannot fill, a
      condition naming a property the type lacks or one after it, tabs or groups, choices missing
      where the input needs them, and two forms' types of one alias.
- [x] `crombolo types new <alias> --kind form` writes one asking for a name and an email address,
      and `crombolo types list --kind form` and `crombolo types show` list and show them; each in
      the CLI reference and run by a test.
- [x] A workspace holds its own copy, and a change carries it, as for any type in `components/`.
- [x] `docs/forms.md`, `docs/schema-as-code.md` and the release notes.
- [ ] Tests on SQLite and Postgres. (SQLite run; Postgres is CI's, on the push to `main`.)

## Implementation

Described in [`forms.md`](../../forms.md), "A form's type". Where it is:

- **`packages/core/src/form-conditions.ts`, `form-choices.ts`, `form-answers.ts`**: the conditions, where
  choices come from, and the check of posted answers, over `AskedField`s alone. The form's file's own
  check (`form-submissions.ts`, `forms.ts`) now runs on them, so story `752` deletes the old modules
  and keeps these.
- **`packages/schema/src/form-types.ts`**: `askedFields(set, type)`, `askedField`, `formTypesOf` and
  what is refused. `parse-form-types.ts` reads the settings.
- **`packages/crombolo/src/schema.ts`**: `formType`, `FormType`, `email`. A `DataType` now carries its
  editor (a third type parameter), which is how the compiler knows a field's input.
- **Migration 158** (`AddFormTypes`): `content_type.form_type` and `property_type.form_field`, JSON. The
  release's first migration, so the packages are at 0.109.0 from here.
- **`tests/form-types.test.ts`, `form-answers.test.ts`, `form-types.types.tsx`**.

What a reader would not expect:

- **In the model a form's type is a content type with `formType` set,** neither an element nor a page:
  `SchemaContentType.formType` and `SchemaProperty.formField`. Code that lists page types by
  `!isElement` finds it, as it finds a composition; nothing can be made of one.
- **The tree's name for the kind is `formTypes`,** as `forms` is the folder of `components/forms/`
  (`DefinitionKind`, `definition-folders.ts`).
- **A composition's fields come before the type's own,** so that a condition may name one.
- **The email data type's key is the one a site's keyless `email.type.ts` derives,** so such a site
  keeps its row and its file. A site's `email` with a key of its own takes the place of the built-in
  one, in a new database, while nothing uses that.
- **`step`, whole numbers and an upload's size** are checked here and not in a form's file's check,
  which answers as it did. An upload's size needs `sizes` handed to `checkAnswers`.
- **A mandatory field with a condition may be missing** from the typed answers.

For the stories after it:

- **`741`**: a form's `fields` over another type is `askedFields` of that type, filtered and given the
  form's words before `checkAnswers`, so labels and errors agree. A member's name, e-mail address,
  sign-in name and password are not properties and are not in it. The browser's script
  (`form-script.ts`) knows the old names of three operators: an `AskedField`'s `condition` has the new.
  A step's *Next* is `checkAnswers(…, { only })`.
- **`742`, `743`**: `withFieldChoices` first, or a `source` accepts nothing; then `checkAnswers` and
  `typedAnswers`. `PropertiesOfType` of a form's type matches `typedAnswers`; of a member type it does
  not: a single dropdown there is a list, as an editor holds it, where `typedAnswers` gives text.
- **`744`**: `AskedField` has `sensitive`, `caption` and `input`, in order, for columns and labels.
- **`747`**: the type designer does not send a form's settings, so a save keeps them by the
  property's key (`keepingFormSettings`, `adapters/content.ts`); the Management API needs to carry them.
  A field put in a tab or group is refused. Umbraco's client reserves property aliases such as `name`
  (`RESERVED_FIELD_NAMES`), which a form's type uses. *New content type* does not offer a form's type
  yet, though the tree knows the preset `form`. `types property add|update` take none of a field's
  settings, and `types update` neither `minimumSubmitSeconds` nor `maxEntries`.
