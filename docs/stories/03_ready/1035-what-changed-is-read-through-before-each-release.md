# 1035 — What changed is read through before each release

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** S
**Depends on:** —

## Story

As the maintainer, I want the code that changed read for what a test wouldn’t show, so that each release has what `942` gave 0.117.0.

## Context

Asked for by the maintainer, 2026-12-29, after the stability release 0.117.0: most of its faults were found by reading the code or by people who host Crombolo, and not by a test. No release is set for it yet.

The reading of `942` found most of the faults of 0.117.0, and cost less than any test. The security scan (`.claude/skills/security-scan`) does the same for attacks, from the last scan’s commit.

## Acceptance criteria

- [ ] A skill beside the security scan reads what changed since the last reading, in areas that don’t overlap, for what loses or damages content: a check made before its lock, a write outside its transaction, a stop halfway, two at once, two servers, an older server, and the same question answered in two places.
- [ ] Each lead is checked in the code before it counts, and each that holds is a story, with a report in `docs/readings`.
- [ ] The release skill asks for it before a release that is not a patch.
- [ ] No `crombolo` command: it is a way of working.
