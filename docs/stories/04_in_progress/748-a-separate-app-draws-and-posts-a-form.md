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

- [x] The Delivery API answers a form by its key or alias: its fields in order, with their kinds,
      labels, help, choices, limits and conditions in the request's language, a visitor's own words
      where the form gives them, and `submit`. It is `no-store`, and says nothing of the action, the
      cap or approval. A choice's source is resolved, as today.
- [x] A form over a type editors also use answers only the properties it names.
- [x] An app's post is checked in full and run by the form's action, answering as decided; a post from
      an origin not allowed is refused, and so is one with no signed token, one for another form and a
      changed one. A cookie sent with it signs nobody in; a member token does.
- [x] A check of named fields answers without storing anything.
- [x] The spam guards and the upload rules apply to an app's post as to a page's.
- [x] A post in a preview and from an app showing a workspace's site says what was intercepted, and
      leaves no entry among the live site's.
- [x] A form picker's value expanded in the Delivery API is the form as above (story `749`).
- [x] `crombolo generate --delivery` writes each form's fields as a type for an app, and
      `@crombolo/delivery-client` and `@crombolo/next-integration` read, check and send one with it.
- [x] Both Harbourstone apps' enquiry forms are drawn and sent the new way.
- [x] No command beyond `generate`: `crombolo forms show` (story `741`) says what a form asks.
- [x] `docs/delivery-api.md`, `docs/forms.md` and the release notes, which list what an app has to
      change.
- [x] Tests on SQLite. Postgres is run by CI on the push to `main`.

## Implementation

Described in [`delivery-api.md`](../../delivery-api.md#forms) and
[`forms.md`](../../forms.md#from-an-app-on-another-site-story-748). Where it is:

- **`packages/server/src/app-forms.ts`**: `createAppForms`, the Delivery API's `forms` port: a form by key or
  alias, signed for an app, and its post handed to `runPost` (`server.ts`), which is what is left of
  `postToAction` once it has read where a page's form was drawn. So it is `runPosted`, through the actions'
  route, in Main, on the node for a workspace or in its process.
- **`siteFormNamed(forms, keyOrAlias)`** (`packages/core/src/site-forms.ts`): the one function that finds a form
  by either, for the address and for a picker's value.
- **`packages/api-delivery/src/forms.ts`**: `apiSiteForm`, the answer, beside `apiForm`, the older forms'.
  `formValue` in `output.ts` is a picker's. `mayPost` in `cors.ts` refuses another origin's post.
- **`workspaceSites.formsOf`**: what the forms of a workspace's site say. Where its views are its process's, the
  process answers with them (`siteForms` on its answer to `views`).
- **`entry.accept({ message })`** goes with the entry to where it is kept (`PostEntries.keep`), so it comes back
  from a workspace's process; `entriesOfPost(…).accepted()` has it and the entry's key.
- **`@crombolo/delivery-client`**: `ApiForm`, `FormResult`, `checkForm`, `sendForm`; `generateDeliveryTypes`' `forms`.
- **`tests/app-forms.test.ts`**, and more in `delivery-types.test.ts`, `next-integration.test.ts`, `cli.test.ts` and
  `harbourstone-next-visit-reads.test.ts`. No migration.

What a reader would not expect:

- **An app's signed field says so,** by `instance: 0` (`APP_FORM_INSTANCE`). It is refused at `/crombolo/actions`, which
  reads cookies, and a page's is refused by the Delivery API. It is also how the actions' route knows to
  answer with `entryId` and `redirectTo`.
- **Every cookie is left out,** a tester's visit too, so each entry an app sends off the live site begins a visit
  of its own, and a cap counts none of the visit's.
- **A form with no markup of its own says "Thank you"** whatever message its action gives, as story `741` has it.
- **One judged spam always has an `entryId`,** as it is kept. An action that accepts nothing answers an app
  without one, and one with a `message` or `redirectTo` says that it ran, as `redirectTo` did already.
- **The client posts to the address it reads from,** not to `submit.action`: a form may have come back through a
  browser, and the API key goes with the post.
- **`Crombolo-Workspace-Link` is among the headers a pre-flight allows,** and a pre-flight to a workspace's host is
  answered without its link, which a browser does not send with one. Until now no app in a browser could show a
  workspace from another origin.
- **The Delivery API answers a form to a preview token,** which it refused with 401 until now.
- **A workspace whose views cannot be read has no forms here,** which is logged.
- **Harbourstone's Next.js app sends its form through its own route handler,** and its single-page app straight to the
  site. The words each form's file held, its button, placeholder and first choice, are the apps' now.

For the stories after it:

- **`749`**: `formValue` takes a picker's value as text; `siteFormNamed` is what to find its form with. In
  `sites/harbourstone-next/components/content-types/contactPage.tsx` the form is drawn by name where the
  picker has a value, as a picker does not hand a component over yet.
- **`752`**: `older`, `olderNamed` and `types` in `app-forms.ts`, `apiForm`, and `ctx.form` in `output.ts` go.
- **`754`**: a cookie an action sets does not reach an app, nor whoever a website had send its form.
