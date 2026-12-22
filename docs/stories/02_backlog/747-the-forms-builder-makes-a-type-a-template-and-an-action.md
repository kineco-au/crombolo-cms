# 747 — The Forms Builder makes a type, a template and an action in the back office

**Epic:** J — Forms · **Priority:** must · **Size:** L · **Release:** the one after 0.108.0
**Depends on:** 740, 741, 742, 744, 745, 746

## Story

As someone who sets up forms, I want to build one in the back office and have it written as a
type, a template and an action, so that I get a working form without writing code and a developer
can take any part of it further.

## Context

From the proposal
[`forms-through-actions.md`](../../proposals/forms-through-actions.md), rewritten and accepted
2026-12-23: a form is a type, a template and an action.
action.

The designer for forms is rebuilt as a tool whose output is the three files.

- **The type** is edited as any type is, with the palette held to what a visitor can fill, and
  `showWhen` and `sensitive` on each property.
- **The template** is written as a start, drawing the form as it is drawn without one, and is the
  developer's from then on (the form's Template tab, story `096`).
- **The action** is written from what the person chooses: store the entry, send an e-mail, post to
  an address, make a page, wait for approval. Once someone has changed it by hand the builder says
  the form is handled by code, links to it, and still edits the type.

Saving needs Code as well as Components, in a workspace where code changes, as saving a form does
today (stories `527`, `542`).

## Decisions

Open, each to be asked on its own when this story is planned:

1. **What the builder offers for "what happens":** an action written from chosen steps, the
   developer's once changed (proposed); or steps declared on the type and run by the default
   action, which keeps a handler list.
2. **Telling a changed action from a generated one:** a marker the builder writes and checks
   against the file's content (proposed).
3. **Steps and layout in the builder:** none; the template's (proposed). Or a simple order of
   steps the builder writes into the template while nobody has changed it.
4. **Where it sits:** Forms in Components' tree, as today (proposed).
5. **Screens and words.** Needs a design board, approved in planning.

## Acceptance criteria

- [ ] A form built in the back office from nothing is a type, a template and an action in
      `components/`, and is drawn, sent and listed in the Inbox with no code written by hand.
- [ ] The type is edited with only the editors a visitor can fill, with `showWhen` and `sensitive`.
- [ ] Each choice of what happens writes the action; a change to the choices rewrites an action
      nobody has changed, and never one somebody has, which the builder says and links to.
- [ ] Without Code, or where code cannot change, the builder opens read only and says why.
- [ ] `crombolo forms new <alias>` writes the same three files, with a flag for each step; in the
      CLI reference and run by a test.
- [ ] A browser test of a form built, sent and found in the Inbox.
- [ ] `docs/forms.md` and the release notes.
- [ ] Tests on SQLite and Postgres.
