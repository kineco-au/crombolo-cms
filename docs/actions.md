# Server actions

A server action is a function of your site's own that a page's form calls. It is a file in
`components/actions/`: write a function, name it in a form, and it runs on the server when the form
is sent. A form works with no JavaScript, and the page says what came back.

An action is code, so a workspace holds its own copy of it, and it changes with the page that uses
it. And because an action may send an e-mail or take a payment, you can wrap what it does, so that
trying it in a preview or a workspace shows what you wrapped, and does none of that.

In the back office, changing one needs the Code permission, which reaches the site's routes and
middleware too: [`permissions.md`](permissions.md#what-code-reaches). A program that calls the site, and not a form,
is answered by a [route](rendering.md#route-handlers).

The template that draws the form is in [`rendering.md`](rendering.md) and
[`writing-components.md`](writing-components.md). The examples that begin with a file's name are
written into a site, type-checked and run by `tests/docs-actions.test.ts`.

- [Writing an action](#writing-an-action)
- [Changing one in a workspace](#changing-one-in-a-workspace)
- [Performed only on the live site](#performed-only-on-the-live-site): one operation
- [A whole action, and its scratch store](#a-whole-action-and-its-scratch-store)
- [Following a journey](#following-a-journey): registering, signing in, a reset
- [A record of your own](#a-record-of-your-own)
- [Where to intercept: a rule of your own](#where-to-intercept-a-rule-of-your-own)
- [Seeing what each action has intercepted](#seeing-what-each-action-has-intercepted)
- [Trying an action](#trying-an-action): in a test, or from the command line
- [What is never intercepted](#what-is-never-intercepted)

## Writing an action

```sh
crombolo components new actions/profile --workspace "My changes" --new
crombolo workspace publish "My changes" --yes
```

This writes `components/actions/profile.ts` with a working action in it, `send`, as **New action**
does on the Actions row of Components in the back office. Changed to save a member's name:

```ts
// components/actions/profile.ts
import { type ActionContext, Outcome, ok } from '@crombolo/crombolo/routes'

export async function save(form: FormData, { site, member }: ActionContext) {
  const me = await member()
  if (!me) return Outcome.unauthorized('Sign in to change your details.')
  const name = String(form.get('name') ?? '').trim()
  if (!name) return Outcome.unprocessableContent([{ field: 'name', message: 'Enter a name.' }])
  const saved = await site().members.update(me.key, { name })
  return saved.isOk() ? ok({ name }) : saved
}
```

A template imports it by its path and gives it to a form. The form posts with no JavaScript, and
`actionState()` reads what the action answered on the page the post returns to:

```tsx
// components/content-types/profilePage.tsx
import { actionState, type PageProps } from '@crombolo/crombolo'
import * as profile from '../actions/profile.ts'
import type { profilePage } from './profilePage.type.ts'

export default function ProfilePage({ model, member }: PageProps<typeof profilePage>) {
  const sent = actionState(profile.save)
  return (
    <main>
      <h1>{model.name}</h1>
      <form action={profile.save}>
        <label for="name">Name</label>
        <input id="name" name="name" value={sent?.values?.name ?? member?.name ?? ''} />
        {sent?.errors?.map((error) => <p role="alert">{error.message}</p>)}
        {sent?.message ? <p role="alert">{sent.message}</p> : null}
        <button>Save</button>
      </form>
      {sent?.ok ? <p>Saved.</p> : null}
    </main>
  )
}
```

- **What it is given:** the form's `FormData`, and a context: `site()`, the site's services as
  whoever posted; `member()`, which answers the signed-in member or `undefined`; `url`, `cookies`,
  `setCookie()` and `signal`, as a [route handler's](rendering.md#route-handlers); and `preview` and
  `workspace` ([Where it was posted from](#where-it-was-posted-from)).
- **What it answers:** `ok(value)`; an `Outcome`, which refuses; or a `Response`, sent as it is.
  `redirect()` and `notFound()` work as in a page.
- **`actionState(fn)`** is `undefined` on an ordinary visit and
  `{ ok, value?, status?, message?, errors?, values? }` after a post. `errors` are the
  `{ field, message }` of an `unprocessableContent`, `message` what the refusal says where it says
  anything, and `values` what was typed, after a refusal alone, so the form can be shown again: files,
  and fields named like a password, are left out. It is read once, and reading it makes the page
  private.
- **What it may write** is what `site()` lets whoever is asking write
  ([server code](rendering.md#server-code)): a member's own record, as far as their type's
  `memberCanEdit` goes, and pages as the API user `content.actAs` names. Anyone can post to an
  action, so check what it is sent.

A save is picked up with no restart. `crombolo components check` says what is wrong with an action
before a visitor finds out, naming the file.

### After the answer

What the visitor need not wait for goes in `after()` (story 772), which runs it once the answer has been
sent:

```ts
import { after } from '@crombolo/crombolo/server'

export async function save(form: FormData, { site, member }: ActionContext) {
  // …
  after(() => search.update(me.key))
  return ok({ name })
}
```

It runs whatever the action answered, a refusal too. It is not a job: it runs once, and is lost where it
throws, overruns or the server stops first. So an e-mail that must be sent is sent from the action itself, with
`site().email.send`, which is queued and tried again. In a workspace or a preview what it wraps is intercepted as
the action's is, and logged, but not listed on the page. The rest is in
[After the answer is sent](rendering.md#after-the-answer-is-sent).

### Which functions are actions

- **Every export of a module under `components/actions/` is an action,** its id the
  module's path there and the export's name: `components/actions/profile.ts`'s `save`
  is `profile.save`, and `components/actions/shop/cart.ts`'s `add` is `shop/cart.add`,
  posted to at `/crombolo/actions/shop/cart.add`. A folder or module name holds letters,
  digits, `-` and `_`, never a dot. `dispose` is no action (below), and nor is what
  [`onApproved` or `onRejected`](forms.md#what-runs-when-an-entry-is-decided-story-745) made, which has an id to be
  tried by and no address. Nothing lists them:
  the config has no `actions`, and there is no `#actions/*` import.
- **Only there.** A function from anywhere else given to `<form action>`, `formAction`,
  `actionState()` or an island fails the render, naming the folder; `crombolo components
  check` refuses a folder named `actions` deeper in the tree. What actions share goes in a module
  elsewhere under `components/`, such as `components/lib/mail.ts`.
- **Loaded with the views.** Each generation of the views ([A changed view, without a
  restart](rendering.md#a-changed-view-without-a-restart)) loads its own actions, so a page and the
  action it posts to always change together, on every node. An export that is not a
  function, a name with a dot, two modules answering one id (`cart.ts` and `cart.tsx`), one
  function exported as two actions, or a module that does not load, keeps the generation
  from being taken: the views before it keep serving, the log and `/health` say why, and
  `crombolo components check` names the file. On the first generation, at a start, the
  start fails, naming it. A bundle install counts an action as code, as it does a template.
- **A post runs the current code.** A visitor whose page came before a change posts to the
  action as it is now, on whichever node answers: actions should refuse input they do not
  expect. An id that is gone, after its module was moved or renamed, answers 404, as an
  action that never existed does.
- **A form's action.** One made with `formAction`, from `@crombolo/crombolo/server`, is given a form's
  entry already checked, and runs only for a post of a [form](forms.md#sending-a-form-to-its-action-story-742)
  that names it: given to `<form action>` or an island it fails the render.
- **Keep nothing between calls.** A module is imported again with each generation, and the
  one before stays loaded until the process exits, so code at its top level runs again
  with every change. Start nothing there: open what an action needs inside it. `crombolo
  components check`, the start and every generation warn, naming the file and line, of a
  timer, a listener or a connection started at a module's top level; a warning never
  refuses. A module that must start something exports `dispose()`, called when its
  generation stops serving or the node stops; an error in it is logged and changes nothing
  else. A generation that is returned to, after a change is reverted, is not loaded again:
  what its `dispose()` stopped stays stopped. Running actions in workers of their own,
  which would unload them, is proposed for after 1.0
  ([`actions-in-workers.md`](proposals/actions-in-workers.md)).

### The post, and its answer

- **The form.** `<form action={fn}>` renders `method="post"
  action="/crombolo/actions/{id}"` and two hidden fields: `__return`, the page's
  own path, and `__antiforgery`, the member's token while one is signed in; a page a
  workspace or a preview draws adds a third, `__place` (story 724), and a
  [form as a component](forms.md#a-form-as-a-component-story-741) its own, `__form`. All are
  taken out before the action sees the form. `<button formAction={fn}>`
  posts the same form to another action, but for a form as a component, which is sent to the one
  it names and is refused by any other.
- **The post** runs through route handlers' pipeline: CSRF, the rate limit, the
  time limit and the signal ([Route handlers](rendering.md#route-handlers)). Inside it,
  `cookies()`, `headers()`, `site()` and navigation work as in a page, and
  `redirect()` sends the visitor on.
- **The answer.** Success is a 303 back to `__return` (a path on this site, else
  `/`); an `Outcome` is a 303 back too. The result travels in a signed cookie
  for a minute, for `actionState()` to read.
- **Nothing to revalidate.** The server keeps no copy of a page, and a post waits
  for the published cache to rebuild, so the page an action returns to is
  current on the node that answered; another behind the load balancer has it
  once it polls. A CDN's copies are purged by the publish webhook
  ([`operations.md`](operations.md), "Purging on publish").
- **Where:** on `all` and `web` nodes, never on an `api` node.

### From an island

Pass the action as a prop. It travels as `{"$action": "profile.save"}`, and the browser makes it a
function again that posts the form (or an object of fields) asking for JSON, sends the member's
token, and resolves to a `Result`; a redirect navigates. It works with React 19's `<form action>`
and `useActionState`.

- **Typed** as `ClientAction<typeof profile.save>`, from `@crombolo/crombolo/client` (or
  `@crombolo/common`), which a client module may import. It may import an action
  module for its types alone (`import type`), never its code, which the islands' build
  and `crombolo components check` refuse.
- **An `<Island>` mount module** calls `reviveActions(props)` from the same to get the same.
- **An action taking its `context` as well** is passed as `clientAction(profile.save)`, which types
  it as the browser calls it.
- **In a workspace** the island is built from the workspace's components, and its call runs the
  workspace's action (story 755).

### Where it was posted from

An action's context has `preview`, true when the form was drawn for someone looking at a draft, in
Main's preview or a workspace's, and `workspace`, the name of the workspace whose page drew it, or
`undefined` in Main (story 724). The live site is `preview: false` with no workspace. They are for
the rare action that has to branch; one that should not send or save anything off the live site is
better [wrapped](#performed-only-on-the-live-site).

```ts
// components/actions/feedback.ts
import { type ActionContext, ok } from '@crombolo/crombolo/routes'

export async function send(_form: FormData, { preview, workspace }: ActionContext) {
  const tried = preview || workspace !== undefined
  return ok({ says: tried ? 'Thanks. This was a test.' : 'Thanks.' })
}
```

## Changing one in a workspace

A workspace holds its own copy of the site's actions, so a field added to a form and to the action
that reads it are changed, tried and published together (stories 722 to 724).

1. **Open one:** `crombolo workspace open "Spring sale"`, or **+** beside Workspaces in the back office.
2. **Change the action and its form there.** With the workspace chosen, Components → Actions lists its
   modules, and a save changes the workspace's copy alone. `crombolo components new actions/<name>
   --workspace "Spring sale"` writes a new one into it. A module it has not changed follows Main's, and
   folders of actions are made in Main, which takes them whatever it asks of other changes.
3. **Try it on the workspace's site,** *Open at its address* in the workspace menu, or in a page's
   preview. A form drawn there posts to the workspace's action. The live site keeps its own.
4. **See what a publish would bring:** `crombolo workspace publish "Spring sale" --dry-run`, or the publish
   view, lists actions first, under Actions, as anyone can post to them.
5. **Publish it:** `crombolo workspace publish "Spring sale" --yes`, or *Publish*. The live site
   runs the new action with no restart.

- **It merges by line,** as any component does, and what both changed on one line is a conflict to
  settle. It is refused, with nothing written and the file named, where Main's actions would not
  load after it, or a component still imports one it removes.
- **Publishing one needs the Code permission.** Where a workflow covers *Types and code*
  ([`workflows.md`](workflows.md)), a workspace that changed an action is not published: it is sent for
  approval, *Send for approval* or `crombolo workspace send`, and its last approval publishes it. A
  workflow covering only pages lets an action ride along.
- **A post never falls back to Main's action.** A workspace that cannot answer says so, naming
  itself (503). How a post finds its workspace, who may post and what is audited are in
  [`workspaces.md`](workspaces.md) ("Posts to its actions").

### What it writes there

An action that is not wrapped does what it does, wherever it is posted from. A route
([`rendering.md`](rendering.md#route-handlers)) called on a workspace's site or in its preview
follows the same table:

| What it does | From a workspace's site or preview | From Main's preview |
|---|---|---|
| Makes, changes, publishes or deletes a page, through `site().content` | One of the workspace's changes: nothing of Main's moves | Real |
| Registers or changes a member, through `site().members` | Real | Real |
| Stores an entry, through `site().entries` | A [temporary record](#a-whole-action-and-its-scratch-store) of the visit | The same |
| Sends an email or posts to an address, through `site().email` and `site().http` | Listed, not sent | The same |
| Calls an extension's function, through `site().extension()` | Listed, not run | The same |
| Queues a job | Real, in the place it was queued from | The same |
| Changes the cart | Real; its checkout makes a [temporary order](commerce.md#checking-out-off-the-live-site) | The same |
| Writes the site's own tables, sends an email or calls another service with code of its own | Real | Real |

A workspace waiting for approval, or holding a staged change, refuses the page writes. A
member or a page a tester's visit made is changed in the visit's store, wrapped or not
([Following a journey](#following-a-journey)). The rest of this guide is how a developer has the real
ones intercepted instead.

## Performed only on the live site

`interceptable(does, run, options?)`, from `@crombolo/crombolo/server`, wraps one operation of
the site's own, a call to a mail or payment service or a write to another database, so that it
is performed on the live site and intercepted everywhere else (story 725). Nothing is
intercepted unless it is wrapped.

```ts
// components/lib/mail.ts
import { interceptable } from '@crombolo/crombolo/server'

export function sendMail(to: string, subject: string, text: string) {
  return interceptable(
    'Send an email',
    async () => {
      const answer = await fetch('https://mail.example/messages', {
        method: 'POST',
        headers: { authorization: `Bearer ${process.env.MAIL_KEY}` },
        body: JSON.stringify({ to, subject, text }),
      })
      if (!answer.ok) throw new Error(`The mail service answered ${answer.status}.`)
      return (await answer.json()) as { id: string }
    },
    { shows: { to, subject }, whenIntercepted: () => ({ id: 'intercepted' }) },
  )
}
```

Wrapped once, where it is made, it is safe in every action, route, template, job and event handler
that calls it.

| Posted from, or rendered on | `preview` | `workspace` | A wrapped operation |
|---|---|---|---|
| The live site | `false` | none | performed |
| Main's preview of a draft, an editor's or through a [preview link](rendering.md#preview) | `true` | none | intercepted |
| A workspace's site | `false` | its name | intercepted |
| A workspace's preview | `true` | its name | intercepted |

- **Performed,** it calls `run` and answers what `run` answers, always as a promise: `await` it.
- **Intercepted,** `run` is not called. `does` is listed with what `options.shows`, and the answer
  is `options.whenIntercepted({ preview, workspace, scratch })`, or `undefined` without one
  (`scratch`: [below](#a-record-of-your-own)). The types
  require `whenIntercepted` where `run` answers something, so code that reads a result always
  has one, of the same type. It is the developer's guess at what the service answers: a post
  that intercepts shows the path where everything succeeds.
- **Where it is** comes from the request being answered, or the job being run, as `site()`'s
  services do, never from an argument: one in a helper makes every action that calls the helper
  safe, with no change to them.
- **Wherever there is a request:** an action, a route handler, middleware, a page's template,
  and a content event a request set off. An action's place is its form's signed field
  (`__place`, story 724); a route's, middleware's and a page's are where the request was made: a
  workspace's site or its preview, or Main's preview, an editor previewing a draft or a browser
  that used a preview link (story 738), as middleware's `preview` says. A route a bundle declares, a
  staff screen's route and anything with no request and no job perform.
- **A page's render** is at its request's place: a template, a component it draws, an island's
  server render and a deferred part fetched for the page. A workspace's own templates render in
  its process, which is told the place and answers what it intercepted beside the page. A page
  whose render intercepted anything has the card in it, as a post's page does, and is never
  kept or shared: it is answered `private, no-store`, with no ETag. One that answers with a
  redirect carries the cookie. On the live site a render is as it was. A page that a post
  returned to, and that intercepted something itself, shows one card listing both.
- **A job takes the place of the post that queued it:** it is queued with that post's `preview`
  and `workspace` (`job.preview`, `job.workspace`, migration 154), as is a job another job queues,
  and what it wraps is intercepted as it would have been in the post. A content event's handler
  runs as such a job, in the place of the request whose change raised it. A job queued on the
  live site, by a schedule or by nothing, performs.
- **The list after a post.** The page a post returns to lists each `does` with what it
  `shows`, text as it is and anything else as JSON, under "Intercepted, not performed", in a
  card at the bottom right that closes with its own button and needs no script. Only whoever
  posted sees it: the list travels in a signed cookie, `crombolo-intercepted`, for a minute,
  is shown on the next page drawn and is gone after. It is not stored. An island's call is
  answered with `intercepted` beside its result, and the card is shown in the page; a route
  that answers with a redirect carries the cookie as an action does, and one that answers with
  a page has the card in it.
- **One info line for each,** in the `crombolo.intercepted` log: `Intercepted "Send an email"
  in the workspace "Spring sale", from the action notes.send`, naming the workspace or the
  preview, the action, route, middleware, page (`the page /home`), deferred part, job or event
  handler, and what it `does`. Never what
  it `shows`, which may be someone's address. One a workspace's own process intercepts is
  logged by the node that took the post.
- **An action that wraps nothing** performs everything, in a preview and a workspace as on the live
  site ([What it writes there](#what-it-writes-there)). Where a wrapped one is intercepted can be
  replaced ([below](#where-to-intercept-a-rule-of-your-own)).

## A whole action, and its scratch store

`interceptable(action)` wraps a whole action (story 726): the export is still an action, by its
name, in a `<form action>`, `actionState` and an island. On the live site, and outside any
request, it is the action itself. Anywhere else, the table's three other rows, what it writes
through `site()` is kept in a **scratch store**, the tester's visit's own, and never in the live
tables or the workspace:

```ts
// components/actions/account.ts
import { interceptable, Outcome, ok } from '@crombolo/crombolo/server'
import { sendMail } from '../lib/mail.ts'

export const register = interceptable(async (form: FormData, { site }) => {
  const made = await site().members.register({
    email: String(form.get('email') ?? ''),
    name: String(form.get('name') ?? ''),
    password: String(form.get('password') ?? ''),
  })
  if (!made.isOk()) return made
  await sendMail(made.value.email, 'Welcome', 'Your account is ready.')
  return ok({ key: made.value.key })
})

export const rename = interceptable(async (form: FormData, { site, member }) => {
  const me = await member()
  if (!me) return Outcome.forbidden('Sign in first.')
  return site().members.update(me.key, { name: String(form.get('name') ?? '') })
})
```

Posted on a workspace's site, `register` makes no member and sends nothing: the card lists
"Register a member" and "Send an email", and the member is there for the rest of the visit.

- **What it covers.** `site().content` (`create`, `update`, `publish`, `unpublish`, `delete`),
  `site().members` (`register`, `update`, `addToGroups`, `removeFromGroups`, `delete`) and
  `site().jobs.enqueue`, whose job is listed and not queued, answering an id starting `scratch-`. Each
  write is listed under "Intercepted, not performed" as an operation it wraps is ("Change a page", "Register a
  member", "Queue a job"), with the page's name, the member's e-mail or the job's name.
- **An entry, wrapped or not.** `site().entries.store` (story 743), and a form's own `entry.accept()`
  (story 742), keep it in the store in either case, as an operation the site's own code had wrapped: listed as "Store an entry in Trade sign-up",
  with none of its answers, its uploads kept with the visit. Only a rule that performs there
  ([below](#where-to-intercept-a-rule-of-your-own)), the action's or the site's, makes it a real one.
- **What is sent, wrapped or not.** `site().email.send` and `site().http.post` (story 746) are listed and not
  sent, by the same rule: "Send an email", opened from the card, and "Post to crm.example" with its body, never its headers.
  They are listed as the post ends, after what else was intercepted, and not at all where it refuses. An extension's
  function, `site().extension('acme-crm').handoff(…)` (story 750), is listed and not run in the same way, as
  "acme-crm.handoff" with what it was given.
- **Checked as the real write is.** Each is run through the same document operations, member
  checks and permissions as the live write, told to commit nothing (`checkOnly` in
  `operations.ts`), so it is refused, or not, in the real write's words: a type there is none
  of, a value that does not fit, a publish missing a required value, an e-mail another member
  has, a password the policy refuses. A scratch member's e-mail is taken for the rest of the
  visit, as a real one's is. A page the visit only published is published again by somebody
  who has *Publish* alone (story `1019`). A workspace waiting for approval does not refuse it: it changes
  nothing there.
- **The visit.** A signed session cookie, `crombolo-scratch`, set by the post that first keeps
  something, is the visit. The store is keyed by it and by where it was: one workspace's site
  and preview share one store, Main's preview has its own (`scratch_record`, migration 155). A
  later post of the same visit reads by key what the store holds (`content.get`,
  `members.get`, `byEmail`, `byUsername`), a page it deleted or a member it deleted answering
  `notFound`. Another visit, or another person, sees none of it.
- **Its pages.** A page the store changed is drawn at its address with the change, for that
  visit alone; one it made and published is at the address beneath its parent; one it
  unpublished or deleted answers 404. Each is answered `private, no-store`. Everything else is
  the live site's: lists (`children`), navigation, counts, search, named queries and a page's
  template reading `site().content`. A request with no `crombolo-scratch` cookie is not slowed:
  that is asked first, before anything is read (`scratchRender` in `server.ts`). A workspace's
  own process draws the page from the node it is sent.
- **Not covered.** The cart really changes, as it is the browser's own; its checkout makes a
  temporary order in the store in place of the shop's, wrapped or not
  ([commerce](commerce.md#checking-out-off-the-live-site), story 738), as it does for an app of the
  site's previewing drafts (story 756). An entry posted by a form's file ([`forms.md`](forms.md)) is a
  real one. The site's own tables, written through a named query, are written.
  An operation the action calls that is not `site()`'s is performed, unless it is wrapped with
  `interceptable(does, run)` too. A read that costs, or is counted, is made.
- **How long it lasts.** An hour after the visit's last request; each request moves it on, at
  most once a minute. *Exit preview*, in the back office or in the label on every page a
  [preview link](rendering.md#preview) opened (story 757), ends the visit's store at once and clears
  its cookie, and a workspace's publish or discard ends every visit's store in it. Rows an hour old are deleted
  every five minutes by the node that runs jobs (`sweepScratchRecords`). The visit's session,
  links, e-mails, files and a developer's own records are rows of the same table, so they end
  with it. Nothing here is audited, as
  nothing is written. `scratchRecords` and `clearScratchVisit` in `@crombolo/data` list and
  end a visit's store.
- **Seen and cleared by the tester (story 734).** Each record is the back-office person's
  whose post kept it (`person`, migration 156; none for a link's holder). The workspace's page
  lists a person's own in its *Temporary records* tab, and *Clear* destroys them; so does
  `crombolo workspace records <name>` (`--kind`, `--clear`). `scratchRecordsOf` and
  `clearScratchOf` read and clear them ([workspaces](workspaces.md#temporary-records-story-734)).
  A preview in Main has no workspace's page, so its records are seen on the card alone.

## Following a journey

What a visit's store holds is there for the steps that follow (story 733), wrapped or not: a
tester registers, signs in, resets a password and changes their details as a member nobody else
sees.

- **Signing in.** The site's sign-in form (`SignInForm`, `POST /umbraco/members/login`), posted
  on a workspace's site or in a preview, looks for a live member first, then for one the visit's
  store made, with the password `site().members.register` was given. `member` in a page's and an
  action's context is then that member, `site().members.me()` finds them, and the members-only
  pages their groups may see open; a member just registered is in no group.
  Signing in a member the live site has is real, there as anywhere, and takes over from the store's;
  signing out ends either. In Main's preview they are shown in place of the preview's stand-in member.
  The store's member has no second factor to set up.
- **With the form, not from an action.** `site().members` has nothing that signs a member in, so
  someone `register` has just made signs in with `SignInForm`; an action that does it is story
  `754`.
- **The session is a row of the store** (`scratch-members.ts`), found by the visit's own cookie:
  no other cookie is set, and nothing the browser holds names a member. It is read only while a
  request off the live site is answered as part of the visit (`scratch.visiting()`), in the
  workspace it began in, so it is nobody to another visit, to another workspace, to the live site
  (a form the live site drew included, whatever cookies come with it), to a bundle's route, a job
  and the Delivery API. *Clear*, Exit preview, the hour, a publish and a discard end it.
- **A reset** (`ForgotPasswordForm`, `ResetPasswordForm`): asked for a member of the store's, the
  e-mail is written by `members.resetPasswordEmail`, or in Crombolo's words, kept with the store
  and never sent. Its link opens the page on the address the visit is on. The link's token is the
  store's: it works once, sets the store's member's password, ends their session, and is expired
  to the live site and to every other visit, as a live member's link is to the store. An address
  a live member has is sent theirs for real. The site needs its reset page and e-mail set up, as
  on the live site.
- **The e-mail is seen as it would look.** The card lists "Send an email" with *See the email*,
  which opens it beside the page, From, To and Subject above it, with no script (the browser's own
  popover). It is a document of its own at `/crombolo/scratch/emails/<id>`, answered to its visit
  alone and in a sandbox twice over, the frame's and its own `Content-Security-Policy`: it has no
  origin, runs no script, sends no form and cannot move the page. Its links open in a new tab. One
  with only text is shown as text, its addresses as links. Crombolo has no e-mail that confirms an
  address: a site that sends its own keeps its token with
  [`scratch.put`](#a-record-of-your-own), and the card shows what it `shows`.
- **A write to a temporary record goes to the store, wrapped or not:** an action that is not
  wrapped updating, publishing or deleting a page or a member the store holds changes it there,
  and the card lists it. Its reads by key find the store's too. A new page or member from it is
  real, as before.
- **A real record never refers to a temporary one.** A write through `site().content` or
  `site().members` whose values, or parent, hold the key of a page or a member the store made is
  refused with 422, naming it: "Ada is a temporary record and can't be saved outside this
  preview." So is a job queued with one: `jobs.enqueue` throws the refusal, as `redirect()`
  throws, and the action answers with it. A developer's own record is recognised when its key is
  a UUID; any other key could be ordinary text. **SQL is not checked:** a named query that
  writes a temporary record's key into one of the site's own tables leaves it there after the
  visit.

## A record of your own

`whenIntercepted` is handed the visit's store as `scratch`, so an operation of the site's own
can be read back by the next post (story 733):

```ts
// components/lib/payments.ts
import { interceptable } from '@crombolo/crombolo/server'

export interface Payment {
  id: string
  amount: number
  state: 'paid' | 'refunded'
}

async function call(path: string, init?: RequestInit): Promise<Payment> {
  const answer = await fetch(`https://payments.example/${path}`, init)
  if (!answer.ok) throw new Error(`The payment service answered ${answer.status}.`)
  return (await answer.json()) as Payment
}

export function takePayment(id: string, amount: number) {
  return interceptable(
    'Take a payment',
    () => call('payments', { method: 'POST', body: JSON.stringify({ id, amount }) }),
    {
      shows: { amount },
      whenIntercepted: ({ scratch }) =>
        scratch.put('payment', id, { id, amount, state: 'paid' }),
    },
  )
}

export function paymentOf(id: string) {
  return interceptable(
    'Read a payment',
    (): Promise<Payment | undefined> => call(`payments/${id}`),
    { whenIntercepted: ({ scratch }) => scratch.get<Payment>('payment', id) },
  )
}
```

- **`whenIntercepted` answers what the operation does,** or a promise of it, and TypeScript takes
  the type from the operation: reading a payment says `Payment | undefined`, since the visit may
  have taken none.
- **`put(kind, key, value)`** keeps a record, in place of one of the same kind and key, and
  answers it as kept; **`get(kind, key)`** answers it or `undefined`; **`list(kind)`** answers
  `{ key, value }` for each, oldest first. A value is kept as JSON, so a `Date` comes back as
  text. A kind is any words of yours but `entry`, `member`, `page` and `order`, which are Crombolo's.
- **An upload.** A `File` anywhere in a value is kept with the store, and is in its place
  `{ name, type, size, url }`: `url` shows it to this visit alone, for a page to draw, and nothing
  is added to the media library. A type that could run something is served in a sandbox.

  ```ts
  // components/lib/photos.ts
  import { interceptable } from '@crombolo/crombolo/server'

  export function storePhoto(photo: File) {
    return interceptable(
      'Store a photo',
      async () => {
        const to = `https://photos.example/${encodeURIComponent(photo.name)}`
        const answer = await fetch(to, { method: 'PUT', body: photo })
        if (!answer.ok) throw new Error(`The photo store answered ${answer.status}.`)
        return to
      },
      { whenIntercepted: async ({ scratch }) => (await scratch.put('photo', photo.name, photo)).url },
    )
  }
  ```

- **For the visit, and gone with it,** in the workspace or in Main's preview it was kept in. In a
  job, which is no visit's, it lasts until the job ends. In `intercept()` it is in the store the
  call is given and answers.
- **Listed under your kind** on the workspace's *Temporary records* tab and by `crombolo workspace
  records <name> --kind payment`, each by its key.

## Where to intercept: a rule of your own

Where an operation or an action is intercepted is a rule, `interceptIn` (story 727), and the
default is the table in [Performed only on the live site](#performed-only-on-the-live-site):

```ts
const interceptIn = ({ preview, workspace }) => preview || workspace !== undefined
```

A developer may give their own, so that, say, a workspace used for acceptance testing sends for
real. It is given in three places, and the nearest wins: the operation's, then its action's,
then the config's, then the default.

```ts
// components/lib/where.ts
import type { InterceptRule } from '@crombolo/crombolo/server'

export const uatIsReal: InterceptRule = ({ preview, workspace }) =>
  preview || (workspace !== undefined && workspace !== 'UAT')
```

```ts
// components/actions/newsletter.ts
import { interceptable, ok } from '@crombolo/crombolo/server'
import { uatIsReal } from '../lib/where.ts'

// One operation.
const subscribe = (email: string) =>
  interceptable(
    'Join the newsletter',
    async () => {
      await fetch('https://mail.example/lists/news', { method: 'POST', body: email })
    },
    { shows: email, interceptIn: uatIsReal },
  )

// One action: its writes through site(), and every operation it wraps with no rule of its own.
export const join = interceptable(
  async (form: FormData) => {
    const email = String(form.get('email') ?? '')
    await subscribe(email)
    return ok({ email })
  },
  { interceptIn: uatIsReal },
)
```

```ts
// crombolo.config.ts: the whole site
import { defineConfig } from '@crombolo/crombolo'
import { uatIsReal } from './components/lib/where.ts'

export default defineConfig({ interceptIn: uatIsReal })
```

- **What a rule is told** (`InterceptRulePlace`): `preview`; `workspace`, its name;
  `workspaceKey`, its key, so a rule outlasts a rename; and `workflows`, the aliases of the
  workflows covering the workspace as it stands, as *Send for approval* reads them. In Main,
  the live site and Main's preview, there is no workspace, no key and no workflows: the three
  are absent. Not who posted. The key and the workflows are read only when a rule is asked,
  once for a request.
- **It answers `true` to intercept.** One that throws, or answers anything but `true` or
  `false` (a promise included), intercepts, to be safe, as does one whose workspace cannot be
  read (a job queued from a workspace since renamed or closed, say); each is a warning in
  `crombolo.intercepted`: `interceptIn given to "Send an email" threw: …; intercepted in the
  workspace "UAT" to be safe, from the action notes.send`.
- **It is asked everywhere, the live site included.** The default answers no there, so nothing
  is intercepted on the live site unless a rule was written that intercepts it. That is also the
  easy mistake: `workspace !== 'UAT'` is true where there is no workspace, and stops the live
  site's email.
- **Intercepted on the live site,** an operation is a warning each time, in
  `crombolo.intercepted`: `Intercepted "Send an email" on the live site, from the action
  notes.send: a rule for where to intercept answered true there`, never what it `shows`. The
  visitor is answered with `whenIntercepted`, as if it had been performed, and nothing is
  listed to them: no card, no cookie, no `intercepted` beside an island's result. An action
  its rule intercepts there keeps its writes in the scratch store, as it would off it.
- **Checked before a post arrives.** At a start, at each new generation of the views and in
  `crombolo components check`, the config's rule and each wrapped action's (its own, else the
  config's) are asked what they would answer on the live site, with no workspace, key or
  workflows, and one that would intercept is a warning naming it: `The action
  account.register would be intercepted on the live site by its interceptIn.`, and
  `interceptIn in crombolo.config.ts would intercept on the live site: what it covers
  would not be performed there.` `crombolo status` says the same, and `-o json` has
  `interceptOnLive`: `{ config, actions }`. `/health` says nothing of it. A rule given to a
  single operation cannot be found without running it, so that one is caught by the warning
  when it first intercepts. A rule is asked once there, so one that changes its answer with
  the time or a setting is caught only for the answer it gave.
- **No switch for the whole site.** Only what a developer wraps is intercepted; the config's
  rule changes where, not what.
- **A workspace's own process** holds no config: it asks the node that took the request for the
  config's answer, the key and the workflows, over the channel its `site()` calls use
  (`answerInterceptionAsk`, `askedInterceptionScope`), and the node logs a rule's failure.
- **A job keeps the place, not the rule.** A job queued from an action is run at the post's
  place, and what it wraps is asked by its own rule, else the config's, else the default: an
  action's rule is not carried to it, as a function cannot be stored.

## Seeing what each action has intercepted

An action that wraps nothing sends real email from a preview, so what each has intercepted is shown
before anyone posts to it (story 728).

```sh
crombolo components list --actions
```

```
ACTION             USED BY        INTERCEPTED                          RULE
account.register                  Site and cart, Send an email         Default
account.rename                    Site and cart                        Default
feedback.send                     Nothing
newsletter.join                   Site and cart, Join the newsletter   Its own
profile.save       Profile page   Nothing
```

- **Intercepted** is "Site and cart" for an action wrapped whole, each operation it reaches by what it
  `does`, "Store an entry", "Send an email" and "Post to an address" for one that does so through `site()`, which needs no wrapping, or "Nothing". **Rule** is "Default", or "Its own" where the action or an operation it
  reaches gives `interceptIn`; the config's rule is the site's, and reads "Default".
- **In the back office** the Actions list of Components has the same four columns, a module's panel
  says the same of its actions, each operation linked to the file it is wrapped in, and the tree marks
  a module with something intercepted.
- **It is read from the code,** never by running it: the action's own function, the functions of its
  module it names, and what it imports from files under `components/` by a relative path, as far as
  they lead (`action-interceptions.ts` in `@crombolo/server`). So write `does` as a plain string: one
  worked out in code is shown as "An operation". A name is followed wherever it is written, so an
  operation behind an `if` is listed; one reached through an object handed in, a dynamic `import()`
  or an alias from `tsconfig.json` is not.
- **It says what is wrapped, not what was forgotten:** a `fetch` beside a wrapped operation is real.

## What a preview's posts did

*Activity*, a tab of Page tools in preview ([`rendering.md`](rendering.md), "Page tools"; story
802), lists each post a person made from the preview, newest first: the form or action, what it was sent, what it answered,
what was not performed, the temporary records it made and the jobs it queued. `crombolo content inspect <page> --activity`
prints those sent from that page in the newest preview that has any, here, in a workspace (`--workspace`) and on a hosted
site (`--profile`).

- **Kept only while the tools are on,** for a post of a form drawn in the preview, by a person signed in and allowed the
  tools. Any other post is not read twice, watched or kept. Checking a form's step, a post from a tab of its own, one whose
  form's signature does not hold, and a member form of Crombolo's own are not listed.
- **Kept as a record of the visit,** of kind `post` in `scratch_record`, in the site's database, so any server lists it. It goes
  when the visit's temporary records go: an hour after its last request, at *Exit preview*, and at *Clear*. It is on no
  list of temporary records and in no count of them.
- **Read by its own person alone,** with the Code permission and the tools on
  (`GET <backoffice>/crombolo/api/preview/activity?workspace=<key>`).
- **Never kept:** a field whose name ends in `password`, not even its name; the value of a field, a JSON property or an
  address's query parameter named as a token, secret or credential; and any message, address or value that repeats one of
  those. A file is its name and size.
- **A sensitive answer is marked as it is kept and withheld as it is read,** by the permissions its reader has then. A
  form's fields say which are sensitive. An action's own form has no such fields, so a value is sensitive when any type
  has a sensitive property of that name, or an entry the post made holds it as one. A message, an address or a record's name
  that repeats a sensitive answer is withheld too, and so is whatever an operation not performed `shows`, and its e-mail, in
  a post with a sensitive answer.
- **What it logged** is kept with it and listed in *Logs* ([`logging.md`](logging.md), "What a preview logged"; story 803).
- **Bounds:** the newest 50 posts of a visit in each workspace, 500 characters of a value, 50 fields, and 40,000 characters
  in all for a post.

`packages/server/src/post-activity.ts` keeps and reads them; `watched-post.ts` is what is noted while one is answered.

## Trying an action

An action can be run as Main's preview would run it, with no browser, and says what was intercepted
(story 728). In a test of the site's own, run by `bun test` in its folder, with `intercept` from
`@crombolo/crombolo/testing`:

```ts
// tests/account.test.ts
import { expect, test } from 'bun:test'
import { intercept } from '@crombolo/crombolo/testing'
import * as account from '../components/actions/account.ts'

test('registers, then changes the member it made', async () => {
  const { result, intercepted, scratch } = await intercept(account.register, {
    email: 'ada@example.test',
    name: 'Ada',
    password: 'a-long-password',
  })
  expect(result.isOk()).toBe(true)
  expect(intercepted.map((i) => i.does)).toEqual(['Register a member', 'Send an email'])

  const next = await intercept(
    account.rename,
    { name: 'Ada L' },
    { scratch, member: 'ada@example.test' },
  )
  expect(next.intercepted.map((i) => i.does)).toEqual(['Change a member'])
})
```

From the command line, the form's fields follow the action's id, and `--scratch` keeps the store in
a file for the next step:

```sh
crombolo components intercept account.register email=ada@example.test name=Ada \
  password=a-long-password --scratch visit.json
crombolo components intercept account.rename name="Ada L" --scratch visit.json --member ada@example.test
```

The first prints:

```
Register a member    ada@example.test
Send an email        {"to":"ada@example.test","subject":"Welcome"}
Nothing intercepted is stored or sent.
```

- **The form** is a `FormData`, or an object of its fields. **`result`** is what the action
  answered, a `redirect()` or `notFound()` it threw included; any other error is thrown to the test.
  The command prints a refusal, "Refused 422 …", with its fields.
- **What it gives [`after()`](#after-the-answer)** is run once it has answered, and what that intercepts is listed
  with the rest.
- **A form's action** (story 742) is given the fields as its form checks them, so a wrong answer is
  refused and a field the form does not ask is dropped. The form is the one that names it;
  `{ form }`, or `--form <alias>`, says which where several do. One no form names is refused.
  `{ given: { recipients: '…' } }`, or `--given recipients=…`, is what the page would hand that form, by
  names the form lists (story 749).
- **What runs when an entry is decided** (story 745), made by `onApproved` or `onRejected`, is tried the same way, with an entry
  of the fields given, checked by its type, or by the form `{ form }` or `--form` names, in that form's words.
- **A journey** passes the store on: `{ scratch }`, or `--scratch <file>`, JSON written back after
  each step. Without it each call starts with none, so tests share nothing. The file holds the hash
  of a password the action registered someone with.
- **`{ member }`,** or `--member`, is who is signed in, by key, e-mail or sign-in name: a member the
  store holds or the site's, as a member changes only their own record. Nobody is without it.
- **Everything wrapped is intercepted.** No rule is asked, so one that lets a preview or a
  workspace perform sends nothing here.
- **Nothing written through `site()` is stored,** wrapped or not: it goes to a scratch store held
  in memory (`HeldScratch` in `@crombolo/data`), after the real write's checks. A write the
  action does not wrap is in the store and not in the list, since a preview would make it.
- **What it would send** through `site()` is listed: an email's address and subject, then its text, and a post's
  host and body. `-o json` has the text as `email.text`. No email provider is needed.
- **What it cannot hold is refused:** a change to the shop's cart, and to a member another site
  holds. The site's own tables and an operation that is not wrapped are real, as in a preview;
  the command refuses an action that has nothing intercepted: "profile.save has nothing
  intercepted: it would run for real."
- **The site** is the folder's, on the database its settings name, read and never written, opened as
  a `web` node: it migrates nothing and runs no job. With no SQLite file yet, as in CI, it is an empty
  site of its types in memory, and no file is made (`siteToTry`). `CROMBOLO_SQLITE_FILE=:memory:` asks
  for that anywhere.

## What is never intercepted

Nothing tells a developer that an operation was left out, so these are worth knowing before a form is
tried in a workspace or a preview:

- **A developer's own SQL.** A named query that writes the site's tables writes them, in a wrapped
  action too, unless the call is itself in `interceptable(does, run)`.
- **A `fetch`, or any library that makes one:** an email, a payment, another site's API. Wrapping the
  whole action does not cover it; wrap the call, or send with `site().email` or `site().http`.
- **The cart,** which is the browser's own. Its checkout alone is a temporary order.
- **An entry of a form's file,** posted from [`<Form>`](forms.md) on a workspace's site or in a
  preview. One an action stores is always intercepted.
- **A read,** counted or charged for by whoever answers it.
- **A route a bundle declares, and a staff screen's,** which are at the live site wherever they are
  called from.

And a temporary record stays temporary: a page, a member or a job that would hold the key of one is
refused, naming it, "Ada is a temporary record and can't be saved outside this preview." That covers
what goes through `site()`. A query of the site's own that writes such a key is not checked, and the
key is left there after the visit.
