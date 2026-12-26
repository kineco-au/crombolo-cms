# 831 — Content is changed on a hosted site from the command line

**Epic:** Q — A site from the command line · **Priority:** must · **Size:** XL · **Release:** 0.115.0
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
- **Media:** `media list`, `show`, `find`, `update`, `folder new` and `access` have it; `media delete` and `move` have
  not. `import` and `export` are story `845`'s.
- **Translations:** every `dictionary` command is for a site's own folder only.
- **Checking:** `content check`, which lists the pages whose next save would be refused, is too.

What does reach a hosted site today: `content show`, `find`, `inspect`, `history`, `rollback`, `unschedule`, `comment`
and `access`; every `workspace` command; and `push`, `pull` and `import`, which move content made somewhere else.

So a workspace can be opened, sent and published on a hosted site from the command line, but no page can be changed in
it from there. A change is made in the back office, or in a copy of the site and pushed.

## Decided

Planned 2026-12-25 with the maintainer.

- **One story,** not split by area: every command in the context, in one release.
- **Publishing straight to a hosted site is allowed,** under the rules of a site's own folder: `content publish` and
  `content unpublish` act there as the person, with their permissions and the site's workflows. *A hosted site is not
  published from here* goes.
- **Where Main takes changes only from a workspace** (`mainWorkspaceOnly`), the hosted site refuses a direct change as it
  does every other, in its own words. `--workspace <name>` keeps the change in a workspace there, and `--to-main` on
  `content publish`, `unpublish` and `update` asks the site to make it through a workspace named after the page and
  publish that at once, as in a folder. The other commands have no `--to-main` there, as they have none in a folder.

Looked at again on 2026-12-26, for 0.115.0:

- **`content check` is added,** since saves will happen there. It only reads.
- **`media import` is story `845`'s,** in 0.114.0.
- **Search settings are story `852`'s:** settings, not content.
- **A new page's key is chosen by the command,** so a request sent again after a lost connection finds the page it made.

Chosen, following what exists:

- **The hosted site does the work.** Each operation's code moves out of the command line's package to where the server
  can run it, so a folder and a hosted site run the same code and answer the same. One request for each operation, each
  behind a capability.
- **Pages are named by path or key** on a hosted site, as in a folder.
- **`--workspace` names a workspace on the hosted site.**
- **CI is refused,** as it is for an undo: these act for a person.
- **Asking first is as in a folder:** `recycle-bin empty` asks without `--yes`; `content delete` does not.
- **Files read here:** `--set-file` is read and sent as text, and so is a file `dictionary import` names.

## Plan

1. **Move the operations** out of `packages/cli/src/support` (`pages.ts`, `tree.ts`, and what blocks, menus, blueprints,
   media and the dictionary use), behaviour unchanged, proved by the tests there are. Finished,
   and the full suite run, before anything new is built on it.
2. **The hosted site's side:** the routes, their capabilities, the conformance checks.
3. **`--profile` and `--env`** on each command, pages first, then blocks, menus and blueprints, media, translations.
4. **Publishing,** `--to-main` included, on the one request the site has for it (story `785`), and `recycle-bin empty`.
5. **The guard:** the test that lists every command that changes content and has no `--profile`.
6. **Docs:** `docs/remote-protocol.md`, the CLI reference, `docs/workflows.md`, release notes.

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
- [ ] `content publish` and `unpublish` act on a hosted site; where Main takes changes only from a workspace they are
      refused as in a folder, and `--to-main` and `--workspace` work there. `docs/workflows.md` says so.
- [ ] A CI job is refused each of them that changes something.
- [ ] `content new`, `copy` and `blueprint new` sent twice make one page or blueprint.
- [ ] Tests on SQLite and Postgres, and release notes.

## Not in it

Types, forms, workflows and webhooks, which travel as bundles so that a site's files stay the record (`349`, D2).
Languages and domains. Search settings (`852`).

## Implementation

**Step 1, the operations moved.** Nothing a command says, answers or exits with was changed.

- The work of each command is in `packages/server/src/content-commands/`, exported as
  `@crombolo/server/content-commands` (`docs/development.md`, "Content commands"). `packages/cli` keeps the flags, the
  files read, the question asked first and the words.
- Each operation takes a `ContentAsked` (who asks, the workspace named, the site to run on) and plain input, answers
  plain data, and refuses with a `CommandRefusal`.
- `CommandRefusal` gained `details`, `done` (what was done before one refused part-way) and the kind `approval`.
- `recycle-bin empty` is two operations, what would go and the deleting, so the command can ask between them.
- `--to-main`, `content unschedule`, `show` and `find` stay in the command line: each reaches a hosted site by a request
  it has already, or is step 4's.
