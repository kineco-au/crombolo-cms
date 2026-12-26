# 856 — Releases says who creates and schedules a release

**Epic:** I — Hardening · **Priority:** should · **Size:** S · **Release:** 0.114.0
**Depends on:** —

## Story

As an administrator, I want the *Releases* permission to decide who creates and schedules a release, so that switching it off
stops someone doing it, not only seeing the tab.

## Context

*Releases* only shows the tab (story `791`). Anyone with *Site* may create, rename and delete a release, and whoever may publish
every workspace in one may schedule it, from the command line without the tab. So a writer who may publish nothing can delete a
release someone else put together. Found by reading the code on 2026-12-26, not tried.

At the upgrade that brought it, each group with *Site* was given *Releases*, and every built-in group with *Site* is installed
with it (`packages/data/src/schema/seed.ts`, `workspace-releases.ts`).

## Decisions

Taken by the maintainer, 2026-12-26:

- ***Releases* stays a permission.** It says who sees the tab, and who may create and schedule a release. Dropping it, as
  *Approvals* is in `854`, was offered and declined.
- **It is marked *Trusted people only*,** with story `853`.
- **Publishing a release now needs it too,** so nobody without it gets round scheduling by publishing at once.
- **On a new site only *Administrators* and *Editors* start with it,** not *Writers* or *Translators*. A site there already keeps
  what it has.

Taken as defaults, not asked:

- **Renaming, deleting and unscheduling need it too,** as they undo the same work.
- **It gives no right to publish.** Scheduling and publishing a release still need the right to publish every workspace
  in it as well.
- **Unchanged:** adding a workspace to a release and taking it out, and publishing or scheduling one workspace on
  its own, each by whoever may publish. An administrator may do all of it.
- **The upgrade changes no group.** One with *Releases* goes on as it was; one it was taken from can no longer create, publish or
  schedule one.

## Acceptance criteria

- [x] Creating, renaming, deleting, publishing, scheduling and unscheduling a release is refused to someone without *Releases*, saying which
      permission it needs: in the back office, from the command line, and on a live site looked at from another copy.
- [x] Publishing or scheduling is refused to someone with *Releases* who may not publish every workspace in it, as today.
- [x] Someone without it is not offered to create a release where a workspace is added to one, and can still add to one there is.
- [x] A release already scheduled goes live at its time, whatever has become of its scheduler's *Releases* permission since.
- [x] A CI job may create a release only where a group it acts as has *Releases*. It may publish one only so too, and may still not
      schedule one.
- [x] A new site's *Writers* and *Translators* start without *Releases*, and its *Administrators* and *Editors* with it.
- [x] Nobody who has *Site* and *Releases* today loses anything at the upgrade.
- [x] No new command: `crombolo release` is refused by the same rule, and `users groups new` and `update` already set `releases`.
- [x] `docs/permissions.md` and `docs/workspaces.md` say so, with tests for each refusal, and release notes with what to check when
      upgrading: groups *Releases* was taken from.

## Implementation

- **The rule:** `mayManageReleases` in `packages/server/src/releases.ts`: *Releases*, or an administrator. The service asks it of
  whoever creates, renames, deletes, publishes, schedules or unschedules one, so every route, the back office's and the remote
  protocol's, is refused in one place. A dry run and a look before creating are too.
- **The timer never asks it.** A release goes live by its scheduler's right to publish. Taking the last workspace out of a
  scheduled release still takes its time off, by whoever may publish that workspace.
- **Settling a conflict** in a release is unchanged: it writes into a workspace, by whoever may change it.
- **Offered:** `GET releases` answers `mayMake`, `mayPublish` and `mayUnschedule` count *Releases*, and *Add to release* leaves out
  *New release*. With no open release, someone without it is not offered *Add to release* at all (`mayRelease`).
- **The release's name on a workspace** is a link only for someone who has the tab.
- **Extensions** reach no release: no permission of theirs covers its routes, as themselves or for someone. **MCP** runs the
  `crombolo release` commands as the person, by the same routes.
- **Tests:** `tests/releases-permission.test.ts`, with one in `remote-ci.test.ts` and `releases-remote-cli.test.ts`.
