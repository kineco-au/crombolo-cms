# 555 — A locked site keeps its webhook files as a change left them

**Epic:** E — Cross-cutting · **Priority:** should · **Size:** S
**Depends on:** 543

## Story

As the owner of a site whose content is locked, I want its webhooks kept in files to change
only by a change from where content is made, so that a webhook definition the site carries
in `schema/webhooks/` is the one that was released to it.

## Context

Story 543 classed every write on a locked site. Webhooks are `allowed`
(`locked-writes.ts`: `PostWebhook`, `PutWebhookById`, `DeleteWebhookById`), as a site's own
operational settings that live in its database. That is right for a webhook kept in the
database.

A webhook may instead be kept in the site's files, under `schema/webhooks/`, which a change
carries (docs/changes.md, "Definitions go too"). On a locked site:

- `PUT <plugin>/api/webhooks/{key}/store` with `{ "store": "files" }` is classed `allowed`
  (`server.ts`, `webhooks/:key/store`). It answers 200 and writes
  `schema/webhooks/<alias>.ts`.
- `PutWebhookById` then rewrites that file, answering 200.
- `DeleteWebhookById` on a webhook kept in files probably removes the file too. This was not
  tried.

So a locked site's files can hold a webhook definition that no change brought, and the next
change from where content is made either overwrites it or conflicts with it. Found probing
every write against a locked site on 0.97.0.

## Acceptance criteria

- [x] On a site with `CROMBOLO_CONTENT=locked`, moving a webhook into the site's files is
      refused as content, in the lock's words, naming where content is edited.
- [x] Changing or deleting a webhook kept in the site's files is refused there in the same
      words. A webhook kept in the database is changed and deleted as before.
- [x] Moving a webhook from the files back to the database is refused too, as it removes a
      file a change carried.
- [x] Choosing the workflows a webhook kept in the files fires on is refused too.
- [x] "Where it's kept" shows Files as unavailable on a locked site, in the lock's words.
- [x] Tests cover each case above, and a webhook kept in the database still changing.
- [x] docs/configuration.md, "What a locked site takes", says webhooks in the database are the
      site's own and webhooks in its files arrive by a change.

## Decided in planning

- **One switch, not route by route.** The webhook service already turns its files store off on
  a server that can't change the site's files (`filesWritable`, `webhooks.ts`). A locked site
  turns it off too (read as the lock is, per request, so it follows the setting). Moving into
  or out of the files, editing, deleting and choosing workflows (`webhooks/:key/workflows`,
  which the story missed) all reach the store through it, so all five are refused in one place.
  The routes stay classed `allowed`: a webhook in the database is the site's own.
- Refused in the lock's words (`CONTENT_LOCKED`), not "This server cannot change the site's
  files". The "Where it's kept" panel's reason for Files is the lock's title.
- A webhook already in the files is still read and still fires; a change still brings new ones
  (changes write `schema/webhooks/` directly, not through the service).
- Creating a webhook on a locked site starts it in the database, as it does wherever the
  database store is available; with no secret key set, it is refused with today's words
  ("Webhooks cannot be added on this server: set …, or add them where the site's files can be
  changed"), which already say where to go.

## Built

- `webhooks.ts`: `filesLocked` turns the files store off while content is locked (`core.ts`
  passes the lock's words); `stores()`, `update`, `move` (either way) and `remove` all check
  it, so the store route, the workflows route and `PutWebhookById`/`DeleteWebhookById` refuse
  with 409, the lock's title and where content is edited. `remove` answers why it refuses
  (`WebhookPortResult`), so a server that can't write its files says so rather than 404.
- The "Where it's kept" panel's reason for Files is the lock's title.
- Tests: `tests/webhooks.test.ts`, each write on a webhook in the files and in the database.
