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
| Routes | `comments/merged` | `comments/published` |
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
| `webhooks new --event`, by plain name | `workspace-merged`, `merged-without-approval` | `workspace-published`, `published-without-approval` |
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

## Words not in the table

Each other message the build changed, by the rule under the table: the change of word, and nothing
else but the grammar it needs. `…` stands for what the message fills in.

| Where | Before | Now |
|---|---|---|
| back office | No workspace was merged in the last … days. | No workspace was published in the last … days. |
| back office | "Merge … into Main" (a heading and a button’s label) | "Publish …" |
| back office | an item’s History: *Settle and merge*, and *Merge into Main…* | *Settle and publish*, *Publish…* |
| server | a merge of … (what a lock says is being done) | publishing … |
| server | `merged` …, for a workspace that ended as workflows were turned off | `published` … |
| back office | The changes it holds are discarded, and this site's changes behind its conflicts download as one change. Stage that where the changes were made, settle it there, and send what it merges back here. | The changes it holds are discarded, and this site's changes behind its conflicts download as one change. Stage that where the changes were made, settle it there, and send what it publishes back here. |
| back office | That merge could not be found. | That workspace could not be found. |
| back office | Main takes changes only by a merge | Main takes changes only from a workspace |
| server | This workspace was merged | This workspace was published |
| server | Main is not merged: it is what workspaces are merged into. | Main is not published: it is what workspaces are published to. |
| server | Main’s own code is not carried here: change it in a workspace, and it arrives when that is merged. | Main’s own code is not carried here: change it in a workspace, and it arrives when that is published. |
| server | approved and not merged yet | approved and not published yet |
| server | Only an administrator merges a change to the site’s own tables. | Only an administrator publishes a change to the site’s own tables. |
| server | You may not merge "…". | You may not publish "…". |
| server | Merged "…"…: … page(s), … move(s) or delete(s)… | Published "…"…: … page(s), … move(s) or delete(s)… |
| server | Merging is not available here. | Publishing is not available here. |
| server | Merged "…" …: … page(s), … move(s) or delete(s)… | Published "…" …: … page(s), … move(s) or delete(s)… |
| server | … was merged already. | … was published already. |
| server | "…" was merged already. | "…" was published already. |
| server | "…" is approved: merge it on its own. | "…" is approved: publish it on its own. |
| server | Name the workspaces to merge. | Name the workspaces to publish. |
| server | "…" cannot be merged as it is, so nothing was turned off. | "…" cannot be published as it is, so nothing was turned off. |
| server | imports …, which this merge removes. | imports …, which publishing it removes. |
| server | … is not written as one place inside the site, so it is not merged. Discard it from the workspace. | … is not written as one place inside the site, so it is not published. Discard it from the workspace. |
| server | The definition … is being changed in another workspace, so it cannot be removed until that work is merged or discarded. | The definition … is being changed in another workspace, so it cannot be removed until that work is published or discarded. |
| server | … is not written as one place inside the site, so nothing is merged. | … is not written as one place inside the site, so nothing is published. |
| server | Nothing has been merged from … yet: name its base | Nothing has been published from … yet: name its base |
| server | Name the workspace to merge by its key. | Name the workspace to publish by its key. |
| server | It could not be merged. | It could not be published. |
| server | …: made with … …; … … is installed now. …, or accept "extension-upgraded" to merge it as it is. | …: made with … …; … … is installed now. …, or accept "extension-upgraded" to publish it as it is. |
| server | merging a workspace | publishing a workspace |
| server | The workspace cannot be merged | The workspace cannot be published |
| server | The definition … is a type Main also made, under the same alias. Update the workspace from Main to join them, then merge. | The definition … is a type Main also made, under the same alias. Update the workspace from Main to join them, then publish. |
| server | It is being changed in a workspace, so it cannot be removed while that work is open. An administrator can remove it anyway, and the workspace must then settle it when it is merged. | It is being changed in a workspace, so it cannot be removed while that work is open. An administrator can remove it anyway, and the workspace must then settle it when it is published. |
| server | This workspace is not approved and waiting to be merged. | This workspace is not approved and waiting to be published. |
| server | Whoever sent it can no longer sign in, so it cannot be merged as them. | Whoever sent it can no longer sign in, so it cannot be published as them. |
| server | Merged "…", sent by …, … …… | Published "…", sent by …, … …… |
| server | "…" is approved through … and waits to be merged…… | "…" is approved through … and waits to be published…… |
| server | approved, but whoever sent it can no longer merge it | approved, but whoever sent it can no longer publish it |
| server | Merged "…" without the approval of …: … | Published "…" without the approval of …: … |
| server | The extension "…" still has mergeChoices, which is no longer read: a merge asks no questions of an extension's now. Remove it, or ask its author to. | The extension "…" still has mergeChoices, which is no longer read: publishing a workspace asks no questions of an extension's now. Remove it, or ask its author to. |
| server | remove it, as a merge asks no questions of the site's own now | remove it, as publishing a workspace asks no questions of the site's own now |
| server | This workspace was merged. | This workspace was published. |
| server | … takes effect at the merge. | … takes effect when it is published. |
| server | Dependencies and routes the site reads as it starts are not checked until the merge. | Dependencies and routes the site reads as it starts are not checked until it is published. |
| server | Open workspaces made before 0.94, which cannot be opened or merged until the site converts them. | Open workspaces made before 0.94, which cannot be opened or published until the site converts them. |
| server | Every open workspace can be opened and merged. | Every open workspace can be opened and published. |
| server | "…" was made before 0.94 and cannot be opened or merged. Run crombolo upgrade definitions on the site to bring it up to date, or discard it. | "…" was made before 0.94 and cannot be opened or published. Run crombolo upgrade definitions on the site to bring it up to date, or discard it. |
| server | The merge was undone, so it writes nothing more. | Publishing it was undone, so it writes nothing more. |
| server | "…" was unpublished in Main since; the merge publishes it again. | "…" was unpublished in Main since; publishing the workspace publishes it again. |
| server | "…" was unpublished in … in Main since; the merge publishes it again. | "…" was unpublished in … in Main since; publishing the workspace publishes it again. |
| server | "…" was deleted in Main; the workspace's changes to it are not merged. | "…" was deleted in Main; the workspace's changes to it are not published. |
| server | Merged Without Approval | Published Without Approval |
| server | Approved and Ready to Merge | Approved and Ready to Publish |
| server | Workspace Merged | Workspace Published |
| server | It cannot be deleted while that work is open. An administrator can delete it anyway, and the workspace must then settle it when it is merged. | It cannot be deleted while that work is open. An administrator can delete it anyway, and the workspace must then settle it when it is published. |
| server | No longer checked: whoever may work in a workspace merges it. Goes in 1.0 | No longer checked: whoever may work in a workspace publishes it. Goes in 1.0 |
| command line | Open a workspace, change it, check it, and push and merge it as one change; list the changes a site holds, and revert one. | Open a workspace, change it, check it, and push and publish it as one change; list the changes a site holds, and revert one. |
| command line | In the workspace "…": crombolo workspace merge brings it into the site. | In the workspace "…": crombolo workspace publish brings it into the site. |
| command line | …, merged …… | …, published …… |
| command line | --accept <workspace> merges it without the approval; --reject <workspace> sends it back. | --accept <workspace> publishes it without the approval; --reject <workspace> sends it back. |
| command line | merged from … by …… | published from … by …… |
| command line | where what came back is reviewed and merged | where what came back is reviewed and published |
| command line | ## Working on this crombolo site This is a [crombolo](https://github.com/kineco-au/crombolo-cms) site, made with crombolo …. - **The folders:** - components/content-types holds the page types, block types and compositions, in any folders, each <alias>.type.ts beside its template <alias>.tsx (a composition has none); - schema/ holds the data, media and member types, the languages, forms, workflows and user groups; - public/ holds files served as they are; - crombolo.config.ts holds the site's settings. - **Schema is files.** Change a type by editing its file, then crombolo types check and crombolo types sync. crombolo schema describes every command for a machine. - **Types:** a template imports its type from the file beside it: PageProps<typeof home>. - **Work in a workspace, and move it as one change:** crombolo workspace open <name>, change it, crombolo workspace check <name>, then crombolo workspace push <name> --to <site> --to-env <env> --yes and crombolo workspace merge <name> --profile <site> --env <env> --yes there. Every command says where it acts first and answers with -o json; nothing asks a question, and the exit code says why it stopped (22: conflicts, 20: checks failed, 23: a lossy change not accepted). - **Before a push:** crombolo components check and crombolo site build must pass. - **Documentation:** https://github.com/kineco-au/crombolo-cms/tree/v…/docs, and crombolo <command> --help. | ## Working on this crombolo site This is a [crombolo](https://github.com/kineco-au/crombolo-cms) site, made with crombolo …. - **The folders:** - components/content-types holds the page types, block types and compositions, in any folders, each <alias>.type.ts beside its template <alias>.tsx (a composition has none); - schema/ holds the data, media and member types, the languages, forms, workflows and user groups; - public/ holds files served as they are; - crombolo.config.ts holds the site's settings. - **Schema is files.** Change a type by editing its file, then crombolo types check and crombolo types sync. crombolo schema describes every command for a machine. - **Types:** a template imports its type from the file beside it: PageProps<typeof home>. - **Work in a workspace, and move it as one change:** crombolo workspace open <name>, change it, crombolo workspace check <name>, then crombolo workspace push <name> --to <site> --to-env <env> --yes and crombolo workspace publish <name> --profile <site> --env <env> --yes there. Every command says where it acts first and answers with -o json; nothing asks a question, and the exit code says why it stopped (22: conflicts, 20: checks failed, 23: a lossy change not accepted). - **Before a push:** crombolo components check and crombolo site build must pass. - **Documentation:** https://github.com/kineco-au/crombolo-cms/tree/v…/docs, and crombolo <command> --help. |
| command line | when Main takes changes only by a merge, make it in a workspace named after the page and merge that into Main at once; otherwise ignored | when Main takes changes only from a workspace, make it in one named after the page and publish that at once; otherwise ignored |
| command line | with --merge: the workspace merged into Main and the change it made | with --to-main: the workspace published and the change it made |
| command line | crombolo workspace merge "…" merges it once that is settled. | crombolo workspace publish "…" publishes it once that is settled. |
| command line | It would go into Main by a merge. | It would go into Main from a workspace. |
| command line | It was not merged into Main. | It was not published. |
| command line | … was merged into Main. | … was published. |
| command line | the workspace "…" changes …, whose name Crombolo uses itself: merge it on the release before, or undo the change | the workspace "…" changes …, whose name Crombolo uses itself: publish it on the release before, or undo the change |
| command line | … changed member types, which are the site's settings now and kept in no workspace, so nothing was moved. Merge … first, or discard … with --discard-workspace. | … changed member types, which are the site's settings now and kept in no workspace, so nothing was moved. Publish … first, or discard … with --discard-workspace. |
| command line | who holds it once approved, so its last approval does not merge it | who holds it once approved, so its last approval does not publish it |
| command line | since when it is approved, for one that waits, or waited, to be merged | since when it is approved, for one that waits, or waited, to be published |
| command line | the time it was to go live at, where that passed before it was merged | the time it was to go live at, where that passed before it was published |
| command line | approved and merged | approved and published |
| command line | merged without approval | published without approval |
| command line | Bring what it merged into Main here: crombolo workspace pull… --yes | Bring what it published here: crombolo workspace pull… --yes |
| command line | when Main takes changes only by a merge and no workflow covers the import, merge it into Main at once | when Main takes changes only from a workspace and no workflow covers the import, publish it at once |
| command line | is off on the live site, and stays off after the merge | is off on the live site, and stays off once it is published |
| command line | : --yes merges it | : --yes publishes it |
| command line | it would merge… | it would be published… |
| command line | merged: it changed nothing in Main | published: it changed nothing in Main |
| command line | it would merge without the approval of …… | it would be published without the approval of …… |
| command line | merged without the approval of … | published without the approval of … |
| command line | the workspace "…" changes …: merge it on the release before, or undo the change | the workspace "…" changes …: publish it on the release before, or undo the change |
| command line | Saved in the workspace "…", to be looked at and merged. | Saved in the workspace "…", to be looked at and published. |
| command line | Each open workspace is converted with the site, so it merges afterwards with only its own changes. One that cannot be converted stops the command before anything is written; --discard-workspace discards it instead. Run again on a site whose workspaces were left behind, it converts them. | Each open workspace is converted with the site, so it is published afterwards with only its own changes. One that cannot be converted stops the command before anything is written; --discard-workspace discards it instead. Run again on a site whose workspaces were left behind, it converts them. |
| command line | … cannot be converted, so nothing was written. Merge or discard … first, or name … with --discard-workspace "<name>" to discard … here. | … cannot be converted, so nothing was written. Publish or discard … first, or name … with --discard-workspace "<name>" to discard … here. |
| command line | each extension that still asks questions at a merge, which are no longer asked (story 786) | each extension that still asks questions as a workspace is published, which are no longer asked (story 786) |
| command line | approved, not merged yet | approved, not published yet |
| command line | Merges the workspace the job’s translation came back into. | Publishes the workspace the job’s translation came back into. |
| command line | The file says which job it is for; a job named before it must be the same one. Opens a workspace holding the translation as drafts. Nothing reaches the site until it is merged, with `translation merge`. | The file says which job it is for; a job named before it must be the same one. Opens a workspace holding the translation as drafts. Nothing reaches the site until that is published, with `translation merge`. |
| command line | The change holds every item of the changes made here behind the conflicts, and names them as what it includes. Staged where the staged changes were made, it opens a workspace of its own to settle them in; what that merge sends back includes them, so it applies here. | The change holds every item of the changes made here behind the conflicts, and names them as what it includes. Staged where the staged changes were made, it opens a workspace of its own to settle them in; what that workspace sends back once published includes them, so it applies here. |
| command line | stage a site bundle, or a site's checkout, into a workspace there as a change, measured from its source's last merge | stage a site bundle, or a site's checkout, into a workspace there as a change, measured from what was last published from its source |
| command line | The site works out what changed since the source's base, what was merged from it last, and stages that into the workspace, three ways against Main, to be looked at and merged there. It never merges. | The site works out what changed since the source's base, what was published from it last, and stages that into the workspace, three ways against Main, to be looked at and published there. It never publishes. |
| command line | where it comes from, as the site remembers it: its base is what was last merged from here | where it comes from, as the site remembers it: its base is what was last published from here |
| command line | delete what the base had and it lacks, each accepted by name at the merge | delete what the base had and it lacks, each accepted by name as it is published |
| command line | send a workspace from here to its copy on another site, where it is looked at and merged; it never merges | send a workspace from here to its copy on another site, where it is looked at and published; it never publishes |
| command line | what a workspace has changed, and whether it would merge now | what a workspace has changed, and whether it could be published now |
| command line | while it waits, is approved and not merged, or once sent back (story 697): state, heldBy, approvedAt, passedAt, changedInMain, and each workflow with its stages in order (state, approvedBy, after, sentBack) and its items with a mark at each stage; uncovered | while it waits, is approved and not published, or once sent back (story 697): state, heldBy, approvedAt, passedAt, changedInMain, and each workflow with its stages in order (state, approvedBy, after, sentBack) and its items with a mark at each stage; uncovered |
| command line | its copy on another site: site, environment, workspace (its key there), name, toSend and toBring (the changes each side has that the other lacks), conflicts (to settle here), ended (merged or discarded there, or null) and asked (whether that site answered; if not, toBring is as the last push or pull left it) | its copy on another site: site, environment, workspace (its key there), name, toSend and toBring (the changes each side has that the other lacks), conflicts (to settle here), ended (published or discarded there, or null) and asked (whether that site answered; if not, toBring is as the last push or pull left it) |
| command line | how a workspace differs: from Main (what a merge changes), from where it began, or from another environment | how a workspace differs: from Main (what publishing it changes), from where it began, or from another environment |
| command line | With --from it first brings the changes merged on that site that this one lacks, as `crombolo workspace pull --from` does, then opens the workspace here and an empty one of the same name there, and links the two: `crombolo workspace push` then needs no --to. A name taken at either site, or no right to stage changes there, refuses it before anything is brought. A change that meets a conflict here stops it, and nothing is opened. | With --from it first brings the changes published on that site that this one lacks, as `crombolo workspace pull --from` does, then opens the workspace here and an empty one of the same name there, and links the two: `crombolo workspace push` then needs no --to. A name taken at either site, or no right to stage changes there, refuses it before anything is brought. A change that meets a conflict here stops it, and nothing is opened. |
| command line | the site to start from, by its profile: its merged changes are brought first, and the two workspaces are linked | the site to start from, by its profile: its published changes are brought first, and the two workspaces are linked |
| command line | send a workspace for approval: the last approval merges it, unless it is held | send a workspace for approval: the last approval publishes it, unless it is held |
| command line | hold it once approved, rather than merge it | hold it once approved, rather than publish it |
| command line | … would be merged | … would be published |
| command line | For one that is approved and not merged, by anyone working in it. Every approval it has is taken away, so it is sent again before it is merged. | For one that is approved and not published, by anyone working in it. Every approval it has is taken away, so it is sent again before it is published. |
| command line | every check before a merge: each changed page rendered, a sample per changed type and template, every file’s problems | every check before a workspace is published: each changed page rendered, a sample per changed type and template, every file’s problems |
| command line | each workspace: `sent` while it is read only for approval, `approvedAt` since when it is approved and not merged; one linked to its copy on another site has `linked`, as `workspace status` says it | each workspace: `sent` while it is read only for approval, `approvedAt` since when it is approved and not published; one linked to its copy on another site has `linked`, as `workspace status` says it |
| command line | bring changes from another site: those merged there that this site lacks, or one of its workspaces to work on here | bring changes from another site: those published there that this site lacks, or one of its workspaces to work on here |
| command line | Named a workspace, the first pull opens it here to work in and links the two. Every one after it brings what changed there since the two last agreed into the workspace here, and needs no --from. What both changed differently is left here to settle: `crombolo workspace conflicts` lists it. With no workspace named, it brings the changes merged there that this site lacks. | Named a workspace, the first pull opens it here to work in and links the two. Every one after it brings what changed there since the two last agreed into the workspace here, and needs no --from. What both changed differently is left here to settle: `crombolo workspace conflicts` lists it. With no workspace named, it brings the changes published there that this site lacks. |
| command line | Only whoever sent it, while it waits or once it is approved and not merged. The workspace opens again as it was, and its approvers have nothing more to decide. | Only whoever sent it, while it waits or once it is approved and not published. The workspace opens again as it was, and its approvers have nothing more to decide. |
| command line | merge workspaces into Main, all or none: a dry run says what it would do and runs the checks | publish workspaces, all or none: a dry run says what it would do and runs the checks |
| command line | One that is approved and held is merged on its approvals, by anyone who may merge it, on its own. | One that is approved and held is published on its approvals, by anyone who may publish it, on its own. |
| command line | crombolo workspace merge "Spring sale" --dry-run | crombolo workspace publish "Spring sale" --dry-run |
| command line | crombolo workspace merge "Spring sale" --yes --accept-lossy property-retired | crombolo workspace publish "Spring sale" --yes --accept-lossy property-retired |
| command line | crombolo workspace merge "Spring sale" --yes --accept-lossy route-removed | crombolo workspace publish "Spring sale" --yes --accept-lossy route-removed |
| command line | crombolo workspace merge "Spring sale,Footer" --yes | crombolo workspace publish "Spring sale,Footer" --yes |
| command line | crombolo workspace merge "Recall notice" --without-approval --reason "Product recall" --yes | crombolo workspace publish "Recall notice" --without-approval --reason "Product recall" --yes |
| command line | merge, rather than only saying what would | publish, rather than only saying what would |
| command line | an administrator merges it without the approval it waits for; needs --reason | an administrator publishes it without the approval it waits for; needs --reason |
| command line | why it is merged without approval; recorded, and told to its approvers | why it is published without approval; recorded, and told to its approvers |
| command line | there when the merge changes nothing in Main (story 782) | there when it changes nothing in Main (story 782) |
| command line | Merge one workspace at a time without approval. | Publish one workspace at a time without approval. |
| command line | merging … as one | publishing … as one |
| command line | a workspace waiting on them, merged without their approval; repeatable | a workspace waiting on them, published without their approval; repeatable |
| command line | The threads on a page and its properties, oldest first, each with its id, which `content comment` answers, resolves and deletes by. Each workspace has its own; without --workspace, those in Main. With --merged, those the workspaces merged into the page left there, read only, newest merge first. | The threads on a page and its properties, oldest first, each with its id, which `content comment` answers, resolves and deletes by. Each workspace has its own; without --workspace, those in Main. With --published, those left there by the workspaces published to the page, read only, newest first. |
| command line | the threads of the workspaces merged into the page, read only | the threads of the workspaces published to the page, read only |
| command line | with --merged: how many threads the merges left | with --published: how many threads those workspaces left |
| command line | Values are given in the shorthand content files use: Markdown for rich text, a path for a picked page or media item, JSON for a toggle, a number or a list. The page is a draft until it is published: --publish publishes it too, through any approval its workflow asks for. One made with --workspace goes live when that is merged. | Values are given in the shorthand content files use: Markdown for rich text, a path for a picked page or media item, JSON for a toggle, a number or a list. The page is a draft until it is published: --publish publishes it too, through any approval its workflow asks for. One made with --workspace goes live when that is published. |
| command line | A page or Library item a workflow covers is rolled back in a workspace: --workspace names it, opened if there is none, and the site stays as it is until that is merged. There the versions are Main’s and the workspace’s own, and the rollback is the workspace’s newest version. | A page or Library item a workflow covers is rolled back in a workspace: --workspace names it, opened if there is none, and the site stays as it is until that is published. There the versions are Main’s and the workspace’s own, and the rollback is the workspace’s newest version. |
| command line | A page taken down stays down when its workspace is merged, even when it is changed there: this makes it go live with it. It undoes `content unpublish --workspace` too. | A page taken down stays down when its workspace is published, even when it is changed there: this makes it go live with it. It undoes `content unpublish --workspace` too. |
| command line | --workspace changes it in an open workspace, and the site stays as it is until that is merged. The page goes live with it, so --publish is not for one there. | --workspace changes it in an open workspace, and the site stays as it is until that is published. The page goes live with it, so --publish is not for one there. |
| command line | As the Inbox does: only for a stage whose groups you are in, never your own request where the workflow refuses that, and with a note where the workflow asks for one. The workspace is named by its name or key: --workflow chooses among the workflows you may decide it in, --stage among their stages, and the last approval merges it, unless it is held: --hold leaves it approved, to be merged with `workspace merge`. | As the Inbox does: only for a stage whose groups you are in, never your own request where the workflow refuses that, and with a note where the workflow asks for one. The workspace is named by its name or key: --workflow chooses among the workflows you may decide it in, --stage among their stages, and the last approval publishes it, unless it is held: --hold leaves it approved, to be published with `workspace publish`. |
| command line | A version a merged workspace wrote names the workspace, who merged it and who sent it for approval; `merges` lists every workspace merged into the page. `content comments --merged` lists their comments. | A version a published workspace wrote names the workspace, who published it and who sent it for approval; `workspaces` lists every workspace published to the page. `content comments --published` lists their comments. |
| command line | the merge that wrote it, by its id among `merges` | the workspace that wrote it, by its id among `workspaces` |
| command line | the workspaces merged into the page, newest first; left out by a site from before 0.108.0 | the workspaces published to the page, newest first; left out by a site from before 0.108.0 |
| command line | who merged it | who published it |
| command line | … … merged by …, …… | … … published by …, …… |
| command line | It runs again on every server within seconds. It changes no file. With --workspace, one that is off on the live site runs on that workspace’s site and preview only, and a merge does not turn it on. | It runs again on every server within seconds. It changes no file. With --workspace, one that is off on the live site runs on that workspace’s site and preview only, and publishing it does not turn it on. |
| command line | A change it applies asks what the same change merged by someone in those groups asks: their areas, start places and languages. The groups given replace the rule's own; its tokens stop working, and the job signs in again. | A change it applies asks what the same change published by someone in those groups asks: their areas, start places and languages. The groups given replace the rule's own; its tokens stop working, and the job signs in again. |
| command line | A change it applies asks what the same change merged by a person asks: --group names the user groups whose areas, start places and languages it has. Administrators is not one. | A change it applies asks what the same change published by a person asks: --group names the user groups whose areas, start places and languages it has. Administrators is not one. |

## As built

- **Migration 165** (`AddPublishedNames`, `packages/data/src/schema/published-names.ts`, 0.111.0) only adds: each
  group permission, permission on a page and CI rule holding `Crombolo.Workspace.Merge` also holds
  `Crombolo.Workspace.Publish`, and each webhook on an old event also names the new. Read, an old name is the new
  one. A credential, a service account and a profile store no such name of their own: their rights are their groups'
  and their rule's. The old rows go when story `619` takes the old permissions out
  (`docs/packaging-and-upgrades.md`, "Names renamed while two releases run").
- **The old settings** are refused by `loadConfig` whatever their value, an empty variable included, and beside the new
  ones. `crombolo upgrade check` reads the rest of the config past them, names them (`renamedSettings`) and is
  blocked, and names each webhook it will move (`webhookEvents`).
- **An old route** answers `410` with the new one, behind the same sign-in and permission as the new
  (`goneFor` in `workspaces.ts`). A page change's old id, `merge-<id>`, is a plain `404`.
- **Between releases** (`packages/cli/src/support/names-before.ts`, `docs/remote-protocol.md`, "Names from before
  0.111"): the command line reads a site from before under its names and shows today's, and refuses to publish there
  before sending anything. A bundle keeps `kind: "merge"`, so a change passes as it is.
- **The one old name still answered** is `kind: "merge"`, on the remote protocol's `GET changes?take=500` with nothing
  else in the query. It is what 0.110 and before ask to pull what a site published, and they drop any other kind.
  It goes at 1.0.
- **An import sent with `merge`** is `400`, code `renamed`, and nothing is written: ignored, it would leave the import
  waiting in its workspace with nobody told why.
- **A stored event's kind** in the outbox (`workspace-merged`, `approval:MergedWithoutApproval`) stays, as the release
  before drains the same outbox.
- `crombolo translation merge` keeps its name and `merged` in its answer. Its lines say publish, as what it does to the
  workspace is that.

## Acceptance criteria

- [x] No text a person reads in the back office, the command line, an e-mail or the audit log's new entries
      says merge of a workspace, and a test holds that for the plugin's files and the server's messages.
- [x] Every word is one the maintainer approved, or follows the rule under the table and is listed.
- [x] Every name in "The names" is as it says, and a test holds that no old one is answered or accepted.
- [x] An old command, flag or route does nothing and names the new one: a route with `410`.
- [x] A site setting `mainMergeOnly` or `CROMBOLO_MAIN_MERGE_ONLY` does not start and says the new name,
      whatever its value, and `crombolo upgrade check` says so before the upgrade.
- [x] A group's permission and a credential's scope to merge are, after the upgrade, the same right under
      the new name, with a test that nobody gains or loses one. A site file, a group or a profile that
      names the old one is read as the new, or refused naming it.
- [x] A webhook registered for `Crombolo.WorkspaceMerged` before the upgrade receives
      `Crombolo.WorkspacePublished` after it, with nobody registering it again, and `crombolo upgrade check`
      names it. The same for `Crombolo.MergedWithoutApproval`.
- [x] With one site on the release before and one on this one, a change is staged and published from each to
      the other and arrives whole, by push, by staging and between linked workspaces.
- [x] A site's discovery says that it answers the new names, so that a client can tell before it writes.
- [x] A command a person types at a site on the other side of this release is refused with a sentence saying
      which one to upgrade, and writes nothing, as far as the older one's answer allows.
- [x] The kind of a change that was a workspace's is answered under one name everywhere, listed in "The
      names" if it changes.
- [x] The audit log's entries from before are as written, and its filter finds both.
- [x] `docs/` says publish, the reference included; `clispec.json` and `surface.json` updated.
- [ ] The walkthroughs and the demo site say publish, in both languages, as approved, and
      `cli-site.integration.ts` still follows them.
- [x] Nothing a screen reader is told still says merge.
- [x] Browser and other tests look for the new words and names, and nothing else of them changes.
- [x] Tests on SQLite and Postgres, and release notes under breaking changes: a table of every old name
      and its new one, and what an operator must do before and after upgrading.

The one left waits for the maintainer: until the walkthroughs change, `tests/docs-commands.test.ts` fails, as they
name `crombolo workspace merge`, which is gone.

Tried between releases on 2026-12-24: 0.110.0 from npm and this checkout, each as the command line and as the site there. Both
ways, a workspace pushed, pushed again and pulled by its link, published there and its link ended here, what was published
pulled, a workspace opened from there level with it, a whole site staged and published, and a change staged or put straight
into Main all passed. `workspace merge`, `workspace publish`, `--merge` and `--to-main` were refused, writing nothing.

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
