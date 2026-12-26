# 844 — The language screens are as they were drawn

**Epic:** C — The backoffice, end to end · **Priority:** should · **Size:** S · **Release:** to be decided
**Depends on:** 581

## Story

As an editor of a site in several languages, I want to be able to read the list of languages and see what varies, so that
I open the right one.

## Context

Five things left from story `581`, each needing a change to the Umbraco fork. The screens were approved on 2026-12-25's
board, so nothing is drawn again. **Decided** (2026-12-26): all five together.

## Acceptance criteria

- [ ] Names in the language list of a page or a media item can be read, in every theme. (They are white on white; older
      than 581.)
- [ ] An open media item's breadcrumb says where it is.
- [ ] The control beside an item's name says *Languages*, and *Open in split view* covers no language's name.
- [ ] *All languages* is always shown on a shared field, not only on hover or focus.
- [ ] A type's settings tag each property that varies with *Varies by language*.
- [ ] The accessibility scan passes on each screen, in every theme.
- [ ] No command: these are how screens look.
- [ ] Release notes, and `docs/backoffice-hosting.md` for what the fork changes.
