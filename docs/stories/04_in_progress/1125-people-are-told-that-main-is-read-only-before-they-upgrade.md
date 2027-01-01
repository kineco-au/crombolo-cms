# 1125 — People are told that Main is read only before they upgrade

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 0.118.0
**Depends on:** 1118, 1119, 1121, 1122, 1149

## Story

As someone who runs or edits a site, I want to know before the upgrade that Main no longer takes a change directly, so that the first day on it isn't spent looking for Save.

## Context

Part of [`docs/proposals/no-drafts-in-main.md`](../../proposals/no-drafts-in-main.md), accepted by the maintainer 2026-12-30: what a workspace can hold is read only in Main, and Main changes in one way, a workspace is published. Built before `1087`.

It takes things away, so it is said first and plainly. The words of guides and walkthroughs are approved by the maintainer before they are written into files.

## Plan

**What is so today.** The guides and walkthroughs are pages of the demo site, in `sites/crombolo-demo/content/pages/home/documentation/` and `…/walkthroughs/`, with their text and a Spanish copy in `sites/crombolo-demo/docs/`. About 25 of those page files speak of publishing. `docs/workspaces.md` opens by saying workspaces can be turned off. `docs/adding-a-page.md`, `docs/building-a-site-from-the-cli.md`, `docs/operations.md`, `docs/permissions.md`, `docs/configuration.md` and `docs/mcp.md` describe work done in Main.

**Who writes what.** `1120` changes commands: every example, script, template and seed that uses `--publish` or `--to-main`, and the test that finds one. This story changes prose: what a person does on a screen, and the rule. Each story before this one writes its own line in the release notes. This one puts them in order under one opening.

1. **The words first,** in one page for the maintainer: the opening of the release notes, the note to people who host, and each guide and walkthrough before and after. Nothing is written into a file until they are approved.
2. **The release notes** in the order of the first criterion. They say what a change is and what a workspace is, in the words of `1147`, and that a change staged from another site is now under changes and not workspaces (`1149`).
3. **The docs at the root.** “Which place takes what” in `docs/workspaces.md` moves to its start, as `1119` leaves it.
4. **Guides and walkthroughs,** English and Spanish, with new pictures where a screen has changed. *When the usual way won't do* and *Go back and plan ahead* change most: they are about a page's own times and publishing in Main.
5. **The demo sites and scaffolds:** what `crombolo init` writes, and its guide for agents, name a workspace.
6. **The announcement,** a draft in the report of the story. The maintainer sends it.

**The quick fix, counted** from the approved screens, on a live page: *Edit in workspace*, *New workspace*, the change, *Save*, *Publish…* in the message, *Publish* in *Scheduling*. Five clicks beside the change, so there is nothing to put to the maintainer. Today it is one. It is counted again on the built screens. Taking a live page down is two: *Unpublish…*, then *Unpublish* in *Scheduling*, and leaves no workspace (`1118`).

**Tests:** `walkthrough.test.tsx` and `agents-guide.test.ts`, the demo sites' and scaffolds' own, and the check of `1120` for old flags.

**What may break.** A walkthrough on the public site is read by people still on 0.117.0: the pages go out with the release, not before.

**Order and size.** M, not S, most of it reading and pictures. Last of the set, after `1138` too, which has a walkthrough of its own.

**Left by `1114`** (2026-12-31): the walkthroughs *Send for approval* and *Set up approvals, in the back office*, English and Spanish, tell the reader to use *Save as new workspace*, and `covered-prompt.jpg` on `/features/history` shows a dialog that is gone. The new words are approved by the maintainer before they are written in.

## Acceptance criteria

- [x] The release notes, under *Upgrading*, say first that a site with `CROMBOLO_WORKSPACES=false` won't start until it is removed (`1114`). *(the first of *Upgrading: do these first*)*
- [x] The release notes of 0.118.0 open with it: Main is read only and how a change is made now; where each person's drafts are; where a page's times went; where changes with no workspace are listed; the flags that are refused and what to write instead; what an API client must change. *(*Main is read only*, at the head of *Unreleased*)*
- [x] Every guide, walkthrough and template that edits or publishes in Main does it in a workspace, and `bun run generate` is clean. *(`tests/main-is-read-only-told.test.ts`, `tests/old-publish-flags.test.ts`; `bun run generate` changes nothing)*
- [x] `docs/workspaces.md` opens with the rule, and no doc at the root of `docs/` describes a site that works in Main. *(`tests/main-is-read-only-told.test.ts`)*
- [x] The demo sites and the scaffolds work this way out of the box, shown by their tests. *(`tests/main-is-read-only-told.test.ts`, `tests/agents-guide.test.ts`, `tests/crombolo-demo.test.ts`)*
- [ ] People who host are told when the release is announced, ahead of upgrading: what changes for their sites' editors and for scripts that call `crombolo`.
- [x] The quick fix, start to finish, is counted in clicks and written in the story. If it is more than five, what would shorten it is put to the maintainer. *(four presses, below)*
- [x] Each of the 16 guides of the back office is followed by hand, step by step, on a new site of this release, as no test follows them until `1351`. When each was followed is in the table under *Implementation*. *(the table below)*
- [x] No new `crombolo` command and no operation added: it is words.

## Implementation

Built on `story-1119` (6a33515fa). It no longer depends on `1123`, which has moved to 0.119.0: it rests on `1119`, `1121` and `1122`.

**Without `1123`.** Nothing here needs its code. Its rules for a draft in Main are still there, for a site that comes from 0.117 and for a server of 0.117 beside this one, so `docs/workspaces.md` and `docs/changes.md` still say what they do. They are `1123`'s to take out.

**Built:**

- `docs/workspaces.md` opens with the rule and how a change is made, then “Which place takes what”.
- The other docs at the root no longer say that Main is read only by a setting, and name no button that is gone. Much of `docs/changes.md`, “Direct edits”, is about what no person does any more. It now says at its start who still writes to Main.
- `AGENTS.md` and the README of a new site, and the demo sites' READMEs, say that Main is read only and where a change is made. The words are provisional.
- `tests/main-is-read-only-told.test.ts` holds the docs at the root, the guides, the walkthroughs and the scaffolds to it. While the words waited it listed the 18 walkthrough files that did.
- *Skip the workflows* is gone from *Upgrades and imports*, with “Everything is written to Main without approval.” Nothing had shown it since `1119`, when the server stopped sending what it waited for (`maySkipWorkflows`). An older page that still asks to skip is sent for approval, as before.

**The test first.** On the docs as `1119` left them, five of its six cases failed:

- nine docs at the root said that Main is read only by a setting, and some named buttons that are gone
- `docs/workspaces.md` did not open with the rule
- the guide for agents in a new site did not say that Main is read only
- eight READMEs and templates did not mention a workspace.

**The words, approved by the maintainer on 2027-01-01 and written in:**

- The opening of the release notes, with *Where things went* and *Upgrading: do these first*. The note to people who host is the maintainer's to send, and is in no file here.
- Seventeen walkthroughs, English and Spanish, and five guides, which are in English only. The section *Keep up with Main* has gone from both guides to workspaces: it is an edge case.
- *Undo a published workspace* is called *Revert a published workspace*, in the back office and from the command line. Its address is as it was, so links to it work.
- `tests/main-is-read-only-told.test.ts` and `tests/old-publish-flags.test.ts` have no list of pages that wait any more: every guide and walkthrough is held to them.
- The two pictures were taken again on 2027-01-01 with `1349` in: `covered-prompt.jpg` shows a page's history in a workspace with *Restore*, `publish-options.jpg` a workspace's *Scheduling* with a time chosen.
- The guides leave out error cases, by the maintainer's rule of 2027-01-01. The two about a page changed since, in *Revert a published workspace*, are out. `docs/changes.md`, "Reverting", says what they did.

**The guides of the back office, followed by hand** in English on a new site, once `1349` is merged:

| Guide | Followed |
|---|---|
| A contact form in the back office (`a-contact-form-in-the-back-office`) | 2027-01-01 |
| A site in several languages in the back office (`a-site-in-several-languages-in-the-back-office`) | 2027-01-01 |
| Add an extension in the back office (`add-an-extension-in-the-back-office`) | 2027-01-01 |
| See what visitors read (`connect-google-analytics-in-the-back-office`) | 2027-01-01 |
| Go back, and plan ahead (`go-back-and-plan-ahead-in-the-back-office`) | 2027-01-01 |
| Help visitors find things in the back office (`help-visitors-find-things-in-the-back-office`) | 2027-01-01 |
| Members-only pages in the back office (`members-only-pages-in-the-back-office`) | 2027-01-01 |
| Release workspaces together in the back office (`release-workspaces-together-in-the-back-office`) | 2027-01-01 |
| Request to publish in the back office (`request-to-publish-in-the-back-office`) | 2027-01-01 |
| Review and approve in the back office (`review-and-approve-in-the-back-office`) | 2027-01-01 |
| Send a workspace for approval in the back office (`send-for-approval-in-the-back-office`) | 2027-01-01 |
| Set up approvals in the back office (`set-up-approvals-in-the-back-office`) | 2027-01-01 |
| Revert a published workspace in the back office (`undo-a-published-workspace-in-the-back-office`) | 2027-01-01 |
| Webhooks in the back office (`webhooks-in-the-back-office`) | 2027-01-01 |
| When the usual way won't do in the back office (`when-the-usual-way-wont-do-in-the-back-office`) | 2027-01-01 |
| Work in a workspace in the back office (`work-in-a-workspace-in-the-back-office`) | 2027-01-01 |

**What following them changed.** `1349`'s button needed no step changed. Four steps were not as the screen has them, and are changed in English and Spanish:

- *Send for approval*, "When it is sent back": the changes are in the menu with the workspace's name. Approved.
- *Release workspaces together*, "Let pages go under Home": what is seen once it is published. Approved.
- *Help visitors find things*, "Add a synonym" and "Keep the whole list": synonyms are changed in a workspace, and published. Approved.
- *A contact form*, "Give it your own words": the screen says *Saved to Contact form*. Shown to the maintainer, who left it as proposed.

**What was not seen.** In *See what visitors read*, the figures: they need a real property and its key, so the example IDs of the guide were used. In *Members-only pages*, a member outside the group getting the home page.

**The quick fix.** Four presses beside the change, since `1349`: *Edit in workspace*, *Save*, *Publish*, *Publish*. It was five. `tests/browser/edit-in-workspace.browser.ts` goes through them on a live page.

**Operations.** None is added or changed, so the pairs and sequences of `938` stay as they are.
