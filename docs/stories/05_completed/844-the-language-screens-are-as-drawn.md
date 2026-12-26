# 844 — The language screens are as they were drawn

**Epic:** C — The backoffice, end to end · **Priority:** should · **Size:** S · **Release:** 0.114.0
**Depends on:** 581

## Story

As an editor of a site in several languages, I want to be able to read the list of languages and see what varies, so that
I open the right one.

## Context

Five things left from story `581`, each needing a change to the Umbraco fork. The screens were approved on 2026-12-25's
board, so nothing is drawn again. **Decided** (2026-12-26): all five together.

## Acceptance criteria

- [x] Names in the language list of a page or a media item can be read, in every theme. (They are white on white; older
      than 581.)
- [x] An open media item's breadcrumb says where it is.
- [x] The control beside an item's name says *Languages*, and *Open in split view* covers no language's name.
- [x] *All languages* is always shown on a shared field, not only on hover or focus.
- [x] A type's settings tag each property that varies with *Varies by language*.
- [x] The accessibility scan passes on each screen, in every theme.
- [x] No command: these are how screens look.
- [x] Release notes, and `docs/backoffice-hosting.md` for what the fork changes.

## Implementation

- **In the fork** (`docs/backoffice-hosting.md`, "Languages can be read"), so pages, media and Library items alike: the
  list's colours and *Open in split view*, the *Languages* button, the tag on a shared field, the tags in a type's design,
  and the breadcrumb.
- **The breadcrumb** said where an item is except in a language it has no name in, where it ended with nothing. It ends
  with the default language's name in brackets there, as drawn and as the tree has it.
- **Side by side** each names its language, as 581 decided. On a narrow side the name is cut short, so the
  buttons beside it and the tabs are no longer run over.
- **In a type's design** a property that does not vary keeps *All languages*, in the drawing's two colours. Neither is shown
  on a type that does not vary.
- **Found by the scan and put right:** the name of the button that opens the list, of *Open in split view* and of the one
  that closes a side; the name of a property's editor link, which left out its tags; the bracketed name of the open item in
  the media tree; and High contrast's green text, on a Library item's *Save*.
- **The scan:** `tests/browser/accessibility-screens.ts` opens an item's languages, two side by side and a type that varies.
  Run by hand on those and on a page, a media and a Library item, in Light, Dark and High contrast: nothing but the locked
  alias, which `KNOWN` lists. The sweep itself was not run.
- **Tests:** the breadcrumb's are the fork's own, beside its element. `browser/media-languages` looks for the brackets and
  the button's new names; it runs in CI.
