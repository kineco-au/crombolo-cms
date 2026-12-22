# Forms: a submission goes the way an action's post does

**Status:** proposed · **Date:** 2026-12-22

Send a built-in form's submission through what a server action's post goes through, so that it
knows where it was posted from, is checked against the form the page drew, and has what it does
intercepted off the live site. It follows
[`actions-in-workspaces.md`](actions-in-workspaces.md), which lists the built-in forms under "Not
yet covered", and needs that proposal's second stage.

## The problem

A form made in the back office is posted to `POST /crombolo/forms/<key>`, not to an action
([`forms.md`](../forms.md), "Submitting"). That route knows nothing of workspaces or previews
(`submitFormRoute` in `packages/server/src/server.ts`): it reads Main's forms, Main's database and
the site's `handlers/`.

- **A preview's submission is real.** A form posted from a workspace's site, a workspace's preview
  or Main's preview of a draft stores an entry among the live site's, and queues its handlers: the
  email is sent, the address is posted to, and `saveAsContent` makes a page in Main, published if
  the form says so. [`workspaces.md`](../workspaces.md) says as much: "routes and server actions
  on a workspace's host write to Main, a form's entry included."
- **A changed form is checked against the old one.** A workspace holds its own copy of each form
  and draws it (stories `392`, `719`), but what a visitor sends goes to the node, which checks it
  against Main's. A field added in the workspace is not one Main's form has; one made mandatory
  there is not checked. The form and its checks are first seen working together after the merge.
- **A handler cannot be changed with its form.** The site's own handlers and its validator are
  code in `handlers/` at the site's root (story `503`), outside `components/`, where a workspace's
  copy ends. To be checked in the code: nothing in the docs says a workspace holds them.
- **Nothing a developer writes can make it safe.** An action's developer can wrap what it does in
  `interceptable`. A form's entry and its built-in handlers are Crombolo's own, with nowhere to
  wrap them.
- **Two ways to post, with two sets of rules.** An action has CSRF, a rate limit, a time limit and
  a signed result. A form has its own token, its spam guards and its own signed cookie. Each fix to
  one is a fix the other lacks.

## The proposal

**A submission says where it was posted from.**

- A form's token already travels with every post: an HMAC over the form's key and when it was
  drawn. It gains what the signed field of an action's form carries: the workspace that drew it,
  and whether that was a preview.
- An app that draws a form from the Delivery API gets its token there, made the same way, so an
  app showing a workspace's site (story `711`) says so without knowing it does.
- A post whose token names a workspace is taken by that workspace, never by whichever cookie the
  browser holds. One that is stopped or failing answers with an error, as an action's post does.

**It is checked against the form the page drew.**

- A post from a workspace is checked against the workspace's copy of the form: its fields, its
  conditions, its validation and its handlers.
- The site's validator runs as it does today, wherever the post came from. It is a check, and
  changes nothing.
- The spam guards, the timing guard and the upload rules run everywhere too, so a tester meets the
  refusals a visitor would.

**What a submission does is a list of operations, and each can be intercepted.**

| What a submission does | On the live site | Intercepted |
|---|---|---|
| Stores the entry | as today | not stored; listed as "Store an entry in Contact us" |
| Keeps an uploaded file | as today | not kept |
| `sendEmail` | queued, as today | not queued; listed with who it would go to and its subject |
| `sendToUrl` | queued, as today | not queued; listed with the address |
| `saveAsContent` | queued, as today | not queued; listed with the type and where it would go |
| A site's or a bundle's handler | queued, as today | not queued; listed by its name |

- The answer is the one the live site gives: the thank-you, or the redirect. The page then lists
  what was intercepted, as it does after an action's post.
- Handlers run on approval are never reached: an entry that was not stored cannot be approved.
- **The rule is the actions' rule,** `interceptIn`, with the same default: intercepted in a
  workspace and in any preview, never on the live site. A form can carry its own:

```ts
// components/forms/contactUs.form.ts
export const contactUs = form({
  name: 'Contact us',
  interceptIn: ({ preview, workspace }) => preview || (workspace !== undefined && workspace !== 'UAT'),
  // …
})
```

- **It is on unless a form says otherwise** (open decision 1). An action's operations are
  intercepted only where its developer asked, because nobody should change what a developer's code
  does without being asked. A form's entry and its built-in handlers are Crombolo's own
  operations, so Crombolo is the one to wrap them, and "side effects are next to never meant from a
  preview" holds for a form as much as for an action.

**A site's handlers go where a workspace can hold them** (open decision 3).

- `handlers/` moves under `components/`, so a workspace copies it, a handler is changed and merged
  with the form that names it, and a post from a workspace lists the workspace's handlers.
- A handler is given `fetch` and `sendEmail` by Crombolo, not from the globals. So an intercepted
  submission could run the handler with both recording, and list "Send to https://crm.example/leads"
  in place of the handler's name (open decision 4).

**A form may hand its submission to an action** (open decision 5).

```tsx
<Form form={model.value('contactForm')} action={contact.send} />
```

```ts
// components/actions/contact.ts
export const send = formAction<typeof contactUs>(async (entry, { site }) => {
  if (await isKnownCustomer(entry.values.email)) return redirect('/account')
  return entry.accept()   // stores it and queues its handlers, as a form without an action does
})
```

- The action is given the entry already checked and typed from the form's file, as a handler is,
  and decides what happens: accept it, answer with errors against fields, or go somewhere else.
- It runs in the request, where a handler runs later from the queue with retries. A handler stays
  the place for work that may be retried; an action is for what decides the answer.
- It is an action like any other: in `components/actions/`, held by a workspace, listed in the
  Actions tree, and wrapped in `interceptable` or not as its developer chooses. `entry.accept()`
  is intercepted by the form's own rule either way.

**On the command line.** `crombolo forms try <alias> field=value …` sends a submission as a preview
would and prints what it would do. Nothing is stored or sent.

## Pitfalls

1. **Previews stop writing at the upgrade.** A site that tests its contact form on a workspace's
   site, and looks for the entry in the Inbox, no longer finds one. The release notes have to say
   so, and say how to turn it back on.
2. **A workspace used for acceptance testing** wants real entries and real email to a test
   address. The rule allows it, form by form, but someone has to write it.
3. **Nothing kept means nothing to review.** An editor cannot open the entry a test made, see how
   its e-mail reads or approve it. The list on the page is all there is (alternatives, "Kept, and
   marked as a test").
4. **An e-mail's look cannot be checked.** The list says an e-mail would be sent and to whom. It
   does not render the template. A link from the list to the e-mail as it would look is possible,
   and is not proposed here.
5. **The token grows.** It is signed while a page renders, where nothing can be awaited, and is
   checked against a time window. Adding to it must not break a form left open across an upgrade:
   a token without the new parts has to read as the live site's.
6. **A cached page.** A page drawn for the live site and served from a cache carries a live token.
   A preview is not cached; a workspace's site has to be checked.
7. **Two pipelines until one is removed.** Keeping `/crombolo/forms/<key>` for apps and browsers
   with pages left open means the form's own route stays, now calling into what an action's post
   uses. It is one more path to keep right, not one fewer, until the old token is gone.
8. **A handler that moves.** `handlers/` was put at the site's root three weeks ago (story `503`),
   with its checks, its place in a change and its docs. Moving it is an upgrade for every site that
   wrote one.
9. **A bundle's handler** runs in the bundle's own process. It is listed by name and never run
   when intercepted, so what it would do is not shown.
10. **Spam.** An intercepted submission judged to be spam stores nothing either, so the flagged
    entry a site uses to tune its guards is not there to look at.
11. **`saveAsContent` where the rule says real.** In a workspace, the page it makes belongs in the
    workspace's copy, as an action's content write does, and merges with it. In Main's preview it
    is made in Main.

## Alternatives considered

- **Kept, and marked as a test.** A submission off the live site is stored with a state of its
  own, left out of the Inbox's counts and its exports, and its handlers are not run. An editor can
  open it and see what was captured. It keeps what testers typed among the site's entries, and
  needs a migration, a filter in every list and a way to clear them.
- **Off unless a form asks,** as an action's operations are. Nothing changes at the upgrade, and
  nearly every form stays real from a preview, since the person who sets a form up is rarely the
  one who would think to ask.
- **Refused in a preview.** A post off the live site answers "This form is not sent from a
  preview." Small, and what an extension's routes already do (story `459`). The thank-you, the
  redirect and the errors a visitor would meet are then never seen before the merge.
- **A setting for previews,** naming a test mailbox and a test address for every handler. Real
  e-mail can be read as it will look. Each site has to set it up, and entries are still stored.
- **Every form becomes an action,** written out in `components/actions/` when the form is made.
  One mechanism and nothing built in. The designer would then be editing code that a developer may
  have changed, and a form's handlers, retries and approval would have to be rebuilt as code in
  each site.
- **Leave it,** and say in the docs that a preview's form is real.

## Pros and cons

For:

- A form can be tried in a preview without an entry, an e-mail or a page appearing on the live
  site.
- A form changed in a workspace is checked as it was drawn, and its handlers change with it.
- A form and an action answer to one rule about where things really happen, shown in one list.
- A developer who needs more than handlers has a typed way in, without giving up the designer,
  the checks or the entries.

Against:

- What a preview's form does changes at the upgrade, for every site, without anyone asking.
- An intercepted submission leaves nothing behind to review.
- A decision three weeks old, where handlers live, is reversed.
- It waits on the second stage of the actions proposal.

## Recommendation

Accept it in three stages, each useful alone:

1. **A submission knows where it came from, and is intercepted off the live site.** The token, the
   rule, the list and the command. Needs the actions proposal's second stage.
2. **A workspace's form is checked against the workspace's copy,** and the site's handlers and
   validator move where a workspace holds them.
3. **A form may hand its submission to an action.**

## Open decisions

1. **The default:** intercepted off the live site unless a form says otherwise (proposed); or real
   unless a form asks, as an action's operations are.
2. **Where the rule is written:** in the form's file (proposed), so it is reviewed and merged with
   the form; or also in the designer, for someone without Code.
3. **Where the site's handlers live:** under `components/` (proposed); or left in `handlers/`,
   which a workspace then copies as well; or left as they are, a post from a workspace listing
   Main's.
4. **A site's handler when intercepted:** listed by its name (proposed, and the only choice for a
   bundle's); or run with its `fetch` and `sendEmail` recording, to list what it would send.
5. **A form's action:** `action` on `<Form>` (proposed), so a page chooses; or named in the form's
   file, so every page that shows the form gets it.
6. **Spam off the live site:** nothing stored, as any intercepted submission (proposed); or the
   flagged entry kept, so the guards can be tuned from a preview.
7. **Screens and words:** the list on the page is the actions'; the designer saying that a form
   has a rule of its own is new. Needs a design board.

## Outline of the work

Stage one:

1. The token carries the workspace and whether it was a preview; a token from before reads as the
   live site's. The Delivery API's `forms/{key}` makes it the same way.
2. `submitForm` takes where the post came from and the rule, and with it stores nothing, keeps no
   upload and queues nothing, answering as it would have.
3. What each built-in handler lists of itself, and the list on the page after the redirect.
4. `interceptIn` in a form's file, in the model and in `crombolo types check`; the designer shows
   that a form has one.
5. `crombolo forms try`.
6. Tests on both databases of each row of the table, for a workspace's site, its preview and
   Main's preview; a browser test of a form sent from a preview.

Stage two:

7. A post from a workspace is checked against the workspace's copy of the form, by the node.
8. The site's handlers and validator under `components/`: the checks of story `503`, the move at
   an upgrade, a change that carries them, and a workspace's copy.

Stage three:

9. `formAction`, `entry.accept()` and `action` on `<Form>`, typed from the form's file.
10. [`forms.md`](../forms.md), [`workspaces.md`](../workspaces.md),
    [`rendering.md`](../rendering.md), [`delivery-api.md`](../delivery-api.md) and the release
    notes, with what an operator must do.
