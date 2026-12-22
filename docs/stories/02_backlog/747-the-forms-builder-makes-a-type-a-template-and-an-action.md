# 747 — The Forms Builder makes a type, a template and an action in the back office

**Epic:** J — Forms · **Priority:** must · **Size:** L · **Release:** 0.109.0
**Depends on:** 740, 741, 742, 744, 745, 746

## Story

As someone who sets up forms, I want to build one in the back office and have it written as a
type, a template and an action, so that I get a working form without writing code, which is then the
site's own like any other.

## Context

From the proposal
[`forms-through-actions.md`](../../proposals/forms-through-actions.md), rewritten and accepted
2026-12-23: a form is a type, a template and an action.

The designer for forms is replaced by two things: the Forms Builder, which makes a new form and
keeps nothing, and a form's own page, its type opened as any type is.

- **The type** holds the fields, each with its choices, limits and condition (story `740`).
- **The template** is written only for steps or words of the form's own.
- **The action** is written from what the person chooses (stories `742`, `745`, `746`).

Saving needs Code as well as Components, in a workspace where code changes, as saving a form does
today (stories `527`, `542`).

## Decisions

Taken 2026-12-22, each asked on its own:

1. **The builder writes once and keeps nothing.** *New form*, on Forms in Components' tree, opens it;
   *Create form* writes the files and opens the form. It has no place in the tree and reads no form
   back. (First decided as a builder that could be opened again until a file was changed by hand; the
   maintainer chose this instead.)
2. **What happens when a form is sent is an action it writes:** `formAction`, and `onApproved` and
   `onRejected` where the form waits for approval, in one file in `components/actions/`. It offers
   sending an e-mail, posting to an address and making a page, for each of the three, whether entries
   are kept, and whether they wait for approval.
3. **Order, steps and words.** Fields are ordered and split into named steps, and the button and the
   thank-you worded, and a template is written for those. Columns and styling are the template's, by
   hand.
4. **A live preview** beside the fields, in the builder and on a form's page, drawn by the site's own
   template and styles where there are any, following each change before it is saved. It can be filled
   in to try steps and conditions, and sends nothing. Choosing a field shows its settings in its
   place.

Settled, told to the maintainer:

5. **Forms in the tree lists the forms' types.** A form's page changes its name, its fields and
   whether entries wait for approval, all of them the type's, and links to its entries, its template
   and its action, which are changed in their files.
6. **A field the template leaves out** is marked *Not in the template*. A required one is drawn after
   the template's markup, as today (story `741`).
7. **Saving needs Code and Components,** in a workspace where code changes; without them everything is
   read only and says why, and there is no *New form*.
8. **Words may name a dictionary item** (`{#key}`), as the designer's do (story `297`).

## Design

"New form: its fields, steps and words", "Choosing a field shows its settings", "New form: what
happens when it's sent" and "A form, once made", on the board "Forms rework: screens for 0.109.0"
(https://claude.ai/artifact/NGzHCP8QmsjTCd7SkZKF5Z). Awaiting approval.

## Acceptance criteria

- [ ] A form built from *New form*, with two steps, a condition and an e-mail, is a type, a template
      and an action in `components/`, and is drawn, sent and listed in the Inbox with no code written
      by hand. One with neither steps nor words of its own has no template.
- [ ] Fields are added, ordered (by dragging and from the keyboard), put in steps and removed, with
      only the kinds a visitor can fill, and each kind's own settings.
- [ ] The preview follows each unsaved change, steps and conditions work in it, and nothing it is
      given is stored or sent; a test that no request it makes reaches an action.
- [ ] Each choice of what happens is in the action it writes, and does what it says when the form is
      sent, approved and rejected; a test of each.
- [ ] What it writes passes `crombolo components check`, `crombolo types check` and the site's type
      check, is formatted, reads as code a person would write, and says nothing of the builder.
- [ ] *Create form* is refused whole, writing no file, when any would be refused or a file of its name
      is there, and names the field, the step or the file.
- [ ] A form's page changes the fields and approval, marks a field its template leaves out, and links
      to the entries, the template and the action. A save changes the type's file alone.
- [ ] Leaving the builder with something in it asks first, with `ask()`.
- [ ] Without Code, or where code cannot change, a form's page is read only and says why.
- [ ] `crombolo forms new <alias>` makes the builder's choices with the same writer: fields, steps,
      words, what happens, approval and keeping entries. A form's fields are changed after by the
      `crombolo types` commands. In the CLI reference and run by a test.
- [ ] A browser test of a form built, previewed, sent and found in the Inbox, and of a field added
      after.
- [ ] `docs/forms.md` and the release notes.
- [ ] Tests on SQLite and Postgres.
