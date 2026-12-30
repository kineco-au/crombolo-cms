# 1149 — Changes waiting, scheduled and published are listed, and each has a page

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** L · **Release:** 0.118.0
**Depends on:** 1116, 1147, 1148

## Story

As an editor, I want one list of what is about to change on the site and what has, so that I find a change that waits without knowing who made it or how.

## Context

**Decided by the maintainer, 2026-12-30:** a change with no workspace (`1148`) is listed with the changes, as waiting or scheduled, beside those published.

**Nothing is built until the maintainer has approved a design board for it.** The approved board, <https://claude.ai/artifact/Fa4y7vGKDpJhddPk1u7YYW>, has *Publish…* and *Unpublish…* opening the page of a workspace (artboards 5 and 8), so those two are drawn again.

## Plan

**What is so today.** No screen lists the site's changes. The nearest are *Published* under the list of workspaces (`workspaces-list.js`, from `changes?take=200`), a published change's summary (`?view=published&change=<id>`, `workspaces-page.js`), and *Releases*. A change staged from another site has its *Apply*, *Reject* and *Reject and send back* on the workspace's page. The dashboard named *Changes* in Settings (`changes-dashboard.js`) is something else: what an upgrade or an import found.

**To draw:**

- The strip with *Changes* in it, the list, and the list empty.
- The Settings dashboard under its new name.
- An entry in a page's History that opens its change.
- A published change that deleted something: an item still in the recycle bin links there, one that has left it is its name alone, and one deleted permanently says so (`1036`). Decided by the maintainer, 2026-12-30: the page has no *Delete permanently*.
- Its rows: waiting, scheduled, published, undone, and one the reader may not open.
- A change's page: waiting; scheduled; not published; waiting for approval; published; undone; from another site, with and without conflicts.
- What *Publish…* and *Unpublish…* open, and *Edit in workspace* there.

**To build:**

1. **The list,** `changes-list.js` with a pure `-model.js`: *Waiting*, *Scheduled*, *Published*. Each row has the name, what it does, whose it is, and its time or when it was published. One that is a workspace's opens the workspace. It reads `1147`'s `state`.
2. **A change's page,** `change-page.js`: what it changes, then `crombolo-scheduling` (`1116`), with *Edit in workspace* and *Discard*. One from another site has *Apply* and *Reject* in place of *Scheduling*'s button. A published one has the summary there is now, with *Undo*.
3. **What moves.** Those views leave `workspaces-page.js`, and *Published* leaves `workspaces-list.js`. Their old addresses lead to the new page.
4. **What leads there:** a row in *Releases* and in the inbox, the message after an import or a staged change, and `1118`'s buttons and list.

**Settled here.** One the reader may not open shows whose it is, what it does and its time, and not its name, as `1118` has it. A scheduled change is in *Releases* too: that is the calendar, this is the record.

**Decided by the maintainer, 2026-12-30:** the list is *Changes* in the strip under Content, beside *Workspaces* (`content-strip-items.js`), at `section/content/changes`. The dashboard of that name in Settings becomes *Upgrades and imports*, and its old address leads to it.

**Beside the History tab.** That is of one page, media or Library item: its versions, once something has happened. *Changes* is of the site: each change once, whatever it touched, and what is still to come. Where the two meet they are linked: an entry in History that a publish made opens its change, and a change's page opens each item it lists.

**Tests,** the first failing first: `changes-list-model.test.ts` and `change-page-model.test.ts` for each state and right; `workspace-backoffice.test.ts` for what moved and the old addresses; `backoffice-dialogs.test.ts`; a browser test. No data is touched.

**What may break.** Links in messages already sent: the old addresses are kept. A tab open through the upgrade shows staged changes among the workspaces until it is loaded again.

**Order and size.** L. The board can be drawn now. Built after `1116` and `1148`, before `1118`.

**Decided by the maintainer, 2026-12-30:** *Published* shows the latest 20, with *Show more* for the next 20. No search. *Waiting* and *Scheduled* are shown whole.

**Design board approved by the maintainer, 2026-12-30** (version `1798644139-da0b`, https://claude.ai/artifact/Fa4y7vGKDpJhddPk1u7YYW): artboards 17 to 31 and 33 to 35, *Changes*, a change's page in each state, *Upgrades and imports* and the History link, with their words. The board's files are its record: build from them.

**Left by `1116`** (2026-12-31): *Releases*, *Scheduled* leaves out a workspace waiting for approval with a time asked for, and says “12 changes” where the board says what each does, “1 page unpublished”. The server's list has neither. This story works both out for its own rows: give them to that list and to `crombolo release list` too, by the same function.

## Acceptance criteria

- [ ] *Published* lists the latest 20 changes, and *Show more* the next 20, to the first the site has. `crombolo changes list` takes the same with `--take` and `--skip`, or says why it has no need.
- [ ] The maintainer has approved a design board with each screen and state listed above, and its link is here.
- [ ] One list has changes waiting, scheduled and published, those of a workspace and those with none, and says of each what it does, whose it is and its time.
- [ ] A change with no workspace has a page that says what it changes, with *Scheduling*, *Edit in workspace* and *Discard*. Someone who may not do one of these isn't offered it.
- [ ] *Edit in workspace* opens the workspace it became, and the change is then listed as that workspace's.
- [ ] A change from another site is applied, rejected, and rejected and sent back from its page, with its conflicts answered there.
- [ ] *Changes* is in the strip beside *Workspaces* for whoever sees that, the dashboard in Settings is *Upgrades and imports*, and both of its addresses open it.
- [ ] An entry a publish made in the History of a page, a media item or a Library item opens its change.
- [ ] A published change's page says what it changed and offers *Undo*. One undone says when and by whom.
- [ ] One the reader may not open says only whose it is, what it does and its time.
- [ ] Every address of a staged or published change that worked in 0.117.0 leads to its page.
- [ ] Words are short and in sentence case, with no hint text, and the word “changeset” is nowhere.
- [ ] A browser test publishes a waiting change, schedules another and makes a third a workspace.
- [ ] No new `crombolo` command: `1147` and `1148` have them. No operation added, so nothing joins the pairs and sequences of `938`.
- [ ] Release notes, and a guide or walkthrough where one shows the list of workspaces.
- [ ] *Releases*, *Scheduled* and `crombolo release list` say what each does, and list one waiting for approval with a time asked for, as on the board.
