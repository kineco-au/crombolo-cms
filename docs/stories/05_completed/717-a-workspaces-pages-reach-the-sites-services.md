# 717 — A workspace's changed pages reach the site's services

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** next after 0.107
**Depends on:** 378

## Story

As someone changing a template in a workspace, I want its pages to show there as they will in Main,
so that a page using the site's queries, members, media or cart is not an error until I merge.

## Context

Found building story `698`, 2026-12-21; there since story `378`. A workspace that changed a view
renders in a process of its own. The node hands it a page's key and the request's plain values
(`plainOf`, `packages/server/src/workspace-processes.ts`), and `site`, a function, is not one of them.
So in that process any template or component calling `site()` or `cart()` fails the page:

> site() has no site services in this render.

One changed file is enough to break every page whose layout does so, whether or not that file is the
one changed: Harbourstone's shared cart link is on all of its pages. A workspace that changed no view
renders on the node and is not affected; nor is Main.

It fails quietly too: a product or collection value read without `site()` is empty there, since the
page has no shop.

## Decided

- **The site's own code stays on the node.** Queries, members, jobs, content and the shop's
  connection are the config's and the node's, with their caches and secrets. The process asks for
  each call over the channel it has, and the node makes it with the services it built for that
  request, so who is asking, and what they may do, is settled where it was.
- **What can be answered in the process is:** media, read through the process's own cache and the
  visitor it was given; and the shop's listings, which read the address and mark the page.
- **A page made personal by a call is personal** in the process's answer too.

## Acceptance criteria

- [x] In a workspace with a changed view, a page calling `site().queries`, `members`, `media`, `jobs`,
      `content` and `commerce`, and `cart()`, shows what Main's would, as the same visitor.
- [x] A refusal is the same `Outcome`, and `unwrap()` on it the same status page; an error is the
      page's error, in the same words, and does not stop the process.
- [x] A page render still cannot write content.
- [x] A page a call makes personal is not shared.
- [x] The 512 MB load test's workspace uses Harbourstone's own cart link again.
- [x] Tests on a real process; `docs/workspaces.md`; release notes.

## Built

`packages/server/src/workspace-services.ts` says what a process may ask, and `docs/workspaces.md` how.
The load test's workspace now changes Harbourstone's footer and keeps its cart link; it has not been
run since that change, and Postgres is left to CI.
