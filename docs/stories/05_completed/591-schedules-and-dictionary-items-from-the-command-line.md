# 591 — Schedules and dictionary items from the command line

**Epic:** P — The command line · **Priority:** should · **Size:** S
**Depends on:** —

## Story

As an editor or operator working from the command line, I want to see and clear a page's
publish schedule, and to rename, move and remove dictionary items, so that what the back
office does with both can be done, and scripted, without it.

## Context

Found by the CLI gap scan of 2026-12-15. `content publish --at` and `content unpublish
--at` set a schedule, but nothing shows one or takes it away. `dictionary set`, `list`,
`export` and `import` create and fill items, but an item cannot be renamed, moved or
removed; its import matches by name and deletes nothing.

Both already exist below the CLI: `DocumentOperations.schedule` replaces a page's schedule
per language through the gate a publish passes (permissions, languages, approvals), and
`DictionaryRepository` has `update`, `move` and `delete`, which the back office uses
through the dictionary port (`packages/server/src/adapters/dictionary.ts`), telling every
node in the same transaction.

## Decisions

- **The schedule is shown by `content show`,** beside each language's state, rather than
  a command of its own, so it is seen here and, through the content-items route the
  hosted `content show` reads, on a hosted site too.
- **`content unschedule`** clears a schedule: both times, or one with `--only`. It is
  refused with `--profile`: a hosted site is published only through its workflow (story
  `240`), and clearing a schedule is a publishing decision.
- **The new dictionary commands work in a site's folder alone,** as every `dictionary`
  command does: there is no remote route for the dictionary yet. Reaching a hosted site's
  dictionary goes with the story that takes the editing commands to hosted sites.
- **`dictionary remove`** of an item with children is refused unless `--children` says
  they go too, naming how many.

## Acceptance criteria

- [x] `content show` lists a page's schedule, per language, when it publishes and
      unpublishes; `-o json` gives it as `schedule`.
- [x] `content unschedule <page>` clears its schedule; `--culture` for one language,
      `--only publish|unpublish` for one of the times, `--descendants` for the branch,
      `--dry-run` to see what would go. It follows the publish rules: permissions, the
      languages a user may edit, and approvals, with `--skip-approval` recorded in the
      audit log.
- [x] `content unschedule --profile` is refused, saying a hosted site's schedule is
      changed in its back office.
- [x] `dictionary rename <name> <new-name>` renames an item, refusing a name another has.
- [x] `dictionary move <name> --parent <name>` or `--top` moves it, refusing a move below
      itself.
- [x] `dictionary remove <name>` removes it, refusing one with children unless
      `--children`; `--dry-run` names what would go.
- [x] Each dictionary change is audited and reaches every node of a running site.
- [x] Each command is in the CLI reference (`bun run cli:spec`), and a test runs each one
      against a site, its refusals and exit codes included.
- [x] `docs/release-notes.md` and the CLI docs say so.

## Notes

Built 2026-12-15.

- `content show` gives `schedule` from `pageShown` (`packages/server/src/undo.ts`), so the
  hosted route `content-items` carries it with no change of its own; a hosted site older
  than this answers without it, and the command shows none.
- `content unschedule` (`unschedulePages` in `packages/cli/src/support/publish.ts`) reads
  the page's schedule and writes it back without the times cleared, through
  `DocumentOperations.schedule`, so permissions, languages and approvals are a publish's.
- The dictionary commands share `changeDictionaryItem` (`packages/cli/src/support/dictionary.ts`),
  which writes through `writingDictionary`, telling every node in the transaction as an
  import does.
- Tests: `tests/content-pages.test.ts` (schedule shown and cleared, here, below and hosted)
  and `tests/dictionary-files.test.ts` (rename, move, remove, their refusals, the audit and
  the cache instructions). Approvals on an unschedule are a publish's gate, tested there.
