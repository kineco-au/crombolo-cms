# 1264 — A command given another site's folder acts on that site, with that site's own settings

**Epic:** Q — A site from the command line · **Priority:** must · **Size:** M · **Release:** 0.118.0
**Depends on:** —

## Story

As someone with two sites on one machine, I want a command I give the other site's folder to act on that site alone, so that I never change the site I happen to be in while I'm told the other was changed.

## Context

A profile can name a site folder (`crombolo profile add copy --path …`), and a command given it is said to run "as it would run in that folder" (`docs/remote-protocol.md`). It didn't. Bun reads the `.env` of the folder a command is started in and of no other. The command then changed folder, or read the other folder's `crombolo.config.ts`, and never its `.env`. So each setting the other site keeps in its `.env` was taken from the first site, its database among them.

**Seen on v0.117.1 and on land-118**, on SQLite with each site's database named by its full path in its own `.env`. On v0.117.1 the same was seen on Postgres, for `content find`, `content new`, `push --to` and `site import --replace`, with a database for each site. Everything was run in the folder of site a, and named site b:

| Command | What it said | What it did |
| --- | --- | --- |
| `content find --profile b`, `workspace list --profile b` | b's name | listed what a holds |
| `workspace open`, `content new --workspace`, with `--profile b` | made on b | made in a, nothing in b |
| `site import <file> --replace --profile b` | imported | **0.117.1: replaced what a had live, at once.** land-118: left a change in a that would, once published |
| `push --to b --yes` | "replaced b with this site" | replaced a with itself; b untouched |
| `pull --from b --yes` | "replaced this site with b" | a kept its own content |
| `workspace push --to b` | a workspace of that name is open there already | was looking at a; sent nothing |
| `media import`, `users invite`, with `--profile b` | done on b | the file in a's media folder, a link with a's address |

- **On Postgres** the address can be set nowhere but in the environment, so two folders with a database each always met it.
- **On SQLite** the default file, or one named by a relative path, is found from the other site's folder, and was right. The other settings in the `.env` were not.
- **Not met:** `site deploy` refuses a folder, and `types` commands take no profile.

**Since when:** folder profiles came with story 352, in 0.66.0.

**What someone who ran one should check**, where either site is on Postgres or names its SQLite file by a full path, and the command was given a folder by `--profile`, `--to`, `--from` or `CROMBOLO_PROFILE`:

1. What the command said it did to the site it was given, it did to the site it was run from. Look there for workspaces, changes, pages, users and members meant for the other, and discard an unpublished import before anybody publishes it.
2. The site that was named didn't get what was sent: a `push` or a `pull` between the two never carried its content.
3. A backup in the named folder's `backups/` may be of the other site. Don't restore it without looking.

Until this release: run a command in the folder of the site it is meant for. To copy between two such folders, `site export` in one and `site import` in the other.

## Decided

**A variable the shell itself sets, and neither `.env`,** as a container or a CI job that exports `DATABASE_URL` does: refused where it names a database or is the secret key, and a site folder is given. It can't be told whose it is. Refused before either site is read, naming the variable, with the two ways out. Any other variable of the shell's holds for both sites.

With nothing in the shell the named site's `.env` decides. Where that says nothing either, it is as in its own folder: its SQLite file is found there, a Postgres site with no address fails, and a site with no secret key says so to what needs one.

## Built

- **One place changes the settings** (`useSettingsOf`, `packages/cli/src/support/site-env.ts`): it makes the environment what Bun would make it in the other folder. Bun itself is started there for a moment and asked, so the files, their order and what they quote are read as they are at a start. What this folder's own `.env` files gave is taken away first: a variable whose value is as they give it.
- **It is done before anything is read of a site:** as its config is loaded, so before its sign-in is asked for, and as the command moves into the folder. `push` and `pull` load each side's as they come to it. A site on this machine that a command asks has its own put back at each call.
- **What says which site, and as whom, stays the command's own:** the profile and workspace variables, the credentials' place, `CROMBOLO_ACTOR`, `CROMBOLO_DEBUG` and the passphrase for a file. `CROMBOLO_TOKEN` in a site's `.env` is that site's.
- **Two sides that come to one database are refused** by `push`, `pull`, `workspace push`, `workspace pull` and `workspace open --from`, with one sentence. Nothing sensible is lost: tried on one database before, `workspace push` and `workspace open --from` were refused in every case, for a workspace of that name "open there already", and `workspace pull` had no link to pull from. The address is compared, not its text: a port left out, a password or `127.0.0.1` for `localhost` makes no other database.
- **The sign-in and the secret key** came from the wrong site too. A command from a development folder didn't ask for the sign-in that the named site asks for, and what it kept sealed on the named site was sealed under this site's `CROMBOLO_SECRET_KEY`, which the named site can't open. One `pull --from b` left b unable to make its own `site export`. Both are mended here for what is done from now on. A site already left so is story 1267. Tested for the signing key, a webhook's typed header, an extension's secret setting and the key e-mail is sent with. No command seals or opens a two-factor secret, so there is no test of one.
- **Late reads.** With `workspace push`, `workspace pull` and `workspace open --from`, two sites are open in one process. A recorder (`tests/support/env-recorder.ts`) notes each variable the packages read, where, and whose settings were in force. Over those three commands, `push` and `content find`, everything was read as each site was opened, under its own settings, and nothing after. `tests/settings-of-two-sites.test.ts` keeps that for `workspace push`, and lists the files that read the environment themselves, so a new one is noticed.

- **A database or a secret key that only the shell names** (`refuseShellsOwn`, asked as a site folder is chosen, `packages/cli/src/profiles/choose.ts`): `CROMBOLO_DB`, `CROMBOLO_POSTGRES_URL`, `DATABASE_URL`, `CROMBOLO_SQLITE_FILE` and `CROMBOLO_SECRET_KEY`. Not refused: one that the named folder's `.env` gives the same, one that is as this folder's `.env` gives it (which is then this folder's and not the shell's), one set to nothing, and the folder the command is run in. The commands with a second site (`workspace push`, `pull`, `open --from` and `diff --to`) choose it before they read this one. Where a workspace's link names the other site, this site is read to find it, and the refusal comes before the other is read or anything is written. The failing tests showed it first: each of eight commands read a site, and `content find` listed the shell's database under the other's name.

- **Three it refuses though none could send work to the wrong site:** `CROMBOLO_DB` by itself, a relative `CROMBOLO_SQLITE_FILE`, which each folder has a file of its own for, and a `DATABASE_URL` exported for another program where both sites are on SQLite. They are refused because the decision names these variables, and which database a site uses isn't known until its config is read. Each variable is a case of its own in `site-env.ts` (`ONE_SITES`), so one can be let through in a line.

**Known limit:** what a site goes on doing after a call to it has answered may read the other's settings, if the other has been asked meanwhile: a webhook's `env:` header or a site's own action, during those three commands. Nothing in the trial did, and it can't be told cheaply when it would. It is story 1266.

No migration, command or setting.

## Acceptance criteria

- [x] Each command above reads and writes the site it names and nothing of the other, by `--profile`, `--to`, `--from` and `CROMBOLO_PROFILE`.
- [x] The media folder, the site's address, its e-mail, a content lock and workflows turned off are the named site's.
- [x] The named site's sign-in is asked for, and what is sealed there opens with its own key.
- [x] A copy, or a workspace sent, whose two sides come to one database is refused.
- [x] The same on Postgres, with two databases.
- [x] A database or a secret that only the shell names is dealt with as decided.
