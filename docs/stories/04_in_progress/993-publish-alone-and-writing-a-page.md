# 993 — Publish alone and writing a page

**Epic:** I — Hardening · **Priority:** should · **Size:** S · **Release:** 0.117.0
**Depends on:** —

## Story

As someone who gives a group Publish and nothing else, I want to know whether its people can write, so that a reviewer is only a reviewer.

## Context

Found by the reading of `942`, 2026-12-28, and confirmed in the code a second time. Not yet reproduced.

**Security, low.** *Save and publish* and *create and publish* ask only for Publish (`packages/content/src/operations.ts`, `packages/api-management/src/authorization.ts`), so somebody who may not save can write any text and put it live, or make a page. `docs/permissions.md` gives writing to Update and making to Create. It may have been copied from
Umbraco on purpose.

**Decided by the maintainer, 2026-12-28:** *save and publish* asks for Update as well as Publish, and *create and publish* for Create as well. Publishing a page as it was last saved needs Publish alone, as now.

## Acceptance criteria

- [x] A test shows each fault first, committed failing.
- [x] Both are refused without the second permission, for pages and Library items, in Main and in a workspace, from the back office, the management API, the command line, an extension and an agent.
- [x] Somebody with Publish alone still publishes, schedules and takes down what others saved, a branch included.
- [x] The back office offers them *Publish* and not *Save and publish*.
- [x] The levels *Edit and publish* and *Full control* are as they were. The release notes say which custom groups to look for, and what to give them.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

- **Shown first.** `tests/publish-alone.test.ts` signs in as somebody with Publish and neither Create nor Update. They saved and published a page and a Library item, and made and published new ones, by the
  Management API, the back office's one publishing request and the command line, in Main and in a workspace. All of it went through.
- **Asked in one place.** `createAndPublish` and `saveAndPublish` in `packages/content/src/operations.ts` ask Create or Update as well as Publish, and so does the Library's table (`ELEMENT_VERBS`). An extension's writes and
  an agent's go through these too. The Management API's own check asks the same before it.
- **In a workspace** a publish somebody approved still goes through for a person with Update alone, as before.
- **The back office.** Umbraco's own *Save and publish* was shown greyed out on a page to somebody without Update, and not at all on a Library item. `publish-alone.js` puts *Publish* there, which opens the same dialog as *Publish*
  in the item's own menu and publishes what was last saved. It is not shown in a workspace, where nothing is published alone, nor on a page a workflow covers when the person may not publish it without approval. *Publish without
  approval* saves too, so it now asks for Update. The Umbraco client is not changed.
- **Limit.** Scheduling from the bottom bar still needs Update, as Umbraco's does. Somebody with Publish alone schedules through the Management API or the command line.
- **No migration and no new command.** `docs/permissions.md`, "Publishing without writing". `tests/browser/publish-alone.browser.ts` holds the two buttons.
