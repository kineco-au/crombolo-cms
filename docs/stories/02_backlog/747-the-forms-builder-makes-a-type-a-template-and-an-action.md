# 747 — The Forms Builder makes a type, a template and an action in the back office

**Epic:** J — Forms · **Priority:** must · **Size:** L · **Release:** 0.109.0
**Depends on:** 740, 741, 742, 744, 745, 746

## Story

As someone who sets up forms, I want to build one in the back office and have it written as a
type, a template and an action, so that I get a working form without writing code and a developer
can take any part of it further.

## Context

From the proposal
[`forms-through-actions.md`](../../proposals/forms-through-actions.md), rewritten and accepted
2026-12-23: a form is a type, a template and an action.

The designer for forms is rebuilt as a tool whose output is the three files.

- **The type** is edited as any type is, with the palette held to what a visitor can fill, each
  field's choices, limits and condition beside it (story `740`).
- **The template** is written only for steps or words of the form's own, and is the developer's once
  changed.
- **The action** is written from what the person chooses (stories `742`, `745`, `746`), and is the
  developer's once changed.

Saving needs Code as well as Components, in a workspace where code changes, as saving a form does
today (stories `527`, `542`).

## Decisions

Taken 2026-12-22, the first three asked on their own:

1. **What happens when a form is sent is an action the builder writes:** `formAction`, and
   `onApproved` and `onRejected` where the form waits for approval, in one file in
   `components/actions/`. It offers sending an e-mail, posting to an address and making a page, for
   each of the three, whether entries are kept, and whether they wait for approval.
2. **Order, steps and words.** Fields are ordered and split into named steps, and the button and the
   thank-you worded. The builder writes a template for those; a form with neither has none. Columns
   and styling are the template's, by hand.
3. **A live preview** beside the fields, drawn by the site's own template and styles where there are
   any, following each change before it is saved. It can be filled in to try steps and conditions, and
   sends nothing. Choosing a field shows its settings in its place.

Settled, told to the maintainer:

4. **A file the builder wrote carries a fingerprint** of what it wrote. Any difference, a comment
   included, makes the file the developer's: the builder never writes it again, says so and links to
   it. The action and the template are told apart, so one may be the builder's still. The fields can
   always be changed.
5. **Forms in Components' tree,** where the designer is, whose place it takes. Saving needs Code and
   Components, in a workspace where code changes; without them everything is read only and says why.
6. **Words may name a dictionary item** (`{#key}`), as the designer's do (story `297`).
7. **An existing template of the developer's** is still edited in the back office, as the designer's
   Template tab does now (story `096`).

## Design

"The Forms Builder: fields and a live preview", "Choosing a field shows its settings", "What happens
when it's sent" and "Once a developer has changed the code", on the board "Forms rework: screens for
0.109.0" (https://claude.ai/artifact/NGzHCP8QmsjTCd7SkZKF5Z). Awaiting approval.

## Acceptance criteria

- [ ] A form built in the back office from nothing, with two steps, a condition and an e-mail, is a
      type, a template and an action in `components/`, and is drawn, sent and listed in the Inbox
      with no code written by hand.
- [ ] Fields are added, ordered (by dragging and from the keyboard), put in steps and removed, with
      only the kinds a visitor can fill, and each kind's own settings.
- [ ] The preview follows each unsaved change, steps and conditions work in it, and nothing it is
      given is stored or sent; a test that no request it makes reaches an action.
- [ ] Each choice of what happens writes the action, and reads back the same when the builder is
      opened again.
- [ ] A file the builder wrote and nobody changed is written again on a save; one changed by hand, by
      as little as a space, never is, and the builder shows what the design shows. The same for the
      template, apart.
- [ ] What the builder writes passes `crombolo components check`, `crombolo types check` and the
      site's type check, and is formatted.
- [ ] A save is refused whole, touching no file, when any of the three would be refused, and names
      the field or the step.
- [ ] Without Code, or where code cannot change, everything is read only and says why.
- [ ] `crombolo forms new <alias>` and `crombolo forms update <alias>` make the builder's choices with
      the same writer: fields, steps, words, what happens, approval and keeping entries. A file
      changed by hand is refused, naming it. In the CLI reference and run by a test.
- [ ] A browser test of a form built, previewed, sent and found in the Inbox, and of one changed by
      hand.
- [ ] `docs/forms.md` and the release notes.
- [ ] Tests on SQLite and Postgres.
