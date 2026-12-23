# 751 — Existing forms are converted at the upgrade

**Epic:** J — Forms · **Priority:** must · **Size:** L · **Release:** 0.109.0
**Depends on:** 740, 741, 742, 743, 744, 745, 746, 747, 748, 749, 750

## Story

As a site's owner, I want my forms converted when I upgrade, with anything that cannot be converted
named beforehand, so that my forms, their entries and the pages showing them keep working.

## Context

From the proposal
[`forms-through-actions.md`](../../proposals/forms-through-actions.md), rewritten and accepted
2026-12-22: a form is a component over a type and an action.

Each `components/forms/**/<alias>.form.ts` becomes a form's type, a form of the same key and
alias (story `741`) whose markup draws it as it is drawn now, from its template where it has one; and
an action where it had handlers,
approval or a validator, written from them. The site's own handlers in `handlers/` (story `503`)
become functions its action calls, and an extension's field and handler become its field and its function
(story `750`), once a release of the extension offers them. A site's Library forms
become elements of a type written into its code, with a component that hands their values to the form
(story `749`).
Entries stay where they are, as the form keeps its key.

## Decisions

Open, each to be asked on its own when this story is planned:

1. **How it runs:** `crombolo upgrade forms`, with `crombolo upgrade check` naming every form and
   what would be written or cannot be (proposed); or at start, unasked.
2. **What cannot be converted:** named, and the upgrade refused until it is dealt with (proposed);
   or converted as far as it goes, with a list.
3. **A page left open across the upgrade:** `/crombolo/forms/<key>` answers for one release,
   handing the post to the converted form's action (proposed); or it is refused with a message to
   reload.
4. **A site whose code is locked or comes by a deploy:** converted where its code is kept, the
   live site refusing to start with unconverted forms, as story `646` did for actions (proposed).
5. **Code using the old names** (`form()`, `<Form form>`, `formHandler`, `FormLayoutProps` over a
   form): rewritten by the command where it can be, reported where not.

## Acceptance criteria

- [ ] `crombolo upgrade check` lists each form, what it becomes and anything that cannot be
      converted, changing nothing; `crombolo upgrade forms` writes the files; each in the CLI
      reference and run by a test.
- [ ] A converted form is drawn as before, takes the same answers, refuses the same ones, and does
      what its handlers did, on submit and on approval; a test converting each of the repository's
      own sites' forms and sending them.
- [ ] Entries held before list and open under the converted form; a picker's stored value resolves.
- [ ] A form in several languages keeps its captions in each.
- [ ] The demo site and both Harbourstone sites are converted in the repository.
- [ ] Decision 3's answer for a page left open, with a test.
- [ ] The release notes say what an operator must do, and `docs/upgrading.md` (or where upgrades
      are documented) walks through it.
- [ ] Tests on SQLite and Postgres.
