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
- **A site where `schemaWritable` is false,** which is what production is without a schema store unless set, refuses, as today. Such a site can be set only by its own code, as `crombolo site deploy` stops bringing these. The words today are "This site's schema changes only with a deploy", which would no longer be true. It says, in the maintainer's words (2027-01-01): "Workflows can't be changed here, as this site's code sets them. Change them in components/workflows/ then restart the server." Member types say the same of `schema/member-types/`.

### For people who host Crombolo

**Decided by the maintainer, 2026-12-31 (question 51, A):** people who host get calls in their own process, for member types here and for languages in `946`, on a site in use. No wider than this:

- **`setDefinitions(config, { files, check, accept }, { vouchedBy: 'host' })`** from `@crombolo/crombolo/host`. `files` names each member type by its path, with its text, or null to remove it. It sets what it is given by name, and is not a bringing of everything.
- **`check` counts first what would be lost,** and answers it as data: the type, the field, the field's type, and how many members have an answer in it.
- **What was shown holds at the call.** A person may agree minutes later. `accept` is tied to what was shown: that much is taken, and the call is refused where more would go by then, with nothing written.
- **A call that only adds has nothing to ask:** no `check` first and no `accept`.
- **Whole or nothing,** in the audit log as done by the host, on a site whose content is locked too, with `runtimeInstalls` off.
- **It says it is there:** the export itself, and a capability. It is supported API, so `bun run generate` and the API docs have it.
- **Workflows are left out,** as nobody asked for them. A workflow's file is refused by name. The function could take them: they are files saved in the same way.

**The process that calls isn't the one that serves.** People who host call it from a one-off process beside the site's running servers, on the same database, as they do `contentImport()`. So "no restart" means servers already running in other processes, which take the change up by themselves.

**Their order:** languages, and the member types and fields that are added, before the replace; what is removed, after it.

**A site whose version was lowered.** On 0.117.1 a replace by a package with a lower version of the definitions leaves markers above the site's version. A member field so marked is shown and can be changed, but isn't required until the version reaches the old one. `1261` mends the markers. The function's tests include such a site.

What they asked for, 2026-12-31:

1. Member types without workflows. Their live sites run with workflows off (`CROMBOLO_WORKFLOWS=false`); the site people edit on has them as any site does, and needs no host call for them.
2. Before a replace as well as after it. They check, ask about any loss, set the member types and then replace the content.
3. `check` counts what is lost, and `accept` is tied to what was shown.
4. Every server takes it with no restart, and a start in production afterwards takes it too.
5. Trusted as `contentImport()` is, with `runtimeInstalls` off, and the passphrase of a sealed file taken: here, where the files are read out of it.
6. It says it is there: the export itself, and the capability on the remote.

**How they reach every server today,** read and not run:

- **A workflow** is read from the database each time, so every server judges by it at once. Saving one records the definitions' hash and raises no version, and a start in production takes it, on the files from before the save too (`1224`).
- **A member type** raises the version. The other servers take it up as they run, within 5 seconds, where a running server or an import raised it, which says so beside it (`1066`). `crombolo types sync` says nothing, and they wait for a deploy. So this function has to say so, from a task beside the servers too.
- **The files** are written in the folder of whoever makes the call. A server with a folder of its own goes on, and starts, on the files it has. A deploy with a newer version whose files lack the change puts it back, so the files a host builds from have to take it in.

**They have no other way.** A replace is the only call that changes member types on a live site for them today, and `1222` ends that. The set-up of `1258` is for a site nobody has used. A language on a site in use is a call of its own (`946`).

**The pairs of `938`:** a member type and a workflow aren't among the kinds tried there. Proposed: a workflow set while a request waits, and a member type's field removed while a member is saved, each as a race of its own.

## As built

- **What members lose** is counted in the sync's own transaction (`packages/data/src/repositories/member-answers.ts`), a composition's fields under each type that has them. `answersAccepted` refuses the sync where more goes; a deployment doesn't pass it and is asked nothing. Members can't be saved meanwhile.
- **One edit for all three who make it** (`edit` in `packages/server/src/schema-transfer.ts`): whoever changes the schema, an administrator, and the host. What each may hold and whether it goes ahead are `editProblem` and `editDecided`, tried in `tests/definition-edit-decisions.test.ts`.
- **Workflow files older than Settings** are brought level first (`1228`), so an edit never puts an older workflow back.
- **`--profile`** lays the site's definitions out in a temporary folder and makes the change there as in a site's own (`packages/cli/src/support/definitions-there.ts`). Only `schema/…` and `components/…` files are taken from the site. Only the flag names the site: `CROMBOLO_PROFILE` doesn't move these commands, as a change made in a folder would then go to a live site.
- **The host's calls** (`packages/server/src/host-definitions.ts`) run under a node name of their own, so no server passes over what they tell the others.
- **No command for the host's calls:** they are the functions of a process, and `types`, `workflows` and `languages` are the commands of the same operations.
- **A branch** that a workflow covers is named by its page's id with `--profile`.

## Acceptance criteria

- [x] Every part of a workflow and of a member type can be made, changed and removed on a hosted site with no folder of it here.
- [x] Removing a field says the type, the field and how many members have filled it in; more by then is refused, and nothing is written.
- [x] Two servers, one with files of its own: both take each change with no restart, and that one starts again in production.
- [x] The host's function sets and removes member types by name with `runtimeInstalls` off and content locked, before a replace and after, whole or nothing. It is in the audit log as the host's. A workflow's file is refused by name.
- [x] Called from a process beside a running server, on SQLite and on Postgres: that server shows the new field, and no longer a removed one, within 5 seconds (`1066`) and with no restart.
- [x] `check` names the type, the field, its type and how many members have an answer. The call made later takes what was shown, and is refused where more would go.
- [x] A call that only adds needs neither `check` nor `accept`.
- [x] Tried on a site whose version of the definitions was lowered by a replace (`1261`): a required field set there is required.
- [x] Refused for anyone but an administrator. Each is in the audit log. A dry run changes nothing.
- [x] An older remote, and a site where `schemaWritable` is false, are each said in words that are true.
- [x] On SQLite and Postgres; the guides, `docs/remote-protocol.md`, `docs/api.md` and the release notes say it.
