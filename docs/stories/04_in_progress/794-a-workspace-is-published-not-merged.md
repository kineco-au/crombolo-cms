# 794 — A workspace is published, not merged, in every name and word

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** L · **Release:** to be decided
**Depends on:** 793

## Story

As an editor, I want the back office to say *Publish* for making a workspace live, so that I am not asked
to learn what a merge is.

## Context

Asked for by the maintainer, 2026-12-24: "avoid *Merge into Main* and *merge* generally for users in
workspaces. Does this publish the changes? If so use *Publish*." It does once story `793` is built:
everything in a workspace goes live when it is published.

First written as wording for the back office alone. Planned the same day, it is every name a person or a
program meets: the texts, the command line, the API, the events and the setting, in one release with no
old names kept.

## Decisions

Taken by the maintainer, 2026-12-24:

1. **The server's messages say publish everywhere.** About 40 of them show in the back office and the
   command line alike. A version for each, and leaving them, were offered and not chosen.
2. **The audit log says *Published* from here on,** and entries already written stay as they are.
   Showing old entries in the new word, and keeping *Merged*, were offered and not chosen.
3. **`crombolo workspace merge` is `crombolo workspace publish`.** Keeping `merge` alone, and having both,
   were offered and not chosen.
4. **`--merge` is `--to-main`,** as *Publish to Main* reads. It cannot be `--publish`, which already means
   "publish the pages too" on `site apply`, `site import`, `site deploy` and `content rollback`. Keeping
   `--merge`, and `--now`, were offered and not chosen.
5. **What programs read is renamed too, and the old names are not kept:** the routes, the events, the JSON
   fields and states, and `mergeWorkspace()`. Leaving them all, renaming only what site code calls, and
   keeping both for a while were offered and not chosen.
6. **The old command and flag go at the same time,** doing nothing and naming the new one, as an old route
   does. Keeping them with a warning, first chosen, was replaced once 5 was decided.
7. **`mainMergeOnly` is `mainWorkspaceOnly`** (`CROMBOLO_MAIN_WORKSPACE_ONLY`), **and a site still setting
   the old name does not start,** saying the new one. Ignored, it would leave Main open to direct changes
   with nobody told. Honouring the old name with a warning, and leaving the setting, were offered and not
   chosen. People who host Crombolo asked for a site with both, set alike, to start, so that the new name
   can be set before the upgrade. Offered and not chosen: any old setting stops it.
8. **A change still passes between two sites on either side of this release, both ways.** Asked for by
   people who host Crombolo, whose two copies of a site are upgraded hours to weeks apart. A site says which
   names it answers, and the change's own format is read by both. Refusing until both are upgraded, as
   first written, was offered and not chosen. "After v1 we'll need to maintain a reliable contract and
   notify for breaking changes with an upgrade route so there should always be a way through."
9. **A webhook registered for an old event name is moved to the new one by the migration.** What receives it
   still has to accept the new name. Only naming it was offered and not chosen.

Taken as defaults, not asked:

- **"Main" stays,** as the name of what is live, and *Publish to Main* on a page as it is.
- **A permission or an access scope already granted carries over.** Stored grants are renamed by the
  migration, so nobody gains or loses a right.
- **What is stored and never shown keeps its name:** a workspace's state and a change's kind in the
  database, file and function names. They are renamed where they are answered.
- **Other merges stay merges:** `translation merge`, and joining two versions of a file.

## The names

| Now | Then |
|---|---|
| `crombolo workspace merge` | `crombolo workspace publish` |
| `--merge` on `content publish`, `unpublish`, `update`, `site apply`, `site import` | `--to-main` |
| `workspaces/{key}/merge`, `workspaces/merge`, `publishing/merge` | `…/publish`, `workspaces/publish`, and for the publishing request `publishing/workspace` |
| `Crombolo.WorkspaceMerged`, `Crombolo.MergedWithoutApproval` | `Crombolo.WorkspacePublished`, `Crombolo.PublishedWithoutApproval` |
| `state: "merged"`, `outcome: "merged"`, `merged: { workspace, changeId }`, `mayMerge` | `"published"`, `"published"`, `published`, `mayPublish` |
| `mergeWorkspace()` | `publishWorkspace()` |
| `Crombolo.Workspace.Merge`, `workspaces:merge` | `Crombolo.Workspace.Publish`, `workspaces:publish` |
| `mainMergeOnly`, `CROMBOLO_MAIN_MERGE_ONLY` | `mainWorkspaceOnly`, `CROMBOLO_MAIN_WORKSPACE_ONLY` |
| `?workspace=<key>&view=merge` | `view=publish` |

The build lists every other one it finds before renaming it. A field that would clash with one of the
same name (`published` on a page) is named in that list with what is used in its place.

The build's own list, made before renaming:

| Where | Now | Then |
|---|---|---|
| Routes on a page | `content/{key}/comments/merged` | `comments/published` |
| | page change ids `merge-<id>` | `workspace-<id>` |
| A workspace answered | `mergedAt`, `mayMerge`, `state: "merged"` | `publishedAt`, `mayPublish`, `"published"` |
| | `can.merge`, `can.mergeWithoutApproval` on its request | `can.publish`, `can.publishWithoutApproval` |
| `GET workspaces/mine` | `mainMergeOnly` | `mainWorkspaceOnly` |
| Publishing several at once | `merged: [...]`, the pages | `published: [...]` |
| Turning workflows off, the route and the command | `merged: [...]` | `published: [...]` |
| The publishing request | action `merge`, `route: "merge"`, `stage: "merge"` | `workspace`, `"to-main"`, `"publish"` |
| A refused write to Main | `covered.mergeOnly` | `covered.workspaceOnly` |
| A page's history | `merges`, a version's `merge`, a kept thread's `merge` | `workspaces`, `workspace`, `workspace` |
| A change's kind | `merge` | `published-workspace` |
| A linked workspace | `ended.how: "merged"` | `"published"` |
| A workspace's check | code `at-merge`; a page's `takesEffect: "at merge"` | `at-publish`; `"at publish"` |
| Discovery, a capability | `workspace-merge` | `workspace-publish` |
| An import's request | `merge: true` | `toMain: true` |
| `content comments` | `--merged` | `--published` |
| `workspace publish -o json` | `merged: true` | `published: true` |
| Setting | `mergeWithoutApproval`, `CROMBOLO_MERGE_WITHOUT_APPROVAL` | `publishWithoutApproval`, `CROMBOLO_PUBLISH_WITHOUT_APPROVAL` |
| Event names shown | *Workspace Merged*, *Merged Without Approval*, *Approved and Ready to Merge* | *Workspace Published*, *Published Without Approval*, *Approved and Ready to Publish* |

Clashes, and what is used in their place:

- `merged: { workspace, changeId }` is `published` on `content publish` and `content unpublish`. On
  `content update`, `site apply` and `site import`, and in an import's answer, `published` already says
  whether or how many pages were published: there it is `publishedToMain`.
- A change's kind is not `published`, which is a version published in Main on a page's own changes, nor
  `workspace`, which a change bundle uses for a workspace still open.
- The action of the publishing request is `workspace`, as `publish` publishes a page.
- `--publish` on an import keeps its meaning.

`mergeWithoutApproval` was found by the build. It is refused at start as `mainMergeOnly` is: ignored, a
site that set it to `false` would let administrators publish without approval.

A change bundle keeps `kind: "merge"` in the file itself, and the database keeps its own names.

## Words

Approved by the maintainer, 2026-12-24. *Name* stands for the workspace's.

| Now | Then |
|---|---|
| *Merge into Main*, *Merge into Main (9)*, *Merge* | *Publish*, *Publish (9)*, *Publish* |
| "Merge *Name* into Main?", "Merge *Name*?" | "Publish *Name*?" |
| "Merging…", "Merging *Name*…" | "Publishing…", "Publishing *Name*…" |
| "Merged into Main.", "*Name* merged into Main." | "Published.", "*Name* published." |
| "*Name* merged into Main; 2 pages sent for approval." | "*Name* published; 2 pages sent for approval." |
| *Merged* (the list, a request's state, the end of a workflow's picture) | *Published* |
| "Merged *when* by *who*" (a page's history) | "Published *when* by *who*" |
| "Merged within", "See what it merged" | "Published within", "See what it published" |
| "No workspace was merged in the last 30 days." | "No workspace was published in the last 30 days." |
| *Ready to merge* | *Ready to publish* |
| "You may not merge this workspace." | "You may not publish this workspace." |
| "It holds no changes to merge." | "It holds no changes to publish." |
| *Settle and merge* | *Settle and publish* |
| "Once merged, the workspace is closed and its changes are in Main." | "Once published, the workspace is closed and its changes are live." |
| "*Name* holds the import. Main is unchanged until it is merged." | "*Name* holds the import. Main is unchanged until it is published." |
| "Main takes changes only by a merge, so this change needs a new workspace." | "Main takes changes only from a workspace, so this change needs a new one." |
| "Main takes changes only by a merge: make this change in a workspace." | "Main takes changes only from a workspace: make this change in one." |
| "This workspace was merged already." | "This workspace was published already." |
| "It cannot be merged as it is." | "It cannot be published as it is." |
| "No workflow covers this workspace: merge it instead." | "No workflow covers this workspace: publish it instead." |
| "Approved, but whoever sent it can no longer merge it." | "Approved, but whoever sent it can no longer publish it." |
| "Not approved: merged by *who*. Reason: *reason*" | "Not approved: published by *who*. Reason: *reason*" |
| "*Page* was unpublished in Main since; the merge publishes it again." | as story `793` leaves it |
| "Only an administrator merges a change to the site's own code or settings." | "Only an administrator publishes a change to the site's own code or settings." |
| "A merge takes no time: it goes into Main now." | "A workspace is published now: leave out the time." |
| *Merged*, *Merged on approval*, *Merged without approval* (the audit log) | *Published*, *Published on approval*, *Published without approval* |
| "Not published to Main: *reason* Your change is kept here." | as it is |
| `crombolo workspace merge`, `--merge` | "This is now `crombolo workspace publish`.", "`--merge` is now `--to-main`." |
| The old setting | "`CROMBOLO_MAIN_MERGE_ONLY` is now `CROMBOLO_MAIN_WORKSPACE_ONLY`." |

A message not in the table takes the same change of word and nothing else; the build lists each one it
finds. The walkthroughs and the demo site are listed line by line, in both languages, for approval then.

## Acceptance criteria

- [ ] No text a person reads in the back office, the command line, an e-mail or the audit log's new entries
      says merge of a workspace, and a test holds that for the plugin's files and the server's messages.
- [ ] Every word is one the maintainer approved, or follows the rule under the table and is listed.
- [ ] Every name in "The names" is as it says, and a test holds that no old one is answered or accepted.
- [ ] An old command, flag or route does nothing and names the new one: a route with `410`.
- [ ] A site setting `mainMergeOnly` or `CROMBOLO_MAIN_MERGE_ONLY` does not start and says the new name,
      whatever its value, and `crombolo upgrade check` says so before the upgrade.
- [ ] A group's permission and a credential's scope to merge are, after the upgrade, the same right under
      the new name, with a test that nobody gains or loses one. A site file, a group or a profile that
      names the old one is read as the new, or refused naming it.
- [ ] A webhook registered for `Crombolo.WorkspaceMerged` before the upgrade receives
      `Crombolo.WorkspacePublished` after it, with nobody registering it again, and `crombolo upgrade check`
      names it. The same for `Crombolo.MergedWithoutApproval`.
- [ ] With one site on the release before and one on this one, a change is staged and published from each to
      the other and arrives whole, by push, by staging and between linked workspaces.
- [ ] A site's discovery says that it answers the new names, so that a client can tell before it writes.
- [ ] A command a person types at a site on the other side of this release is refused with a sentence saying
      which one to upgrade, and writes nothing, as far as the older one's answer allows.
- [ ] The kind of a change that was a workspace's is answered under one name everywhere, listed in "The
      names" if it changes.
- [ ] The audit log's entries from before are as written, and its filter finds both.
- [ ] `docs/` says publish, the reference included; `clispec.json` and `surface.json` updated.
- [ ] The walkthroughs and the demo site say publish, in both languages, as approved, and
      `cli-site.integration.ts` still follows them.
- [ ] Nothing a screen reader is told still says merge.
- [ ] Browser and other tests look for the new words and names, and nothing else of them changes.
- [ ] Tests on SQLite and Postgres, and release notes under breaking changes: a table of every old name
      and its new one, and what an operator must do before and after upgrading.

## Notes

- Built after `793`, whose rule makes the word true, and in the same release: `785`'s
  `@crombolo/crombolo/publishing` has not been released, so its names change with nobody to tell.
- People who host Crombolo call the routes, read the fields and take the events, so they are told as soon
  as the list of names is settled, and need it before the release.
- The `beside` jobs (story `601`) run a release beside the ones before it on one database: a renamed
  permission has to work for both while they overlap, under both names until the older one stops.
- "The old names are not kept" (decision 5) is about what a site answers and accepts from a program. What
  one site sends another (decision 8) is read in both forms.
- Stories `788` to `791` are written with the new word where a person reads it. Their commands and events
  take these names when they are planned.
