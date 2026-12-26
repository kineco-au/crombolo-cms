# 854 — Types and forms is part of Code, and member types of Members

**Epic:** I — Hardening · **Priority:** should · **Size:** M · **Release:** 0.114.0
**Depends on:** —

## Story

As an administrator setting up a user group, I want one permission for the site's code, forms and types included, and one for
its members, member types included, so that each does what its name says.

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

**Decided** (2026-12-26):

- *Types and forms* goes. What it opened, *Code* opens; *Library* still opens blueprints too.
- Member types are changed with *Members*.
- **No group is given *Code* or *Members* for having held *Types and forms*:** *Code* runs on the server. The upgrade names the
  groups that lose something.

## What becomes of each group

| Held | After |
| --- | --- |
| *Types and forms* and *Code* | The same, but member types need *Members* |
| *Code* alone | Changes types and forms as well |
| *Members* | Changes member types as well |
| *Types and forms* alone | Loses types, forms and member types; keeps what else it holds |

## Plan

1. The rule for sensitive fields, first, with a test that fails without it.
2. `CHANGE_NEEDS` and every place that asks for `types`, `areaOfFile` and `CONTENT_PLACES` included.
3. The migration: the area taken from every group, CI jobs' groups included, and those that lose something remembered for the
   upgrade to name. The blueprint start place is kept.
4. The back office: the *Access* tab, the Components tab, *Member types* shown to whoever has *Members*, and a sensitive field
   read only to whoever may not change it.
5. Old names: `types`, `structure` and their section aliases are read and dropped with a warning, never read as `code`.

## Acceptance criteria

- [ ] The design is approved before the build: the *Access* tab, and a sensitive field someone may not change.
- [ ] Types, forms and blueprints are opened and changed with *Code*, in Main and in a workspace, and in what a publish asks.
      Blueprints are still opened with *Library*.
- [ ] Member types are opened and changed with *Members*. They still change while code is locked, and never in a workspace.
- [ ] Only someone in the *Sensitive data* group may change, delete or unmark a sensitive field of a member type, or delete a type
      or remove a composition that has one. Anyone else is told so, and may change the rest. The same holds from the command
      line and for a CI job.
- [ ] The upgrade gives no group a permission it did not hold, and `crombolo upgrade` and the release notes name what a group
      may lose. The groups that did are listed by name.
- [ ] A server on the release before, still running beside an upgraded one, gives nobody more than it did.
- [ ] A group file, bundle, command or extension naming `types` or `structure` is still read; the area is dropped, and it is said.
- [ ] `users groups new`, `update` and `sections` no longer offer `types`. `crombolo types` and `crombolo forms` ask for *Code*,
      and for a member type *Members*. No new command.
- [ ] An extension screen shown to people with *Types and forms* is shown to those with *Code*.
- [ ] `docs/permissions.md`, the guides and the release notes follow, with the migration.
- [ ] Tested on SQLite and Postgres, with a group of each kind in the table above.

## Not in it

- `remote:apply-types` and `remote:install-code`, what a CI job may send: they stay two permissions.
