# 831 — Content is changed on a hosted site from the command line

**Epic:** Q — A site from the command line · **Priority:** must · **Size:** XL · **Release:** to be decided
**Depends on:** —

## Story

As someone who looks after a hosted site, I want the commands that change its content to act on it with `--profile`, so
that I can make, change, publish and remove a page there as I do in a site's own folder, without opening the back office.

## Context

Found 2026-12-25, closing story `816`: two of its criteria asked for `content delete` and `recycle-bin empty` with
`--profile`, and neither has it. Read in the code at 0.112.0, the gap is far wider than those two.

Story `349` decided (D2, 2026-11-15) that the editorial commands act on a hosted site as the person signed in to it,
naming publish, unpublish and the recycle bin among them. Stories `353`–`359` built reading, history, rollback, restore,
members, users, media already in the library and background jobs. The commands that change content were never built:

- **Publishing:** `content publish` and `content unpublish` refuse a hosted site, *A hosted site is not published from
  here* (`refuseHostedPublish`, `packages/cli/src/support/publish.ts`). Story `240` left a direct publish there "outside
  this story", and no story took it up.
- **Pages:** `content new`, `update`, `copy`, `move`, `sort`, `delete` and `bring-back` have no `--profile`.
- **Blocks, menus and blueprints:** `content block add|move|remove|update`, `content menu add|move|remove|show` and
  `content blueprint new|list|remove` have none.
- **The recycle bin:** `recycle-bin list` and `restore` have it; `recycle-bin empty` has not.
- **Media:** `media list`, `show`, `find`, `update`, `folder new` and `access` have it; `media delete`, `move` and
  `import` have not.
- **Translations:** every `dictionary` command is for a site's own folder only.

What does reach a hosted site today: `content show`, `find`, `inspect`, `history`, `rollback`, `unschedule`, `comment`
and `access`; every `workspace` command; and `push`, `pull` and `import`, which move content made somewhere else.

So a workspace can be opened, sent and published on a hosted site from the command line, but no page can be changed in
it from there. A change is made in the back office, or in a copy of the site and pushed.

## To decide, when planned

- **One story or several.** Pages and publishing; blocks, menus and blueprints; the recycle bin and media; translations.
  They share the protocol's shape and the sign-in, and little else.
- **Publishing straight to a hosted site.** `349` said yes, as the person, with their permissions and the site's
  workflows; `240` refused it. Where Main takes changes only from a workspace, `--workspace` and `--to-main` already say
  what happens in a site's folder.
- **What a CI job may do.** A CI token is refused for anything that changes people or decides an approval (story `160`).
  Whether it may change or remove content is not decided.
- **Asking first.** Whether a command that removes something on a hosted site says what it would do and waits for
  `--yes`, as `workspace publish` does.
- **Files read from here.** `media import` and `content update --set-file` send what is on this computer: as a push's media
  goes, or another way.

## Acceptance criteria

- [ ] Each command above takes `--profile` and `--env`, and does on a hosted site what it does in a site's own folder.
- [ ] It acts as the person signed in to that site, with their permissions, and the audit log there names them.
- [ ] `--workspace` works with `--profile`: a page is changed in an open workspace on a hosted site.
- [ ] A refusal reads the same and exits with the same code as in a site's own folder, story `816`'s reasons included.
- [ ] `-o json` answers the same shape as in a site's own folder.
- [ ] `--dry-run` writes nothing there, where the command has it.
- [ ] A site that does not offer it, or runs an older Crombolo, is told so in a sentence, and nothing is changed.
- [ ] The routes are in `docs/remote-protocol.md`, each behind a capability, with a conformance check.
- [ ] A test lists every command that changes content and has no `--profile`, with why, so the next one is noticed.
- [ ] The commands are in the CLI reference, and a test runs each against a hosted site.
- [ ] `docs/workflows.md` no longer says a hosted site is not published from the command line, if that is what is
      decided.
- [ ] Tests on SQLite and Postgres, and release notes.

## Not in it

Types, forms, workflows and webhooks, which travel as bundles so that a site's files stay the record (`349`, D2).
Languages and domains.
