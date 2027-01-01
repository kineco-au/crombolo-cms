# 1280 — A site's own code writes to a workspace it names

**Epic:** O — Building a site · **Priority:** must · **Size:** M · **Release:** 0.118.0
**Depends on:** 1119

## Story

As someone who writes a site's routes, actions and jobs, I want my code to choose whether what it writes goes to Main or to a workspace I name, so that an import or a form's entry can wait to be looked at, and goes live as one change that can be undone as one.

## Context

`site().content` (298) writes pages as the API user named in `content.actAs`. Since 1119 Main takes changes only from a workspace that is published, and a site's own code had no way to name one.

**Decided by the maintainer, 2027-01-01:** the code's author decides. Code that names no workspace writes to Main as before, which is a row in 1119's table. Code that names a workspace writes there. This story is the second way.

What is so without it, after 1119:

- `create`, `publish`, `unpublish`, `delete`, and `update` of a page that isn't live, write to Main with the API user's rights, and a workflow that covers the page refuses as now.
- `update` of a live page with no workspace named is refused, since it would leave a draft in Main, which holds none (1121). `update` saves only, and `publish` is a second call.
- A job that imports 500 listings makes 500 writes that are logged one by one, and are in no change.
- On a workspace's own site a route's and an action's writes are already the workspace's changes (724), so the operations in a workspace are among what `site-content.ts` is given.

**In 0.118.0, decided by the maintainer, 2027-01-01.** Without it a site's code has no way to change a live page once `1119` refuses that in Main, so it goes out with `1119`.

**Read by `1119`'s builder:** `site-content.ts` already does each operation in a workspace through `at()` and `documentsIn`, with the checks for one sent, locked or published, so `at()` takes the named workspace beside the running action's own. New is finding the API user's open workspace of that name or opening one, which needs a lock: two requests at once naming a new workspace each got one of their own with the same name. Most of the size is in the code publishing the workspace, and its answers.

## Plan

`site().content.in('Spring offers')` answers the same operations, bound to that workspace. What the plan settles, each put to the maintainer where it is theirs:

1. **How the code names a workspace.** One call that answers the same seven operations bound to it, so no existing call changes. The name is the workspace's, as a person sees it.
2. **Whose it is.** Made when it isn't there, owned by the API user, and shared as the code asks or as a workspace of an API client is by default. One that is there is used only where the API user may work in it.
3. **Publishing it.** The code may publish it, with the rights and the workflow of publishing it by hand; one a workflow covers is sent for approval and the code is told. Left unpublished, a person publishes it.
4. **`update` of a live page** there is the workspace's change, with nothing refused.
   Code on a workspace's own site that names another workspace is refused. A workspace somebody else owns is used only where it is shared with the API user, else refused with why.
5. **What a route, an action, a job and an event handler may each do**, and what a page's render may not, as 298 has it.
6. **The refusal of 1119** for `update` of a live page with no workspace named says both ways out: ask for the publish, or name a workspace.
7. The log names the workspace beside the code, and a notification says the same.

## Acceptance criteria

- [ ] Code that names a workspace creates, changes, takes down and deletes pages there, and Main is as it was until the workspace is published.
- [ ] The workspace is made where it isn't there, belongs to the API user, and is listed with everybody else's.
- [ ] The code publishes it, and what it wrote is one change in the list of changes, undone as one.
- [ ] Where a workflow covers what it holds, the publish is sent for approval and the code is told so.
- [ ] `update` of a live page in a named workspace is saved there. With no workspace named, it is refused in words that say both ways out.
- [ ] Code that names no workspace does what it did before this story.
- [ ] A workspace the API user may not work in is refused, with why.
- [ ] `docs/rendering.md`, "Writing content", and `docs/forms.md` show both ways, and the guides are generated again.
- [ ] A `crombolo` command for it: none of its own, as it is an API for a site's code. The workspace it makes is listed, published and discarded by the workspace commands, and a test shows each.
- [ ] The pairs and sequences of 938: the site's code writing to a named workspace is an operation beside a person's, or the doc says why not.
- [ ] Two requests at once that name the same workspace, which isn't there, make one.
- [ ] `site().content` and `bundle.api` name a workspace in the same way, by one decision, and a page can be changed through `bundle.api`, which needs the revision it read.
- [ ] `docs/rendering.md` says that an action tried in Main's preview changes a live page again once the code names a workspace, and `crombolo extension check` no longer names such a call.
