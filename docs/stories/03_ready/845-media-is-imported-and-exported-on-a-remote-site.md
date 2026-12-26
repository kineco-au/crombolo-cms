# 845 — Media is imported to and exported from a remote site

**Epic:** Q — A site from the command line · **Priority:** could · **Size:** M · **Release:** to be decided
**Depends on:** 581

## Story

As someone with a folder of photos, I want to import them straight to a site elsewhere, and to export its library, so
that I need no local copy of the site.

## Context

`crombolo media list`, `find`, `show` and `update` take `--profile`. `import` and `export` work only where the site is.
**Decided** (2026-12-26): both take it.

## Acceptance criteria

- [ ] `crombolo media import <path> --profile <name>` makes folders and items as it does here, with `--under`, `--name`,
      `--alt`, `--focal`, `--culture` and `--dry-run`, and files named for a language.
- [ ] Run again after a stop, what arrived is skipped by its bytes, without sending the file again.
- [ ] Files are sent one at a time and never held whole, within the site's upload limit; one over it is named and the rest go on.
- [ ] Where Main takes changes only from a workspace, or a workflow covers media, it goes into a workspace, as the media
      commands do.
- [ ] `crombolo media export --profile <name> --out <dir>` writes the same tree as it does here, `--culture` included, and
      goes on from where it stopped.
- [ ] Protected media is exported only for someone who may open it.
- [ ] The person's rights and media start folder hold. A site too old refuses before anything is sent.
- [ ] `-o json`, refusals and exit codes, each run by a test.
- [ ] `docs/remote-protocol.md` says so, with tests on SQLite and Postgres and release notes.
