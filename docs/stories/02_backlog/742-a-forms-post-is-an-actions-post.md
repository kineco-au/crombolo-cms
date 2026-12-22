# 742 — A form's post is an action's post

**Epic:** J — Forms · **Priority:** must · **Size:** L · **Release:** 0.109.0
**Depends on:** 740, 741, 726

## Story

As a developer, I want a form to be sent to an action, handed the entry checked and typed, so that
a form is run, checked and tried in a workspace exactly as an action is.

## Context

From the proposal
[`forms-through-actions.md`](../../proposals/forms-through-actions.md), rewritten and accepted
2026-12-23: a form is a type, a template and an action.
action.

`formAction(type, fn)` makes an action that is handed the entry already checked: mandatory,
patterns, choices and conditions applied, hidden fields' answers discarded, uploads through the
upload rules, and for a type that is not a form's, only the properties `<Form>` named.
`entry.accept()` stores the entry and answers with the thank-you; `entry.refuse(errors)` answers
with errors against fields. A form with no action of its own gets a default one that only accepts.

Because it is an action's post, it is run by the workspace whose page drew it (story `724`),
checked against that workspace's type, and what it does is intercepted off the live site as its
developer wrapped it (stories `725`, `726`). `/crombolo/forms/<key>`, the form's token and its
signed cookie are not used by a form's type.

A form over the member type may ask for a password (story `741`), which is `entry.password` and
never among `entry.values`. Found while planning, 2026-12-22: `site().members.register` takes a
name, an e-mail address, a sign-in name, a password and a type, and no properties
(`SiteMemberInput`), so a sign-up form's other answers need a second call today.

## Decisions

Open, each to be asked on its own when this story is planned:

1. **Where the action is named:** `action` on `<Form>` (proposed), so a page chooses; or on the
   form's type, so every page showing it gets the same.
2. **Spam:** judged by `formAction` before the developer's code, a flagged entry stored as today
   and the code not run (proposed); or the developer's code is told and decides.
3. **The default action off the live site:** wrapped, so its entry is a temporary record
   (proposed, with story `744`); or real, as an unwrapped action's writes are.
4. **The names:** `formAction`, `entry.accept()`, `entry.refuse()`, `entry.values`.
5. **The cap and the timing guard** (`maxEntries`, `minimumSubmitSeconds`, story `740`): refused
   before the action's code, as today (proposed).
6. **How the server knows which properties `<Form>` named** over an editors' type: in the signed
   field an action's form already carries (proposed).

## Acceptance criteria

- [ ] `formAction` is exported from `@crombolo/crombolo/server`; its entry's values are typed from
      the type's file.
- [ ] A post is checked in full before the action's code runs, and refused with errors per field
      that the page shows with what was typed; a test of each kind of refusal.
- [ ] A posted field that is not one of the type's properties, or not one `<Form>` named, never
      reaches the action; a test posting a crafted field to a form over the member type.
- [ ] A password asked for over the member type reaches the action as `entry.password`, checked
      against the site's rules, and is in no entry, log, e-mail, temporary record's listing or
      answer; a test of each.
- [ ] `site().members.register` takes the type's properties, checked as `update` checks them, so a
      sign-up form registers a member in one call.
- [ ] `entry.accept()` stores the entry and answers with the thank-you or a redirect;
      `entry.refuse()` answers with the errors given.
- [ ] A form with no action is accepted by the default one.
- [ ] A form posted from a workspace's site is checked against the workspace's type and run by the
      workspace's action; a test of a field added in the workspace.
- [ ] An upload is kept only when the entry is accepted.
- [ ] `crombolo components intercept <action> field=value` (story `728`) tries a form's action;
      run by a test.
- [ ] A browser test of a form sent, refused and accepted.
- [ ] `docs/forms.md`, `docs/rendering.md` and the release notes.
- [ ] Tests on SQLite and Postgres.
