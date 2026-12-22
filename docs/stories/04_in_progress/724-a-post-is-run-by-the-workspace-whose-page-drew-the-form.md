# 724 — A post is run by the workspace whose page drew the form

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** L
**Depends on:** 722, 723 · **Ships with:** 722, 723, in one release

## Story

As a developer, I want a form on my workspace's site to post to my workspace's action, so that I see
the form and its action working together before the merge.

## Context

Stage two of the proposal [`actions-in-workspaces.md`](../../proposals/actions-in-workspaces.md),
accepted 2026-12-22. Today a workspace's view tree is written with Main's action modules, so its
forms post to Main's actions, which do what they do for real.

After this story a draft action runs from a workspace's site, and does there what it would do in
Main: nothing is intercepted until its developer asks (stories `725` and `726`). On a site with no
workspace hosts a workspace is chosen by a cookie on Main's own host, so without the signed field
an editor's real post on the live site would run draft code.

A changed action's earlier code stays loaded until its process exits, in a workspace as in Main.
Stories `647`–`649` are about that, and are a decision of their own.

## Decisions

Decided (maintainer, 2026-12-22): a draft action runs where the workspace's templates are drawn,
with what they have; no sandbox and no new process; `preview` and `workspace` are in an action's
context.

Taken 2026-12-22, each asked on its own:

1. **A page write lands in the workspace.** `site().content` writes from a draft action are the
   workspace's changes, made as the `content.actAs` user and recorded "Through action <id>", as
   Main's are. Members, a form's entries, jobs, commerce, the cart and the site's own tables stay
   Main's, for real, unless the developer wraps them (stories `725`, `726`).
2. **Anyone let in may post:** the workspace's members, a share link's holder, a preview link's
   holder, its approvers and administrators.

Defaults, from the plan: a workspace that takes no edits (sent for approval, or locked) refuses a
draft action's page write with the words it already uses; a share link's holder is recorded in the
audit as the link; no new screen, so no board.

## Acceptance criteria

- [ ] A workspace's generation loads its own actions, and `/crombolo/actions/{id}` on its site
      answers from them. A workspace that changed no component goes on using Main's.
- [ ] Every form and island call a workspace or a preview draws carries a signed field saying where
      it was drawn: the workspace, and whether it was a preview.
- [ ] A post is run by the workspace its field names, never by a cookie. One whose field names
      another workspace, or does not verify, is refused.
- [ ] An action's context has `preview`, an editor looking at a draft, and `workspace`, its name or
      `undefined` in Main.
- [ ] A workspace that is stopped, over its memory (story `699`) or failing answers the post with an
      error a person understands, naming the workspace. It never falls back to Main's action.
- [ ] A page made, changed, published or deleted through `site().content` by a draft action is a
      change of the workspace, listed by `workspace diff`, "Through action <id>" in its history,
      and Main is untouched; members, entries, jobs, commerce and the cart are written to Main.
- [ ] A workspace that takes no edits refuses the page write with its existing words.
- [ ] A member, a share link's holder, a preview link's holder, an approver and an administrator
      may post; anyone else is refused as a request to the workspace's site is. A test for each.
- [ ] No command: a post comes from a page. Story `728` adds the command that tries an action.
- [ ] Tests on SQLite and Postgres on a real workspace process, and a browser test of a form changed
      with its action.
- [ ] `docs/workspaces.md`, `docs/rendering.md` ("Server actions"), `docs/writing-components.md` and
      the release notes.
