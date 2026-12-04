# 495 — A template made through the API is a workspace's, where workspaces are required

**Epic:** K — Moving content · **Priority:** should · **Size:** S
**Depends on:** 382, 493

## Abandoned (2026-12-04)

Superseded by story 498. With one template per type, found by its name, a type names no
template and there is no template record to make: a template is a file in the workspace
like any other. 498 takes what is left of this story: what the Management API's template
routes do then, and the refusal with no workspace named.

Found while planning, from the code and not run:

- `POST`, `PUT` and `DELETE template` are on the list a workspace refuses
  (`WORKSPACE_REFUSALS`, "A template is changed through its file in a workspace"). With a
  workspace's id they answer 409.
- With the header naming the person's own workspace (`mine`), a refused operation goes to
  Shared. That is the likely source of the 201 below.
- With no header they are not among the operations a site requiring workspaces holds
  back, so they land in Shared.

Until 498 ships, the way round it stands: make the view in a workspace by its file.

## Story

As someone building a site that requires its changes to be made in workspaces, I want a
template I make through the Management API to be part of my workspace like any other
change, so that it is merged, reviewed and carried to other sites with the rest of my work.

## Context

A site can require that every write names a workspace. The docs say the refusal of a write
that names none covers views. A template is a view with a record that lets a document type
name it.

Tried on 0.92.0, on a site requiring workspaces:

- `POST template` answers 201 with the workspace header or without it, and the template
  and its view land in Shared at once.
- Where the view was not there before, the write is recorded as a change of kind
  `outside` ("Changed outside the back office", story 493). Such a change is not among
  those waiting to be carried elsewhere, so another site never receives the view.
- A view made as a file in a workspace (`POST partial-view`) is that workspace's and is
  merged and carried. It is not a template until a document type names it, and a type can
  only name a template that exists.
- The way round it today: make the view in a workspace, then `POST template` (which then
  records no change, the file being there), then the type.

Not tried: whether the back office's own template editor behaves the same on such a site.
That is worth a test before deciding where the fault is.

## What to build

- **`POST`, `PUT` and `DELETE template` take the workspace header as other writes do.** The
  template and its view are the workspace's until merged.
- **Without the header, on a site requiring workspaces, they are refused** with the refusal
  other writes get.
- **A merge that carries a new template makes it a template on Shared,** so a type in the
  same workspace can name it, and an exported change carries both.
- **The back office's template editor** does the same, if the test above shows it does not.

## Not in this story

- Sites that do not require workspaces: a write naming none goes to Shared, as today.
- Stylesheets and scripts, unless the same fault shows there; a test for each is enough.

## Acceptance criteria

- [ ] On a site requiring workspaces, `POST template` naming no workspace is refused, and
      nothing is written.
- [ ] Naming one, the template and its view are in that workspace alone until merged, and
      a document type in the same workspace can name the template.
- [ ] Merged, the template is in Shared, the change is listed with its view among its
      files, and it is not of kind `outside`.
- [ ] The change, exported and applied to another site, gives that site the template and
      the type that names it.
- [ ] The docs on workspaces say templates are covered.
