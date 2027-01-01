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

## Implementation

- **`list`, `show`, `new`, `update`, `remove` and `export` take `--profile`** and do there what they do in a folder, at once, writing nothing here. `export --profile` makes a group of the back office one of that site's files, as it does in a folder.
- **Removal** is a route of its own: it takes the file and the group away together, moves its people with `--move-users-to`, and asks about their open workspaces first, with `--new-owner`, as in a folder.
- **A group with no file** is refused as in a folder, naming `export`.
- **Who:** an administrator signed in as themselves, never CI, an API client or a tool acting for a person (`482`). In the audit log, by the group's name.
- **A site whose groups are decided elsewhere** (`groups.managedBy`) refuses, as now.
- **Older remotes:** a capability, `user-group-edits`. Without it: "<site> needs a newer crombolo to change user groups from the command line." What works there today goes on working.
- **`--dry-run`** says what would change. `--no-apply` is for a folder, and is refused with `--profile`.

**A site where `schemaWritable` is false** refuses, as today. It says, in the maintainer's words (2027-01-01): "User groups can't be changed here, as this site's code sets them. Change them in schema/user-groups/ then restart the server."

**Decided by the maintainer, 2027-01-01:** a pipeline may not change groups. Only an administrator signed in as themselves does, as above. A site that keeps its groups in its own code still sets them by releasing it.

**Built (2026-12-31).** What a change makes of a group is decided in `packages/server/src/group-definitions.ts` and `group-places.ts`, pure, for the folder and the hosted site alike. `hosted-groups.ts` reads, asks everything that can refuse, and writes the file with a schema edit, then what the database keeps. `remote-groups.ts` holds the requests. The commands say it through `packages/cli/src/support/hosted-groups.ts`.

- Two people at once: the file and the settings are compared by hash as they are written, and the one who comes second is decided again on what the first left.
- Open workspaces are handed over just before the file is written. If that write is then refused, which takes somebody else's change in between six times, they stay with the new owner named.

**Found on the way, and mended:**

- **The starter groups couldn't be exported,** in a site's folder either, in 0.46.0 to 0.117.1. The export failed in words and wrote no file. They hold four old verbs that allow nothing, which are left out of the file now.
- **A group another group's file names as owner could be removed,** in *Users* or from the command line, in 0.63.0 to 0.117.1. The site then didn't start on its next new version of its definitions. Seen by a test on the commit before the mend, not on a release; the releases are read from the code. The removal is refused now, in both places.
- **A group's file naming an owner or a language the site hasn't got** ended an edit of the schema in a server error. The files were as before: the check before the write is what failed. It is refused in words now, and by a dry run and `upgrade check`.

**The pairs of `938`:** none. No page, media item, Library item or type is changed by a group. Tried with two people changing one group at once instead.

## Acceptance criteria

- [x] Every part of a group can be made, changed and removed on a hosted site, and read back.
- [x] Removing one with people asks where they go; nothing is left half done where a step is refused.
- [x] CI, an API client and a tool acting for a person are each refused, and so is somebody who isn't an administrator.
- [x] Each is in the audit log. A dry run changes nothing.
- [x] An older remote is said in words.
- [x] No sentence says to deploy a group. (`setByCode`, `tests/definition-edit-decisions.test.ts`, `tests/hosted-user-groups.test.ts`)
- [x] On SQLite and Postgres; the guides, `docs/remote-protocol.md`, `docs/schema-as-code.md` and the release notes say it.
