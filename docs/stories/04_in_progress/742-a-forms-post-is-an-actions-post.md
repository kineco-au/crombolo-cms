# 742 — A form's post is an action's post

**Epic:** J — Forms · **Priority:** must · **Size:** L · **Release:** 0.109.0
**Depends on:** 740, 741, 726

## Story

As a developer, I want a form to be sent to an action, handed the entry checked and typed, so that
a form is run, checked and tried in a workspace exactly as an action is.

## Context

From the proposal
[`forms-through-actions.md`](../../proposals/forms-through-actions.md), rewritten and accepted
2026-12-22: a form is a component over a type and an action.

`formAction(type, fn)` makes an action that is handed the entry already checked: mandatory,
patterns, choices and conditions applied, hidden fields' answers discarded, uploads through the
upload rules, and for a type that is not a form's, only the properties the form names.
`entry.accept()` stores the entry and answers with the thank-you; `entry.refuse(errors)` answers
with errors against fields. A form that names no action keeps its entries, by a default one that
only accepts.

Because it is an action's post, it is run by the workspace whose page drew it (story `724`),
checked against that workspace's type, and what it does is intercepted off the live site as its
developer wrapped it (stories `725`, `726`). `/crombolo/forms/<key>`, the form's token and its
signed cookie are not used by a form's type.

A form over the member type may ask for a password (story `741`), which is `entry.password` and
never among `entry.values`. Found while planning, 2026-12-22: `site().members.register` takes a
name, an e-mail address, a sign-in name, a password and a type, and no properties
(`SiteMemberInput`), so a sign-up form's other answers need a second call today.

## Decisions

Taken 2026-12-22, the first three asked on their own:

1. **The form names its action** (story `741`), so a form does the same wherever it is drawn: on a
   page, picked by an editor (story `749`) or in an app (story `748`). One that names none keeps its
   entries.
   - `formAction(enquiry, …)` is written for one type, its `entry.values` typed. On a form of another
     type it is refused by the compiler, by `crombolo components check` and at the render.
   - `formAction(…)` with no type serves any form, so several may share one; the type is the form's,
     and the answers are checked the same. `entry.values` is loosely typed.
   - `entry.form` is the form's alias, for an action that several share.

   (First decided as found by its type, with the page able to name another; replaced the same day
   when a form became a component.)
2. **What looks like spam never reaches the action.** Crombolo judges it first, by the hidden field
   and `minimumSubmitSeconds`; a flagged submission is stored with its mark for review, whether or
   not the action stores entries, and the sender is told that it worked, as today. A password is
   never kept with it.
3. **An entry sent off the live site is always temporary,** the action wrapped or not: it is a
   record of the tester's visit, listed on the card, and never among the live site's. Storing it is
   Crombolo's own operation, under the site's `interceptIn`, which a site may use to have real
   entries from a workspace. The rest of an unwrapped action is real, as any action's is.

Settled from the code, told to the maintainer:

4. **The names:** `formAction`, `entry.values`, `entry.accept()`, `entry.refuse()`.
   `entry.accept({ redirectTo })` sends the visitor on; the thank-you is the form's markup.
5. **`maxEntries`** refuses before the action's code, as today.
6. **The signed field** an action's form already carries names the form, and the server reads its type,
   its fields and its action from the form's file, never from the post.
7. **An upload** is kept only once the entry is accepted. Today it is placed before the answers are
   checked and left behind by a form that is refused (`form-submit.ts`).

## Acceptance criteria

- [ ] `formAction` is exported from `@crombolo/crombolo/server`; its entry's values are typed from
      the type's file.
- [ ] A post is checked in full before the action's code runs, and refused with errors per field
      that the page shows with what was typed; a test of each kind of refusal.
- [ ] A posted field that is not one of the type's properties, or not one the form names, never
      reaches the action; a test posting a crafted field to a form over the member type.
- [ ] A password asked for over the member type reaches the action as `entry.password`, checked
      against the site's rules, and is in no entry, log, e-mail, temporary record's listing or
      answer; a test of each.
- [ ] `site().members.register` takes the type's properties, checked as `update` checks them, so a
      sign-up form registers a member in one call.
- [ ] `entry.accept()` stores the entry and answers with the thank-you or a redirect;
      `entry.refuse()` answers with the errors given.
- [ ] A form that names no action keeps its entries. One action serves two forms of different types,
      each checked against its own; one written for a type is refused on a form of another.
- [ ] A post naming no form, a form that is gone, or one form's signed field at another's action is
      refused; a test of each.
- [ ] A submission flagged as spam is stored with its mark, the action is not run, and the answer is
      the one an accepted entry gets; a test with an action that stores nothing.
- [ ] Off the live site an accepted entry is a temporary record from a wrapped action, an unwrapped
      one and the default one, and with an `interceptIn` that performs in a workspace it is real.
- [ ] A form posted from a workspace's site is checked against the workspace's type and run by the
      workspace's action; a test of a field added in the workspace.
- [ ] An upload is kept only when the entry is accepted.
- [ ] `crombolo components intercept <action> field=value` (story `728`) tries a form's action;
      run by a test.
- [ ] A browser test of a form sent, refused and accepted.
- [ ] `docs/forms.md`, `docs/rendering.md` and the release notes.
- [ ] Tests on SQLite and Postgres.
