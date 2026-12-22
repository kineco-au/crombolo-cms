# Server actions: changed in a workspace, with operations its developer can have intercepted off the live site

**Status:** accepted 2026-12-22, stories `722`–`728`, `733` and `734`; the open decisions are asked story by story · **Date:** 2026-12-22

Let a workspace hold its own copy of `components/actions/`, change it, run it from its preview and
merge it, in place of every workspace posting to Main's actions. A draft action is trusted code, as a
draft template is, and runs as one. A developer who wants a preview to be safe says so in the code:
an operation they wrap is listed and not performed anywhere but the live site, and the same code
performs it there. This reverses decision 2 of story `645` ("never copied into a workspace"), which
[`actions-in-components.md`](actions-in-components.md) left as its open decision 5.

This replaces the proposal of 2026-12-21, which ran every action in a sandbox.

**Decided** (maintainer, 2026-12-22):

- **No sandbox.** A sandbox is for code nobody here wrote, which is an extension. A site's components
  are its developers' own code, and are trusted.
- **Intercepting is asked for, never the default.** Nothing an action does is wrapped unless its
  developer wraps it. A draft action that wraps nothing does in a workspace what it would do in Main.
- **One piece of code for both.** What is wrapped is performed on the live site and intercepted
  everywhere else, with no branch in the action.
- **Intercepted everywhere but the live site.** That is a workspace's site, a workspace's preview, and
  Main's own preview of a draft: side effects are next to never meant from a preview.
- **Wrapped only, in Main's preview too.** An action that wraps nothing runs for real there, as it
  does today.
- **The rule is a function.** Whether a wrapped operation is intercepted is decided by a function with a
  default, the table below, which a developer can replace.
- **The default never intercepts on the live site; a developer's own rule may.** It is asked everywhere,
  the live site included, and an operation intercepted on the live site is a warning in the log.
- **The names:** `interceptable`, `whenIntercepted`, `interceptIn`, `shows`, and `preview` and
  `workspace` in an action's context. One function wraps a single operation or a whole action. Each
  name has to be true on the live site as off it. "Perform", "simulated" and "intercepted" each
  described one of the two; "operation" would collide with a developer's own variable; "effect"
  would be taken for React's; "held" suggests a release later, which never comes; and "in preview"
  already means an editor looking at a draft, in Main as in a workspace.

## The problem

A workspace's templates are its own; its actions are Main's (story `645`,
[`workspaces.md`](../workspaces.md), "No actions").

- **A form and its action cannot be changed together.** Someone who adds a field to a form and to
  the action that reads it sees, in the workspace's preview, the new form posting to Main's old
  action. The pair is first seen working after the merge, on the live site.
- **The preview already runs a mix nobody wrote.** A workspace's view tree is its frozen copy of
  the components with Main's action modules as they are now written over it
  (`workspace-views.ts`). A Main action that imports a shared component runs against the
  workspace's copy of it, frozen at open.
- **An action change skips the workspace's review.** It is made straight in Main, or comes from
  the repository, so a workflow that covers the workspace never shows it to an approver beside the
  template change it belongs to.
- **A preview's posts are real today.** A form on a workspace's site posts to Main's action, which
  adds the entry, sends the email and takes the payment. Nothing says so.

Story `645` kept draft actions out because one posted to from a preview "would write to the site's
real data, send its emails and take its payments".

## The proposal

**A workspace holds its actions.**

- A workspace takes a copy of `components/actions/` when it is opened, in the same file list as
  its other components, each text kept once by hash (`workspace-schema.ts` `snapshot`).
- With the workspace's header, the Actions row lists the workspace's modules, and one is opened
  and saved there under a template's rules: the Code permission, never while
  `CROMBOLO_CODE=locked`, compiled first, audited, and a generation that fails its checks (an
  export that is not a function, two modules on one id) not taken.
- Undo change (`677`), copy to another workspace (`678`), changed in Main and Update from Main
  (`679`), the diff and the conflict view treat an action module as any other file of the
  workspace.

**A post on a workspace's site runs the workspace's action.**

- `/crombolo/actions/{id}` on a workspace's site answers from the workspace's own generation, so
  a page and the action it posts to come from one snapshot, as in Main. A workspace that changed
  no component has no tree of its own and goes on using Main's.
- It runs where the workspace's templates are drawn, with what they have. No new process.
- Each form a workspace or a preview draws carries a signed hidden field saying where it was drawn:
  the workspace, and whether it was a preview. A post is run by the workspace its form names, never
  by whichever cookie the browser holds, and is intercepted or performed by what the field says.
- A workspace that is stopped, over its memory, or failing answers the post with an error naming
  the workspace. It never falls back to Main's action.

**A developer marks what should happen only on the live site.** One function, used two ways, and
two values, all new to an action:

```ts
import { interceptable } from '@crombolo/crombolo/server'
```

Where a form was posted from is two facts, and a wrapped operation is performed in one place of
the four:

| Posted from | `preview` | `workspace` | A wrapped operation |
|---|---|---|---|
| The live site | `false` | none | performed |
| Main's preview of a draft | `true` | none | intercepted |
| A workspace's site | `false` | its name | intercepted |
| A workspace's preview | `true` | its name | intercepted |

- **`interceptable(does, run, options?)`** wraps one operation of the developer's own: a call to a payment
  or mail service, a write to another database.
  - On the live site it calls `run` and returns what it returns.
  - Anywhere else it does not call `run`. It lists `does`, with `options.shows`, and returns
    `options.whenIntercepted({ preview, workspace })`.
  - `whenIntercepted` is required by the types when `run` returns a value, so code that reads a result
    always has one.
  - It reads where it is from the request, as `site()` does, so it works in a helper as in an
    action. A helper wrapped once makes every action that calls it safe.
- **`interceptable(action)`**, the same function given an action, wraps one whose calls to Crombolo's own services should be
  intercepted.
  - On the live site the action is unchanged.
  - Anywhere else the `site` and `cart` it is handed make each write in a **scratch store**
    (decided 2026-12-22, story `726`): kept apart from the live tables and from the workspace,
    tied to the tester's visit, and destroyed when it ends. A new page or member has a key, and a
    read by that key finds it, in the same post or a later one of the visit. Never real rows
    marked as temporary.
  - Anything else in the action, a bare `fetch` included, runs for real.
- **`preview` and `workspace`** in an action's context say which of the four it is: `preview` is
  what the renderer's `isPreview()` already means, an editor looking at a draft, and `workspace` is
  the workspace's name, or `undefined` in Main. For the rare action that has to branch.

**The rule for where to intercept can be replaced.** The default is one function, and a developer can
give another, for one operation, one action or the whole site:

```ts
// the default
const interceptIn = ({ preview, workspace }: Place) => preview || workspace !== undefined

// one operation: a workspace named UAT sends its email for real
interceptable('Send an email', () => transport.sendMail({ to, subject, html }), {
  whenIntercepted: () => ({ messageId: 'intercepted' }),
  interceptIn: ({ preview, workspace }) => preview || (workspace !== undefined && workspace !== 'UAT'),
})

// one action: every write through its `site` and `cart`
export const register = interceptable(async (formData, { site }) => { … }, { interceptIn: uatIsReal })

// the whole site, in crombolo.config.ts
actions: { interceptIn: uatIsReal }
```

- The nearest one wins: the operation's, then its action's, then the config's, then the default.
- **A developer's rule is asked on the live site too.** The default answers no there, so nothing
  is intercepted on the live site unless a rule was written that intercepts it. One that does is the
  developer's choice, and is also the easy mistake: `workspace !== 'UAT'` is true where there is no
  workspace, and would stop the live site's email.
- **So an operation intercepted on the live site is a warning in the log,** each time: the action and
  what it `does`, never what it `shows`, which may be someone's address. Nothing is listed to the
  visitor there, who is answered as if it had been performed.
- **And it is checked before a post ever arrives.** At a start, at each new generation of the
  views, and in `crombolo components check`, the config's rule and each action's are asked what
  they would answer on the live site, and one that would intercept is a warning naming the action. A
  rule given to a single operation cannot be found without running the action, so that one is
  caught only by the warning when it first intercepts. A rule is asked once there, so one that changes
  its answer with the time or a setting is caught only for the answer it gave.
- A rule in an action is draft code like the rest, so a workspace can change it for itself. The
  config's is changed only by a deploy.
- The Actions tree says which actions carry a rule of their own, since it cannot say what a
  function will answer.

```ts
// components/lib/mail.ts — wrapped once, safe wherever it is called from
import { interceptable } from '@crombolo/crombolo/server'

export function sendMail(to: string, subject: string, html: string) {
  return interceptable('Send an email', () => transport.sendMail({ to, subject, html }), {
    shows: { to, subject },
    whenIntercepted: () => ({ messageId: 'intercepted' }),
  })
}
```

```ts
// components/actions/account.ts
import { Outcome, ok, type ActionContext } from '@crombolo/crombolo/routes'
import { interceptable } from '@crombolo/crombolo/server'
import { sendMail } from '../lib/mail.ts'

export const register = interceptable(async (formData: FormData, { site }: ActionContext) => {
  const email = String(formData.get('email') ?? '')
  const made = await site.members.register({ email, name: String(formData.get('name') ?? '') })
  if (!made.ok) return Outcome.unprocessableContent([{ field: 'email', message: 'Already registered.' }])
  await sendMail(email, 'Welcome', `<p>Hello ${made.value.name}</p>`)
  return ok({ key: made.value.key })
})
```

On the live site this registers the member and sends the email. Posted to from a workspace, or from
Main's preview, it does neither, answers as it would have, and the page lists:

- Register a member: `ada@example.test`
- Send an email: to `ada@example.test`, "Welcome"

An action written without either function is not touched, in a workspace, in a preview or on the
live site.

**What an action that wraps nothing does in a workspace.** Open decision 2. Proposed, as a
workspace's site treats its pages' calls:

| Through `site()` | A workspace has its own? | A post from a workspace's site, not intercepted |
|---|---|---|
| `content`, `queries` | yes | reads and writes the workspace's copy; a write is one of the workspace's changes |
| a form's entries, `members`, `jobs` | no | Main's, for real |
| `commerce`, `cart()` | no | Main's, for real |

**What is shown.**

- After a post where something was intercepted, the page lists it: each `does`, with what it `shows`.
  That is on a workspace's site, in its preview and in Main's preview. Whoever made the post sees it, and
  nobody else. It is not stored.
- The Actions tree marks an action that is wrapped in `interceptable`, and a module that
  wraps an operation in it, so a reviewer can see which actions have what they do intercepted and which run it.
- A test reads the same list: a helper runs an action as anywhere but the live site would and
  returns its result and what was intercepted.

```ts
const { result, intercepted } = await runIntercepted(account.register, form({ email: 'ada@example.test', name: 'Ada' }))
expect(intercepted.map((i) => i.does)).toEqual(['Register a member', 'Send an email'])
```

**A merge carries them.**

- An action module merges by line, as every other component does, and a conflict is settled in
  the conflict view.
- The merge's preview lists them first, under Actions, "Anyone can send to these from the site.",
  each New, Changed or Removed: the group story `645` built for a change staged from another site.
- A change exported from a workspace carries its actions, and the site that takes it lists them
  the same way.

**Workspaces open today.**

- One opened since story `645` holds no copy: it is given Main's actions as they are at the
  upgrade.
- One opened before it holds a hidden copy it could not change or merge: that copy is replaced
  with Main's at the upgrade, since nothing it holds could have been meant.

## Pitfalls

1. **What is not intercepted is real.** A draft action that wraps nothing adds real entries, sends real
   email and takes real payments from a preview, and it is draft code doing so, where today it is
   Main's. The mark in the Actions tree is the only thing that says which.
2. **Who can post.** A workspace's site answers its members and anyone holding its preview link.
   A link's holder can set off a draft action that wraps nothing (open decision 4).
3. **Half covered.** `interceptable` covers `site` and `cart`; a `fetch` beside them runs. Nothing can
   know what a developer forgot. `crombolo components check` can warn of what it recognises, a
   `fetch` that sends or a mail or payment package, outside `interceptable` in a module that wraps
   other things.
4. **A stand-in can be wrong.** `whenIntercepted` is the developer's guess at what the service answers. A
   post with its operations intercepted shows the path where everything succeeds, never a declined card
   or a refused address.
5. **Reads after an intercepted write.** A read by key later in the post finds it. A named query does
   not, and neither does the page drawn after the redirect.
6. **A test submission that merges.** Content an action writes outside `interceptable` is one of the
   workspace's changes, and merges into Main with the rest.
7. **A cart cannot only be listed.** A shop's preview shows nothing if nothing stays in the cart
   (open decision 3).
8. **What a job does is not shown.** An intercepted `jobs` call lists the job and what it was given, not
   what it would have done.
9. **A draft action has what a draft template has:** the server's environment and its network.
   Whether a workspace should have the site's settings at all is a separate question, for
   templates as much as actions.
10. **A cookie left behind.** On a site with no workspace hosts, a workspace is chosen by a cookie
    on Main's own host. Without the signed field, an editor's real form post on the live site would
    run draft code.
11. **A fallback would be worse than an error.** Main's action run against a form the workspace
    drew is the mix this proposal removes. A site short of memory stops every preview (story
    `699`), so the error has to be one a person understands: previews are off for now.
12. **A frozen copy goes stale.** A fix to an action in Main does not reach an open workspace until
    Update from Main. A merge of an action the workspace never changed must leave Main's newer one
    alone: the three-way merge does, and a test must hold it.
13. **An endpoint nobody read.** With *Publish without approval* (story `703`), or a workflow that
    does not cover the workspace, an action change reaches Main unread.
14. **Main's preview changes for code that asks.** Today a form posted from Main's preview of a
    draft runs for real. Once an operation is wrapped it is intercepted there, so an editor who tests a
    form in the preview no longer gets its email. Nothing changes for code that wraps nothing.
15. **A rule that intercepts on the live site by mistake.** The visitor is answered as if the email
    went, and only the log says it did not. The check at a start finds the config's rule and an
    action's, not one given to a single operation. `/health` and `crombolo status` could say so
    too.
16. **A workspace named in code.** A rule that names a workspace breaks when someone renames it, or
    opens another with that name. It may need more to go on than a name (open decision 10).
17. **Old code stays loaded.** A changed action's earlier code stays in memory until its process
    exits, in a workspace as in Main. Stories `647`–`649` were to fix that for Main, and the sandbox
    would have replaced them; they are a decision of their own again (open decision 9).

## Not yet covered

Raised 2026-12-22 and not decided. Each needs an answer before stage two is a story.

1. **Code that is not an action.** A route handler, middleware, a content event, a staff screen's
   own code and a template can all do what an action does. `interceptable` round an operation
   works wherever there is a request; none of them has an equal of `interceptable(action)`.
2. **A job.** It runs later, with no request, so it has no `preview` and no `workspace` of its own.
   Whether it takes them from the post that queued it is not said.
3. **The built-in forms.** A form made in the back office is posted to Crombolo, not to an action.
   From a workspace's site or a preview it stores a real entry and runs its real handlers, email
   and webhook included, as today. Proposed apart: [`forms-through-actions.md`](forms-through-actions.md).
4. **The site's own tables.** Actions, named queries and jobs write them through `db`, and a
   workspace has no copy of them. A query cannot be answered in its shape without running it, so
   `interceptable(action)` cannot cover them as it covers `site` and `cart`.
5. **Signing a member in or out, and cookies.** Settled by the scratch store: a member a visit
   made is signed in for that visit alone (story `733`).
6. **Email Crombolo itself sends,** such as a member's password reset: listed as its own line
   ("Send a password reset email"), or only as the call that caused it.
7. **A journey of several posts.** Settled by the scratch store: what a visit's posts made is
   there for its next post (stories `726`, `733`).
8. **Reads that cost or count.** A paid service asked a question, a search that is logged, a page
   view counted. None is a write, and none is intercepted.
9. **Files.** An upload through `site` is kept with the visit's scratch store (story `733`); one
   a developer stores themselves needs wrapping.

## Alternatives considered

- **A sandbox for every action** (this proposal, 2026-12-21). An action had only what the config
  declared, in Main and in a workspace. It treated the site's own developers as it treats an
  extension's, left templates outside it, broke every existing action that used a key or a service,
  and cost a process, slower posts and a second runtime. Declined (maintainer, 2026-12-22).
- **Intercepted unless asked otherwise.** Every `site()` write and every sending `fetch` listed and not
  performed in a workspace, with a way to opt out. Safe when nothing is written for it, but it
  changes what code does without being asked, and a wrapped `fetch` cannot give back an answer the
  code can use. Declined: intercepting is asked for. Asked again for Main's preview alone, and declined
  there too (maintainer, 2026-12-22): it cannot intercept a bare `fetch`, an action that wraps nothing
  would then do one thing in Main's preview and another in a workspace, and forms in the previews
  of sites running today would stop writing.
- **A flag and nothing else.** The action is told where it is and branches. No machinery, but two
  paths through every action, and the one the live site runs is the one never tried first. Kept as
  `preview` and `workspace` in the context, for what the two functions do not fit.
- **Settings for previews.** The config names test keys and a test mailbox, and a draft action runs
  for real against them. A declined card can be previewed, but each site has to set it up, and
  nothing lists what happened. Could follow, beside this.
- **Run, then undo.** The post runs against the database and is rolled back when answered. Reads
  after writes are exact, but the database's one writer is held for the whole post, and email and
  jobs still have to be listed and not sent.
- **Changed and merged, never run.** A workspace holds and merges its actions, and a post to one
  it changed is refused in the preview. The form and its action are reviewed together but still
  first run together on the live site. Declined 2026-12-22: the stages ship together.
- **An overlay in place of a copy.** A workspace holds only the action modules it changed, over
  Main's current ones. A fix in Main reaches every workspace at once, but an unchanged Main action
  still runs against the workspace's frozen components.
- **Leave it.** Actions change in Main or from the repository. The first three problems stay.

## Pros and cons

For:

- A form and its action are changed, previewed, reviewed and merged as one piece of work.
- Nothing existing breaks: an action that wraps nothing runs as it does today.
- One piece of code, with no branch, is intercepted everywhere but the live site and real on it.
- A list of what a post would do is better to review than a diff, and the same list serves tests.
- No new process, runtime or declaration.

Against:

- Safety depends on the developer asking for it, operation by operation.
- A post with its operations intercepted shows what the code means to do, not what the service will
  answer.
- A draft action that wraps nothing does real things from a preview.
- It reverses a decision of story `645`, with its screens, words and tests.

## Recommendation

Accept it in two stages. The first is not released without the start of the second (stories
`722`-`724` ship together, decided 2026-12-22), so no refusal is built between them:

1. **Changed and merged in a workspace,** a post going to Main's action until the second stage.
2. **Run in the preview,** with `interceptable`, the list of what was intercepted and the
   mark in the Actions tree.

## Open decisions

1. **The test helper's name and its command's.** The API's own names are decided, above.
2. **Where a write that is not intercepted lands:** the table above; or content too written to Main.
3. **What `interceptable` covers:** every write through `site`, content included (proposed, so a test
   submission never merges); or everything but content. And the cart: kept for the preview's
   visitor with only the checkout intercepted (proposed), or all of it intercepted.
4. **Who may post to a draft action:** a workspace's members and a preview link's holder; or only
   members, a link's holder refused where the action wraps nothing.
5. **A site-wide setting:** none (proposed); or one in the config that intercepts every action's `site`
   and `cart` writes everywhere but the live site, off unless set.
6. **Who may merge an action change:** anyone who may merge the workspace, as its templates; or
   only someone with the Code permission.
7. **A copy or an overlay:** settled with story `722`: an unchanged action follows Main's, as a
   workspace's types do; a changed one keeps its own.
8. **Screens and words:** the list of what was intercepted, the mark in the Actions tree, the errors; the
   greyed row, the read-only editor and "Actions are changed in Main." go. Needs a design board.
9. **Stories `647`–`649`:** go ahead as accepted, for Main's actions; or wait for this.
10. **What the rule is told:** `preview` and the workspace's name (proposed), or more, such as the
    workflow that covers the workspace or who posted.

## Stories

| Story | What | Asks open decision |
|---|---|---|
| `722` | A workspace holds its own copy of the site's actions | 7 |
| `723` | A workspace's actions merge with it | 6 |
| `724` | A post is run by the workspace whose page drew the form | 2, 4 |
| `725` | A developer wraps an operation so that it happens only on the live site | "Not yet covered" 1, 2 |
| `726` | A developer wraps an action so that its writes go to a scratch store off the live site | 3; "Not yet covered" 4 |
| `727` | The rule for where to intercept can be replaced | 5, 10 |
| `728` | A developer sees what each action has intercepted | 1 |
| `733` | A tester follows a journey of several posts off the live site | "Not yet covered" 5, 6, 7, 9 |
| `734` | A workspace's page lists the temporary records a tester's visit made | none: decided with `726` |

Stage one is `722` and `723`; stage two the rest. Open decision 8 is the design board, asked with
`725` and `728`. Open decision 9, stories `647`–`649`, is not in a story and is still the
maintainer's to settle. The built-in forms ("Not yet covered", 3) are
[`forms-through-actions.md`](forms-through-actions.md).

## Outline of the work

Stage one, changed and merged in a workspace:

1. The copy at open, and the upgrade's seeding of workspaces already open, with its migration.
2. The workspace's file port takes `actions/`; the Actions row, the editor and the template's
   links read the workspace's; the refusal and the greyed state removed.
3. The merge, the diff, the exported change and `changedActions` carry a workspace's actions;
   `actionsLeftOut` removed; undo, copy, changed in Main and conflicts cover them.
4. A post from a workspace's site runs Main's action until stage two, released with it.
5. Who may merge one (open decision 6).
6. The command line: `components list`, `workspace diff` and the change commands.

Stage two, run in the preview:

7. A workspace's generation loads its own actions, and its site answers `/crombolo/actions/{id}`
   from them.
8. The signed field in every form and island call a workspace or a preview draws, saying where it
   was drawn, and the refusal of a post that names another workspace. No fallback: the errors for
   a workspace stopped, over memory or failing.
9. `interceptable` round one operation: the request's place read as `site()` reads it, the types that require `whenIntercepted`,
   `preview` and `workspace` in an action's context, and its behaviour in a job and in a template.
   The rule `interceptIn`, the three places it can be replaced, the warning when one intercepts on
   the
   live site, and the check of the config's and each action's rule at a start, at each
   generation and in `crombolo components check`.
10. `interceptable` round an action: `site` and `cart` that list each write and answer in its shape, with the reads
    that find an intercepted write for the length of the post.
11. The list of what was intercepted, on a workspace's site and in every preview, the mark in the Actions
    tree, and what `crombolo components check` warns of.
12. The test helper, and a command that runs an action as a preview would and prints what was
    intercepted.
13. Tests of each rule on both databases, a browser test of a form changed with its action, and
    [`workspaces.md`](../workspaces.md), [`rendering.md`](../rendering.md),
    [`writing-components.md`](../writing-components.md), [`changes.md`](../changes.md) and the
    release notes.
