# 887 — A language permission holds when no language is named

**Epic:** I — Hardening · **Priority:** must · **Size:** M · **Release:** 0.116.0
**Depends on:** 862

## Story

As someone who looks after a site, I want a person limited to some languages held to them however they ask, so that nobody else's language goes live or comes down by them.

## Context

Found while building `862`, 2026-12-26. `languagesAllowed` (`packages/content/src/operations.ts`) passes when no language is named, and naming none means every
language. So someone limited to German, with Publish, can publish a page's English draft with `content publish` and no `--culture`: shown by a test.
By reading, not tested: unpublishing, publishing a page with those beneath it, several at once and bringing back use the same check. They need the permission
to publish or unpublish the page already; what they get past is the language.

`862` closed it for a save that publishes.

Two more, in the same check:

- **The back office's own save is refused for them** on a page whose shared blocks hold another language's words, though they changed none: the editor sends
  blocks in another shape than is stored. Shown through the Management API.
- **By reading, not tested:** a save sent to the Management API that gives a shared field a language may pass the check on shared fields.

## Acceptance criteria

- [ ] A test shows each first.
- [ ] Publishing, unpublishing, bringing back and scheduling with no language named, one page, several or a page with those beneath it, is refused
      for someone who may not use every language the page has, and changes nothing. A page that is the same in every language is as before.
- [ ] Library items are held to the same.
- [ ] The refusal says to name a language, on the command line with `--culture`.
- [ ] Someone limited to some languages saves a page in the back office whose blocks hold others', and changes none of them.
- [ ] A shared field can't be written by calling it a language's.
- [ ] No new command. Tests on SQLite and Postgres, and release notes under `### Security`.
