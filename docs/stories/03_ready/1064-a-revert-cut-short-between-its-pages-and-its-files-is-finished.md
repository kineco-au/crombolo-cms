# 1064 — A revert cut short between its pages and its files is finished

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** M · **Release:** 0.117.0
**Depends on:** 1041

## Story

As someone running a site, I want a revert that was cut short to be finished or taken back when the site starts, so that no page is left without its type.

## Context

Read in the code by the builder of `1041`, 2026-12-29. Not tried.

`crombolo site revert` puts the content back in one transaction (`revertRun`) and the files, types and dictionary after it (`revertSections`). A server or command killed between the two leaves pages out of the recycle bin with their types still gone, until that revert is itself reverted. Publishes that are cut short are already recovered at the next start (`recoverPublishes`).

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] A revert killed at each step between the two is finished at the next start, or by running the same command again, and says so.
- [ ] `crombolo content check` names a page left without its type.
- [ ] No operation is added, so nothing joins the pairs and sequences of 938.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
