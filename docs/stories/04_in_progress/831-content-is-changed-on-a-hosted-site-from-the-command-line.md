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

`content unschedule` has the flag and refuses a hosted site, *A hosted site’s schedule is changed in its back office*.

What does reach a hosted site today: `content show`, `find`, `inspect`, `history`, `rollback`, `comment` and `access`; every `workspace` command; and `push`, `pull` and `import`, which move content made somewhere else.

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

- [x] Each command above takes `--profile` and `--env`, and does on a hosted site what it does in a site's own folder.
- [x] It acts as the person signed in to that site, with their permissions, and the audit log there names them.
- [x] `--workspace` works with `--profile`: a page is changed in an open workspace on a hosted site.
- [x] A refusal reads the same and exits with the same code as in a site's own folder, story `816`'s reasons included.
- [x] `-o json` answers the same shape as in a site's own folder.
- [x] `--dry-run` writes nothing there, where the command has it.
- [x] A site that does not offer it, or runs an older Crombolo, is told so in a sentence, and nothing is changed.
- [x] The routes are in `docs/remote-protocol.md`, each behind a capability, with a conformance check.
- [x] A test lists every command that changes content and has no `--profile`, with why, so the next one is noticed.
- [x] The commands are in the CLI reference, and a test runs each against a hosted site.
- [x] `content publish` and `unpublish` act on a hosted site; where Main takes changes only from a workspace they are
      refused as in a folder, and `--to-main` and `--workspace` work there. `docs/workflows.md` says so.
- [x] A CI job is refused each of them that changes something.
- [x] `content new`, `copy` and `blueprint new` sent twice make one page or blueprint.
- [ ] Tests on SQLite and Postgres, and release notes. (SQLite and the notes are done; Postgres runs in CI.)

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
- `--to-main`, `content show` and `find` stay in the command line: each reaches a hosted site by a request it has already.

**Put right first,** in the shared code, so a folder and a hosted site do the same.

- An operation answers someone within their start folders (`reach.ts`): what they may not open is not found, and never
  named. Naming a page asks for its own *Read* permission too.
- `content publish library:/… --dry-run` published the item, and a media item that could not be deleted was said to be. Both
  are mended. `content sort`, `content block`, `content blueprint new` and `content menu` ask for the section each works in.
- A workspace nobody has opened is opened by the first change that passes its checks, never by a dry run or a refused one.
- **A folder does not check the content lock** (`contentEditing: 'locked'`): whoever has the site's files and database may
  change it there, as before. A hosted site does, and refuses every change, a dry run included.

**The hosted site's side.**

- `packages/server/src/remote-content.ts` has the routes, nine capabilities (`docs/remote-protocol.md`, "Changing content").
  Each checks the site's level, that a person asks, their section, and what was sent, and then runs the operation.
- What makes something takes a key: a random one, or for a page the one its path gives, which the command asks a dry run for.
  Sent twice, it answers what the first made. A taken key is refused in one sentence, whoever has it.
- `recycle-bin/empty` answers `{ deleted }`, the keys, not an empty 204: one item refused says what went before it.
- `publishing/{action}` took a page's change from a CI job. It is refused there now, but for publishing a workspace.
- A dictionary change is not held to someone's languages, as it is not in the back office.

**The command line's.**

- `packages/cli/src/support/content-site.ts` gives a command every operation, of the folder or of the hosted site, with the
  request for each and whether it may be sent again. A command no longer knows which it is on.
- `--to-main`, and a page's `--dry-run`, ask the hosted site's `publishing/{action}`, as a folder's own.
- **Sent again once by itself:** `new`, `copy`, `blueprint new`, `block add`, `menu add`, `update` without `--name`, `sort`,
  `publish`, `unpublish`, `unschedule`, `block move` and `update`, `dictionary set`, `move` and `import`, `recycle-bin empty`,
  `move` and `delete` where every item is named by key, reads and dry runs. The others name an item by what the change takes
  away, so they are sent once, and say what to look for.
- `tests/content-hosted.test.ts` runs each command on a hosted site and in a folder and compares the two. It lists those
  that change content and have no `--profile`, with why. `tests/content-hosted-sent.test.ts` has who may, a lost connection
  and an older site; `tests/remote-content.test.ts` the routes.

**Found, and left.** `content unschedule --workspace` does not see a time set in Main, so it clears nothing there. Someone
limited to some languages is refused `content update` on a page that is in others too: it sends every language's name.
