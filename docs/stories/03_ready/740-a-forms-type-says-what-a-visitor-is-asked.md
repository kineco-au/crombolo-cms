# 740 — A form's type says what a visitor is asked

**Epic:** J — Forms · **Priority:** must · **Size:** M · **Release:** the one after 0.108.0
**Depends on:** none

## Story

As a developer, I want to say what a form asks as a type, so that its fields, its checks and the
shape of what is sent are declared once, in the words every other type uses.

## Context

From the proposal
[`forms-through-actions.md`](../../proposals/forms-through-actions.md), rewritten and accepted
2026-12-23: a form is a type, a template and an action.
action.

`formType` is a kind of type beside `pageType`, `blockType`, `mediaType` and `memberType`
(`packages/crombolo/src/schema.ts`): one made to be filled in by a visitor, every property a
field. A property gives a field its alias, its kind of input, its caption (the name), its help
(the description), mandatory, its pattern and its choices.

Two options only a form's type takes, because the server enforces both: `showWhen`, the condition
under which a field applies, and `sensitive`. A form's type using an editor a visitor cannot fill
(rich text, a block list, a picker) is refused by the check.

Nothing draws or posts it yet: stories `741` and `742`.

## Decisions

Open, each to be asked on its own when this story is planned:

1. **Where the file lives:** `components/forms/<alias>.type.ts` (proposed), beside its template; or
   with the other types in `components/content-types/`.
2. **Captions in other languages:** a property's name in a form's type takes dictionary keys, as a
   form's caption does today (story `293`) (proposed); or a caption of its own beside the name.
   To be checked in the code first: what a type's property name may hold.
3. **Which editors a visitor can fill:** the list, and what each of today's fourteen field types
   becomes (`dataConsent` a mandatory true/false; `hidden`, `titleAndDescription` and `richText`
   the template's).
4. **`showWhen`'s shape:** today's condition (`action`, `match`, `rules`) kept as it is (proposed);
   or the shorter `{ field, is }` for the common case as well.
5. **Where it lists in the back office** until the builder (story `747`): under Forms in
   Components' tree, read only (proposed).

## Acceptance criteria

- [ ] `formType` is exported from `@crombolo/crombolo/schema`, read as a type is and never run, with
      a key of its own.
- [ ] `showWhen` and `sensitive` are taken on a form's type's properties, and refused on any other
      kind of type, naming the property.
- [ ] `crombolo types check` refuses a form's type using an editor a visitor cannot fill, a
      `showWhen` naming a property the type lacks, and two forms' types of one alias.
- [ ] `crombolo types new <alias> --kind form` writes one asking for a name and an email address,
      and `crombolo types list --kind form` and `crombolo types show` list and show them; each in
      the CLI reference and run by a test.
- [ ] A workspace holds its own copy, and a change carries it, as for any type in `components/`.
- [ ] `docs/forms.md`, `docs/schema-as-code.md` and the release notes.
- [ ] Tests on SQLite and Postgres.
