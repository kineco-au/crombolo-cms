# 1107 — The faults in types are read for what they share

**Epic:** T — Types and templates · **Priority:** should · **Size:** S · **Release:** 0.119.0
**Depends on:** —

## Story

As the maintainer, I want to know whether eighteen faults in types have one cause, so that the next release mends that and not a nineteenth.

## Context

Asked for by the maintainer, 2026-12-30, after [one place for each rule](../../proposals/one-place-for-each-rule.md): the other places where one thing is done by two pieces of code. Found from the sizes of the files and the stories of 0.117.0, not from the code read line by line, which is why a reading comes first.

Eighteen of 0.117.0's stories are faults in types and their files: `972` to `977`, `996` to `998`, `1004` to `1008`, `1063`, `1066`, `1069` and others. The proposal put nothing forward for them, having seen no one cause. The best guess is that a type is written two ways, by the back office into the database and by files on disk, with each made to agree with the other after the fact, on every server; and that a type in a workspace is a third.

`1097` puts the saving of a type on the journal, and `1101` measures it. Neither says whether the design is right.

Not to be started before 0.118.0 is out.

**Looked at again, 2026-12-31,** from the index and the story docs, with nothing run. There are more than eighteen: the index has these for 0.116.0 and 0.117.0, before any is read for its cause.

- **0.116.0:** `899`, `901`, `903`, `904`, `909`, `912`, `922`, `923`, `928`, `929`, `933`, `936`.
- **0.117.0:** `972` to `977`, `996` to `998`, `1004`, `1005`, `1007`, `1008`, `1013`, `1026`, `1046`, `1062`, `1063`, `1066`, `1069`, `1074`, `1101`, `1130`, `1131`.
- **0.118.0,** to see whether it goes on: `1109`, `1127`, `1142`, `1205`, `1228`, `1229`.

**Part of the answer is written.** [`workspace-types-as-changes.md`](../../proposals/workspace-types-as-changes.md) names one cause, that a workspace builds rows of its own for every type, and says that how many faults came from it hasn't been counted. This story counts them. It doesn't write that proposal again.

**What it waits for:** 0.118.0. Nothing else, as it reads and changes no code. It is best read before `1183` and `1231` are built, as both change how types are judged and written. `1097`, `1099`, `1157`, `1180`, `1190` and `1194` are near it, and the proposal says what each already takes away.

## Plan

Provisional: written for the recommended options above; it is settled with the maintainer once 0.118.0 is finished.

There is nothing to decide before it is read: its result is a proposal, which the maintainer accepts or not.

1. **Make the list again** from `docs/stories/completed.md`, with what 0.118.0 added. Leave out what only names a type and is a fault elsewhere, and say which were left out.
2. **Read each story's doc and its commit,** and write a line for what went wrong and one cause of five: the database and the files disagreeing; servers disagreeing; a workspace and Main disagreeing; a value left by a type that changed; something else. Where two fit, the one that would have prevented it.
3. **Draw the ways a type is written,** a table for each of Main, a workspace and a second server: who writes the database, who writes the files, who reads which, and what makes them agree. Start from `syncOnce` (`packages/schema/src/sync.ts`), `adapters/content.ts` and `adapters/schema-files.ts`, `workspace-schema.ts`, the `#write` of `content-types.ts`, and the publish in `workspace-merge-run.ts`. Give file and function for each arrow.
4. **Count.** How many faults each cause has, how many the proposal on a workspace's types would have prevented, and how many `1097`, `1157`, `1180` and `1190` would. A cause with few faults is said to be small.
5. **Write the proposal,** `docs/proposals/how-a-type-is-written.md`, in the shape `docs/proposals/README.md` asks for, with its row there. It says whether there is one cause or several, what would take each away, and what that costs people who keep types in files and people who make them in the back office. Where the answer is the proposal there is, it says so, adds the count to it, and is short.
6. **Have it read by a second reader** who checks ten of the causes against the commits.

**Risk.** Finding one cause because one was looked for. "Something else" is a cause like the others, and its count is given.

**Size:** S holds for the reading of about forty docs and one proposal, with no code.

## Acceptance criteria

- [ ] Each story of 0.116.0 and 0.117.0 that is a fault in types is listed in a proposal in `docs/proposals`, with what went wrong in a line and which of these it is: the database and the files disagreeing, servers disagreeing, a workspace and Main disagreeing, a value left by a type that changed, or something else.
- [ ] The ways a type is written are drawn: who writes the database, who writes the files, who reads which, and what makes them agree, in Main, in a workspace and on a second server.
- [ ] The proposal says whether there is one cause or several, puts forward what would take it away with what that costs people who keep types in files and people who make them in the back office, and names what it leaves alone.
- [ ] It is listed in `docs/proposals/README.md` as proposed. No story is written from it until the maintainer accepts it.
- [ ] The proposal gives the count for each cause, and how many `workspace-types-as-changes.md` would have prevented.
- [ ] Nothing in `packages/` changes in this story, so there are no tests, no migration and no release note.
- [ ] No new `crombolo` command and no operation added, so nothing joins the pairs and sequences of `938`: it adds a proposal.
