# 1333 — A change with no workspace has its conflicts settled on its own page

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** 0.118.0
**Depends on:** 1148, 1149, 1302

## Story

As someone whose change meets one Main has had since, I want to choose between the two on the change's page, so that I needn't make a workspace only to answer a question.

## Context

**Decided by the maintainer, 2027-01-01.** A change from another site has its conflicts settled on its page (`1149`). An import is staged as one of those is, so its are too. Any other change with no workspace, such as an undo or an *Unpublish…*, has to be made a workspace first. With `1119` every undo is such a change, so this is met often.

Tried on SQLite, 2027-01-01: a change of two pages, one of which Main changes. The publish plan names the conflict, and answering it is refused, 409: “This change was made in one step, so it can’t be edited as it is. Use "Edit in workspace" to go on with it.” It is the same for an undo and for one that unpublishes a page. The page says “Edit in workspace to settle this.” and has no buttons.

## What to build

1. The conflicts with Main of any change with no workspace are settled on its own page, with the two sides and the buttons one from another site has. It stays a change with no workspace. *Edit in workspace* stays, for editing more.
2. Whoever may act on the change may settle, each field as they may change it. Nothing is widened for a change from another site.
3. Sent for approval, scheduled or in a release, it is refused, so that nothing approved changes after its approval.
4. `crombolo workspace conflicts` and `workspace resolve`, which answer a workspace's, take a change too, by its name, key or id.

**Words.** “Edit in workspace to settle this.” goes. In a release the refusal is the one *Edit in workspace* has there: “It is in the release “May”: take it out first.” A change from another site now has that too.

**Approved by the maintainer, 2027-01-01,** for one that can't be answered as it stands, on its page beside the conflict and from the server alike, of a workspace too:

- “Waiting for approval. Withdraw it to resolve this.”
- “Scheduled. Unschedule it to resolve this.”

Somebody who may do neither gets the first sentence alone. Before, the page showed nothing of the conflict then. “Approved, so it can't be changed.” and “Requested, so it can't be changed.” stay.

**“Resolve”, and not “settle”,** in everything people read (decided the same day). This story changes the publish page of workspaces and changes: “Resolve 2 conflicts first.”, “Resolved: kept …”, the *Resolve* button, “Open … to resolve them”, “Resolve its conflicts in the workspace first.”, and the server's sentences shown there. Names in the code stay. The rest is `1341`.

**Operations.** The undos that wait in the pairs and sequences of `938` are settled on the change, no longer made a workspace first, and each operation done in one step is tried with Main having changed the same item since (`operation-one-step.test.ts`).

## How it was built

- `settling` (`packages/server/src/workspaces.ts`) lets one through to the two routes that answer a conflict. Every field is then asked of `settleRefused`, and a file of `fileRefusals`, as in a workspace.
- `settlesConflicts` (`workspace-scheduling-model.js`) says whether the reader has the buttons, and `resolvedAfter` there why nobody has them yet. `resolvedAfter` in `workspaces.ts` is what the server says.
- `orChange` (`packages/cli/src/support/change-commands.ts`) finds the change where no workspace has the name.

**Not in it.** A page the change bins, and Main has changed since, is no choice between two sides: it is refused, as in a workspace: “"Offers" was changed in Main since.” *Edit in workspace* is still the way to take that deletion back.

## Acceptance criteria

- [x] A conflict is settled with either side, what is published has that side, and undoing it puts Main back as it was before the publish. (`tests/change-conflicts.test.ts`)
- [x] The same for an undo, a change that unpublishes a page, and a file. An import's stay settled as they were.
- [x] Somebody who may do all the change does may settle. Somebody else is refused, and so is whoever made it where they may no longer change the page or the property.
- [x] Sent, scheduled or in a release it is refused, and nothing changes.
- [x] While it is sent or scheduled its page shows the conflict, with what to do first, and no buttons.
- [x] It is settled from its page. (`tests/browser/changes.browser.ts`)
- [x] It is settled from the command line. (`tests/workspace-cli.test.ts`)
- [x] Tested on SQLite and Postgres. (SQLite and the browser files `changes`, `scheduled-clashes` and `workspace-linked` at f64a065c0, Postgres at d1849bb8c.)
