# 863 — Finding and showing content keeps to a person's start folders

**Epic:** I — Hardening · **Priority:** should · **Size:** S · **Release:** 0.116.0
**Depends on:** —

## Story

As whoever gives people start folders, I want the command line to show them only what the back office does, so that a start folder
means the same in both.

## Context

Found while building `831`, which made the commands that change content keep to start folders. In a site's own folder, `content
find` still searches as the operator, over everything (`OPERATOR_SCOPE`, `packages/cli/src/commands/content/find.ts`), and
`--references` names pages that a person may not see. `content show` itself has kept to start folders since `831`: a page outside
them is *not found*. On a hosted site `content find` keeps to them.

**How:** `content find` is given the signed-in person's scope (`contentQueryScope`), as the back office's search is, and the
Library's equivalent.

Someone with the site's folder can read its database anyway. This is about one answer everywhere, not a barrier.

## Acceptance criteria

- [x] Signed in, in a site's own folder, `content find` leaves out what is outside the person's start folders or that they may not
      read, and doesn't count it. `--under` and `--parent` there are *not found*.
- [x] `content show --references` counts what the person may not open without naming it, *and 2 you may not open*, here
      and with `--profile`, with the count in `-o json`.
- [x] The Library the same.
- [x] With nobody signed in, the command line reaches everything, as now.
- [x] A test compares each with the same command on a hosted site. No new command.
- [x] The release notes say so under *Upgrading*.
- [x] The docs say so, with tests on SQLite and Postgres and release notes.

## Implementation

- `content find` is given `commandQueryScope`: the back office's own scope for pages, and the Library start folder for the Library.
- `referencesTo` takes the person asking. It answers `hidden`, how many of `total` they may not open, for want of the section, the
  start folder or the page's permission; paging is over the rest.
- On a hosted site a search `under` or `parent` a page the person may not open was empty, which told it from one that isn't there. It
  is not found now, as in the folder.

What reads content, in a site's own folder with someone signed in:

| Command | |
| --- | --- |
| `content find`, `content show --references`, `media show --references`, `media update --file` (what uses it) | fixed |
| `content export` | fixed: read as the operator. `--root` a page outside is not found, one below it that they may not open is left out and counted, and `--all` is refused to who may not open it all |
| `content access show`, `set` and `clear` | fixed: named any page. On a hosted site `show` did too |
| `recycle-bin list` and `restore` | fixed: listed everything. Theirs who start at the top, as on a hosted site |
| `commerce match` | fixed: named every page of the types |
| `content history` and `rollback` | hold, on a hosted site since `890` |
| `content show`, `check`, `inspect`, `blueprint list`, `menu show`, comments, `recycle-bin empty` | hold |
| `media list`, `find`, `show`, `export`, `history` | hold |
| `search` | holds: what a visitor who isn't signed in would find |
| `translation`, workspaces, `changes`, releases | the same as on a hosted site: they ask the site's own routes, as the person |
| the MCP server | holds: each tool runs its command as the person signed in |
| `site export`, `push`, `backup` and the like | the whole site by design, for who has Settings |
| `domains list`, `set` and `clear` | don't hold: they name and take any page. They write `domains.ts`, and are not changed here; since `894` they do |

There is no command that lists the tree. Tests: `tests/content-start-folders-cli.test.ts`, `tests/commerce-match.test.ts`.
