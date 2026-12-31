# 1183 — What a type’s change costs is worked out once

**Epic:** T — Types and templates · **Priority:** should · **Size:** S · **Release:** 0.119.0
**Depends on:** 1190, 1194

## Story

As a developer, I want a change to a type to be called the same thing wherever it is judged, so that `types check` tells me what a publish will say.

## Context

Item 12 of [`docs/proposals/less-to-keep-in-step.md`](../../proposals/less-to-keep-in-step.md). A type's change is classed by three pieces of code. A field that no longer varies by language is nothing to a save, breaking to a publish and additive to `types check`.

People would notice version numbers moving differently.

All of it was read in the 0.117.0 code and not run, so the first step is to hold what is said here with a test or a count, and to correct this doc where it is wrong.

## Plan

An outline. It is planned in full before it is built.

1. Each kind of change against what the three say today: a table here. Where they differ, which is right.
2. One `classOf(change)` in `@crombolo/schema`, and the three ask it.
3. The cases where the answer changed, in the release notes.

## Acceptance criteria

- [ ] A save, a publish and `crombolo types check` give one class for each kind of change: one test runs a table of changes through the three.
- [ ] A field that stops varying by language is classed once, as decided in the table.
- [ ] A test fails where a second classifier is written.
- [ ] A site's version after the upgrade is not changed by it: only later changes are classed the new way.
- [ ] No new command and no operation added.
- [ ] Release notes, with what people would notice.
