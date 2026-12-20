# 688 — Walkthroughs for approvals per workspace

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 0.106
**Depends on:** 683, 684, 685, 686, 687

## Story

As someone trying crombolo, I want the demo site to walk me through setting up workflows and working
with them, so that I can use approvals per workspace without reading the reference docs first.

## Context

Asked 2026-12-20, for after stories `664`–`687` and before the release. The demo site's walkthroughs
are pages under `sites/crombolo-demo/content/pages/home/walkthroughs/`. Two describe what these
stories changed and are now out of date: `editors-and-approvals.ts` (per-page requests, Publish in
Main) and `work-in-a-workspace.ts` (the workspace of one's own, removed by `670`).

## Acceptance criteria

- [x] **Set up a workflow:** the Workflows card in Settings, creating one, what it covers (pages under
      a branch, page types, *Everything in* a kind), stages, approvers, how many must approve, where
      a send-back goes, the publisher's skip; the same with `crombolo workflows new` and
      `workflows stage add`; `workflows check`.
- [x] **Send a workspace for approval:** a covered change in Main asking for a workspace; the
      workspace; *Send for approval* with a note and a publish time; waiting and read only;
      withdrawing; sent back, the marks and notes, Undo change, sending again; on the command line.
- [x] **Review and approve:** the request in the Inbox, Compare and Open, marking each item, comments
      with the owner, looking round the workspace, approving or sending back; on the command line.
- [x] **When the usual way won't do:** a publisher's skip, an administrator's publish without
      approval with a reason, imports and `--skip-workflows`, someone's rights taken away and their
      workspaces reassigned, and turning workflows off.
- [x] `editors-and-approvals.ts` and `work-in-a-workspace.ts` rewritten or replaced so nothing
      describes per-page requests or a workspace of one's own; the walkthroughs index lists the new
      pages.
- [x] Each step checked against the built back office and commands (the CLI steps run against a
      demo site); `bun run build:template` after; the demo's tests pass.
- [x] The drafted copy is shown to the maintainer and approved before it is written to the site
      (2026-12-20, below). Its "You'll see" lines are checked against the built screens and
      commands and quoted exactly; `workflows off` follows 687 as built; if a workflow refuses
      self-approval by default, walkthrough 3 adds a second user.

## Approved copy (2026-12-20)

Replaces `editors-and-approvals.md` with 1; adds 2, 3 and 4; `work-in-a-workspace.md` stays.


### 1. Set up approvals  (replaces "Editors and approvals")

summary: Have the site's editors approve changes before they go live.

You will make a group of editors, then a workflow that has them approve every change to the site's pages.

#### Add an editors' group

Make a group for the people who approve the site's content, and join it yourself.

```sh
bunx crombolo users groups new editors --name Editors --section site \
  --permission pages:read --permission pages:publish --language all
bunx crombolo users update <your username> --group editors
```

> You'll see the group added, then you in it.

#### Make a workflow

In the back office, open **Settings**, then **Workflows**, and choose **Create workflow**. Name it *Sign off*, and under **Covers** choose the page type **Page**. Its first stage has **Editors** as approvers, and one of them must approve.

> You'll see *Sign off* in the list, with its switch on.

#### Or from the command line

The same workflow, written with one command:

```sh
bunx crombolo workflows new signOff --name "Sign off" --content-type contentPage --approver editors
```

> You'll see the workflow added.

#### Add a second stage

Have a legal check after the editors, where every member of the group must approve.

```sh
bunx crombolo workflows stage add signOff legal --approver legal --required all
bunx crombolo workflows check
```

> You'll see the stage added. `workflows check` names any stage whose group holds nobody who could approve.

#### What changes

From now on, a change to a page is made in a workspace and sent for approval. Saving or publishing a page in Main asks for a workspace instead.

#### Where next

[Send a workspace for approval](/docs/walkthroughs/send-for-approval/) makes the first change.

---

### 2. Send a workspace for approval

summary: Make a change, send it to the approvers, and act on what they say.

start: set-up-approvals

You will change a page, send it for approval, and see it come back with a note.

#### Change a page

In the back office, open the home page, change its title and choose **Save**.

> You'll see *Sign off covers this page*. Name the workspace *Spring update* and choose **Create workspace**: your change is saved there, and you're switched to it.

#### Send it

Choose **Send for approval**. Add a note for the approvers, and a time to publish if it shouldn't go live at once.

> You'll see the workspace waiting. Its pages are read only until it is approved or sent back.

#### Take it back

Changed your mind? **Withdraw** ends the request, and the workspace is yours to change again.

#### When it is sent back

The approvers mark each change **Accepted** or **Rejected**, with a note. Open **Changes** to see them. Fix what was rejected, or **Undo change** to put an item back as Main has it, then send it again.

#### From the command line

```sh
bunx crombolo workspace open "Summer menu"
bunx crombolo content update /Home --workspace "Summer menu" --set title="Summer at the bakery"
bunx crombolo workspace send "Summer menu" --note "Ready for June"
bunx crombolo workspace withdraw "Summer menu"
```

> You'll see the workspace sent, then withdrawn.

#### Where next

[Review and approve](/docs/walkthroughs/review-and-approve/) is the other side.

---

### 3. Review and approve

summary: Look at a workspace sent for approval, and approve it or send it back.

start: send-for-approval

You will review a workspace waiting for you, mark its changes, and approve it.

#### Find it

Open the **Inbox**. *Spring update* is waiting for **Sign off**.

> You'll see who sent it, their note, and each change it makes.

#### Look at each change

**Compare** shows a change beside Main's. **Open** shows the workspace as it will be, read only. Mark each change **Accept** or **Reject**; a rejection asks why.

#### Talk it over

Comments on the workspace reach its owner and the other approvers.

#### Approve it

**Approve** when everything is accepted. When the last stage approves, the workspace merges and its pages go live, or wait for their publish time.

> You'll see the home page's new title on the site.

#### Or send it back

**Send back** returns it to its owner with your marks and notes.

#### From the command line

```sh
bunx crombolo approvals list --waiting-for-me
bunx crombolo approvals show "Summer menu"
bunx crombolo approvals mark "Summer menu" /Home --accept
bunx crombolo approvals approve "Summer menu"
```

> You'll see the workspace, each change and its mark, then the approval.

---

### 4. When the usual way won't do

summary: Publish without approval, import a site, hand work over, or turn approvals off.

start: set-up-approvals

Approvals hold for everyone. These are the ways past them, each recorded in the audit log.

#### Skip a workflow

A workflow can let its publishers skip it. They see **Publish without approval** beside **Create workspace**.

#### Publish without approval

An administrator can always publish without approval, giving a reason. The approvers are told.

#### Import a site

An import leaves out the pages a workflow covers. To write them too:

```sh
bunx crombolo site apply site.tgz --skip-workflows
```

#### Hand work over

Taking someone's rights away asks who gets their workspaces. Choose a new owner and **Reassign workspaces**.

```sh
bunx crombolo users update ada@example.com --remove-group editors --new-owner jonas@example.com
```

#### Turn a workflow off

In **Settings**, **Workflows**, switch a workflow off. Each workspace waiting on it is **Accept**ed or **Reject**ed first. Turn them all off at the top; choose to **Keep it** or **Remove it** under **Workflow configuration**.

```sh
bunx crombolo workflows off signOff --accept "Spring update"
```

> You'll see the site work as if approvals were never set up.

## Built

- **The four walkthroughs** are `sites/crombolo-demo/docs/walkthroughs/set-up-approvals.md`,
  `send-for-approval.md`, `review-and-approve.md` and `when-the-usual-way-wont-do.md`, in the approved
  words with the corrections below; `editors-and-approvals.md` and its page are gone and
  `work-in-a-workspace.md` stays. They sit at orders 5 to 8, after Work in a workspace; the walkthroughs
  after them moved down three. Spanish as the other walkthroughs: a Spanish title each in
  `DOCS_IN_SPANISH` (*Preparar las aprobaciones*, *Enviar un espacio de trabajo a aprobación*, *Revisar y
  aprobar*, *Cuando lo habitual no sirve*), the steps in English. Features: Set up approvals links
  *Approval workflows* and *Publishing and approvals*, the next two *Publishing and approvals*, the
  last *Approval workflows*.
- **A walkthrough may start from another** (`scripts/docs-site.ts`, `siteOf`): `start` may name one
  that builds on a site, as the approved copy's `start: set-up-approvals` does; the chain must end at
  one that sets up a site, and a circle is refused as before ("sets up no site"). The Walkthroughs
  page lists each under the site its chain starts from, so all four are under *Building on Riverside
  Bakery*; the page itself opens with "Set this site up first:" and the walkthrough it starts from.
- **Checked against the built site.** Every command was run against a Riverside Bakery made as *Your
  first site* makes it, and each back-office step walked in a browser, as the administrator and as
  the second person. `tests/integration/cli-site.integration.ts` follows all four: Set up approvals
  on a copy of the bakery, Send and When the usual way won't do on copies of what it left, Review and
  approve on a copy of what Send left. What the back office does in a step is done there with the
  command line (`by`); Maya's invitation is accepted over HTTP, and her `crombolo login` approved in
  the back office as the Claude walkthrough's is. The harness gained `given` (a placeholder the reader
  knows, `<your username>`), `fails` (a command meant to say something is wrong, `workflows check`
  with Legal empty) and accepts a quoted command the step ran. `docs/testing.md` and
  `docs/development.md` say so.

### Corrections to the approved copy

1. **Set up approvals, the groups:** `users groups new editors` gains `--section pages --section
   approvals --start-at root`. With `--section site` alone an approver has no Approvals in the Inbox
   and *Look round its site* is refused (no Pages section, no start in content).
2. **Add a second stage:** `bunx crombolo users groups new legal --name Legal --section site --section
   pages --section approvals --start-at root --permission pages:read --language all` before `stage add`,
   which refuses a group that is not there ("there is no user group \"legal\"").
3. **A new step, Invite an approver,** after the second stage: `users invite maya@example.com --name
   "Maya Ortiz" --group editors --group legal`, with "You'll see the link Maya sets a password with.
   Open it in a private window and set one: `bunx crombolo workflows check` then finds someone for
   every stage." Self-approval is refused by default and the sender is left out of who could approve,
   so sending is refused already in walkthrough 2 ("Nobody can approve \"Approval\": Editors has
   nobody who can approve") until someone else is in each group, and an invitation counts only once
   its password is set. The second person therefore comes in walkthrough 1, not 3.
4. **Send, Change a page:** **Save** became **Save and publish**. The covered prompt sends the same
   request to the workspace, so a Save leaves a draft there, and a merged draft does not go live:
   walkthrough 3's "You'll see the home page's new title on the site" would be false.
5. **Send, from the command line:** `content update` gains `--publish`, for the same reason.
6. **Review, a new first step, Sign in as Maya:** "Nobody approves a change they sent, so review as
   Maya: sign out of the back office, and sign in as maya@example.com."
7. **Review, Look at each change:** **Open** became **Look round its site**, the Inbox's button; there
   is no Open there.
8. **Review, from the command line:** `bunx crombolo login` first (approvals act as a person, and
   the command line signed in as nobody is refused: "Approvals act as you. Sign in first."), with
   "Sign in as Maya here too. Maya decides both stages, so approve once for each."; the workspace is
   *Spring update*, the one this walkthrough's Inbox steps review, as walkthrough 2 withdrew *Summer
   menu*; the item is `Home`, not `/Home` ("Nothing called \"/Home\" is changed in this
   workspace"); and `approvals approve` is run twice, once for each stage.

### Words beyond the approved copy

- A stage heading for each, which the walkthrough format needs: *Set it up*, *Ask for approval*,
  *Review it*, *The ways past*.
- Send, from the command line: "The same with commands, in another workspace:" (a step must say
  something besides its commands).
- When the usual way won't do: a "You'll see" for the two steps with a command, which every such step
  needs: "You'll see the pages a workflow covers, then `They are written to Main without approval.`"
  and "You'll see the change saved, and Ada's workspaces are Jonas's."
- The steps and sentences of corrections 3, 6 and 8.

### Decisions taken

- **`start` chains** rather than every walkthrough starting from Your first site, to keep the
  approved `start:` lines; listed under the site the chain ends at.
- **The approver is Maya Ortiz,** not Ada or Jonas, whom walkthrough 4 names only as an example of a
  hand-over: Jonas must be able to make every change in Ada's workspaces, which an approver with read
  and publish only cannot.
- **Back-office steps stay unnumbered prose,** as approved; the test does them with the command line.
- `/walkthroughs/editors-and-approvals` is not redirected: the walkthroughs are on the live site only,
  and the demo has no redirect for a removed page.

### Seen while checking, not changed here

- An `--empty` site already has a built-in group named *Editors* (alias `editor`), so after `users
  groups new editors --name Editors` the workflow's approver list shows two *Editors*; the back-office
  step "has **Editors** as approvers" is ambiguous there.
- The Workflows list's *Covers* column shows the type's alias (`contentPage`), not its name.
- A stage added with `workflows stage add signOff legal` and no `--name` is shown as "At legal".
- `users update ... --new-owner` prints only "saved ...: groups", not that the workspaces moved.
- The sender sees Accept and Reject on their own waiting page, and Save and publish is enabled on a
  read-only page while it waits.
- The demo's built-in Editors and Writers groups list odd permissions (`:`, `5`, `T`) in `users groups
  show`.

