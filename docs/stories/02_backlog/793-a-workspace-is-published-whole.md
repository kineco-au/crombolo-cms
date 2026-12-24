# 793 — A workspace is published whole: nothing in it is a draft

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** L · **Release:** to be decided
**Depends on:** 414, 650, 677, 782

## Story

As someone working in a workspace, I want everything in it to go live when it is published, so that the
workspace is the draft and there is no second one inside it.

## Context

Decided in outline by the maintainer, 2026-12-24: "the workspace is the draft: either it all goes live or
the user can revert specific changes".

A page in a workspace is saved or published there, as in Main, and neither makes it live. The merge then
does different things with them:

| In the workspace | After the merge |
|---|---|
| A page published there | Live |
| A page only saved there | A draft in Main; the live page is as it was |
| Media, types, templates, code | Live |

So a workspace holds drafts of its own, a merge can leave pages that are not live, and the summary of a
merge has a group for them ("saved as drafts"). *Save and publish* in a workspace publishes nothing
anyone can see. It is also why the button that merges cannot simply say *Publish* (story `794`).

One change in a workspace can already be put back as Main has it (story `677`), which is how something
is left out.

This is about workspaces. Where a site lets Main be changed directly, *Save* and a draft there are as
they are; taking those away is the alternative "no drafts in Main at all" that
[`scheduled-releases.md`](../../proposals/scheduled-releases.md) put off.

## Proposed

- **In a workspace a page is saved.** Its buttons are fewer (below).
- **Publishing the workspace makes all of it live:** every page and Library item it changed, with its
  media, types and code, as one change.
- **To leave something out, put it back** (story `677`), or keep it in another workspace.
- **Whether a page is live is something a workspace changes on purpose:** *Unpublish* takes a page down
  when the workspace is published (open decisions 1 and 2).
- **The summary has no drafts:** what went live, what was taken down, what was deleted.

## A page's buttons in a workspace

Asked for by the maintainer, 2026-12-24: the save options in a workspace are to be simpler.

A page in a workspace keeps Umbraco's bar today: *Save and preview*, *Save*, and *Save and publish* with
*Schedule publish*, *Publish with descendants* and *Unpublish* in its menu. With nothing in a workspace
to publish, most of it has no meaning there.

| Today | Suggested |
|---|---|
| *Save* | *Save*, the one main button |
| *Save and preview* | *Save and preview*, beside it |
| *Save and publish* | gone |
| *Publish with descendants* | gone: every page the workspace changed goes live with it |
| *Schedule publish* | gone, once a workspace can be scheduled (story `788`); open decision 6 |
| *Unpublish* | in a small menu, with *Publish* in its place on a page that is not live; open decisions 1 and 2 |

Media, Library items, types and code in a workspace have *Save* alone, as most do today. Publishing, and
sending for approval, are the workspace's own buttons at the top of the screen.

## Open decisions

0. **What a page's bar holds in a workspace.** Suggested above. To be drawn and approved.

1. **Taking a page down.** Recommended: *Unpublish* stays in a workspace, and the page comes down when the
   workspace is published. Without it a workspace could never take a page off the live site.
2. **A page that is not live in Main, changed in a workspace.** Recommended: it stays not live unless the
   workspace turns it on, with *Publish* offered on such a page alone; a page made in the workspace is
   live unless it is turned off there. The alternative is that everything changed goes live, a page
   someone only corrected included.
3. **Languages.** Recommended: as decision 2, language by language. A language that is live gets its
   changes; one that is not stays so unless turned on; one added in the workspace is live.
4. **Permissions.** A change only saved needs the right to update at the merge today, and a publish the
   right to publish (story `650`). Recommended: publishing a workspace needs the right to publish every
   page in it. Someone without it works in the workspace and sends it for approval, or someone else
   publishes it.
5. **Workflows.** Recommended: a workflow that covers publishing a kind of page covers every change to one
   in a workspace, as every change now publishes.
6. **A page's own schedule set in a workspace** (story `414`): the page goes into Main with its time and
   waits there, which is a draft in Main. Recommended: kept as the one exception for now, said in the
   summary as scheduled, and decided again with story `788`, which schedules the workspace.
7. **Workspaces open at the upgrade** that hold pages only saved. Recommended: they follow the new rule,
   each says once which pages will now go live when it is published, and `crombolo upgrade check` counts
   them. The alternative is to leave those pages as drafts in Main at their merge, the old way, for
   workspaces opened before.
8. **A change passed from a site on an earlier release,** which may hold pages only saved (its pages carry
   `publishes`, story `782`). Recommended: it is applied as it says, those pages as drafts in Main, and
   named so where it is staged.
9. **The command line and a site's own code.** `content publish --workspace` and the `publish` call
   (story `785`) in a workspace. Recommended: both stay, save as `content update` and `saveDraft` do, and
   turn on a page that is not live; nothing is refused.
10. **A page made in a workspace and meant to stay hidden.** Recommended: it is turned off there with
    *Unpublish*, and says it will not be live.

## Acceptance criteria

- [ ] In a workspace a page and a Library item offer *Save* and not *Save and publish*, for everyone.
- [ ] Publishing a workspace leaves every page it changed live with those changes, and none as a draft
      in Main, except as the decisions say.
- [ ] A change put back (story `677`) is not published.
- [ ] A page taken down in the workspace comes down, and one not live in Main is as decision 2 says, in
      each language.
- [ ] Publishing a workspace is refused for someone who may not publish a page in it, naming the page, in
      the back office, the API and the command line.
- [ ] A workflow covers a workspace as decision 5 says, and a test holds what each existing workflow file
      now covers.
- [ ] A workspace sent for approval, approved and merged at the last approval follows the same rule.
- [ ] The summary of a publish has no "saved as drafts", and `Crombolo.WorkspaceMerged`'s `Pages` (story
      `783`) says `changed` only where the decisions leave a page not published.
- [ ] A workspace open at the upgrade, a request waiting at it, and a change from a site on the release
      before are each as decided, with a test.
- [ ] Where Main is changed directly, *Save* and *Save and publish* there are as they are.
- [ ] **The command line:** `content update`, `content publish` and `content unpublish` with
      `--workspace` as decision 9 says; `workspace merge --dry-run` says what would go live and what
      would come down. `cli:spec` updated.
- [ ] The design, drawn on the board and approved first: a page's buttons in a workspace, a page turned
      off or on there, what publishing a workspace asks, its summary, and what a workspace says at the
      upgrade.
- [ ] Tests on SQLite and Postgres, browser tests of a page's buttons and of a publish,
      `docs/workspaces.md`, `docs/workflows.md`, `docs/permissions.md`, `docs/remote-protocol.md`, the
      walkthroughs that publish in a workspace, and release notes under breaking changes.

## Notes

- The merge's plan holds, for each page, what to take and whether to publish or unpublish
  (`workspace-merge-run.ts`, `pagePlan.publish`, `pagePlan.unpublish`). The rule is made there.
- A merge that would publish over a draft Main holds asks first (`publishes-shared-draft`, story `782`).
  That stays, and comes up more often.
- *Publish to Main* (`publish-to-main.js`) takes the place of Umbraco's *Save and publish* by a condition;
  taking it away in a workspace is the same kind of change, with nothing needed in the fork.
- The summary's groups are in `workspace-client.js`.
