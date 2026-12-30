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

## Acceptance criteria

- [ ] Each story of 0.116.0 and 0.117.0 that is a fault in types is listed in a proposal in `docs/proposals`, with what went wrong in a line and which of these it is: the database and the files disagreeing, servers disagreeing, a workspace and Main disagreeing, a value left by a type that changed, or something else.
- [ ] The ways a type is written are drawn: who writes the database, who writes the files, who reads which, and what makes them agree, in Main, in a workspace and on a second server.
- [ ] The proposal says whether there is one cause or several, puts forward what would take it away with what that costs people who keep types in files and people who make them in the back office, and names what it leaves alone.
- [ ] It is listed in `docs/proposals/README.md` as proposed. No story is written from it until the maintainer accepts it.
- [ ] Nothing in `packages/` changes in this story.
- [ ] No new `crombolo` command and no operation added, so nothing joins the pairs and sequences of `938`: it adds a proposal.
