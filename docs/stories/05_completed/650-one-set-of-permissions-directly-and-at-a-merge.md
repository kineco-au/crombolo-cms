# 650 — One set of permissions, directly and at a merge

**Epic:** I — Hardening · **Priority:** must · **Size:** L · **Release:** 1.0
**Depends on:** —

## Story

As an administrator, I want what a group may change to be the same whether its people change it in
Main or merge it from a workspace, so that I set a group up once, can read what it allows in one
place, and nobody needs a separate permission to merge.

## Context

A change made directly is checked by the permission for its kind. A merge is checked differently
(`mergeNow`, `mergeRefusals` and `fileRefusals`, `packages/server/src/workspaces.ts`): first the
permission of its own, `Crombolo.Workspace.Merge` (story `380`), which only administrators hold and
the group editor does not offer; then each page's verbs at its place; then three checks by file
path. Read on 2026-12-18, kind by kind:

| What a workspace holds | Changed directly, it needs | At a merge today |
|---|---|---|
| Pages: create, change, publish, unpublish, move, reorder, delete | Site and Content, the page permission at its place, the start place, the language | The same |
| Who may see a page | Make a page members-only (`Umb.Document.PublicAccess`) | Change pages |
| Media | Media, upload and edit (`Crombolo.Media.Update`), the media start place | Checked as a page: Content, page permissions, the page start place |
| Library items and folders | Library, its permissions (`Umb.Element.*`), the Library start folder (story `635`) | Items checked as pages; folders made at a merge not checked |
| Blueprints | Components or Library | Checked as pages |
| Content, media and data types | Components and Code (stories `501`, `527`) | Components alone |
| Languages | Translation (story `419`) | Components |
| Dictionary | Translation | Nothing |
| Templates, shared code, stylesheets, scripts | Code | Code |
| Forms and workflows | Components and Code | Code alone |
| Settings a workspace holds (story `544`): SEO, redirects made by hand, synonyms, media access, extensions' settings | Settings | Nothing |
| Rows of the site's own tables (`data/`) | To be settled (decision 4) | Nothing |
| The site's own code (`site/`) | An administrator | An administrator |
| A schedule on a page | Publish | Not confirmed (to be checked while building) |

So the permission to merge is, today, the only thing between a person and a workspace's settings and
dictionary; someone with Content merges media they could not upload, outside their media start
place; and someone with Media and not Content cannot merge a photo. A person's own workspace
(`CROMBOLO_WORKSPACES_REQUIRED`, story `397`) already merges a page as it is published with no
permission to merge, on the page's own checks.

Two permissions also exist that the group editor cannot give: `Crombolo.Workspace.Merge` and
`Crombolo.Remote.ImportMembers` (a members file imported through the remote). And nothing in `docs/`
lists every permission and what it allows.

Server actions are story `645`'s: a workspace holds none, and a merge takes none.

## The rule

**A person may merge a workspace when they could make every change in it directly.** One function
answers "may this person make this change" for each kind, and the direct write and the merge both
ask it, so the two cannot drift again. The merge's preview names each change the person may not
make, as it does for pages now.

## Decisions

Taken 2026-12-18, each asked on its own.

1. **The permission to merge goes before 1.0.** This story stops checking
   `Crombolo.Workspace.Merge` and marks it deprecated; story `619` removes it: a migration takes it
   out of any group, and anything naming it afterwards is refused, saying it is gone.
2. **Whose workspace:** whoever may work in it, its owner, a person it is shared with or someone in
   a group it is shared with, may merge it. An administrator may merge any. An editor it is only
   shown to may not.
3. **A change staged from another copy of the site** needs "Apply changes from another copy of the
   site" (`Crombolo.Remote.ApplyChanges`) to apply, to send back and to open to work in; applying
   also needs each change's own permission, as any merge does.
4. **Rows of the site's own tables:** in a staged change, Apply changes covers them; in any other
   workspace only an administrator merges them. No new permission.
5. **`mayMerge` is per workspace:** each workspace's answer says whether this person may merge that
   one (decision 2). The site-wide `mayMerge` goes. The Merge button shows on it; the merge view
   names each change the person may not make.
6. **Import members is in the group editor,** on Data Transfer under a new heading "Members":
   "Import members to this site", with the line "A members file: adds and changes the people who
   sign in to the site, their passwords included." Words approved 2026-12-18. One row in a tab that
   exists, so no design board. The permission to merge is shown nowhere.

## Acceptance criteria

- [x] One check per kind, used by the direct write and by the merge: pages, who may see a page,
      media, Library items and folders, blueprints, types and data types, languages, the dictionary,
      templates and shared code, forms and workflows, settings, the site's own tables, the site's own
      code, and a schedule.
- [x] A merge is refused, naming each change, where the person could not make it directly: the
      table's right-hand column matches its middle one. The preview lists the same refusals.
- [x] Media is checked against Media and the media start place; a Library item or folder against the
      Library's permissions and start folder; neither against Content.
- [x] `Crombolo.Workspace.Merge` is not checked anywhere and is marked deprecated; `crombolo upgrade
      check` names the groups that hold it. Story `619` removes it.
- [x] A workspace is merged by its owner, a member or an administrator (decision 2), and by nobody
      it is only shown to. `mayMerge` is answered per workspace, and the site-wide one is gone.
- [x] A staged change is applied, sent back and opened to work in with Apply changes (decision 3).
- [x] Rows of the site's own tables merge with Apply changes in a staged change, and otherwise only
      for an administrator (decision 4).
- [x] A person's own workspace merges a page as before, on the same checks.
- [x] A page a workflow covers still goes for approval; nothing here skips one (stories `367`, `369`,
      `488`).
- [x] The command line (`crombolo workspace merge`, and its preview) answers as the back office
      does, refused with the same names; `crombolo groups` shows a group's permissions by the names
      the doc uses.
- [x] Data Transfer in the group editor has "Members" with "Import members to this site"
      (decision 6), and passes the accessibility sweep.
- [x] `docs/permissions.md`: every area, level and permission, what each allows, which ones an
      administrator holds only when a group names them, and the table above as it stands after this
      story. `docs/workspaces.md` ("Merging") and `docs/remote-protocol.md` point at it.
- [x] Tests: for each kind, a person with its permission merges it and one without is refused by
      name, directly and at a merge, from the same table of cases; media and Library start places;
      the deprecated permission granting nothing; a member, an owner and someone only shown the
      workspace; staged changes; table rows; the person's own workspace. On
      SQLite and Postgres.
- [x] Release notes, with an upgrade note: who may merge changes, the permission to merge is
      deprecated and goes in 1.0, `mayMerge` moves to each workspace, and a merge that passed before may be refused where the person lacks the permission
      for a kind (types now need Code too, languages need Translation).

## Where it is

Built 2026-12-18, uncommitted on `story-650`.

- **One check per kind.** `mayChangeAt(principal, kind, place, acts)` for pages, media, Library
  items and blueprints, and `mayChangeArea(principal, area)` over `CHANGE_NEEDS` for everything
  kept as files or settings (`packages/api-management/src/authorization.ts`). The direct writes'
  section and start-place checks read the same tables (`sectionRequirements`, `startOf`,
  `grantedOn`); `areaOfFile` (`packages/server/src/change-areas.ts`) names the area of each file
  a workspace carries. `mergeRefusals` and `fileRefusals` (`workspaces.ts`) ask them, each
  refusal naming the change; the preview lists the same.
- **Schedules** (the open row): a schedule set in a workspace, or carried by a staged change,
  needs Publish at the page and its languages, as `PutDocumentByIdPublish` with a schedule does.
- **Staged folders** (story 616): making a Library or blueprint folder a staged change files an
  item in needs Create where it is made.
- **Who may merge:** `mayMerge(workspace, principal)`: owner, member, shared group or
  administrator; a staged change needs Apply changes too. Each workspace answers `mayMerge`;
  `GET …/mine` no longer does. An administrator not in a workspace may now `POST …/merge` it.
  Send back and open to work in ask Apply changes (`mayApplyChanges`, as the remote has it).
- **Deprecated:** `Crombolo.Workspace.Merge` is checked nowhere, marked `@deprecated`, listed in
  `DEPRECATED_PERMISSIONS` and left out of `LISTED_PERMISSION_NAMES`; `crombolo upgrade check`
  prints and answers (`deprecated`) each group naming it.
- **Group editor:** Data Transfer, Members, "Import members to this site". The sweeps open it as
  a screen of their own ("A user group's Data Transfer"); axe found "Install code on this site"
  unreadable in Dark (its warning box kept the page's light text), now drawn in the theme's
  warning text colour. axe in all three themes and the keyboard pass are clean.
- **Docs:** `docs/permissions.md`; `workspaces.md`, `remote-protocol.md`, `changes.md`,
  `development.md` and the release notes point at it.
- **Tests:** `tests/one-set-of-permissions.test.ts` (one table of cases, directly and at a merge,
  with and without, start places, who may merge, staged, table rows, the deprecated permission),
  `tests/merge-permissions.test.ts` (media, Library and schedules at a real merge),
  `workspace-merge-api`, `workspace-admin-read`, `workspace-backoffice`, `permission-levels`.

## Notes

- This tightens some merges (types, languages, forms, who may see a page, settings, the dictionary)
  and loosens who may merge at all, so it changes what `618` promises: before `618`.
- The approvals proposal ([`approvals-per-workspace.md`](../../proposals/approvals-per-workspace.md),
  decision 6: who may send a workspace) follows this rule if it is accepted.
