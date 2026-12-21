# 719 — A workspace's changed pages show their forms, products, results and status pages

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** next after 0.107
**Depends on:** 717

## Story

As someone changing a template in a workspace, I want every page there to show all it will show in
Main, so that what I check before a merge is what visitors get.

## Context

Found building story `717`, 2026-12-21; there since story `378`. A page rendered in a workspace's own
process, which a workspace has once it changed a view, was still without four things:

- **Forms.** A picked form rendered as nothing: the process had no forms, no signing key for a
  form's token, and none of the field types a bundle adds.
- **A shop product's own address**, `/shop/ceramic-mug`, was not found: only the site's own renderer
  looked beneath a Product catalogue.
- **An action's result.** `actionState()` was undefined after a form came back, so nothing said the
  action had worked or what was wrong.
- **What a status page answers.** `usePage().outcome` was undefined on a "not found" or error page,
  so it could show neither the status nor the message.

A site's not-found page chosen in the back office was also rendered without `site()` and `search()`,
in Main too, so one using them fell back to the plain answer. Fixed here.

## Decided

- **A bundle's form field is drawn by the node.** Its code is the site's, and stays where the site's
  other code runs (717). The process leaves a mark where the field goes and puts in what the node
  drew. A site's own component for a field still draws in the process, as it is the workspace's.
- **The site's forms are sent when they change**, not with every page.
- **What a visitor sends goes to the node**, as before: the submission, its checks and its handlers.

## Acceptance criteria

- [x] A picked form shows as in Main, a bundle's field types included, and what it sends is accepted.
- [x] A product's own address shows the product; an address no product has is still not found.
- [x] `actionState()` holds the result for who sent it, and for nobody else.
- [x] `usePage().outcome` on a status page is what Main's has.
- [x] Tests on a real process; `docs/workspaces.md`; release notes.
