# 096 — A form's markup is a component typed from the form

**Epic:** J — Forms · **Priority:** should · **Size:** L
**Depends on:** 094, 499, 501, 503

## Story

As a developer, I want to write a form's markup as an ordinary component that imports the
form and is typed from it, so that a form looks the way the site needs, is written once,
and my editor checks every field it places.

## Context

A form does two jobs. Its definition, `schema/forms/**/<alias>.ts` (503), is what the
server knows without drawing a page: it checks a submission against the fields and their
rules, stores entries by field alias, runs the handlers, and serves the form to the
Delivery API; editors build and change it in the designer, in production with a schema
store. Its markup is drawn by the built-in `<Form>` (`packages/render/src/forms.ts`), and
today changes in two ways only ([`forms.md`](../../forms.md), "Theming is composition,
not directories"): `components` swaps the markup of one field type, and a page's template
can write the whole form by hand from `allFormFields(form)`, untyped, in every page that
shows it.

**Decided 2026-12-06:** forms stay an entity of their own, for what only the server can
do, and their markup becomes a component. A form written only as a component, or code
forms beside editor-built ones, were weighed and turned down: either would take forms
away from editors, the reason forms are in the core, or give a site two ways to make one,
which epic T removed for types.

So a form's markup works as a page's does: a component under `components/` imports the
form's file, as a page template imports its type (499), and is typed from it.

`<Form>` keeps what lets a form submit safely and without JavaScript: the
`<form method="post">`, its token and timing guard, the Library key, hidden and
conditional fields with `data-condition`, step pages (093), errors and redisplayed
values, and the message after an accepted submission. A component lays out the fields
inside it and cannot lose any of that.

## What to build

Planned 2026-12-06; each decision is below, with what was turned down.

### The component

- **`components/forms/<alias>.tsx`,** found by the form's alias wherever the form sits
  under `schema/forms/`. It imports the form's file and takes
  `FormLayoutProps<typeof contactUs>`.
- **A typed `fields` object,** keyed by alias: `fields.email` is the whole field (label,
  input, help and error); `fields.email.label`, `.input`, `.help` and `.error` lay it
  out in part; and each field gives what drawing its input by hand needs: its `id`,
  `name`, current value, choices, settings, whether it is shown, and its error's text.
  `pages` and `groups` (with their captions, columns and fields), `submit`, the form's
  words and, for a Library form, `library` (heading and introduction) come the same way.
  An alias the form does not have is a compile error. *Turned down:* part components
  (`<Field name="email" />`), or both: weaker completion on a string, and two ways to
  write the same thing.
- **`components/forms/default.tsx`,** typed for any form, draws every form with no
  component of its own, so a site changes every dropdown once there. Without one, `<Form>`
  draws as it does today.
- **A scaffold:** `crombolo forms new` (or a flag on it) and the back office's New
  template write a component that loops over the form's pages and groups, places every
  field and the Library heading and introduction, and draws the form as `<Form>` does
  today.

### How a form is drawn

- **Both ways onto a page:** a template imports the component and renders it, with props
  of its own; and `<Form>` draws a picked form with its component, so a form an editor
  picks on a page gets the developer's markup with no template change.
- **`<Form>` keeps the machinery** listed under Context; the component lays out what goes
  inside it.
- **The component is the one way to change a form's markup.** `<Form>`'s `components`
  (a renderer per field type) and `className` are deprecated, with a warning where a
  template passes them, and removed in a later release under the deprecation promise in
  `docs/api.md`; the release notes say so. *Turned down:* keeping both beside the
  component, two ways to change the same markup.
- **A bundle's field type (095)** draws its own input through its `render` in
  `fields.postcode` and `.input`; a component may write its own input from the field's
  data, as for a built-in field. The server validates with the bundle's `validate`
  whatever the markup. *Turned down:* a fixed bundle input, unlike every other field.
- **A Library form (239)** is drawn by its form's one component, its words in the props.
  *Turned down:* a choice of layouts per Library form.
- **In a workspace, nothing new:** it keeps its own copy of `components/` (377) and of the
  forms (505), so the component is copied, edited and drawn there as any component is.

### Layout stays the designer's

- **Pages, groups and columns stay in the definition,** and editors arrange them in the
  designer as now (094). A scaffolded component follows them; a hand-written one may
  ignore groups and columns. Pages are behaviour as well as layout: step pages (093) and
  the server's check on Next read them. *Turned down:* the component owning groups and
  columns, with the designer hiding them; and the component owning pages too, with the
  steps recorded at build and the designer's step editor deprecated, which would take
  step-by-step forms away from editors.

### A field the component leaves out

- **A required one is refused:** `site build --check` and `types check` fail with the
  form, the field and the component's file. The check renders each component and the
  renderer records which fields it drew; the build keeps that record for the designer.
- **An optional one is not shown,** so a component may leave one out on purpose.
- **In production,** where no build runs: the designer refuses, briefly on Save, to make
  a field required that the form's component does not place, where the record says so;
  and the site draws a required field the component does not place after its markup,
  before the submit button, as a safety net where the designer could not know (an older
  build, a change carried in).
- *Turned down:* drawing every missing field after the markup; refusing every missing
  field.

### The back office

- **A Template tab on the form,** as a page type has (501): the component in an editor
  that fills the tab, a Properties panel listing the form's fields that writes
  `{fields.<alias>}` where the cursor is, and New template for a form with none. It is
  code: read-only without Code, and where the code is locked. `default.tsx` is edited
  under Code. *Turned down:* the component under Code only.

### Docs

- `forms.md` "Rendering" and "Theming is composition, not directories" rewritten for the
  component; `writing-components.md` and `docs/api.md` (the deprecation); the demo site's
  contact form as the worked example; `## Unreleased` in the release notes.

## Implementation

Built 2026-12-06. Where the build differs from the plan above, the build is what holds.

- **Render** (`packages/render/src/forms.ts`): `FormLayoutProps<F>`, `FormFieldPart` (a
  field's whole markup, with its parts; the current value is `answer`, since `value` is
  the markup's), `FormPage` and `FormGroup`. `<Form>` finds the component through the
  render scope (`formComponentLoader`, from `Renderer.formComponents`), its own by alias,
  else `default`; one that fails to load is left out with a warning.
- **Direct use** is `<Form form={contactUs} layout={ContactUs} layoutProps={{…}} />`, not
  the component rendered bare: its props are parts only `<Form>` can make.
- **Placement is tracked as it is read:** reading `fields.x`, `group.fields` or `submit`
  places it, `<FormPage>` marks a page drawn. What is not placed and is required, or
  hidden, is drawn after the component's markup, and `submit` too where it was not.
- **Stepping needs `<FormPage>`:** a stepped form whose component draws a page without it
  is drawn unstepped, and the check reports the page.
- **The check** (`packages/server/src/form-components.ts`) renders each component with no
  answers, in `site build --check` and `types check`, at the `export default` line: a
  required field left out, a stepped page not drawn with `<FormPage>`, a component for no
  form, one that fails to load or draw, and, in a form's own component (not
  `default.tsx`), an alias the form does not have.
- **The designer's refusal** computes the component's placements when the form is saved
  (`componentPlaces` on `saveForm`), rather than from a record kept at build.
- **Scaffold:** `formComponentScaffold` (`@crombolo/schema`), written by `crombolo
  components new forms/<alias>` (typed from the form's file) or `forms/default`, and by
  New template.
- **Back office:** the form's Template tab (`form-template-view.js`), served by
  `GET|PUT /forms/<key>/template`, `POST …/template/new` and `…/template/check`
  (`form-component-files.ts`), through the components the request sees, a workspace's
  included; changes need Code, and the code not locked. The editor gets `schema/forms/**`
  so a component's `import type` of its form resolves.
- **Demo:** `sites/crombolo-demo/components/forms/contact.tsx`.
- **Tests:** `tests/form-components.test.ts`, `tests/form-components.types.tsx`,
  `tests/form-definitions.test.ts` (the Template tab's routes), `tests/cli.test.ts`,
  `tests/editor-types.test.ts`.

## Acceptance criteria

- [x] A form drawn through its component is laid out as the component says, and still
      submits, validates, shows errors and steps pages with JavaScript off and on.
- [x] A form picked on a page, and each of its Library forms, is drawn with its
      component, with the Library form's heading and introduction.
- [x] `default.tsx` draws every form without a component of its own; with neither, a form
      is drawn exactly as before.
- [x] A component naming a field the form does not have, or leaving out a required one,
      fails `site build --check`, with its file and line; an optional field left out is
      not shown.
- [x] The designer refuses to make a field required that the component does not place;
      the site draws such a field after the component's markup.
- [x] A component replaces a built-in field's input, and a bundle field's, and the server
      still validates both.
- [x] Passing `components` or `className` to `<Form>` warns that they are deprecated.
- [x] The form's Template tab edits, makes and saves the component, with its fields
      listed beside it; nothing is changed without Code or where the code is locked.
- [x] The scaffold's component compiles and draws the form as `<Form>` does today.
