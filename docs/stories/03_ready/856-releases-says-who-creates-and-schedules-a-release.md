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

- [ ] Creating, renaming, deleting, publishing, scheduling and unscheduling a release is refused to someone without *Releases*, saying which
      permission it needs: in the back office, from the command line, and on a live site looked at from another copy.
- [ ] Publishing or scheduling is refused to someone with *Releases* who may not publish every workspace in it, as today.
- [ ] Someone without it is not offered to create a release where a workspace is added to one, and can still add to one there is.
- [ ] A release already scheduled goes live at its time, whatever has become of its scheduler's *Releases* permission since.
- [ ] A CI job may create a release only where a group it acts as has *Releases*. It may publish one only so too, and may still not
      schedule one.
- [ ] A new site's *Writers* and *Translators* start without *Releases*, and its *Administrators* and *Editors* with it.
- [ ] Nobody who has *Site* and *Releases* today loses anything at the upgrade.
- [ ] No new command: `crombolo release` is refused by the same rule, and `users groups new` and `update` already set `releases`.
- [ ] `docs/permissions.md` and `docs/workspaces.md` say so, with tests for each refusal, and release notes with what to check when
      upgrading: groups *Releases* was taken from.
