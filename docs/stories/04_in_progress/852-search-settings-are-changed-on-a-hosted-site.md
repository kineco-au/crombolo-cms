# 852 — Search settings are changed on a hosted site

**Epic:** Q — A site from the command line · **Priority:** should · **Size:** S · **Release:** 0.115.0
**Depends on:** —

## Story

As someone who looks after a hosted site, I want `crombolo seo` to change it with `--profile`, so that I need not open its
back office for a setting.

## Context

`seo show`, `set` and `unset` are for a site's own folder only. Story `349` (D2) left a hosted site's search settings to its
back office, and `docs/seo.md` says so. Once story `831` changes content there, they would be the odd ones out.

**Decided** (2026-12-26): they take `--profile`, reversing that. A CI job may change them when its group has *Settings*, as it
may synonyms and webhooks. The `synonyms` commands already work on a hosted site.

The site's back office has the requests already (`seo/settings`, `packages/server/src/seo.ts`). `CARRIED_SEO_FIELDS` travel
between sites and go into a workspace; `indexable`, `sitemap` and `robotsTxt` are each site's own.

## Plan

1. The site's own search settings requests offered to the command line, with the names of the pages and images they hold.
2. Reading a value, such as finding a page by its path, moved to where the site can do it.
3. `--profile` and `--env` on the three commands, then the docs that say it can't be done.

## Acceptance criteria

- [ ] `seo show`, `set` and `unset` take `--profile` and `--env`, and do on a hosted site what they do in a site's own folder,
      with the same answer, refusals and exit codes, and `-o json`.
- [ ] They need *Settings* on that site, of a person or a CI job's group, and the audit log there names who it was.
- [ ] A page or media item is named by its path or key on that site. `--file` is read here and sent as text.
- [ ] A change says which site and environment it was made on.
- [ ] What travels between sites goes into a workspace with `--workspace`, and is refused in Main where the site takes changes
      only from one. What is the site's own is saved at once.
- [ ] A site whose content is locked refuses what travels, and takes the rest.
- [ ] A site too old says it needs a newer crombolo, and nothing is changed.
- [ ] The routes are in `docs/remote-protocol.md`, behind a capability, with a conformance check. `docs/seo.md` no longer says
      a hosted site is changed in its back office alone.
- [ ] Each command is run by a test against a hosted site, on SQLite and Postgres, with release notes.
