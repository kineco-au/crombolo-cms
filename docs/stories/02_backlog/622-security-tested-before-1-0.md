# 622 — Security tested before 1.0

**Epic:** I — Hardening · **Priority:** must · **Size:** L · **Release:** 1.0
**Depends on:** 277, 581, 596, 600, 602, 621, 625, 626, 643

## Story

As someone trusting Crombolo with a site and its members, I want it tested by people who did not
write it, so that its safety rests on more than its author's word.

## Context

The one scan so far (`docs/scans/2026-12-02-scan.md`) read the code and ran nothing. It found 5 high
and 8 medium flaws, all marked fixed, and 13 low ones without stories, one of which is marked fixed.
It names what it did not cover in depth: parts of workspaces and extensions, most of the changes to
`documents.ts`, and the back office plugin's JavaScript. Nobody outside has tested Crombolo.

It waits for the last features and the new client, so that what is tested is what ships. **Booking
does not wait:** a tester's calendar may be the longest delay in the release.

## Decisions to make before starting

1. **Who tests, and the budget.**
2. **What they are asked to cover.** Recommended: sign-in and sessions, permissions and start nodes,
   members and protected media, the remote protocol, bundles and extensions (the Deno process
   included), uploads and images, forms, and a site with several editors who should not see each
   other's work.
3. **What is published.** Recommended: a summary and what was fixed, once it is.

## Plan

1. **Our own scan first** (the `security-scan` skill), with the areas not covered before as its
   focus, so a tester's days are not spent on what we could find.
2. **The 13 low findings** are each fixed, or accepted with the reason in the report.
3. **A site to test:** the candidate's container image on Postgres, with made-up content, members
   and editors, two extensions, and the source to read. Never a site in use.
4. **Each finding** rated high or medium becomes a story for 1.0. A low one is fixed or accepted.
5. **The tester looks again** at what was fixed.

**No CLI command:** nothing is added to a site.

## Acceptance criteria

- [ ] A new scan is in `docs/scans`, covering what the last did not.
- [ ] Somebody outside has tested a running candidate, and their report is kept where the maintainer
      chooses.
- [ ] No high or medium finding is open, and the tester has confirmed the fixes.
- [ ] Each low finding, the 13 from 2026-12-02 included, is fixed or accepted with a reason.
- [ ] Every fix has a test that fails without it.
- [ ] `docs/extension-threat-model.md` agrees with what was found.
