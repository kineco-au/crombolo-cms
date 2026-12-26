# 854 — Types and forms, and Approvals, stop being permissions

**Epic:** I — Hardening · **Priority:** should · **Size:** L · **Release:** 0.114.0
**Depends on:** —

## Story

As an administrator setting up a user group, I want one permission for the site's code, forms and types included, and one for
its members, member types included, and approvers to find what waits on them with no permission to remember, so that each
permission does what its name says.

## Context

Asked for on 2026-12-26, looking at the design of story `853`. *Types and forms* does little alone, since types and forms
became code (stories `501`, `527`): `CHANGE_NEEDS` in `packages/api-management/src/authorization.ts` asks for *Code* as well to
change a content, media or data type or a form. Without *Code* it changes member types, shows the rest read only, imports the
types there are in files (`schema-import`), and opens blueprints, as *Library* does.

Member types are not code. Story `540` made them the site's settings on purpose: in `schema/member-types/`, changed while code
is locked, and never in a workspace. All of that stays. Their screen is under *Members* already (story `633`), shown only to
someone who also has *Types and forms*. Where a live site is named it is a card in *Settings*, and stays there.

**Sensitive fields.** A member type's field may be marked sensitive, which withholds it from anyone outside the *Sensitive data*
group (`packages/server/src/adapters/members.ts`). Found by reading, not tried: nothing stops someone who may change the type
from taking the mark off, then reading the field. Today that takes *Types and forms* and *Members*; it would take *Members* alone.

**Approvals.** A workflow says who approves, by naming people and groups. The *Approvals* area only decides whether requests are
listed in someone's Inbox (`packages/server/src/inbox.ts`, `workspacesShown` and `may.approval`); deciding one asks for *Site* or
*Approvals*. Found by reading, not tried: someone a workflow names, whose group has *Site* and not *Approvals*, may decide a
request that neither their Inbox nor its count ever shows. And someone with it can list every request on the site.

**Decided** (2026-12-26):

- *Types and forms* goes. What it opened, *Code* opens; *Library* still opens blueprints too.
- Member types are changed with *Members*.
- **No group is given *Code* or *Members* for having held *Types and forms*:** *Code* runs on the server. The upgrade names the
  groups that lose something.
- *Approvals* goes. A request is shown to whoever it involves: who is asked to decide it, decided it, sent it or works in its
  workspace, and administrators. *Form entries* stays.
- *Form entries* is a switch like the others, in place of None, Read and Review: on is to read them, with *See sensitive
  answers* to tick below, and *Approve, reject and delete* below that. The *Inbox* heading goes, with one card left under it.
- **Approving, rejecting and deleting entries needs *See sensitive answers*,** so nobody decides on what they can't see. A group
  that reviews without it, the built-in *Editors* among them, keeps reading only. None is given sensitive answers for it.

## What becomes of each group

| Held | After |
| --- | --- |
| *Types and forms* and *Code* | The same, but member types need *Members* |
| *Code* alone | Changes types and forms as well |
| *Members* | Changes member types as well |
| *Approvals* | Sees the requests that involve them, no longer every one |
| Neither *Approvals* nor *Site*, named by a workflow | Finds the request in the Inbox, and may decide it |
| *Types and forms* alone | Loses types, forms and member types; keeps what else it holds |

## Plan

1. The rule for sensitive fields, first, with a test that fails without it.
2. `CHANGE_NEEDS` and every place that asks for `types`, `areaOfFile` and `CONTENT_PLACES` included.
3. The migration: the area taken from every group, CI jobs' groups included, and those that lose something remembered for the
   upgrade to name. The blueprint start place is kept.
4. The back office: the *Access* tab, the Components tab, *Member types* shown to whoever has *Members*, and a sensitive field
   read only to whoever may not change it.
5. *Approvals*: the Inbox's list and count by who a request involves (`mayRead` in `workspace-requests.ts`), its section shown
   to whoever has something to find there, and the area taken from every group in the same migration.
6. Old names: `types`, `structure`, `approvals`, `workflow` and their section aliases are read and dropped with a warning,
   never read as `code`.

## Acceptance criteria

- [x] The design is approved before the build: the *Access* tab, and a sensitive field someone may not change (boards 10 and 12, 2026-12-26).
- [x] Types, forms and blueprints are opened and changed with *Code*, in Main and in a workspace, and in what a publish asks.
      Blueprints are still opened with *Library*.
- [x] Member types are opened and changed with *Members*. They still change while code is locked, and never in a workspace.
- [x] Only someone in the *Sensitive data* group may change, delete or unmark a sensitive field of a member type, or delete a type
      or remove a composition that has one. Anyone else is told so, and may change the rest. The same holds from the command
      line and for a CI job.
- [x] Whoever a workflow names finds the request in their Inbox, its count and `crombolo inbox`, whatever their group holds, and
      may decide it there, by link and with `crombolo approvals`.
- [x] A request is listed, in the back office and by `crombolo inbox` and `approvals list`, only to whoever it involves and to
      administrators. Who may approve is unchanged.
- [x] The Inbox is shown to whoever has *Site*, may read form entries, or has a request that involves them.
- [x] *Form entries* is a switch on the *Access* tab, with *See sensitive answers* below it when on, and *Approve, reject and
      delete* below that, which can't be ticked without it. Switching it off takes all three away.
- [x] Approving, rejecting, deleting and adding entries is refused to someone who may not see sensitive answers, saying so: in the
      back office, from the command line, and on a live site looked at from another copy. On an
      upgraded site someone in *Editors* and in the *Sensitive data* group had both, and still may until *Editors* is next
      saved; a new site's *Editors* never hold reviewing.
- [x] The upgrade takes reviewing from each group without sensitive answers and names it. A new site's *Editors* read only.
- [x] `users groups new` and `update` refuse `form-entries:manage` without `form-entries:sensitive`, naming what is missing. A
      group file from before with one alone is read as reading only, and it is said.
- [x] The upgrade gives no group a permission it did not hold, and `crombolo upgrade` and the release notes name what a group
      may lose. The groups that did are listed by name.
- [ ] A server on the release before, still running beside an upgraded one, gives nobody more than it did.
- [x] A group file, bundle, command or extension naming `types`, `structure`, `approvals` or `workflow` is still read; the area is dropped, and
      it is said.
- [x] `users groups new`, `update` and `sections` no longer offer `types` or `approvals`. `crombolo types` and `crombolo forms` ask for *Code*,
      and for a member type *Members*. No new command.
- [x] An extension screen shown to people with *Types and forms* is shown to those with *Code*, and one shown to those
      with *Approvals* to those who see the Inbox.
- [x] `docs/permissions.md`, the guides and the release notes follow, with the migration.
- [ ] Tested on SQLite and Postgres, with a group of each kind in the table above.

## Not in it

- `remote:apply-types` and `remote:install-code`, what a CI job may send: they stay two permissions.

## Implementation

- **Sensitive fields:** the guard is where a member type is written (`packages/data/src/sensitive-fields.ts`), asked of Main's
  writer, and before its file is (`sensitive-in-files.ts`).
- **Areas gone:** `droppedArea` (`renamed-names.ts`) drops `types`, `structure`, `approvals` and `workflow` wherever they are read.
  Types, data types and forms ask *Code*, member types *Members*.
- **No migration.** What a group held stays stored for a server on 0.113, is dropped as it is read, and goes when the group is
  saved. `groupsLosing` (`groups-losing.ts`) names who loses what, while an upgrade crosses into 0.114.
- **Requests:** `involves` and `list` in `workspace-requests.ts`; `seesInbox` in `ports.ts`. The section keeps its alias, as an
  extension names it, and no group is given it.
- **Form entries:** `entryAccess.manage` needs sensitive answers, except for an extension acting as itself. Someone's groups are
  added up first. A new site's *Editors* do not hold reviewing, so *Editors* with *Sensitive data* there reads and sees, and does
  not review; on an upgraded site it does, until *Editors* is saved again.
- **A sensitive field on the Design tab** is asked for through `umbCromboloHooks.keptPropertyTypes`. The fork must call it: until
  its commit is pinned the field looks editable, and the save is refused.
- **Browser tests:** `tests/browser/areas-dropped.browser.ts`.
