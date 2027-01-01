# A type changed in a hosted site's workspace with one command

**Status:** proposed, 2027-01-01. Found while story `1119` was built.

## The problem

`crombolo types new`, `update`, `rename` and the others take `--to <profile>` (story `374`): they change the files here, and then the
same type on a hosted site. Since `1119` a site takes changes to Main only from a workspace, so `--to` is refused for page, media, block
and data types, and is left for member types alone.

What takes its place is two commands more: the change is made in a workspace here, sent with
`crombolo workspace push <workspace> --to <site> --editable`, and published there. That works, and it needs a site here with a workspace
of its own, and "Install code on this site" there. Somebody with only the files and a profile has no short way.

## The proposal

`crombolo types … --to <profile> --workspace <name>` changes the files here, as now, and makes the same change in that workspace on the
hosted site. `--new` opens the workspace there, as it does for the other commands. Nothing on that site is live until the workspace is
published there.

- `--to` without `--workspace` is refused for all but member types, and the refusal names this way.
- It is sent to the route `--to` uses, `schema/edits`, which takes a `workspace` from then on. It answers what it answers now: what the
  change costs, and where the site's copy differs from the files here.
- `--all` makes the workspace's definitions match these files, and not the site's.
- A site on an earlier release has no such capability, and the command says so before it changes any file.

## Alternatives considered

- **Leave it at the two commands,** as 0.118.0 has it. Nothing to build. A change to one type takes a workspace here and three commands.
- **`--to` opens a workspace by itself,** named after the change. Shorter still, but a workspace nobody named is easily left behind, and
  every other command asks for the name (`1120`).
- **Send the files as a change made from disk,** with no site running here. It would serve more than types, and is the work of
  `workspace push` done again for a folder.

## For and against

- **For:** one rule for every command that changes something a workspace can hold; `374` is useful again for all types; no site has to
  run here.
- **Against:** one more meaning for an option on every type command, for the few who use `--to`; the check of the site's copy against the files has to
  be made against the workspace's, which may have been changed there by somebody else.

## Recommendation

Build it if people ask for it. Until then the guide's two commands do.

## Open decisions

1. Whether `--workspace` with `--to` names the workspace there, here or in both. Proposed: there only, as the files here are the folder's
   own. That differs from `--workspace` without `--to`, which names one here, so the help has to say it.
2. Whether `--publish` publishes it in the same command. Proposed: no, as no other command does.

## The work

1. `schema/edits` takes `workspace` and `new`, behind a capability, with the rights and refusals of a type saved in a workspace.
2. The flags in `packages/cli/src/support/hosted-schema.ts`, and the refusal's words.
3. `docs/schema-as-code.md`, `docs/remote-protocol.md`, and the guides generated again.
4. Tests on SQLite and Postgres: a type of each kind made, changed, renamed and removed there, published and undone.
