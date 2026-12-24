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

## The rule

In Main, after this story, a page a workspace changed is either live as the workspace left it, or taken
down. A workspace never leaves a page live with a newer draft behind it.

| In the workspace | When the workspace is published |
|---|---|
| A page made there | Live, in every language it was given. It cannot be held back: it is removed from the workspace, or kept in another |
| A live page changed there | Live with the change |
| A live page taken down there | Comes down |
| A page taken down in Main, changed there | Stays down, with the change |
| A page taken down in Main, brought back there | Live |
| A page staged from another site, not live there | Not live here: it stays down until brought back |
| Media, types, templates, code | Live, as today |
| A change put back (story `677`) | Not part of it |

Each language of a page follows the same rows by itself: one that is live takes its changes, one taken
down stays down unless brought back, and one added in the workspace goes live. Library items are as
pages.

## Decisions

Taken by the maintainer, 2026-12-24:

1. **The workspace is the draft.** "Either it all goes live or the user can revert specific changes."
2. **A page's buttons in a workspace are fewer** (below).
3. **A new page always goes live.** "There should be no draft concept, so all new pages would go live at
   publish time." Live unless turned off, not live until turned on, and asking at the publish were
   offered and not chosen.
4. **A page taken down in Main stays down unless the workspace brings it back.** It has no live version
   to differ from, so it is not a draft, and a bulk change or an import cannot put back a page taken
   down on purpose. Going live like everything else was offered and not chosen.
5. **Each language as pages are.** The whole page together, and only the languages already live, were
   offered and not chosen.
6. **Publishing a workspace needs the right to publish each page in it.** Someone who may only update
   works in the workspace as now, and someone who may publish its pages publishes it, or a workflow's
   approval lets it through as today. The right to update being enough, and update for live pages with
   publish for the rest, were offered and not chosen.
7. **Workspaces open at the upgrade follow the new rule, and each says so once:** which of its pages
   will now go live when it is published. A request waiting for approval shows its approvers the same,
   and `crombolo upgrade check` counts such workspaces. Keeping the old rule for workspaces opened
   before, and saying it in the release notes alone, were offered and not chosen.
8. **What was not live at another site arrives not live.** First decided as "drafts are left behind";
   changed the same day, once people who host Crombolo showed what that loses: a bundle says of a page
   only whether it was live, so a page taken down on purpose reads as a draft does, and a whole site
   restored or moved through a workspace would arrive without them. So a page not live where it came
   from is staged as one that stays down, named so, and is brought back when wanted. It is the one case
   of a page new here and not live. Leaving drafts out of a change but not of a whole-site import, and
   leaving them behind everywhere, were offered and not chosen.
9. **Publishing a page is taken away in a workspace,** from the command line and a site's own code as
   from the back office. `content publish --workspace` goes, with a new command to bring back a page
   that is taken down, and `publish()` (story `785`) is refused in a workspace. Keeping them to mean
   save and bring back, and refusing only where there is nothing to do, were offered and not chosen.

Found already so, and not asked:

- **Workflows.** A workflow covers every change a workspace makes to what it names: made, changed,
  published, taken down, moved or deleted (`workspaceCoverage`, story `664`). Nothing changes.

Taken as defaults, not asked:

- **A page's own schedule set in a workspace** (story `414`) is kept until story `788` lets the
  workspace be scheduled, and is said in the summary as scheduled.
- **A page made in the workspace cannot be taken down there,** in the back office, the command line or
  code: it is refused, saying it goes live with the workspace.
- **The same refusal everywhere:** a publish of a page in a workspace through the Management API, the
  remote protocol or an API client is refused as the command line's is, saying what to use.
- **Where a site lets Main be changed directly,** *Save*, *Save and publish* and a draft there are as
  they are.
- **A merge that would publish over a draft Main holds** still asks first (`publishes-shared-draft`,
  story `782`). It comes up more often.

## A page's buttons in a workspace

A page in a workspace keeps Umbraco's bar today: *Save and preview*, *Save*, and *Save and publish* with
*Schedule publish*, *Publish with descendants* and *Unpublish* in its menu.

| Today | Agreed |
|---|---|
| *Save* | *Save*, the one main button |
| *Save and preview* | *Save and preview*, beside it |
| *Save and publish* | gone |
| *Publish with descendants* | gone: every page the workspace changed goes live with it |
| *Schedule publish* | gone, once a workspace can be scheduled (story `788`) |
| *Unpublish* | in a small menu, on a page that is live; *Bring back* in its place on one that is taken down |

A page made in the workspace has no menu. Media, Library items, types and code have *Save* alone, as
most do today. Publishing, and sending for approval, are the workspace's own buttons at the top of the
screen.

## The command line and a site's own code

| Today | Then |
|---|---|
| `content update --workspace` | as it is |
| `content publish --workspace` | refused, saying a workspace's pages go live when it is published, and naming `content update` and `content bring-back` |
| | `content bring-back <page> --workspace <name>`, with `--culture`: a page taken down is live again when the workspace is published |
| `content unpublish --workspace` | as it is; refused on a page made in the workspace |
| `publish(page)` in a workspace | answers `refused`, with the same reason |
| | `bringBack(page)` in `@crombolo/crombolo/publishing` |
| `saveDraft(page)` | as it is, and its name is kept |
| `workspace merge --dry-run` | says what would go live, what would come down and what stays down |

## From another site

- **A page not live where it came from is staged as one that stays down,** in a workspace's change from
  another site (`publishes: null`, story `782`, from an earlier release included) and in an import
  staged into a workspace (story `695`), a replace of the whole site included. It is named under *Stays
  down*, and nothing is deleted for not having been live.
- **A page with its own schedule is carried with its times,** live yet or not, and this site publishes
  and takes it down at them, as today.
- **A take-down is carried as one:** a page live here and taken down by the change comes down.
- **A page live at the source with a newer draft never goes live with the draft's values.** Best is the
  bundle carrying what was live. Failing that the page is named and this site's own version is left as
  it is, and a replace is refused before anything is taken out. Which of the two is settled in the
  build, and comes back if neither holds.
- **An import written straight into Main,** where a site allows that, is as it is: its pages arrive as
  drafts there.

## Design

Drawn and approved by the maintainer, 2026-12-24, with its words: <https://claude.ai/artifact/9x9PyZHA1QM4N7p1TKDVQ8>,
artboard 42.

- A page's bar: a menu, *Save and preview*, *Save*. The menu holds *Unpublish* on a page that will be
  live and *Bring back* on one that will not; a page made in the workspace has no menu.
- A page taken down in Main says *Not live*. One that will change says "Comes down when <workspace> is
  published" or "Goes live when <workspace> is published".
- Publishing asks "Publish <workspace>?", with *Go live*, *Comes down*, *Stays down* and *Also*, then
  *Publish* and *Cancel*. Afterwards: *Published*, with *Live*, *Taken down*, *Still down* and *Also*.
- Someone who may not publish a page in it: "You can't publish <pages>".
- Once, in a workspace open at the upgrade: "<n> pages now go live with <workspace>", naming them, and
  *OK*.
- A staged workspace: "<n> arrive not live: <pages>".

## Acceptance criteria

- [x] In a workspace a page and a Library item offer *Save*, and a page *Save and preview*, with *Unpublish*
      or *Bring back* in a menu, and nothing else that publishes, for everyone. A page's own *Schedule
      publish* stays in the menu until story `788`. A Library item has no preview, in Main or a workspace.
- [x] Publishing a workspace does what each row of the rule says, in each language, and leaves no page
      live with a newer draft behind it.
- [x] A change put back (story `677`) is not published.
- [x] Publishing a workspace is refused for someone who may not publish a page in it, naming the pages,
      in the back office, the API and the command line, and its dry run says so first.
- [x] A workspace sent for approval, approved and merged at the last approval follows the same rule, and
      a test holds that each workflow covers what it did before.
- [x] The summary of a publish has no "saved as drafts", and `Crombolo.WorkspaceMerged`'s `Pages` (story
      `783`) says `changed` only of a page that stays down.
- [x] A workspace open at the upgrade that holds pages only saved says once which will now go live, a
      request waiting for approval shows the same to its approvers, and `crombolo upgrade check` counts
      them, with a test of each.
- [x] Each case under "From another site" has a test, and the staged workspace names what arrives not
      live.
- [x] A site exported and put back with a replace, through a workspace, has every page it had, each live
      or not as it was, in each language, and nothing is deleted for not having been live.
- [x] A new page with a publish time to come, passed to another site as a change, goes live there at that
      time with the first site stopped.
- [x] Where Main is changed directly, *Save* and *Save and publish* there are as they are.
- [x] **The command line and code** are as the table says: `content publish --workspace` and `publish()`
      in a workspace refused with the reason, `content bring-back` and `bringBack()` added, a new page's
      take-down refused, and `workspace merge --dry-run` saying what goes live, comes down and stays
      down. The same refusal through the Management API and the remote protocol. `cli:spec` and
      `api:snapshot` updated.
- [x] The back office is as drawn, with its words, but for *Schedule publish* above and a *Scheduled* row in
      the publish dialog.
- [x] Tests on SQLite and Postgres, browser tests of a page's bar and of a publish,
      `docs/workspaces.md`, `docs/workflows.md`, `docs/permissions.md`, `docs/remote-protocol.md`,
      `docs/content-transfer.md`, the walkthroughs that publish in a workspace, and release notes under
      breaking changes with what an operator must do.

## Notes

- The merge's plan holds, for each page, what to take and whether to publish or unpublish
  (`workspace-merge-run.ts`, `pagePlan.publish`, `pagePlan.unpublish`). The rule is made there.
- A merge that would publish over a draft Main holds asks first (`publishes-shared-draft`, story `782`).
  That stays, and comes up more often.
- *Publish to Main* (`publish-to-main.js`) takes the place of Umbraco's *Save and publish* by a condition;
  taking it away in a workspace is the same kind of change, with nothing needed in the fork.
- The summary's groups are in `workspace-client.js`.
- Whether a page was published or only saved in a workspace is held today, and the plan reads it. After
  this story only "taken down there" and "brought back there" mean anything; what a workspace open at the
  upgrade holds is read into those.
- Saying something once for each workspace needs it remembered. A migration for that names the release
  it ships in.
- `packages/transfer` has a bundle's snapshot as `published` or `drafts`, and each variant's `published`.

## Implementation

How it behaves is in [`workspaces.md`](../../workspaces.md), "What goes live" and "Open at the upgrade".

- **The rule** is `liveness` in `workspace-merge.ts`, made with the merge's plan (`planPage`), so every way of
  merging has it. `base_published` on `workspace_document` and its languages holds what Main had when the
  workspace first touched the page, and nothing on one made there.
- **Rights:** the plan lists what each merge makes live and takes down, and each is checked for whoever the
  merge is made as; `planView` answers `refusals` before it, and the dry run says them.
- **The publishing request's own workspace** carries `asPublished`, so *Publish to Main*, `--merge` and a
  publish with descendants do what they did when merged at once. Kept or sent, it follows the rule.
- **Bring back** is `bringBack` in `documents.ts`, reached by `publishing/bring-back`, `bringBack(page)` and
  `content bring-back`, for pages and Library items.
- **From another site:** `liveOn` in `change-transfer.ts`. A bundle carries what is live; one of drafts says it
  beside the draft (`live` on a node, `saysLive` in the manifest).
- **Open at the upgrade:** migration 164, `AddWorkspaceNowLive`, keeps the pages in `workspace.now_live`.
- **The back office:** `workspace-bar.js` and its model, `workspace-live-line.js`, `workspace-now-live.js`, and the
  dialog and summary in `workspaces-page.js`.
- **Kept for now:** *Schedule publish* in a page's menu until story `788`; the walkthroughs' text, which waits for
  the maintainer's approval.
