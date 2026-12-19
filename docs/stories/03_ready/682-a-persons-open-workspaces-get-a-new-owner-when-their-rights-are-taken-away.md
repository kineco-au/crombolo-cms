# 682 — A person's open workspaces get a new owner when their rights are taken away

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 1.0
**Depends on:** 665

## Story

As an administrator taking someone's rights away, I want to hand their open workspaces to someone who
can finish them, so that work in flight is neither stranded nor sent back at its last approval.

## Context

A workspace sent for approval merges as its sender (story `665`). If the sender loses a permission
while it waits, the last approval finds it and sends the whole workspace back ("Approved, but <sender>
can no longer make all of its changes: …"), after every approver's time was spent. Decided
2026-12-19: resolve it where the rights are changed instead.

## Decisions

Taken 2026-12-19:

- **All of the person's open workspaces** are covered, sent for approval or not.
- **When an administrator saves a change that takes rights away** (a user's groups, a group's
  permissions, start pages or languages, disabling a user), every open workspace the person owns is
  listed, and the administrator searches for one person and gives them all of them at once
  (decided 2026-12-19, artboard 21). Only people who could make every change in all of them are
  found. Saving hands each over: the owner, and for one waiting, the request's sender, whose rights
  its merge then uses. Audited, and the new owner is told.
- **Leave with <owner>** keeps them with their owner; any waiting that the owner can no longer merge
  is sent back, naming what they can no longer do. Cancel keeps the rights as they were.
- **Changes made elsewhere** (a sign-in service updating groups) have nobody to ask: `665`'s check
  at the last approval stays as the safety net.
- **The screen is drawn and approved before building.**

## Acceptance criteria

- [ ] Each route that takes rights away answers, before saving, which open workspaces it would
      strand and who may take each over; saving with new owners hands them over in the same change.
- [ ] The back office asks in the user and group editors, as drawn.
- [ ] `crombolo` commands that change a user's or group's rights refuse when they would strand a
      workspace unless given `--new-owner <user>` (all of them to that person) or `--leave` (kept with their
      owner, any waiting they can no longer merge sent back).
- [ ] Only people who could make every change in all of the workspaces are found or accepted.
- [ ] Tests on both databases: a group's permission removed hands a waiting workspace over and its
      approval merges as the new owner; one left without an owner is sent back; an open, unsent one
      changes owner; a refused new owner.
- [ ] `docs/workspaces.md`, `docs/permissions.md`; release notes.
