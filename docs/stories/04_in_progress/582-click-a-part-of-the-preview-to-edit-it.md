# 582 — Click a part of the preview to edit it

**Epic:** C — The backoffice, end to end · **Priority:** should · **Size:** XL · **Release:** 0.113.0
**Depends on:** 466, 800, 801, 807

## Story

As an editor, I want to click a heading, an image or a block in the page's preview and
edit it there, or be taken to its field, so that I change what I am looking at rather than
finding it in a form.

## Context

A gap against other systems, noted 2026-12-15 from general knowledge of them, not from a
check of their current releases: Storyblok, Sanity, Builder.io, Contentful and Payload
each offer visual editing, and it is what marketing teams most often choose on.

**What we have.** The developer tools (stories `799` to `807`) mark which component drew each part of a preview, pass
messages safely between the page and the back office, outline and pick a part, and have a panel at the side, at the
bottom or in a window of its own. What is missing is which field a piece of text or a picture came from, and a way to
open it.

## Decided

Maintainer, 2026-12-25:

- **In the preview window, in the developer tools' panel.** Not chosen: a column beside the page's editor in the back office.
- **The panel is renamed *Page tools*,** as it is no longer only for developers.
- **Anyone who can edit the page gets *Edit*, *Data* and *Head*.** The other tools stay with people who have Code.
- **A click opens the field.** Not chosen: typing straight onto the page.
- **The page updates on save.** As you type is story `826`.
- **Front ends built apart are story `827`,** for the next release.

Taken as defaults, not asked:

- **A field is found by matching.** As a preview is drawn, each piece of text and picture address is compared with the values
  just read, and an exact match is marked with its page, block and field. Templates need no changes.
- **Text a template altered** cannot be matched: the click opens the block it is in, or the page's editor.
- **Two fields with the same words:** the one in the nearest block; still unclear, the block.
- **Text from the site's settings or another page** offers to open that page.
- **The panel holds the page's own editor,** so fields, blocks, *Save* and *Publish* are as they are now.
- ***Data* for editors** has field names, values and where each came from. Aliases, props and dictionary keys need Code.
- **What an editor may not open** is left out by the server, not hidden.
- ***Head*** links to the fields that set it.

## Design

Drawn and approved by the maintainer, 2026-12-25, with its words: <https://claude.ai/artifact/18jWhBsXGk16iUtA15iVZz>.

- The *Page tools* switch is to the left of *Fit browser* in the preview's bar.
- *Pick from page* is on when *Edit* opens. Off, the page's links and buttons work.
- A block's fields show under its path, as Home / Products / Sourdough.
- A part from another page is named above the editor, with a button that opens that page in the panel.
- Someone who may only read the page sees its fields read-only, with no *Save*.
- On a phone the panel is at the bottom.

## Plan

1. **Prove the hardest part first:** the page's editor inside the panel, opened at a given field, tab and nested block. If
   it can be done no other way, small changes to the fork are agreed (maintainer, 2026-12-25); report them.
2. **The design** is approved, above. Bring any change to it back to the maintainer.
3. **Mark the fields,** in Main and in a workspace.
4. **The *Edit* tab and click to open,** by mouse and keyboard, following the language, the workspace and links clicked.
5. ***Data* and *Head* for editors,** and the new name.
6. **`crombolo components check`** says what in a template cannot be matched, as far as its code can tell.
7. **Docs and release notes.**

An empty field has nothing to click. A click on a part of another page asks before leaving unsaved changes.

## Acceptance criteria

- [ ] In preview, clicking a piece of the page that came from a field opens that field in *Edit*, in the page or the block
      that holds it; one that matches no field opens its block, or the page's editor.
- [ ] Text, rich text, pictures, nested blocks, Library items, fields every language shares and values from a parent page
      are each found; altered, repeated and empty ones do as decided.
- [ ] The marks are in this preview only: a published page, and a preview with *Page tools* closed, are unchanged, byte for byte.
- [ ] Saving in *Edit* redraws the page.
- [ ] It works for a page in a workspace, showing the workspace's own draft and views.
- [ ] A language switch in the preview edits that language's values.
- [ ] Someone who may not edit the page can preview it, and clicking opens nothing they could not open already.
- [ ] An editor without Code is sent none of the developer tools' information, by the panel or by asking the server, and no
      value of a page or settings they may not open.
- [ ] The panel is *Page tools* in the back office and the docs.
- [ ] It is as the approved design shows, a narrow window included.
- [ ] No `crombolo` command: it adds no operation, only a way to reach the editor. `components check` reports a template
      whose output cannot be matched.
- [ ] Unit tests for the marks and what a click resolves to; a browser test of the whole journey.
- [ ] `docs/rendering.md` and `docs/writing-components.md` say how a field is found, and what stops it. Release notes.
