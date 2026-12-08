# 552 — A locked site takes its groups from whoever defines them

**Epic:** E — Cross-cutting · **Priority:** must · **Size:** M
**Depends on:** 405, 482, 543

## Story

As a host that keeps one definition of each user group for every copy of a site
(`groups.managedBy`), I want a locked site to take those definitions from me as an unlocked
one does, so that a site whose content is locked still has the groups its people sign in to.

## Context

Story 405 lets a host define a site's user groups from outside it: with `groups.managedBy`
naming API clients, only those clients create, change or delete a group, and everyone else
is refused, administrators included. A change cannot carry a group's definition on such a
site (`change-transfer.ts`, "a group's definition is the directory's, never a change's").

Story 543 then classed every user-group write on a locked site as content
(`locked-writes.ts`: `PostUserGroup`, `PutUserGroupById`, `DeleteUserGroup`,
`DeleteUserGroupById`), refused before `managedBy` is asked. So on a site that is both
locked and managed, nobody can write a group: not the clients 405 names, and not a change,
which 405 and 482 refuse. A locked site made new has no groups beyond the built-in ones, and
a group defined outside it never arrives.

The two settings mean different things. The lock says content arrives only by a change from
the site where it is made. `managedBy` says a group's definition is neither that site's nor
this one's: it is the host's, kept once for every copy. Where both are set, the groups are
not content.

## Decided

- **A managed site's groups are not content when locked.** With `groups.managedBy` set, a
  user-group write on a locked site is `allowed` for a principal `managedBy` names, and goes
  on to 405's own check. Without `managedBy`, the lock refuses it as 543 has it.
- **Everyone else is refused as 405 has it,** in 405's words ("Managed outside this site"),
  not the lock's: the group is managed elsewhere, not edited on another copy.
- **A managed group never travels.** A group saved by a managing client is not recorded in a
  workspace or as an outside change, so no change made on the site carries a group file and
  no other copy refuses one for it. No group file is written for it (see planning below).
- **The other ways in follow the same rule:** a remote route or schema edit that writes a
  group (`remote-users.ts`, `schema/edits`) is allowed on a locked, managed site for a
  managing client only.

## Found in planning (2026-12-09)

- **A managed group's file travels today.** Every file under `schema/` is listed for changes
  (`LISTED` in `packages/data/src/repositories/site-files.ts`), so a group file written on
  the site where content is made is recorded as an outside change and carried in its next
  change, which a managed copy refuses whole (`change-transfer.ts`).
- **A save writes a group's file only where one exists** (`adapters/users.ts`, update), and
  only where the schema is writable; where not, a save that would rewrite it is refused
  (`DeclaredInFiles`). On a locked production copy that refuses the host's saves.
- **A workflow cannot name a group with no file.** The designer and the command line name an
  approver by importing its file and refuse one without (`setup-write.ts`, `groupName`), so
  on a managed site, where groups are made through the API, no workflow can name one. Inside,
  approvers are already aliases (`core/workflows.ts`): approval, counts and "nobody can
  approve" all work by alias.

## Decided in planning (2026-12-09)

- **Workflows name approver groups by alias, and only by alias:** `approvers: ['legal',
  'brand']`, on every site. A hard cutover: a workflow whose approvers import a group file is
  refused where workflows are read (at sync, in a change, a schema edit or a bundle), saying
  which workflow and to name its groups by alias instead; the `workflow()` helper's type takes
  strings only. The designer and the command line write aliases. The repo's own workflows,
  templates, demo and docs are converted. Saving a workflow still refuses a group the site
  doesn't have. The release's upgrade notes say a site must convert its workflows before
  upgrading.
- **Group files stay out of a managed site.** With `groups.managedBy`, 405 and 482 go on
  refusing a change, schema edit or bundle carrying a group file, and a managing client's
  save never writes, creates or checks one: `DeclaredInFiles` does not apply there. A
  managed group's save is a database write only, so it is in no workspace and no change.
- **The status check names what the host has yet to make:** on a managed site, "Approval
  workflows" lists each group a workflow names that is not here, "Group <alias>: missing in
  this site". Sending for approval is refused as it already is (story 229).
- Unmanaged sites keep their group files as 228 has them.

## Acceptance criteria

- [ ] On a locked site with `groups.managedBy`, a managing client creates, changes and
      deletes a user group through the Management API (and `remote-users.ts`), start nodes
      and per-item permissions included, with no group file written.
- [ ] On the same site an administrator, a service account `managedBy` does not name, and a
      change carrying a group file are refused, in 405's words.
- [ ] On a locked site without `groups.managedBy`, every user-group write is refused as 543
      has it.
- [ ] A group saved by a managing client on the site where content is made is in no
      workspace and no change; the next change from it is applied on a locked, managed copy.
- [ ] A workflow naming approvers by alias loads, is approved through, and is written by the
      designer and the command line.
- [ ] A workflow importing a group file is refused, naming the workflow and saying to name
      its groups by alias, at sync and when a change, schema edit or bundle brings one.
- [ ] A workflow naming a group not on a managed site: the status check says "Group <alias>:
      missing in this site", and sending is refused naming it.
- [ ] `tests/locked-writes.test.ts` holds the rule; docs/configuration.md ("What a locked
      site takes", "User groups defined outside the site") and docs/workflows.md say so.

## Not in scope

- Who is in a group, which a locked site already writes itself (543).
- Defining groups from a change: 482 keeps that to an administrator in person, on a site
  whose groups are not managed.
