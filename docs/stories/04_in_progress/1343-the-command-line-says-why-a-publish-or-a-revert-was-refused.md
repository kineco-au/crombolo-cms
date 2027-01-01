# 1343 — The command line says why a publish or a revert was refused

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** 0.118.0
**Depends on:** 1325

## Story

As somebody publishing or reverting from the command line, I want to be told why it was refused, so that I know what to do next.

## Context

Both were found on 2027-01-01, on a running site, while the walkthroughs of `1125` were followed.

1. `crombolo workspace publish` on a workspace that had changed the same thing as Main printed “It cannot be published as it is.” and then `undefined is not an object (evaluating 'c.with.workspace')`, with exit code 1. The site had named the conflict in its answer.
2. `crombolo revert` with an id that no change has said “Nothing was reverted: --yes reverts it.” and ended with 0. With `--yes` it was refused. A name with a space in it got “The remote answered 405”, though `changes publish` and `changes edit` take a name.

**0.117.1 does the same.** It was run from its tag: the publish ends with the same words and exit code 1, and `revert` without `--yes` ends with 0 for an id or a name that no change has.

## Acceptance criteria

- [ ] `workspace publish` names each conflict with Main, or with the site it is linked to, says how one is resolved, and ends as conflicts found (exit code 22), with `--dry-run` and with `--yes`.
- [ ] A conflict with a workspace scheduled before it is said as it was.
- [ ] `revert` with an id or a name that no change has is refused with and without `--yes` (exit code 5), in a site's folder and with `--profile`.
- [ ] `revert` takes a name that one published change has, whatever its capitals. One that several have is refused, with their ids.
- [ ] The release notes say it.

No operation is added or changed, so nothing joins the pairs and sequences of 938.

## Implementation

- **The tests first.** `tests/workspace-cli.test.ts` (the publish in a site's folder) got the words above, and `tests/publish-says-why.test.ts` failed 3 of its 4. `tests/change-undo-cli.test.ts` failed in the folder (0 where 5 was expected) and with `--profile`.
- **The publish:** the site's `conflicts` are of two kinds, and the command took each for one with a scheduled workspace. Only those that have a `with` are (`withScheduled`, `packages/cli/src/support/workspace-commands.ts`). One with Main is among `blockers`, in the site's words, and those are printed now. `--settle all=mine` answers those with a scheduled workspace alone.
- **The revert, on `story-1325`:** `idToRevert` (`packages/cli/src/support/change-commands.ts`) takes an id as it is and looks a name up among the published changes, then among those not published yet, so that the site says of one of those that it isn't published. `changeToRevert` is the choice, apart from the reading (`tests/change-to-revert.test.ts`). Listing the changes needs *Crombolo.Remote.Pull*, which reverting doesn't: whoever lacks it is told to give the id. Without `--yes`, a site's 404 is a refusal now, but for one from before 0.112.0 (it doesn't offer `workspace-publish`), which has no preview of a revert.
