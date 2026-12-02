# 488 — A bundle applied by a tool never skips a workflow

**Epic:** I — Hardening · **Priority:** should · **Size:** S
**Depends on:** —

## Story

As an administrator who set a workflow, I want it to hold for a bundle applied with publish as it does for a push, so that a tool acting for a person cannot publish past it.

## Context

From the security scan of 2026-12-02 (`docs/scans/2026-12-02-scan.md`), finding S2026-12-02-09.

A push refuses an exchanged sign-in with `workflow-covers-pages` when a workflow exists (`remote.ts:1351`, `:1441`). `applyBundle` (`remote.ts:896`) has no such check, so `PUT …/bundles` with `publish` publishes pages a workflow covers.

## Acceptance criteria

- [x] Applying a bundle with publish, as an exchanged sign-in, on a site with a workflow, is refused as a push is.
- [x] Applying without publish, and applying as a person, are unchanged.
- [x] A covering test that fails before the fix.
- [x] The release notes carry it under `### Security`, and the scan report's finding names this story as fixed.

## Decisions (2026-12-02)

- **The push's rule, not a finer one:** any workflow refuses the publish, whichever pages
  the bundle carries. Telling which pages a workflow covers would need the install to know
  workflows.
- **A dry run is refused too,** so a tool learns before it applies.
- **CI is unchanged,** as for a push: story 367's rule is for a tool acting for a person.

## What was built (2026-12-02)

- **`workflowCovers`** (`packages/server/src/remote.ts`): the push's check as one helper,
  called by `startPush` and, where `publish` is asked for, by `applyBundle` before the
  bundle is received.
- **Tests** (`tests/exchange-workflows.test.ts`): with publish, and with publish and a dry
  run, refused `workflow-covers-pages`; without publish taken as far as any other.
- **Docs:** `remote-protocol.md`, release notes, the scan report.
- **Not covered by a test:** a person applying with publish on a site with a workflow; the
  helper returns at once for anyone not signed in through a provider.
