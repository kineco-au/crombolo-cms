# 748 — A separate app draws and posts a form

**Epic:** J — Forms · **Priority:** should · **Size:** M · **Release:** the one after 0.108.0
**Depends on:** 742

## Story

As a developer of an app on another site, I want to draw a form from the Delivery API and post it
back, so that a headless site has forms as it does today.

## Context

From the proposal
[`forms-through-actions.md`](../../proposals/forms-through-actions.md), rewritten and accepted
2026-12-23: a form is a type, a template and an action.
action.

Today an app reads `forms/{key}` from the Delivery API, which hands it the fields and a token,
and posts to `/crombolo/forms/<key>` with the Delivery API's CORS origins
([`delivery-api.md`](../../delivery-api.md), "Forms"). An action has no way in from another origin.
The Delivery API would serve a form's type (its properties as fields, with `showWhen`) and take the
post for the form's action. An app has no template, so it draws its own layout and steps, and may
ask for the same check of some fields that `<Form>`'s *Next* does.

## Decisions

Open, each to be asked on its own when this story is planned:

1. **The way in:** the Delivery API takes the post and runs the form's action (proposed); or
   actions take posts from the Delivery API's origins generally.
2. **Which action:** the one named on the form's type for apps (proposed), since no page chose
   one; or the default action only.
3. **An app showing a workspace's site** (story `711`): the post says so as its fields did, and is
   run by that workspace.
4. **The answer's shape:** today's `{ ok, message, entryId }` and `422 { errors }` kept
   (proposed).

## Acceptance criteria

- [ ] The Delivery API answers a form's type by key: its fields, their kinds, captions, choices and
      conditions, in the request's language, and what to post where.
- [ ] An app's post is checked in full and run by the form's action, answering as today; a post
      from an origin not allowed is refused.
- [ ] A check of named fields answers without storing anything.
- [ ] The spam guards apply to an app's post as to a page's.
- [ ] `crombolo generate --delivery` writes a form's type for an app.
- [ ] A test of an app's post accepted, refused and from a workspace's site.
- [ ] `docs/delivery-api.md`, `docs/forms.md` and the release notes.
- [ ] Tests on SQLite and Postgres.
