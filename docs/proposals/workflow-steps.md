# Workflows: steps that do things, with approval as one kind of step

**Status:** proposed, every decision to be confirmed · **Date:** 2026-12-20

Make a workflow a graph of **steps**, where waiting for approval is one kind of step and the others
act by themselves: send an e-mail, call a web address, run a check, call the site's own code or an
extension. A workspace sent for approval then moves through people and machines in one drawn
order, and what happened at each step is on its request. For a release after 0.106.

## The problem

A workflow today is an acyclic graph of **stages**, and every stage is the same thing: named user
groups approve it ([`workflows.md`](../workflows.md), "What a workflow is"). Anything else a team's
process needs happens outside the graph:

- **Telling someone.** Approvers are e-mailed by the CMS, in its own words, and nobody else is. A
  team that wants the author's manager told at send, or a channel told when Legal has signed, sets
  up a webhook ([`webhooks.md`](../webhooks.md), "Webhooks for approvals") and something outside
  to hear it.
- **Checking something.** A link check, a spelling or accessibility check, a translation back from
  its service, a ticket that must be closed: none can hold a workspace. They run somewhere else
  and a person reads the result before approving, or does not.
- **An answer from another system.** Where the real sign-off is kept in a legal or compliance
  system, a person copies its answer into the Inbox. A service account cannot approve a stage.
- **Doing something once it is merged.** Passing the change on, starting a deploy, clearing a
  cache: each listens for `ApprovalFinished` and guesses the rest. Story `696` lets an extension
  ask one question at the merge, and that is all the merge knows.
- **The order is nowhere.** A webhook is a subscription, set up in another place and narrowed by
  event. Reading the workflow does not say that Marketing is told after Legal, or that a deploy
  follows the merge.

Forms already work the other way. What a form does once it is sent is a list of **handlers**
([`forms.md`](../forms.md), "Handlers"): send an e-mail, save as content, send to a URL, or the
site's own code in `handlers/`, each run from a queue with retries and held to where it may send.
Workflows have the graph and the people; forms have the actions. This proposal joins them.

## The proposal

### A step has a kind

- **A workflow's stages become steps.** A step with no `kind` is an approval, exactly today's
  stage, so every workflow file written so far reads as it did.
- **Built-in kinds:**

  | Kind | What it does | Holds the workspace |
  |---|---|---|
  | `approval` | Named groups approve, as a stage does today | until approved or sent back |
  | `sendEmail` | Sends through the email port, to groups, people or the sender | no |
  | `callUrl` | POSTs the request's facts to a web address, signed as a webhook is | no |
  | `check` | Calls a web address or the site's code and reads pass or fail | until it answers |
  | `wait` | Waits for a time, or for an answer posted back later | until then |

- **The site's own steps** are code, as a form's handlers are: `workflowStep(...)` exported from
  `handlers/`, changed with Code, carried with the site's start-up files. **An extension declares
  steps** in what it registers, and they run in its own process.
- **Arrows stay as they are:** several out run at once, several in wait for all. A step that does
  not hold passes straight on, so "tell Marketing" beside "Legal approves" is two arrows out of
  one step.
- **The merge is a point in the graph,** drawn, not implied. Steps before it can hold it. Steps
  after it run once it has committed and can hold nothing: they notify and pass on.

### How a step runs

- **From a queue, never in the request.** The form handlers' queue (`form_handler_run`) becomes
  the one queue both use: claimed by one server, retried on a backoff, then left failed.
- **A step that fails after its retries stops there.** The request shows it as failed with what
  the other end said. An administrator can run it again or pass over it, with a reason, audited.
  A step the workflow marks `optional` is passed over by itself.
- **A check that fails sends the workspace back,** where the step says, as an approval's
  send-back does, with the check's message as its note.
- **An answer that comes later** (`wait` for an answer, or a `check` that takes time) is posted to
  a route of the remote protocol by a credential allowed to answer that step and no other.
- **Where a step may send** is what a webhook may reach: web addresses only, never this server's
  network unless the site allows it.

### What a step is told

- **The facts a webhook carries today:** the workspace, its sender, the workflows, the pages and
  items it touches, the step, and each `696` choice. Never a note, a comment or a reason.
- **An e-mail step** can add the sender's note and a link to the request, since it goes to people
  who could read both. Its template is the site's, as a form's e-mail template is.
- **The site's own step** is given a client that acts as the request's sender, read only.

### Where it shows

- **The designer** offers the kinds when a step is added, and draws each differently.
- **The request, the *In progress* tab (`693`) and the workspace's own view (`697`)** show every
  step with its state: done, waiting, failed, passed over.
- **The command line:** `crombolo workflows step add --kind …`, and `approvals` shows a request's
  steps. A step run again or passed over is a command too.

### What stays as it is

- **What sets a workflow off:** a workspace with a covered change, sent. Nothing here adds other
  triggers; a form's handlers stay a form's.
- **Coverage, the gate, skipping (`671`), publishing without approval (`672`), turning workflows
  off (`687`).** A skipped or switched-off workflow runs none of its steps. A merge without
  approval runs the steps after the merge and none before.
- **Webhooks for approvals** stay, as events for whatever listens. A `callUrl` step is a call at
  one place in the order, not a subscription.
- **A locked site** taking a change let through elsewhere runs no steps again.

## Alternatives considered

1. **Leave it to webhooks.** Everything above except holding can be done outside today. It costs
   nothing here, and leaves the order invisible and every team building the same glue.
2. **Actions on a stage, not steps of their own:** each stage lists what to do when it is reached
   and when it is approved. Much smaller, with no change to the graph. It cannot hold a workspace
   on a check, cannot run anything between or beside stages, and does nothing after the merge.
3. **A general automation engine,** with triggers (a form sent, a page published, a time) and
   steps over any of them. It is the larger idea this could grow into, and too much to take on
   before the step kinds have proved themselves on one trigger.

## Pros and cons

- **For:** one drawn order for people and machines; checks that can actually hold a change;
  the forms queue and sending rules reused; a team's process readable from its workflow.
- **Against:** the engine grows from "who approves" to "what runs", with failure, retries and
  credentials to look after; a failed step can hold work that people have approved; the designer
  and three views each learn the new kinds; more for an operator to understand when it stalls.

## Recommendation

To be confirmed. Build it in two parts, so the first is useful alone and the second can be dropped:

1. **Steps that do not hold:** `sendEmail`, `callUrl`, the site's own and an extension's, before
   and after the merge, on the shared queue. This is alternative 2's value with the order drawn.
2. **Steps that hold:** `check` and `wait`, the answer route, and failure that stops a request.

## Open decisions

All to be confirmed: none has been asked or answered. What the sections above say on each is the
draft's suggestion, not a decision.

1. **To be confirmed: may a step other than an approval hold a workspace** (part 2), or do steps
   only act beside the approvals?
2. **To be confirmed: steps after the merge.** In the same graph, as proposed, or left to webhooks
   and `696`?
3. **To be confirmed: a step that fails.** Stop for an administrator, as proposed, send the
   workspace back, or carry on and say so?
4. **To be confirmed: may a service answer in place of people.** An approval step a service
   account may decide, or only `check` and `wait` beside the people?
5. **To be confirmed: what a step is told.** Facts only, as webhooks, with the note for e-mail
   alone, as proposed?
6. **To be confirmed: conditions on an arrow** (by the types of what the workspace holds, or by a
   `696` choice), so one workflow takes different paths; or one path, and coverage decides which
   workflows run?
7. **To be confirmed: reminders and passing on.** An approval step that reminds after a time and
   then asks another group: a property of the approval, a `wait` step, or not here?
8. **To be confirmed: who may add a step that sends something out.** Whoever may edit workflows,
   or administrators?
9. **To be confirmed: the word.** *Stage* becomes *step* everywhere, or approvals stay *stages*
   among *steps*?

## Outline of the work

1. The file format and engine: `kind` on a step, the merge as a point, steps after it; today's
   files unchanged. The queue shared with forms, with its migration.
2. `sendEmail` and `callUrl`, with templates, signing and the sending rules.
3. The site's own steps (`handlers/`, `workflowStep`) and an extension's.
4. The designer, the request, the *In progress* tab and the workspace's view; the command line.
5. A failed step: shown, run again, passed over.
6. `check` and `wait`, the answer route and its credential (part 2).
7. Docs, a walkthrough, and the demo's workflow given a step of each kind.
