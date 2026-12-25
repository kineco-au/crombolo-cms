# 802 — What a preview's posts did

**Epic:** O — Building a site · **Priority:** should · **Size:** M · **Release:** 0.112.0
**Depends on:** 800

## Story

As a developer, I want to see what each form and action in a preview was sent and what it answered, so that I can find why a post was refused without reading the log.

## Context

From the proposal [`developer-tools-in-preview.md`](../../proposals/developer-tools-in-preview.md), written up 2026-12-24.

A preview's posts are intercepted. The page a post returns to lists what was held back, and a
workspace's *Temporary records* tab keeps what was made. What was sent, what the action answered and
which fields it refused are shown nowhere.

## Decided

Nothing was left for the maintainer to choose, 2026-12-25. Taken as defaults, not asked:

- **Posts are kept with the visit's temporary records and go when they go,** not after a report's five minutes, so the list
  and what it names end together. They are that person's own, and on any server of the site.
- **Only posts made while the tools are on** are kept.

## Proposed

- **Each post from this preview,** newest first: the form or action, what was sent, what it answered
  (accepted, refused and for which fields, a redirect), what was intercepted and not performed, the
  temporary records it made and any job it queued.
- **An e-mail held back** has *See the email*, as today.
- **What is never shown elsewhere is not shown here:** a field whose name ends in `password` is left
  out (story 742), and an answer to a sensitive field reads *Withheld* without the permission to see it
  (story 744).

## Design

Drawn and approved by the maintainer, 2026-12-24, with its words: <https://claude.ai/artifact/9x9PyZHA1QM4N7p1TKDVQ8>, artboard 51. A tab of story `800`'s panel.

## Acceptance criteria

- [x] A post made in the preview is listed with what was sent, what it answered, the fields it
      refused, what was intercepted, the temporary records it made and any job it queued.
- [x] A password is never listed, and a sensitive answer reads *Withheld* to someone without the
      permission, in the panel, the endpoint's answer and the command.
- [x] One person's posts are not shown to another, and are gone when the visit's temporary records are.
- [x] A post made with the tools off is not kept.
- [x] A post on a site with several servers is listed whichever server took it.
- [x] **The command line:** `crombolo content inspect <page> --activity` lists what the newest
      preview of it did. `cli:spec` updated.
- [x] The back office is as drawn, with its words.
- [ ] Tests on SQLite and Postgres, a browser test, `docs/actions.md`, release notes.

The last is open until CI: the tests pass on SQLite and have not run on Postgres, and the browser test
(`tests/browser/developer-activity.browser.ts`) has not run.

## Implementation

- **Kept:** a new kind, `post`, of the scratch store's rows, unlisted and uncounted, so it goes with them. No migration.
- **Watched:** `watched-post.ts` holds what is noted while a post is answered; `post-activity.ts` keeps and reads it. `runPost`
  watches only a post drawn in a preview, with the switch's cookie, by a person allowed the tools; otherwise two cookies are
  looked for and nothing more. A workspace's action in its own process sends back what it asked for.
- **Secret** is dropped as it is kept, **sensitive** is marked then and withheld as it is read. `docs/actions.md`, "What a
  preview's posts did", has the rules and the bounds.
- **The panel** reads again when the page is drawn, and when the page's script says an island posted (it loads no page).
- **An action is named in full** (`shop.addToBasket`), as the Actions list, the log and the command name it; the drawing has
  the function's name alone.
- **A request held back** reads as the site's code described it, with what it shows: its method and address are not known.
- **An operation is under *Not performed* and what it kept instead under *Made*,** so a member registered is in both.
- **Gaps:** a post refused because its form's signature no longer holds is not listed, nor what `after()` had held back, nor
  Crombolo's own member forms. A page whose island posts as it loads adds one each time, which counts to the fifty.
- **For `803`, a post's lines:** add an optional `logs` to `KeptPost` and `ReportPost`. A line written while the action runs goes
  on `watchedPost()`, and `keptPost` cuts them. One written in `after()` comes when the row is already kept: hold the
  `WatchedPost` and write the row again by its `id` (`keepScratchRecord`, kind `post`, replaces by key). A workspace's
  process sends its lines back beside `ChildActed.asks`. A line may repeat a password or a sensitive answer, so pass each through
  `said`, which withholds it.
