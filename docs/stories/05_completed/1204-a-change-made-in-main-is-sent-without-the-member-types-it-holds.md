# 1204 — A change made in Main is sent without the member types it holds

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** 0.118.0
**Depends on:** —

## Story

As somebody who passes one site's changes to another, I want a change that holds a member type to arrive without it, so that everything else in the change is not lost with it.

## Context

Found 2026-12-31 by people who host Crombolo, running two sites on 0.117.0 with one passing its changes to the other, and reproduced by them alone. Here the places were found in the code and nothing was run.

**What happens.** On a site whose host reports changes served, a person moves a page type into another folder in Main, then makes or changes a member type within ten minutes. Both gather in one `edit`. `GET changes/{id}/bundle` carries the type's file at its old and new place, its template at both, and `schema/member-types/cust.type.ts`. On the other site `PUT changes?stage=true` answers 400 `not-a-change`: the file "is a member type, which is the site's own setting and changed only in Main, so a change does not carry it" (`MEMBER_TYPE_PLACE`, `packages/server/src/workspace-schema.ts:325`).

So the type's move never reaches the other site, and later changes that touch the moved type are refused there: "is not as the change found it", or an import "this site does not have".

Staging a whole site already leaves member types and workflows out and says so (`680`, `674`; `change-transfer.ts:5157` and `5352`). A change made in Main is packed without that (`packChange`, `packages/server/src/remote-changes.ts:147`). It became reachable with `1020`, which lets member types and moves be made in Main again.

## Plan

An outline, settled when it is built.

1. **Sent without them.** The bundle of a change leaves out member types and workflows, by the one rule (`changeFileProblem`), and names each as left out, as a staged site does.
2. **Nothing else in it.** A change that holds only such files is sent as a change with nothing to take, which the receiver takes as done and a caller can tell from a failure.
3. **Taken from an older sender.** A site receiving a change that carries them, from a site on 0.117.0, leaves them out and names them, and takes the rest: it no longer refuses the whole.
4. **Seen from the command line:** `changes pull`, `workspace pull --from` and `workspace open --from` say what was left out, as the route does.

No operation is added: sending and taking a change are in the pairs and sequences of `938` and `1049` already. The second site's sequences gain a member type changed in Main beside another change.

## Acceptance criteria

- [x] A change holding a moved type and a member type is taken by the other site: the move arrives, the member type doesn't, and the answer names it as left out.
- [x] The same for a workflow's file.
- [x] A change holding only a member type is taken as a change with nothing in it, not refused, and what is answered can be told from a failure.
- [x] A bundle from a site on 0.117.0 that carries a member type is taken without it.
- [x] A later change to the moved type is taken, where today it is refused.
- [x] The commands that bring a change say what was left out.
- [x] The tests fail before the change, on SQLite and Postgres; the second site's sequences can change a member type in Main.
- [x] The release notes have it, with what a site that was refused such a change should do: take the change again.

## Implementation

**What the tests showed before the change:** the other site answered 400 `not-a-change`, and nothing arrived. `Member`, the member type every site begins with, was enough: the first move of a type wrote its file into the same change.

- **One rule, both sides:** `withoutSetInMain` (`packages/server/src/change-left-out.ts`) takes out what `changeFileProblem` calls a member type or a workflow, and names each path in the change's `leftOut`. `bundleOf` uses it for every change that is sent, sent back ones included; `unpackChange` for every one received, so one from 0.117.0 is taken too. The receiver names each in the answer's `leftOut`, and says why it stays in `notes`. A dependency on an earlier change that only the left-out file had is not sent.
- **Nothing else in it:** `?stage=true` takes it as `PUT changes` does: recorded as held, so it is not offered again, with no workspace left behind. It answers 200, `workspace: null`, `nothingToDo: true` and the notes; a failure is 400 or 409 without `nothingToDo`. Staged `into` a workspace that is there already, it joins it as any other change does.
- **A workflow's file** gets into no change made in the back office, as saving one records nothing. The tests put one in a bundle, as an older site might send it.
- **`674`'s refusal** of a change that carries a workflow gives way to this: its test in `tests/staged-definitions-refused.test.ts` now has it taken without the workflow. So does `680`'s of a change that carries a member type, in `tests/site-staging.test.ts`: it is the same route, and nothing is written or staged.
- **The commands** needed no change: `workspace pull --from` and `workspace open --from` already print `notes`. There is no `changes pull`: `workspace pull --from` with no workspace named is what brings changes.

No operation is added. The second site's sequences gain `addFieldBesideMemberType`, a member type and a field changed in one change of Main, a kept sequence with it, and the rule in `MAY_DIFFER` that a member type's file may differ where the answer named it.

**Tests:** `tests/change-without-member-types.test.ts`, `tests/second-site.test.ts` (1204), `tests/staged-definitions-refused.test.ts` and the kept sequence, on SQLite and Postgres. With the change taken out of the server, 11 of them fail on Postgres: 8 of the 9 in the new file, the other being of the pure rule, and 1204's two and one in the other two files.
