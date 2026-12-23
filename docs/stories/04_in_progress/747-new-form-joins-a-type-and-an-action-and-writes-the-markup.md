# 747 — New form joins a type and an action, and writes the markup

**Epic:** J — Forms · **Priority:** must · **Size:** M · **Release:** 0.109.0
**Depends on:** 740, 741, 742, 760

## Story

As a developer, I want *New form* to ask me for a type and an action and write the form, so that I
start from working markup and edit it as I edit every other component.

## Context

From the proposal
[`forms-through-actions.md`](../../proposals/forms-through-actions.md), rewritten and accepted
2026-12-22: a form is a component over a type and an action.

Each part of a form has its place already: its fields in the type designer, what it does in an
action, its markup in a component. This story joins them, and gives the type designer what a form's
field has and no other property does. The forms designer, its handlers and its Template tab go with
story `752`.

Saving needs Code as well as Components, in a workspace where code changes, as saving a form does
today (stories `527`, `542`).

## Decisions

Taken 2026-12-22:

1. **No forms builder.** *New form* asks for a name, a type and an action, writes one file and opens
   it in the code editor, full width, as any component opens. (Drawn first as a builder that could be
   opened again, then as one that wrote once and kept nothing; the maintainer chose this instead.)

Settled, told to the maintainer:

2. **The types offered** are the forms' types, then the member and page types. Choosing one that
   editors also use lists its properties to tick, none ticked to begin with, and the member type's
   name, e-mail address, sign-in name and password.
3. **The actions offered** are those written for the type and those written for none. *Keep the
   entries* is the first, and names no action.
4. **The markup it writes** draws each field whole, in the type's order, then the button and the
   thank-you: what the form would look like with no markup, as a start to change from. The form is
   exported by name, `export const TableBookings = …` in `tableBookings.tsx` (story `741`, decision 10).
5. **Forms in Components' tree** lists the forms' files. The editor fills the column edge to edge, with
   no border or space around it. A panel at its right names the form's type and action, each a link,
   its fields, any the markup leaves out marked *Not placed*, and its entries. The panel opens and
   closes, and stays as each person left it (the maintainer's, with the design). Story `759` gives the other
   components' editors the same.
6. **A form's type** is made and edited in the type designer, listed with the content types. A field
   of one has its choices, its limits, *Sensitive*, *Autocomplete* and *Show it when* among its
   settings, and only the inputs a visitor can fill are offered.

## Design

"New form", "New form, over the member type", "A form opens in the editor", "The editor with its panel
closed" and "A field's settings, in a form's type", on the board "Forms rework: screens for 0.109.0"
(https://claude.ai/artifact/NGzHCP8QmsjTCd7SkZKF5Z). Approved 2026-12-22,
with the editor as decision 5 has it.

## Acceptance criteria

- [x] Everything the designer sets on a form's field and type is set from the command line too:
      `crombolo types property add|update <type> <field>` takes the choices or their source, the limits,
      `sensitive`, `autocomplete` and one condition, and `crombolo types update <type>` takes
      `--minimum-submit-seconds` and `--max-entries`; in the CLI reference and run by a test. (Story `740`
      left them to be written in the file.)
- [x] *New form* writes a form that passes `crombolo components check` and the site's type check, is
      formatted, draws, sends and keeps its entry, and opens it in the editor.
- [x] Over the member type nothing is written that was not ticked, and *Create* waits for one to be.
- [x] An action written for another type is not offered. A name whose file is there is refused,
      naming it.
- [x] The editor fills its column at any width of the window, with the panel open and closed. The panel
      opens and closes from the keyboard too, and is as it was left on the next form and the next visit.
- [x] The editor's panel says the form's type, action, fields and entries, follows the file as it is
      changed, and marks a field the markup leaves out.
- [x] A form's type is made in the type designer from nothing, with a dropdown's choices, a number's
      limits, an upload's and a condition of two rules, and its file reads as one written by hand.
- [x] Without Code, or where code cannot change, there is no *New form*, and the editor and the type
      designer are read only and say why.
- [x] `crombolo forms new <alias> --type <alias> [--action <id>] [--field <name>]…` writes the same
      file, and `crombolo types property add|update` take a form's field's settings; each in the CLI
      reference and run by a test.
- [x] A browser test of a type made, a form made from it, sent and found in the Inbox. (Written, not run:
      CI runs it.)
- [x] `docs/forms.md`, `docs/writing-components.md` and the release notes, which say that a form's
      e-mails are no longer set in the back office.
- [x] Tests on SQLite. Postgres is run by CI on the push to `main`.

## Implementation

Described in [`forms.md`](../../forms.md), "New form" and "In the type designer". Where it is:

- **`packages/schema/src/new-site-form.ts`**: `siteFormText`, the one function that writes a form's file, and
  `siteFormPath`. **`site-forms.ts`** there gains `fieldsLeftOut` (*Not placed*), and `siteFormsAmong`, the same reader
  over text already read: a workspace's, or a file as it is typed.
- **`packages/server/src/new-forms.ts`**: `newFormChoices`, `newSiteForm` (every refusal, then the file) and `formUsers`,
  for the back office and `crombolo forms new` alike. `formActionReader` (`action-interceptions.ts`) says which type an
  action is written for, from its code.
- **`packages/server/src/site-forms-api.ts`**: `<back office>/crombolo/api/site-forms/new`, `/file` and `/inputs`.
- **`packages/api-management/src/handlers/form-type-wire.ts`**: a form's type over the Management API.
- **The back office:** `new-form.js`, `form-editor.js` (in `crombolo-code-layout`), `form-type-fields.js`,
  `form-field-modal.js`, `form-type-settings.js`, and what each decides in `site-forms-model.js` and
  `form-field-model.js`.
- **`packages/cli/src/support/field-flags.ts`**: a field's flags.
- **`tests/new-forms.test.ts`, `new-forms-backoffice.test.ts`**, and `tests/browser/new-form.browser.ts`.

What a reader would not expect:

- **The fork needed no change.** Umbraco's client drops what it does not know of a type, but hands `cleanup` and
  each property's `validation` back whole, so a form's settings travel in those, as `form`.
- **A form's type has a list of fields in place of Umbraco's design editor,** and a settings panel of its own, as drawn.
  Each field moves by its row's buttons, not by dragging.
- **A new form's type is known by its address** (`…/form`) until its first save, which marks it (`asFormType`).
- **An ordinary action is not offered,** as it is not written for a form; `--action` and the file take one.
- ***Not placed* errs towards saying nothing:** markup that hands its fields on is not followed.
- **The new kinds are listed beside the old** (`components` in `GET …/api/forms`), so what reads `items`, the form
  picker among them, is as it was.
- **The type's writer breaks a list of several objects over lines,** as the formatter does: a condition of two rules.

For the stories after it:

- **`749`**: `siteFormText` is where the starting markup would change. `components` in `GET …/api/forms` has each form's
  alias, name and file.
- **`752`**: `forms-overview.js` is the list and the old designer; the list and its `?file=` stay. `createWithFolders`
  is in `form-component-files.ts`, which goes with the Template tab. `crombolo forms new` without `--type` writes the
  old kind.
- **`753`**: `crombolo forms new contact` is in `building-a-site-from-the-cli.md` still.
- **A form's type waits for approval** (`requiresApproval`, story `745`, built beside this one) is on the
  Settings tab and is `crombolo types update --requires-approval`. It is part of what a save keeps: left out
  of `sentFormType`, a save would have dropped it.
