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

- [x] `formAction` is exported from `@crombolo/crombolo/server`; its entry's values are typed from
      the type's file.
- [x] A post is checked in full before the action's code runs, and refused with errors per field
      that the page shows with what was typed; a test of each kind of refusal.
- [x] A posted field that is not one of the type's properties, or not one the form names, never
      reaches the action; a test posting a crafted field to a form over the member type.
- [x] A password asked for over the member type reaches the action as `entry.password`, checked
      against the site's rules, and is in no entry, log, e-mail, temporary record's listing or
      answer; a test of each. (No e-mail is sent an entry before story `746`, which has to keep it out
      of its own.)
- [x] `site().members.register` takes the type's properties, checked as `update` checks them, so a
      sign-up form registers a member in one call.
- [x] `entry.accept()` stores the entry and answers with the thank-you or a redirect;
      `entry.refuse()` answers with the errors given.
- [x] A form that names no action keeps its entries. One action serves two forms of different types,
      each checked against its own; one written for a type is refused on a form of another.
- [x] A post naming no form, a form that is gone, or one form's signed field at another's action is
      refused; a test of each.
- [x] A submission flagged as spam is stored with its mark, the action is not run, and the answer is
      the one an accepted entry gets; a test with an action that stores nothing.
- [x] Off the live site an accepted entry is a temporary record from a wrapped action, an unwrapped
      one and the default one, and with an `interceptIn` that performs in a workspace it is real.
- [x] A form posted from a workspace's site is checked against the workspace's type and run by the
      workspace's action; a test of a field added in the workspace.
- [x] An upload is kept only when the entry is accepted.
- [x] `crombolo components intercept <action> field=value` (story `728`) tries a form's action;
      run by a test.
- [x] A browser test of a form sent, refused and accepted. (Written, not run: CI runs it.)
- [x] `docs/forms.md`, `docs/rendering.md` and the release notes.
- [ ] Tests on SQLite and Postgres. (SQLite. CI runs Postgres on the push to `main`.)

## Implementation

Described in [`forms.md`](../../forms.md), "Sending a form to its action". Where it is:

- **`packages/render/src/form-action.ts`**: `formAction`, there `formEntryAction`, and `PostedEntry`. The
  function it makes holds the last gate itself: it runs what it was given only inside `handEntry`, for that
  function, once, so however else it is reached it answers 403.
- **`packages/server/src/form-posts.ts`**: `runPosted`, everything done to a post before its action's code,
  a step's check included, in Main and in a workspace's process alike; and `entriesOfPost`, which keeps one
  post's entry and takes it back.
- **`packages/server/src/site-entries.ts`**: `checkSent`, the check `site().entries.store`, a form's post and
  a step share, and `StoreEntry.forms` (`full`, `keep`, `drop`), what an entry checked already is kept by.
- **`packages/server/src/actions.ts`**: every action's route goes through `runPosted`.
- **`packages/crombolo/src/server.ts`** exports it as `formAction`; the older `formAction`, a form's file's
  address, is `@crombolo/crombolo`'s until story `752`.
- **`tests/form-posts.test.ts`, `form-actions-tried.test.ts`, `form-actions.types.tsx`**, a test in
  `tests/browser/site-forms.browser.ts`, and cases in `site-members.test.ts` and `action-interceptions.test.ts`.
  No migration.

What a reader would not expect:

- **`__form` is signed together with `__place`,** so that a form a workspace drew does not verify once its
  place is taken out. Its payload does not say where it was drawn.
- **A form's post is answered with no `value`,** whatever its action answered, as one judged spam would have
  none. `redirectTo`, a `Response` and a cookie of the action's own cannot be copied for spam.
- **An entry is stored at `accept()`** and removed again if the action then refuses, throws or runs over its
  time, rather than stored at the end: code after `accept()` may read it.
- **Spam is kept with its files,** as a form's file's is today, and refused like any other where the answers
  are wrong or the form is full.
- **An entry off the live site marked as spam** has `spam` in the visit's record (`HeldEntry`).
- **An ordinary action named by a form** is given a `FormData` made again from the checked answers.
- **A workspace that changed no component** drew no form at all until now: Main's views were given to it
  without the forms (`workspace-sites.ts`), a fault of story `741`'s.
- **A post is read whatever its type is called.** Where a form was drawn was looked for only in a post of a
  type written in lower case, so another spelling was Main's.

For the stories after it:

- **`744`**: an entry of a form has `form_key` the form's `key`, else its alias, `form_alias` its alias, and
  `page_key`. It is marked `spam` before its action ever ran.
- **`745`**: `runPosted` knows the form's type. What runs on approval is no post, so not `handEntry`'s.
- **`746`**: `entry` has no key until `accept()` answers one. `PostEntries.settle(stands)` is where a post is known
  to stand. A password is not enumerable on `entry`; `PASSWORD` (`site-entries.ts`) names the properties an entry
  leaves out, which `entry.values` does hold.
- **`748`**: `accept({ message })` is a field more on what `accept` takes and on the flash; `FormSent.message`
  is there and nothing fills it. `runPosted` takes the fields of a step by name.
- **`749`**: what a page hands a form goes in `ActionForm`, and `entry.given` beside `values`. `page_key` is filled.
- **`752`**: `@crombolo/crombolo`'s `formAction`, and `crombolo/src/server.ts`'s `FormEntry`, are the old ones.
