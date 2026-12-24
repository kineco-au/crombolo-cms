# 799 — A page says what drew it

**Epic:** O — Building a site · **Priority:** should · **Size:** L · **Release:** to be decided
**Depends on:** —

## Story

As a developer, I want a command that says which components drew a page, with what each was given and how long it took, so that I can look into a page without writing its values into the template.

## Context

From the proposal [`developer-tools-in-preview.md`](../../proposals/developer-tools-in-preview.md), written up 2026-12-24.

A developer has the preview to look at and nothing to look into it with. The component tracker
(`component-stack.ts`) names the components that were rendering only when a template throws.

This is the first cut, and the difficult part: a second way to render a page that must give the same
page. The command shows it works before a panel is designed round it (story `800`). An agent and a
check in CI use it at once.

## Decisions

Open, with what is recommended, to be put to the maintainer when this is planned:

1. **Who may ask for it.** Recommended: the Code section (`code`). A permission of its own, for a
   designer who reads the tree and edits no template, is the alternative.
2. **On a production site.** Recommended: yes, behind that permission, with a setting to turn it off.
   Development alone, as live reload is, is the alternative.
3. **Where a report is kept.** Recommended: the database, so any server of a site answers for it.
   Memory, with the request sent to the server that holds it, is the alternative.
4. **How long.** Recommended: five minutes, the newest twenty for a person.
5. **What is withheld.** Recommended: a value under a name the log already hides (`password`, `token`,
   `secret`, `key`), anything over a size, and what cannot be written out, named by its kind.

## Proposed

- **A developer render** numbers each component as it draws and writes a comment before and after what
  it drew. It is made only when asked for by someone who may. Every other render is as it is today.
- **Markers are comments,** not elements: a component may draw several elements, text or nothing. They
  are taken out where a comment is not one (`<title>`, `<textarea>`, `<script>`, `<style>`, an
  attribute), and none is written inside an island.
- **The report** is the tree as it rendered, with each component's file, props, the page or block it
  drew and its time. A component drawn many times in a list is one entry with its count. It is kept
  apart from the page, which carries numbers and nothing else.
- **A deferred part** brings a report of its own, joined at its place. An island is one entry.
- **A template that throws** gives the tree as far as it got, with the one that threw marked.
- **`crombolo content inspect <page>`** prints it for the page's draft.

## Acceptance criteria

- [ ] A developer render of each template of Harbourstone and the demo site is the page without it once
      the markers are taken out, byte for byte, and a browser lays both out the same.
- [ ] A render that was not asked for one writes no marker, keeps no report and costs what it did: a
      test holds its markup and that the tracker did not run.
- [ ] The report names each component with its file, props, what it drew and its time, nested as it
      rendered, with a list's repeats counted, a deferred part joined in and an island as one entry.
- [ ] No marker is inside an island, a `<title>`, a `<textarea>`, a `<script>`, a `<style>` or an
      attribute, and a component there is in the report with no place on the page.
- [ ] A template that throws gives the tree as far as it got and marks what threw.
- [ ] Withheld values are withheld in the report, the command's output and the log.
- [ ] A report is read only by whoever asked for it, with the permission, on any server of the site,
      and is gone after its time. Someone else, or no permission, is refused.
- [ ] What a developer render adds to a page's time is measured on the demo site and written here.
- [ ] In a workspace it is the workspace's render, with its changed files marked.
- [ ] **The command line:** `crombolo content inspect <page>` with `--components`, `--workspace`,
      `--profile` and `-o json`. `cli:spec` updated.
- [ ] Tests on SQLite and Postgres, `docs/rendering.md` (Preview), `docs/permissions.md`, release notes.

## Notes

- A new table, if decision 3 is taken as recommended: a migration that only adds.
- `:empty` no longer matches an element that holds only a comment. The layout comparison is there to
  find a site this changes.
