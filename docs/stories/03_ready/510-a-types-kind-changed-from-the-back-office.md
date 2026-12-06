# 510 — A type's kind changed from the back office

**Epic:** T — Types and templates · **Priority:** could · **Size:** M
**Depends on:** 500, 520

## Story

As someone organising a site's types without access to its code, I want to turn a page
type into a block type or a composition, and back, so that a type made as the wrong
kind is not made again.

## Context

A type's kind is its folder under `components/` and the call in its file. 500 lists the
types by kind and does not offer to change one (decided 2026-12-04): today it is done by
moving the file and changing `pageType` to `blockType` in the site's code.

Changed 2026-12-06: after `520` the kind is the call alone, in one folder tree, so no
file moves. What is below about folders is as first written, and is planned again then.

## What to build

- **An action on the type** that names the kinds it may become.
- **Refused while the type is in use as what it is:** pages of a page type, a block
  type some data type allows, a composition some type composes.
- **Both files move** to the other kind's folder, the call and the imports are
  rewritten, and what named it where it may no longer stand is said before it happens.
- **A template** goes with a type that becomes a block type, and is asked about for one
  that becomes a composition, which has none.

## To decide when planning

- Whether a type in use may change kind when what uses it is changed with it.

## Acceptance criteria

- [ ] A page type with no pages becomes a block type, with its definition and template
      under `components/blocks/`, and `types check` passes.
- [ ] A type in use as what it is is refused, with what uses it.
- [ ] Nothing is offered where code is locked, in a workspace, or without Code.
