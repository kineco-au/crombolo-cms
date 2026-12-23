# 748 — A separate app draws and posts a form

**Epic:** J — Forms · **Priority:** should · **Size:** M · **Release:** 0.109.0
**Depends on:** 742

## Story

As a developer of an app on another site, I want to draw a form from the Delivery API and post it
back, so that a headless site has forms as it does today.

## Context

From the proposal
[`forms-through-actions.md`](../../proposals/forms-through-actions.md), rewritten and accepted
2026-12-22: a form is a component over a type and an action.

Today an app reads `forms/{key}` from the Delivery API, which hands it the fields and a token,
and posts to `/crombolo/forms/<key>` with the Delivery API's CORS origins
([`delivery-api.md`](../../delivery-api.md), "Forms"). An action has no way in from another origin.
The Delivery API would serve what a form says (story `741`: its fields from its type, with their
conditions) and take the post for its action. An app draws its own markup and steps, and may ask for
the same check of some fields that *Next* does.

## Decisions

Taken 2026-12-22:

1. **An app may use every form,** as today: whoever may read the Delivery API may fetch any form by its
   key or alias and post it. (A form saying that apps may use it was offered and not chosen.) The docs
   say what follows: a form shown on a page that not everyone sees can still be fetched and sent, so an
   action that is for some people checks who is asking.

Settled from the code, told to the maintainer:

2. **The way in is the Delivery API,** `GET` and `POST forms/{key}`, for its allowed origins. Actions
   take no post from another origin themselves. `submit` in the answer names the address, so an app
   that follows it needs no change for that.
3. **The action is the one the form names** (stories `741`, `742`).
4. **Who is asking** is the member token the app sends, never a cookie, so that no other website can
   post as somebody signed in to this one.
5. **Steps are the app's.** It posts the names of the fields to check, where it posted a page's index;
   nothing is stored.
6. **The answer** is today's `{ ok, entryId }` and `422 { errors }`, with `redirectTo` where the action
   sends the visitor on, `message` only where it gives one, `entry.accept({ message })`, and what was
   intercepted in a preview or a workspace (story `725`). A form's own markup is given the message too,
   as `sent.message`.
7. **An app showing a workspace's site** (story `711`) is answered with that workspace's form, and its
   post is run there. An entry sent in a preview is the visit's temporary record (story `742`).
8. **What a form no longer has is gone from the answer:** pages, groups, columns, the button's words and
   the field types' descriptions. An app draws its own.
9. **A form only apps use** needs no markup (story `741`).

## Acceptance criteria

- [ ] The Delivery API answers a form by its key or alias: its fields in order, with their kinds,
      labels, help, choices, limits and conditions in the request's language, a visitor's own words
      where the form gives them, and `submit`. It is `no-store`, and says nothing of the action, the
      cap or approval. A choice's source is resolved, as today.
- [ ] A form over a type editors also use answers only the properties it names.
- [ ] An app's post is checked in full and run by the form's action, answering as decided; a post from
      an origin not allowed is refused, and so is one with no signed token, one for another form and a
      changed one. A cookie sent with it signs nobody in; a member token does.
- [ ] A check of named fields answers without storing anything.
- [ ] The spam guards and the upload rules apply to an app's post as to a page's.
- [ ] A post in a preview and from an app showing a workspace's site says what was intercepted, and
      leaves no entry among the live site's.
- [ ] A form picker's value expanded in the Delivery API is the form as above (story `749`).
- [ ] `crombolo generate --delivery` writes each form's fields as a type for an app, and
      `@crombolo/delivery-client` and `@crombolo/next-integration` read, check and send one with it.
- [ ] Both Harbourstone apps' enquiry forms are drawn and sent the new way.
- [ ] No command beyond `generate`: `crombolo forms show` (story `741`) says what a form asks.
- [ ] `docs/delivery-api.md`, `docs/forms.md` and the release notes, which list what an app has to
      change.
- [ ] Tests on SQLite and Postgres.
