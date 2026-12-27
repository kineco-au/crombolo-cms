# 924 — A saved file's text is never thrown away

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** 0.116.0
**Depends on:** none

## Story

As someone editing a site's files in a workspace, I want what I saved to be there when I come back, so that nobody else's discard loses my work.

## Context

Reported by people who host Crombolo on 0.115.0, and confirmed in the code: a file saved in one workspace while another is discarded can read as empty for good, though the save
answered 200. A save keeps the text in `file_blob` first and names its hash in `workspace_file` after; `collect()`, which a discard runs, deletes every text nothing names. Between
the two, the text goes. A text already there and unnamed is not written again, so on Postgres a collect running at once deletes it even inside a transaction. The same
store-then-name is in the site's own list, in recorded changes, and in two of the command line's upgrades.

## Acceptance criteria

- [ ] Tests show it first, made certain by running a collect between storing and naming; on Postgres with two connections too, a text already there included.
- [ ] No text a save, publish, change, sync, import, deploy or undo has stored is deleted before it is named, whoever else collects, in one server or several, and beside a server
      of an earlier release as far as can be; what is left there is said. Every place that stores or collects is listed here, and a test holds a new one to the same way.
- [ ] A save never waits long, and two saves of the same new text at once both succeed.
- [ ] A hash with no text is an error that names the file, never an empty file or a removed one: when read, compared, published, exported or copied. It can't be saved over unseen
      or published as empty. The person can still save the file anew or put back Main's, and `crombolo` says the same.
- [ ] The release notes say how to find files already lost this way, with an existing command.
- [ ] No new command. SQLite and Postgres, docs.
