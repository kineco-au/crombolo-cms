# 1256 — Workflows and member types on a hosted site are set from the command line

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** L · **Release:** 0.118.0
**Depends on:** —

## Story

As an administrator of a hosted site, I want `crombolo workflows` and `crombolo types … --kind member` to change them there, so that a push or a deploy leaving them alone never leaves me without a way.

## Context

From `1222`: no push, pull, replace or deploy brings them and no change holds them. The maintainer refused a command that brings them from another site, 2026-12-31: "no to that - have specific member group and workflow commands". Read in the code, not run:

- **Member types reach a hosted site already,** with `--to <profile>` on `types new`, `update`, `rename`, `remove`, `property …` and `tab …` (`374`). It changes the files here first and the site after, and refuses where the two differ, unless told to. So it needs the site's folder, and there is no changing one there alone.
- **Workflows don't,** but for `workflows on` and `off`, which take `--profile`. They are kept in `components/workflows/`, which `POST schema/edits` doesn't take.
- **Removing a member type's field** retires it and keeps the values until `types purge`. Nothing says how many members have filled it in: no count of members was found in the check.

## Implementation (proposed)

- **Workflows:** `list`, `show`, `check`, `new`, `update`, `remove` and `stage add|update|remove` take `--profile`. Removing one says how many requests wait on it and withdraws them, as in a folder. One that names a user group the site lacks is refused, naming it.
- **Member types:** the same `types` commands take `--profile` for a member type alone, and change it there and not here. `--to` stays as it is. Any other kind is refused with `--profile`, naming `workspace push` and `--to`. `--profile` changes the hosted site only, `--to` both: settled 2026-12-31.
- **A field with members' answers:** the check counts it, naming the type, the field and how many members have filled it in, in a folder too. Removing it is refused until `--accept <id>`, and the id holds the count, so where more would be lost by then it is refused again.
- **At once,** for an administrator, in the audit log, with `--dry-run`.
- **Older remotes:** capabilities `workflow-edits` and `member-type-edits`, and a sentence for a site without one.
- **`types purge`** stays where the site runs.
- **A site where `schemaWritable` is false,** which is what production is without a schema store unless set, refuses, as today. Such a site can be set only by its own code, as `crombolo site deploy` stops bringing these. The words today are "This site's schema changes only with a deploy", which would no longer be true. For the maintainer to approve: "This site takes its workflows and member types from its own code. Change them there and release it."

### For people who host Crombolo

They have no command line in their own process. Proposed: `setDefinitions(config, { files, check, accept }, { vouchedBy: 'host' })` from `@crombolo/crombolo/host`, where `files` names each member type or workflow by its path, with its text, or null to remove it. It takes what they choose from a site file and is not a bringing of everything. What they asked for, 2026-12-31:

1. Either kind alone, so that a workflow naming a group the site lacks doesn't refuse the member types.
2. Before a replace as well as after it. They check, ask about any loss, set the member types and then replace the content.
3. `check` counts what is lost, and `accept` is tied to what was shown.
4. Every server takes it with no restart, and a start in production afterwards takes it too.
5. Trusted as `contentImport()` is, with `runtimeInstalls` off, and the passphrase of a sealed file taken: here, where the files are read out of it.
6. It says it is there: the export itself, and the capability on the remote.

**How they reach every server today,** read and not run:

- **A workflow** is read from the database each time, so every server judges by it at once. Saving one records the definitions' hash and raises no version, and a start in production takes it, on the files from before the save too (`1224`).
- **A member type** raises the version. The other servers take it up as they run, within 5 seconds, where a running server or an import raised it, which says so beside it (`1066`). `crombolo types sync` says nothing, and they wait for a deploy. So this function has to say so, from a task beside the servers too.
- **The files** are written in the folder of whoever makes the call. A server with a folder of its own goes on, and starts, on the files it has. A deploy with a newer version whose files lack the change puts it back, so the files a host builds from have to take it in.

**They have no other way.** A replace is the only call that changes member types on a live site for them today, and `1222` ends that. The set-up of `1258` is for a site nobody has used. A language added to a site in use would come in here too, where it is approved (`946`).

**To be decided by the maintainer: whether the host's function is wanted,** as the command that brought both was refused. Proposed: yes, as it sets what it is given by name.

**The pairs of `938`:** a member type and a workflow aren't among the kinds tried there. Proposed: a workflow set while a request waits, and a member type's field removed while a member is saved, each as a race of its own.

## Acceptance criteria

- [ ] Every part of a workflow and of a member type can be made, changed and removed on a hosted site with no folder of it here.
- [ ] Removing a field says the type, the field and how many members have filled it in; more by then is refused, and nothing is written.
- [ ] Two servers, one with files of its own: both take each change with no restart, and that one starts again in production.
- [ ] The host's function does the same with `runtimeInstalls` off, either kind alone, before a replace and after.
- [ ] Refused for anyone but an administrator. Each is in the audit log. A dry run changes nothing.
- [ ] An older remote, and a site where `schemaWritable` is false, are each said in words that are true.
- [ ] On SQLite and Postgres; the guides, `docs/remote-protocol.md`, `docs/api.md` and the release notes say it.
