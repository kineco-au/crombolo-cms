# 582 — Click a part of the preview to edit it

**Epic:** C — The backoffice, end to end · **Priority:** should · **Size:** L
**Depends on:** 466

## Story

As an editor, I want to click a heading, an image or a block in the page's preview and
edit it there, or be taken to its field, so that I change what I am looking at rather than
finding it in a form.

## Context

A gap against other systems, noted 2026-12-15 from general knowledge of them, not from a
check of their current releases: Storyblok, Sanity, Builder.io, Contentful and Payload
each offer visual editing, and it is what marketing teams most often choose on.

**What we have.** Preview renders a page's draft for the editor, in Umbraco's own preview
app, with our controls in a bar at the top (story `466`). Nothing in it says which
property a piece of the page came from.

**What it needs.**
- **A map from the page to its fields.** In preview only, the renderer marks what each
  property and each block rendered, so a click finds its page, property and block. Typed
  templates read values through `model`, which is where the mark can be made.
- **A way back to the editor.** The preview tells the back office what was clicked, and the
  back office opens that field, or that block's editor, beside the preview.
- **The preview following edits,** without a save and reload each time.
- **A front end built apart** (Next.js, a single-page app) needs the same marks from the
  Delivery API in preview, and a small script to send the click.

## Decisions

Open, to be asked one at a time before building:

1. **How far.** Click to open the field in the back office, or editing text in place in
   the preview as well.
2. **The headless front ends.** In this story, or one of its own after it.
3. **Where it lives.** A side-by-side screen of our own in the back office, or Umbraco's
   preview app extended in our fork.

## Acceptance criteria

- [ ] In preview, clicking a piece of the page that came from a property opens that
      property, in the page or the block that holds it; a piece that came from no
      property does nothing.
- [ ] The marks are in preview only: a published page's HTML is unchanged, byte for byte.
- [ ] An edit shows in the preview without leaving the editor.
- [ ] It works for a page in a workspace, showing the workspace's own draft and views.
- [ ] A language switch in the preview edits that language's values.
- [ ] Someone who may not edit the page can preview it, and clicking opens nothing.
- [ ] No `crombolo` command: the story adds no operation, only a way to reach the editor
      from the preview. `components check` reports a template whose output cannot be
      marked, where one cannot.
- [ ] Unit tests for the marks and what a click resolves to; a browser test for the click.
- [ ] `docs/rendering.md` and `docs/writing-components.md` say how a template's output
      is marked, and what a component must do to take part.
