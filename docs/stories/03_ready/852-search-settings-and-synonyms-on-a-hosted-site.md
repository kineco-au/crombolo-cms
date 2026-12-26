# 852 — Search settings and synonyms are changed on a hosted site

**Epic:** Q — A site from the command line · **Priority:** should · **Size:** S · **Release:** 0.114.0
**Depends on:** —

## Story

As someone who looks after a hosted site, I want `crombolo seo` and `crombolo synonyms` to change it with `--profile`, so
that I need not open its back office for a setting.

## Context

Found 2026-12-26, planning story `831`. `seo show`, `set` and `unset`, and `synonyms add`, `update` and `remove`, are for a
site's own folder only; `synonyms list` and `check` take `--profile`. They are settings, needing *Settings*, so they
are not in `831`, which is content.

## Acceptance criteria

- [ ] Each of the six takes `--profile` and `--env`, and does on a hosted site what it does in a site's own folder, with the
      same answer, refusals and exit codes, and `-o json`.
- [ ] It acts as the person signed in to that site, who needs *Settings* there. The audit log there names them.
- [ ] A page or media item is named by its path or key on that site. `--file` is read here and sent as text.
- [ ] `seo show` says where each value comes from there: saved on the site, its configuration, or the default.
- [ ] A CI job is refused a change, and a site too old says it needs a newer crombolo, with nothing changed.
- [ ] Every server of the site uses the new value as soon as it does for one saved in the back office.
- [ ] The routes are in `docs/remote-protocol.md`, each behind a capability, with a conformance check.
- [ ] Each command is run by a test against a hosted site, on SQLite and Postgres, with release notes.
