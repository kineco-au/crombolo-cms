# 1255 — User groups on a hosted site are set from the command line

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 0.118.0
**Depends on:** —

## Story

As an administrator of a hosted site, I want `crombolo users groups` to make, change and remove its groups there, so that nothing about a group needs a deploy.

## Context

From `1222`: a push, a pull, a replace and a deploy stop bringing user groups, as "they can be set via CLI commands" (the maintainer, 2026-12-31). On a hosted site they can't all be. Read in the code, not run:

| | In the site's folder | With `--profile` |
| --- | --- | --- |
| `list`, `show`, `new`, `remove`, `export` | yes | no |
| `update`: name, description, icon, sections, permissions, languages | yes | no: "change them in the site and deploy it" |
| `update`: start places, shared fields, blueprints, owners | yes | yes |
| `access` | yes | yes |

The remote takes a group's file today, from an administrator signed in as themselves (`POST schema/edits`, `482`), at once and with a dry run. Taking the file away leaves the group, and a group made in the back office has no file.

## Implementation (proposed)

- **`list`, `show`, `new`, `update`, `remove` and `export` take `--profile`** and do there what they do in a folder, at once, writing nothing here. `export --profile` makes a group of the back office one of that site's files, as it does in a folder.
- **Removal** is a route of its own: it takes the file and the group away together, moves its people with `--move-users-to`, and asks about their open workspaces first, with `--new-owner`, as in a folder.
- **A group with no file** is refused as in a folder, naming `export`.
- **Who:** an administrator signed in as themselves, never CI, an API client or a tool acting for a person (`482`). In the audit log, by the group's name.
- **A site whose groups are decided elsewhere** (`groups.managedBy`) refuses, as now.
- **Older remotes:** a capability, `user-group-edits`. Without it: "<site> needs a newer crombolo to change user groups from the command line." What works there today goes on working.
- **`--dry-run`** says what would change. `--no-apply` is for a folder, and is refused with `--profile`.

**A site where `schemaWritable` is false** refuses, as today. For the maintainer to approve: "This site takes its user groups from its own code. Change them there and release it."

**To be decided by the maintainer:** whether a pipeline may move groups. "Never CI" above stands unless that answer changes it.

**The pairs of `938`:** none. No page, media item, Library item or type is changed by a group. Tried with two people changing one group at once instead.

## Acceptance criteria

- [ ] Every part of a group can be made, changed and removed on a hosted site, and read back.
- [ ] Removing one with people asks where they go; nothing is left half done where a step is refused.
- [ ] CI, an API client and a tool acting for a person are each refused, and so is somebody who isn't an administrator.
- [ ] Each is in the audit log. A dry run changes nothing.
- [ ] An older remote is said in words. No sentence says to deploy a group.
- [ ] On SQLite and Postgres; the guides, `docs/remote-protocol.md`, `docs/schema-as-code.md` and the release notes say it.
