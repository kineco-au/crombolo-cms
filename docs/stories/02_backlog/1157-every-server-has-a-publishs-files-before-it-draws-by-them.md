# 1157 — Every server has a publish's files before it draws by them

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** L · **Release:** 0.119.0
**Depends on:** 1097, 1098, 1099

## Story

As someone who runs a site on several servers, I want a publish refused before anything changes where a server can't take its files, and every server to have them before it draws a page by them, so that a publish is whole on each server and not only on the one that took it.

## Context

Asked for by the maintainer, 2026-12-30, while deciding `1097`: a publish is to be all or nothing, and on servers with disks of their own it is so in the database alone.

**What is so today** (read from the code and the docs on 2026-12-30, not run):

- **Types** published on one server are taken up by the others within seconds, each bringing its own type files to them (`1066`, `packages/server/src/schema-follow.ts`).
- **Templates, components, stylesheets and scripts** are written on the server that took the publish. A server with a disk of its own has them with a deploy (`docs/operations.md`, "Types published on one of several servers").
- **A server that starts** on a folder without a published file, and isn't behind, brings the site's list to its disk (`reconcileSiteFiles` with `start`, `packages/server/src/server.ts`): the file is recorded as deleted outside the back office, for every server.
- **Whether a file can be written** is tried on the server that publishes alone (`1000`).
- **The text** of each such file, up to 1 MB, is in the database already, by its hash (`file_blob`, `site_file`), for every change. Media is in the media store, and published media is put live from a note (`960`).
- **No list of the servers that run** is kept: each polls the instructions (`cache_instruction`), and on Postgres is woken by a notification.

**Decided by the maintainer, 2026-12-30:**

1. Servers confirm before the publish is made, in two steps: prepare, then make.
2. A server that doesn't answer doesn't stop the publish. One that answers that it can't does.
3. Text files come from the database, as they are kept there now. Anything larger goes through the media store by its hash, and never into the database.

## Plan

Not planned in detail yet. In outline, to be checked against the code once `1097` to `1099` are in:

1. **The servers that run:** a row each, touched as it polls, with its release and whether its folder is its own. Gone after a time without a touch.
2. **Prepare.** The publish writes the texts to `file_blob`, as now, and an instruction naming them. Each running server writes them beside its files under other names (`1098`'s names) and answers in its row: prepared, or why it can't.
3. **Check.** One *can't* refuses the publish, in the words of `1000` with the server's name, and every server removes what it prepared. No answer within the wait is passed over.
4. **Make.** The transaction, and the journal's note, as `1098`.
5. **Put in place.** Each server renames its own, and builds no page by the new version until it has, as `schema-follow.ts` does for types.
6. **Catching up.** A server that starts, or didn't answer, brings its listed files to what the database lists before it serves, and records nothing from a disk that is only behind. A file changed by hand there is left and named, as `1066` does for a type file.
7. **An import, its undo, and workspaces published together** go the same way. An import's bundle is as `1099` decides.
8. **Seen:** `crombolo health` lists the servers, and which haven't a publish's files yet.

**To be decided:**

- How long the publish waits for the servers' answers, and whether a site can change it.
- What a server that hasn't caught up does for a visitor meanwhile: draws by what it has, or waits.
- Whether a site whose files come from its repository alone (`contentFilesLocked`) leaves all of this out.
- Whether `public/` files, which no list holds, are ever part of it.

**What may break.** A 0.118.0 server beside this one answers nothing, so it is passed over, and has a publish's templates with a deploy, as now. A site of one server asks only itself.

**Tests, failing first,** on both databases and with two servers on folders of their own: a server that can't write, one that doesn't answer, one stopped at each step, one that starts on an empty folder, a file changed by hand.

## Acceptance criteria

- [ ] A test shows each first.
- [ ] A publish whose files one running server can't write is refused, naming the server, with nothing changed on any.
- [ ] A server that doesn't answer in time doesn't stop the publish.
- [ ] On servers with folders of their own, a published template, component, stylesheet and script is on each within seconds, and no page is drawn by a publish on a server that hasn't its files.
- [ ] A server that starts on a folder missing published files has them before it serves, and records no deletion.
- [ ] No file larger than the list's limit is written to the database by this.
- [ ] `crombolo health` lists the servers that run and which are behind a publish. No other new command.
- [ ] No operation is added, so nothing joins the pairs and sequences of `938`; the stops of `bun run test:stops` gain the new steps.
- [ ] `docs/operations.md`, `docs/workspaces.md` ("Stopped halfway") and `docs/architecture.md` say it, and the release notes.
