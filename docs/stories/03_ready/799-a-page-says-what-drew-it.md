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

## Decided

Maintainer, 2026-12-25:

1. **Whoever holds Code (`code`) may ask for it,** and may read the page. It shows them nothing they could not print from a
   template. Not chosen: a permission of its own; administrators alone.
2. **On in development, off on a production site until a setting turns it on,** as error details are. Not chosen: on
   everywhere until turned off; development alone.

Taken as defaults, not asked:

- **A report is kept in the database,** as temporary records are, so any server of a site answers for it: five minutes, the
  newest twenty for a person.
- **The setting** is `CROMBOLO_DEVELOPER_TOOLS`: `true` or `false` wins, and unset it is on in development alone. Off, the
  command names the setting, the switch is not shown, and nothing is marked or kept.
- **A value is withheld by its name:** one that reads as a password, token, secret or credential (`apiKey`, not a bare
  `key`, which pages and lists use for other things). The log hides nothing by name, so the rule is written here, once,
  for `801` to `803` as well. What is over a size, or cannot be written out, is named by its kind.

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
- [ ] Withheld values are withheld in the report as it is stored, and in the command's output.
- [ ] In production with nothing set, or with `CROMBOLO_DEVELOPER_TOOLS=false` anywhere, no report can be asked for and the
      command names the setting. With `true` in production it works as in development.
- [ ] A report is read only by whoever asked for it, with the permission, on any server of the site,
      and is gone after its time. Someone else, or no permission, is refused.
- [ ] What a developer render adds to a page's time is measured on the demo site and written here.
- [ ] In a workspace it is the workspace's render, with its changed files marked.
- [ ] **The command line:** `crombolo content inspect <page>` with `--components`, `--workspace`,
      `--profile` and `-o json`. `cli:spec` updated.
- [ ] Tests on SQLite and Postgres, `docs/rendering.md` (Preview), `docs/permissions.md`,
      `docs/configuration.md`, release notes.

## Notes

- A new table: a migration that only adds.
- `:empty` no longer matches an element that holds only a comment. The layout comparison is there to
  find a site this changes.
