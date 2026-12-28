# 1019 — Smaller faults in what a person is told and given

**Epic:** I — Hardening · **Priority:** should · **Size:** S · **Release:** 0.117.0
**Depends on:** 993, 994, 995

## Story

As a site owner, I want what somebody may not open to stay unsaid, and what they may do to be checked where they do it, so that permissions hold in the small places too.

## Context

Found while `993`, `994` and `1009` were built, 2026-12-29. The first was tried and holds. The rest are from reading alone: reproduce each first, and say so where one doesn’t hold.

- **A page somebody may not open can be told from one that isn’t there.** Publishing, scheduling or taking down one page (`packages/server/src/publishing.ts`, about 579) answers “You may not do that to this page.” for the first and “There is no such page.” for the second. The same through the remote protocol. `989`’s walk misses it, as it sends a list.
- **Media and Library items with a workspace open:** the check before a save, and the names of what is above an item, may read Main (`PutMediaByIdValidate`, `PostMediaValidate`, `GetItemMediaAncestors` and the same three for Library items). `1009` mended pages.
- **`content new` and `content update` with `--publish --dry-run`** may not say that a permission would refuse it.
- **An extension’s preview** that publishes a page twice may be refused to somebody with Publish alone (`scratchPublish` in `packages/server/src/site-content.ts`).
- **A page in a downloaded extension carries who may see it,** members’ user names included, to somebody without *Members*.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] A page or item somebody may not open is answered as one that isn’t there, by every one of these routes, for one and for a list, and the walk of `989` tries both.
- [ ] With a workspace open, media and Library items are checked against what the workspace has.
- [ ] A dry run says what the command itself would say, permissions included.
- [ ] A preview publishes a page again for somebody who may publish it, and writes nothing they may not.
- [ ] A downloaded extension names members only for somebody with *Members*, says when it left them out, and never opens a page to more people for it.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
