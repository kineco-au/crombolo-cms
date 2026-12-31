# 1181 — Replacing a site is one operation

**Epic:** K — Moving content · **Priority:** should · **Size:** M · **Release:** 0.119.0
**Depends on:** 1095, 1119

## Story

As a developer, I want `site import --replace`, `push` and `pull` over a folder to check the same things, so that a dry run of any of them tells the whole truth.

## Context

Item 10 of [`docs/proposals/less-to-keep-in-step.md`](../../proposals/less-to-keep-in-step.md). The three end in one function, each with its own check before it. A push's dry run says nothing of workflows. Faults: `836`, `860`, `978`, `985`.

After `1095`, which plans an import once, and `1119`, which decides what a push does once Main is read only.

All of it was read in the 0.117.0 code and not run, so the first step is to hold what is said here with a test or a count, and to correct this doc where it is wrong.

## Plan

An outline. It is planned in full before it is built.

1. What each of the three checks before, in a table here, and what each leaves out.
2. One `replaceSite(plan)` with one check, on `1095`'s plan. The three say only where the site comes from and goes to.
3. A dry run is that check and nothing else (`1106`).

## Acceptance criteria

- [ ] The three give the same findings for the same site and target: one test runs all three.
- [ ] A dry run names everything the real run would refuse or change, workflows among them.
- [ ] A site on the release before is still pushed to and pulled from.
- [ ] `crombolo site import --replace`, `push` and `pull` keep their flags and exit codes.
- [ ] No new command. Replacing a site is in the sequences with the second site already.
- [ ] Release notes, with what people would notice.
