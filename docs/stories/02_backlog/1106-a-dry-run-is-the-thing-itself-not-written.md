# 1106 — A dry run is the thing itself, not written

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** M · **Release:** 0.119.0
**Depends on:** 1088

## Story

As someone about to publish, import or upgrade, I want what a dry run says to be what will happen, so that I am never told yes by one piece of code and no by another.

## Context

Asked for by the maintainer, 2026-12-30, after [one place for each rule](../../proposals/one-place-for-each-rule.md): the other places where one thing is done by two pieces of code. Found from the sizes of the files and the stories of 0.117.0, not from the code read line by line, which is why a reading comes first.

Some dry runs do the work in a transaction and take it back, so they refuse exactly what the real thing would: a scheduled workspace is tried out whole this way (`788`), and so is a publish that is rehearsed. Others answer from checks written a second time beside the work, and can differ from it: `1019` is a publish told yes that was then refused, mended by more of those checks.

Some work can't be taken back, which is why checks are written apart: files written, e-mail sent, another site asked. Those parts stay checks. The rest is the thing itself.

## Acceptance criteria

- [ ] A table in `docs/architecture.md` lists every `--dry-run`, `dryRun` and rehearsal, 164 files name one, with whether it is the work taken back or checks of its own, and what in it can't be taken back.
- [ ] Each that is checks of its own and could be the work taken back becomes that. Each that stays checks says why in the table.
- [ ] For each, a test makes the real thing refuse for every reason it can and shows the dry run refuse for the same reason in the same words, and the reverse.
- [ ] A dry run writes nothing: no row, no file, no event, no webhook, no e-mail, no change in what another server reads. Shown by a test that compares the site before and after each.
- [ ] A dry run holds a lock no longer than the real thing would, and the large benchmark of `945` is no slower than `951` would notice.
- [ ] The answers of each `--dry-run` at the command line and in `-o json` are as they were, but where it was wrong.
- [ ] No new `crombolo` command and no operation added, so nothing joins the pairs and sequences of `938`; the sequences try a dry run before each publish and compare it with what the publish then does.
