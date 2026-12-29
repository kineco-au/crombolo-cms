# 1030 — What the screens send is tried in the sequences

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** M
**Depends on:** 938

## Story

As the maintainer, I want the sequences to do what the back office does, so that a fault only a screen can cause is found.

## Context

Asked for by the maintainer, 2026-12-29, after the stability release 0.117.0: most of its faults were found by reading the code or by people who host Crombolo, and not by a test. No release is set for it yet.

`938` calls the Management API as a script would. *Publish with descendants* failed only from the back office, which sends other requests. Suggestion 11 of the plan for 0.117.0.

## Acceptance criteria

- [ ] The browser tests record the requests each screen action sends, into a file kept in the repository, and fail when a screen sends what the file hasn’t.
- [ ] The sequences can do each operation as its screen does, from that file, and do so on release builds.
- [ ] An action on a screen that no operation covers is listed, with why.
- [ ] No `crombolo` command: it adds tests only.
