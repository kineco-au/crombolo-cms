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

**A database or a secret key that the shell itself sets** (the maintainer, 2027-01-01, in place of a refusal, which was never released): `CROMBOLO_DB`, `CROMBOLO_POSTGRES_URL`, `DATABASE_URL`, `CROMBOLO_SQLITE_FILE` and `CROMBOLO_SECRET_KEY` are for the site whose folder the command is run in. Another site's folder named in the command uses its own `.env` and defaults. Any other variable of the shell's holds for both sites.

Where the command is run in no site's folder (`DATABASE_URL=… crombolo content find --profile site` in a deploy script), nothing but the named site can be meant, so the shell's are for it, and win over its `.env` as they would in its own folder. Where two site folders are named there, each one's `.env` wins, and the shell's fills in what it doesn't say. Left out there, the command would open or make an empty SQLite file.

With nothing in the shell the named site's `.env` decides. Where that says nothing either, it is as in its own folder: its SQLite file is found there, a Postgres site with no address fails, and a site with no secret key says so to what needs one.

## Built

- **One place changes the settings** (`useSettingsOf`, `packages/cli/src/support/site-env.ts`): it makes the environment what Bun would make it in the other folder. Bun itself is started there for a moment and asked, so the files, their order and what they quote are read as they are at a start. What this folder's own `.env` files gave is taken away first: a variable whose value is as they give it.
- **It is done before anything is read of a site:** as its config is loaded, so before its sign-in is asked for, and as the command moves into the folder. `push` and `pull` load each side's as they come to it. A site on this machine that a command asks has its own put back at each call.
- **What says which site, and as whom, stays the command's own:** the profile and workspace variables, the credentials' place, `CROMBOLO_ACTOR`, `CROMBOLO_DEBUG` and the passphrase for a file. `CROMBOLO_TOKEN` in a site's `.env` is that site's.
- **Two sides that come to one database are refused** by `push`, `pull`, `workspace push`, `workspace pull` and `workspace open --from`, with one sentence. Nothing sensible is lost: tried on one database before, `workspace push` and `workspace open --from` were refused in every case, for a workspace of that name "open there already", and `workspace pull` had no link to pull from. The address is compared, not its text: a port left out, a password or `127.0.0.1` for `localhost` makes no other database.
- **The sign-in and the secret key** came from the wrong site too. A command from a development folder didn't ask for the sign-in that the named site asks for, and what it kept sealed on the named site was sealed under this site's `CROMBOLO_SECRET_KEY`, which the named site can't open. One `pull --from b` left b unable to make its own `site export`. Both are mended here for what is done from now on. A site already left so is story 1267. Tested for the signing key, a webhook's typed header, an extension's secret setting and the key e-mail is sent with. No command seals or opens a two-factor secret, so there is no test of one.
- **Late reads.** With `workspace push`, `workspace pull` and `workspace open --from`, two sites are open in one process. A recorder (`tests/support/env-recorder.ts`) notes each variable the packages read, where, and whose settings were in force. Over those three commands, `push` and `content find`, everything was read as each site was opened, under its own settings, and nothing after. `tests/settings-of-two-sites.test.ts` keeps that for `workspace push`, and lists the files that read the environment themselves, so a new one is noticed.

- **Whose the shell's are** is `shellFor` (`packages/cli/src/support/site-env.ts`): all of the shell's for the site the command is run in, or for the one that is named where it is run in none, and all but those five for another. A folder is a site's where it, or one above it, has a `crombolo.config.ts`, so a shell in a site's `components/` is at work on that site.
- **`pull --from` in an empty folder** starts a site there, so the shell's are the new site's, as they are for `start --from`, and the named one uses its own. The two are compared as any two are, which they were not before: with one database in the shell and in the named site's `.env`, the site would have been copied over itself.
- **Two site folders named from a folder that is no site's** (`push --from a --to b`): the shell's can't be meant for both, so each site's own `.env` wins, and the shell's fills in only what it doesn't say (`shellFillsIn`). A site whose `.env` has an address takes neither address of the shell's, and one that names only a file stays on it. Two that come to one database are refused. Tried first with the shell's for both: a site then sealed its signing key with the shell's secret key, and couldn't open it in its own folder.
- **A deploy folder's own `.env`** isn't the shell's. Nothing in it reaches the site that is named.

**Known limit:** what a site goes on doing after a call to it has answered may read the other's settings, if the other has been asked meanwhile: a webhook's `env:` header or a site's own action, during those three commands. Nothing in the trial did, and it can't be told cheaply when it would. It is story 1266.

No migration, command or setting. The words on the shell in the release notes are provisional until the maintainer has approved them.

## Acceptance criteria

- [x] Each command above reads and writes the site it names and nothing of the other, by `--profile`, `--to`, `--from` and `CROMBOLO_PROFILE`.
- [x] The media folder, the site's address, its e-mail, a content lock and workflows turned off are the named site's.
- [x] The named site's sign-in is asked for, and what is sealed there opens with its own key.
- [x] A copy, or a workspace sent, whose two sides come to one database is refused.
- [x] The same on Postgres, with two databases.
- [x] A database or a secret that only the shell names is dealt with as decided.
