# 749 — A page shows the form an editor picked, with their words around it

**Epic:** J — Forms · **Priority:** must · **Size:** M · **Release:** the one after 0.108.0
**Depends on:** 741, 742

## Story

As an editor, I want to pick which form a page shows and write the words around it, so that
placing a form stays my job and not a developer's.

## Context

From the proposal
[`forms-through-actions.md`](../../proposals/forms-through-actions.md), rewritten and accepted
2026-12-23: a form is a type, a template and an action.
action.

Today a `formPicker` property holds a form's key and hands the view its definition, and a
Library form (story `239`) is an element of a type derived from each form, carrying a heading and
an introduction ([`forms.md`](../../forms.md), "Library forms"). With the form a type already, the
picker picks a form's type, and the words around a form are an ordinary element type with a picker
and its text.

## Decisions

Open, each to be asked on its own when this story is planned:

1. **Library forms:** an ordinary element type the site declares, with a form picker and its
   words (proposed), existing ones converted by story `751`; or the derived type kept.
2. **Which action a picked form is sent to:** the one named on the form's type (proposed), as the
   template cannot know which form was picked.
3. **An entry's Library form:** kept on the entry as the element it was sent from (proposed), so
   the Inbox's filter stays.
4. **The picker's screen:** as today, listing forms' types. A design board only if it changes.

## Acceptance criteria

- [ ] A `formPicker` property lists the site's forms' types, stores the type's key, and hands the
      view the type; `<Form type={model.value('contactForm')} />` draws it.
- [ ] A value stored before the upgrade still resolves, as a converted form's type keeps its key.
- [ ] An element with a picker and words draws the form with them, and its entries say which
      element they came from.
- [ ] `crombolo content` commands set a picker's value by the form's alias; run by a test.
- [ ] `docs/forms.md` and the release notes.
- [ ] Tests on SQLite and Postgres.
