# 746 — What a submission does is code: an e-mail, an address, a page, a job

**Epic:** J — Forms · **Priority:** must · **Size:** M · **Release:** 0.109.0
**Depends on:** 742

## Story

As a developer, I want to send an e-mail, post to an address and make a page from a form's action
with one call each, so that what the built-in handlers did needs no handler.

## Context

From the proposal
[`forms-through-actions.md`](../../proposals/forms-through-actions.md), rewritten and accepted
2026-12-22: a form is a component over a type and an action.

Three handlers do this for a form today (`sendEmail`, `sendToUrl`, `saveAsContent`,
[`forms.md`](../../forms.md), "Handlers"). An action has no way to send an e-mail through Crombolo:
its developer brings a mail library, though the site has a provider set up for resets and
invitations ([`configuration.md`](../../configuration.md), "E-mail"). Making a page is there already,
`site().content.create`, intercepted in a wrapped action.

## Decisions

Taken 2026-12-22, the first two asked on their own:

1. **On `site()`, for any action, route, job or event handler:**

   ```ts
   await site().email.send({ to, subject, entry })                          // the plain list
   await site().email.send({ to, subject, template: 'emails/receipt', props: { order } })
   await site().http.post('https://crm.example/leads', entry.values)
   ```

   `site().email.send` takes what the handler took (`cc`, `bcc`, `replyTo`, `from`, `body`), goes
   through the site's provider, and answers a refusal saying so where none is set up.
   `site().http.post` tells a service something; asking one something stays `fetch`.
2. **Sent in the background,** and tried again as a form's handlers are: five times, 1, 5, 15 and 60
   minutes apart, a 4xx not tried again. Nothing leaves until the action or route has answered
   without refusing or throwing, or the job has finished, so a refused form sends nothing and a job
   that is tried again sends once. A final failure is in Background jobs.

Settled from the code, told to the maintainer:

3. **Both are held back off the live site** with nothing to wrap, as storing an entry is (story
   `742`), under the site's `interceptIn`: listed on the card, the e-mail seen as it would look
   (story `733`).
4. **An e-mail's template and its plain list** are as today, a template given `props` where there is
   no entry. A sensitive answer is left out unless `includeSensitive: true`, a password always.
5. **An entry given to `site().http.post`** is sent as `sendToUrl` sends one now: the form, the
   entry's id, when it was sent and its answers, sensitive ones left out unless asked for.
6. **Tokens** are the action's to read from the environment. The handlers' secret headers, and the
   rule on private addresses for an address typed in the designer, go with the handlers (story
   `752`), an address in code being able to reach anything already.
7. **A page from an entry** is `site().content.create`, with no map where the property aliases are
   the same.

## Acceptance criteria

- [x] `site().email.send` sends through the site's provider from an action, a route, a job and an
      event handler: with a template, with a body, and with an entry's plain list, uploads attached
      when asked. With no provider it answers a refusal that says what to set.
- [x] `site().http.post` sends JSON, or an entry in today's shape, with the headers given.
- [x] Neither sends when the action refuses, throws or runs out of time; a job that fails after the
      call and is tried again sends once; a test of each.
- [x] A failure is tried again as decided, a 4xx is not, and the last one is in Background jobs, where
      it can be run again.
- [x] Off the live site each is listed and not sent, from a wrapped action and an unwrapped one, the
      e-mail seen as it would look; with an `interceptIn` that performs in a workspace each is sent.
- [x] A sensitive answer is in no e-mail and no post unless asked for, and a password never is.
- [x] A page made from an entry with `site().content.create`, published when asked; a worked example
      in the docs.
- [x] `crombolo components intercept` lists each with what it would send.
- [x] A page's render that calls either is refused, as for any write.
- [x] `docs/forms.md`, `docs/rendering.md`, `docs/configuration.md` and the release notes.
- [ ] Tests on SQLite and Postgres. (SQLite run here; Postgres is CI's.)

## Implementation

Described in [`forms.md`](../../forms.md), "What a submission does". Where it is:

- **`packages/render/src/site-sends.ts`**: `site().email` and `site().http` as the site's code calls them, in the
  node and in a workspace's process alike: the checks, the entry laid out with what is left out, the
  template drawn, whether to intercept. `sayEntry` is how an entry says what its fields are to a call that sends it.
- **`packages/server/src/held-sends.ts`**: `HeldSends`, the one scope for an action, a route, a job and an event
  handler: what was asked for, let go by `end(true)` or dropped by `end(false)`, the first of them alone.
- **`packages/server/src/site-sends.ts`**: the node's side, `createSendsPort`, and `sendsOwner`, the two jobs that send.
- **`form-posts.ts`** `settlingPost` ends a post's entry and its sends together, for `actions.ts` and `intercept.ts`;
  **`routes.ts`** through `sendsOfRoute`; **`owner-jobs.ts`** as a job succeeds.
- **`workspace-services.ts`** carries a process's calls to the node, uploads by their bytes, which holds them in its own post.
- **`tests/site-sends.test.ts`, `site-sends.types.tsx`**, and cases in `form-actions-tried.test.ts` and
  `action-interceptions.test.ts`. No migration: they are rows of `job`.

What a reader would not expect:

- **A runner of their own.** The site's jobs run one at a time on a node, so an hour's import would have held
  back every receipt. `crombolo:sends` is claimed by a second `createJobRunner` over the same table.
- **A job's sends are queued in the transaction that marks it done,** so a crash between the two cannot send twice.
- **The error kept is the status alone.** A provider's answer often quotes the address it refused. `EmailResult`
  has a `status` for this.
- **A template that fails is refused as it is asked for,** where a form's handler tries it again: it is drawn
  then, so that its props need not survive being stored.
- **What is intercepted is listed as the post ends,** not as it is called, since one that refuses would have sent nothing.
- **A list of jobs no longer reads their payloads,** which may now hold files.

For the stories after it:

- **`745`**: what runs on approval has no post, so give it a `HeldSends` of its own and an entry that `sayEntry` has marked, by
  `entrySent` (`site-entries.ts`) without `ofPost`.
- **`752`**: `entryList` and `entryJson` do what `plainSummary` and `sendToUrl` did. `EmailProps.form` is a
  `SchemaForm` made from the entry's fields (`formOf`), for templates written for the old forms.
