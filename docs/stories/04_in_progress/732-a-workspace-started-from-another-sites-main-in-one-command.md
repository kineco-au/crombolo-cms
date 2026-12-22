# 732 — A workspace started from another site's Main in one command

**Epic:** S — Workspaces and changes · **Priority:** could · **Size:** S
**Depends on:** 729, 730, 731

## Story

As a developer starting a piece of work on my local site, I want one command that brings my site
level with the shared site's Main and opens a workspace that will push there, so that I start from
what the team has.

## Context

Asked for by another session, 2026-12-22. Today it is two commands: `crombolo workspace pull --from
<site>`, which brings what was merged there that this site lacks, then `crombolo workspace open`.
Nothing records where the new workspace's push should go. Story `731` makes the first step bring
only what is new; story `730` gives a workspace a link to record.

## Decisions

Taken 2026-12-22, each asked on its own:

1. **The command:** `crombolo workspace open <name> --from <site>`.
2. **Its partner is made at once:** opening also makes an empty workspace of the same name on that
   site, linked to it (story `730`). A name an open workspace has there refuses the whole command
   (story `729`), and so does a lack of the right to stage changes there: nothing is brought and
   nothing opened on either side.

## Acceptance criteria

- [x] `crombolo workspace open <name> --from <site>` brings this site level with that site's Main,
      opens a new workspace, and makes its linked partner there under the same name.
- [x] A name taken there, or no right to stage there, refuses before anything is brought.
- [x] A conflict while bringing the site level stops it: no workspace is opened, and the answer
      names the workspace holding the conflict, as `workspace pull` does.
- [x] `crombolo workspace push <name>` with no `--to` then sends it to the recorded site; `--to`
      still names another.
- [x] Without `--yes` it says what would be brought and opens nothing.
- [ ] Tests on SQLite and Postgres between two real sites.
- [x] `docs/workspaces.md`, the CLI reference and the release notes.

## Implementation

- **The command** is `packages/cli/src/commands/workspace/open.ts`, with `--from`, `--from-env` and
  `--yes`. The last two are refused without `--from`; `open <name>` without it is as before.
- **Asked first** (`mayOpenFrom`, `packages/cli/src/support/open-from.ts`): this site and that one
  are not the same; both offer `workspace-links`; no open workspace this person sees here has the
  name; and that site would take a workspace of that name from this person. The last is
  `PUT changes?check=true` there with an empty change, so its own rules answer: the name, *Apply
  changes*, `CROMBOLO_REMOTE_ACCESS`. Reading that site's changes comes before it and needs *Pull*.
- **Brought level** by `packages/cli/src/support/bring-changes.ts`, taken out of `workspace pull
  --from`, which uses it too.
- **The two opened** (`openLinked`): the workspace here by `POST workspaces`, then the first exchange
  of story `730` with nothing in it, which opens the one there under the name, linked, and records
  the link here. No route, capability or migration is new.
- **The last step failing:** whichever of the two was made is discarded, its link first, and the
  failure says how many changes were brought. What could not be discarded is named, with the
  command to finish.

**Decisions of the build.**
- The one there lands open to work in, not locked as a push without `--editable` does: it is empty,
  so there is nothing to look at first.
- A name taken here is refused too, with `--from` only: `push <name>` would find the other one.
- `-o json` lists what would be brought as `changes`, with or without `--yes`.
- `workspace pull --from` stopped by a refusal at either site (a right, a change too large to take)
  now fails with that site's words. It ended as a conflict with none named (exit code 22).
- On a site locked against editing the one there is made, but cannot be discarded there while it is
  open to work in, as one pushed with `--editable` cannot.
- A site locked against editing here still takes the changes and then refuses the workspace: the
  answer says both.

**Words a person sees.** `would open "Spring" here, and an empty "Spring" there, linked to it`,
`Nothing was brought or opened: --yes brings them and opens it.`, `Nothing was opened: --yes opens
it.`, `brought 2 change(s)`, `opened "Spring" (…)`, `linked to an empty "Spring" on …`, `left in "Two"
here to settle (…)`, `"Spring" was not opened here or on …`. Refused: `A workspace called "Spring" is
open on … already. Nothing was brought or opened.` with `Choose another name, or work in that one
here: crombolo workspace pull "Spring" --from … --yes`; `A workspace called "Spring" is open here
already.`; `… needs a newer crombolo to link a workspace to one on another site.` with `… has to be
upgraded first.`; `--from names this site itself.`; `Main is the site's own workspace: choose another
name.`; `A workspace needs a name of up to 255 characters.`; and the site's own words for a right.
Failed at the end: `Brought 2 change(s), but "Spring" was not opened here or on …: …`, `… could not be
opened here and on …: … An empty one may be left.`, `See whether it is left there: …`, `Discard the
one here: …`.

**Tests.** `tests/workspace-open-from.test.ts` (two running sites: each refusal with nothing changed at
either, the pair empty and linked, a merge-only and a locked site there, the last step failing in
each way), `tests/workspace-open-from-cli.test.ts` (three sites in folders, each command its own
process: the dry run, a name taken, brought and opened, `push` with no `--to` and with another, level
already, a conflict), and `tests/integration/workspace-cli.integration.ts` (from a hosted site over
HTTP). Ran on SQLite: these two and twelve beside them, 283 pass; the integration file alone, 2
pass; the docs, remote and locked-site files, 118 pass. Not run: Postgres, the full suites, the
browser suite.
