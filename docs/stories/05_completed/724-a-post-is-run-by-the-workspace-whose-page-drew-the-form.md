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

- [x] A workspace's generation loads its own actions, and `/crombolo/actions/{id}` on its site
      answers from them. A workspace that changed no component goes on using Main's.
- [x] Every form and island call a workspace or a preview draws carries a signed field saying where
      it was drawn: the workspace, and whether it was a preview.
- [x] A post is run by the workspace its field names, never by a cookie. One whose field names
      another workspace, or does not verify, is refused.
- [x] An action's context has `preview`, an editor looking at a draft, and `workspace`, its name or
      `undefined` in Main.
- [x] A workspace that is stopped, over its memory (story `699`) or failing answers the post with an
      error a person understands, naming the workspace. It never falls back to Main's action.
- [x] A page made, changed, published or deleted through `site().content` by a draft action is a
      change of the workspace, listed by `workspace diff`, "Through action <id>" in its history,
      and Main is untouched; members, entries, jobs, commerce and the cart are written to Main.
- [x] A workspace that takes no edits refuses the page write with its existing words.
- [x] A member, a share link's holder, a preview link's holder, an approver and an administrator
      may post; anyone else is refused as a request to the workspace's site is. A test for each.
- [x] No command: a post comes from a page. Story `728` adds the command that tries an action.
- [ ] Tests on SQLite and Postgres on a real workspace process, and a browser test of a form changed
      with its action.
- [x] `docs/workspaces.md`, `docs/rendering.md` ("Server actions"), `docs/writing-components.md` and
      the release notes.

## Implementation

- **Where a form was drawn.** `PageActions.place` (`packages/render/src/context.ts`) is the signed
  field a page carries: `<form action={fn}>` writes it as the hidden `__place`
  (`ACTION_PLACE_FIELD`, `@crombolo/common`), an island's action as `{ $action, $place }`
  (`serializeProps`), and `reviveActions` posts it with the call. The node signs it
  (`signActionPlace`/`readActionPlace` in `packages/server/src/actions.ts`, a key derived from the
  form key) for a page on a workspace's site, in its preview, in Main's preview and in a deferred
  part (`actionPlaceField` in `server.ts`); the live site draws none. A process gets it with the
  page's plain request (`plainOf`).
- **The post.** `postToAction` in `server.ts` reads the field from a clone of the form: forged is
  403; one naming a workspace the request is not served in (its host, its cookie, its preview) is
  404 in the site's stranger words; none runs Main's action outside any workspace's scope
  (`workspaceSiteScope.exit`), except on a workspace's own host, 403. `/crombolo/actions/` is no
  longer set aside as the back office's when that path is `/crombolo` (`besideWorkspaceSites`),
  so a workspace's site sees its posts at all.
- **Run by the workspace.** `workspaceSites.actionsOf` says where: Main's registry when it changed
  no component; its own generation's on the node with no process (`actionsFor` in
  `workspace-views.ts`, which now keeps each generation's loaded actions); else its process,
  through `act` (`workspace-processes.ts`) and the child's `act` (`workspace-render-child.ts`),
  which runs the action of the generation its pages are drawn with under `requestScope`, its
  `site()` asked of the node in the post's own context. The routes pipeline still settles CSRF, the
  rate limit and the member; `actionRoutes` declares a route over any `ActionRun` (`routeFor`,
  `routeIn`) and gives the action `preview` and `workspace` (`ActionContext`). A process that
  cannot answer is a 503 naming the workspace (`workspace-posts.ts`, `cannotAnswer`,
  `actedAnswer`); an action that throws is a 500 with a reference, as in Main.
- **Decision 1.** `withWorkspaceContent` (`site-content.ts`) holds the workspace for the post;
  `createSiteContent` then reads with `DocumentRepository.inWorkspace` and writes with
  `documentsIn` (`core.ts`), as the `content.actAs` user with `via: action <id>`. A workspace sent
  for approval refuses with `SENT_READ_ONLY`, one with a staged change with `STAGED_READ_ONLY`
  (now exported from `workspaces.ts`), as `forbidden`. Everything else reaches Main's services.
- **Decision 2, and the audit.** Whoever the site's gate or the preview lets in may post. The
  scope carries a `poster` (`workspace-site-scope.ts`, `posterOf` and `findPreviewPlace` in
  `server.ts`); each post a workspace runs records `ActionPosted` on the workspace: the person, or
  for a share link "through a link made by …", for a preview link "through a preview link made by
  …".
- **Main's preview** now passes the action's flash, so the page returned to shows what it
  answered there too.
- **Deviation.** The page's history (`api/history`) has no place for a note, in Main as here: the
  version is listed as the API client's, in the workspace, and the audit entry of the page says
  `In the workspace "<name>". Through action <id>`.
- **Tests.** `tests/workspace-action-posts.test.ts` on a real process (SQLite file, or Postgres):
  its own action and form, Main's on the live site; Main's action for a workspace that changed no
  component; the forged, crossed, outside and unsigned refusals; the cookie on a site with no
  workspace hosts; `preview` and `workspace` in the four places; paused and crashed processes;
  page writes in the workspace with Main untouched and the job Main's; a staged workspace's
  refusal; a member, a share link's holder, a preview link's holder, an administrator and a
  stranger; an approver of a sent workspace, whose write is refused; the field, the island prop
  and the words. One test runs on SQLite alone (a database in memory, the node runs it), listed
  in `docs/testing.md`. `tests/browser/workspace-action-posts.browser.ts`: a form and its action
  changed in a workspace, posted on its site.
