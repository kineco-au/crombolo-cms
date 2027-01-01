# 954 — A lived-in site is upgraded

**Epic:** B — Packaging and upgrades · **Priority:** must · **Size:** M · **Release:** 0.117.0
**Depends on:** 940

## Story

As someone upgrading a site that has been in use, I want the upgrade tried on a site like mine, so that what was open, waiting or already done still works afterwards.

## Context

Asked for by the maintainer, 2026-12-28, for the stability release. The `beside` jobs run a release next to the ones before it (`601`), on a site made for the purpose. Upgrade
tests start from a new site with one thing prepared. Several of 0.116.0’s stories say what an upgrade leaves as it was: a workspace opened before, a removal accepted
before, a move made before, a change that can only be undone by hand.

**A lived-in site has:** open workspaces with edits, moves and deletions; one sent for approval, one approved and one scheduled; changes that can be undone, from
imports, publishes and work by hand; things in each recycle bin; types changed since their pages were written; and people limited to folders and languages.

**Decided** (2026-12-28): the site is made anew in each run, by a script working on the earlier release installed as the `beside` jobs install one, so it can’t go
stale. From the last two releases; a third is added only if these find faults. What earlier faults left on real sites is looked for by the people who host
Crombolo, with the damage check, while a candidate waits.

## Plan

1. **The script that lives in a site,** using only what the earlier release’s own `crombolo` and API offer, with what it made listed for the checks after.
2. **Beside `scripts/release-beside.ts`,** on Postgres, and on SQLite with the same script.
3. **After the upgrade:** the damage check, each workspace published or refused with a reason, each approval and schedule, each earlier change undone.
4. **The step for the hosts** in the release skill. Going through a candidate waits for `941`, which isn't in 0.117.0.

**No candidate** (decided 2026-12-29): 0.117.0 goes out at once after the full suites pass (the clear runs of `938` moved to `1100`, 2026-12-30), and what is found later goes into 0.117.1.

## Acceptance criteria

- [x] A lived-in site of each of the last two releases is upgraded to this one, on SQLite and Postgres, on release builds, with the time it adds measured and written here.
- [x] After it: the damage check of `940` finds nothing, each open workspace publishes or says why not, each waiting approval and schedule still stands, and each
      earlier change is undone or names what it can’t bring back.
- [ ] What the release notes say an upgrade leaves for a person to do is tried, and is all there is. *Not all: the end of this page lists the lines tried and those held only by
      their own stories' tests.*
- [x] People who host Crombolo are asked to run the damage check on their sites as the release is announced to them; the release skill says so.
- [x] Every fault found is fixed in 0.117.0, here or in a story of its own. *Four are fixed here; the other four, below, are `1108`, in 0.117.0, and `1109` to `1111`, moved to
      0.118.0 by the maintainer on 2026-12-30.*
- [x] No new `crombolo` command: nothing a site does changes. `docs/testing.md` and `docs/packaging-and-upgrades.md` say so.

## Implementation

- **`scripts/release-lived-in.ts`** upgrades the site and tries it, and **`scripts/lived-in-site.ts`** lives in it, with the commands and the
  Management API of the release it is given. `scripts/installed-release.ts` holds what installs and runs a release, taken out of `release-beside.ts`, which uses it too.
  `docs/packaging-and-upgrades.md`, "A lived-in site upgraded", says what is done and what must hold.
- **In CI** the four `lived in` jobs run on a release commit only, as `beside` does: the newest and the one before, on SQLite and Postgres. A tag is refused
  unless its commit's CI run is green, so `release:verify-ci` needs nothing of its own.
- **The step for the hosts** is in the release skill: the message that announces a release asks for `crombolo content check` on each site.
- **The pairs and sequences of 938:** nothing joins them, as no operation is added. What a type's change in a workspace does is as before; it is let through where it was refused.
- No new `crombolo` command.

**What it adds to a release's CI.** Each job ran on its own beside other work on one machine; in CI the four run at once, so a release waits for the longest and no other push for any.

| Upgraded from | SQLite | Postgres |
| --- | --- | --- |
| 0.116.0 | 348 s | 367 s |
| 0.115.0 | 336 s | 331 s |

Some 130 seconds of it is living in the site, 90 is waiting for what is due, and five or six seconds each undo with its damage check. The last run of each found no fault.

## What it found

Each was reduced and confirmed. The first four are mended here, with `tests/lived-in-faults.test.ts` failing first.

| What a person saw | Now |
| --- | --- |
| In production, `crombolo types … --workspace` was refused, *the definitions changed without a new version*, though publishing gives them one | done; refused in plain words where types change only with a deploy, as the back office does |
| Two types with a problem each: `types update` was refused for each because of the other, so what `977` asks for at the upgrade couldn't be done with the command it names | with `--no-apply` they are changed one by one; the refusal says so. One type's problem could also hide the same one in another type; it no longer does |
| On SQLite any command, one that only reads too, could stop at once with *database is locked* as another ended | the lock is waited for from the start |
| `crombolo upgrade` said `schema   undefined +` where only the framework's migrations ran | `up to date` |

In stories of their own, none of them new in 0.117.0: `1108`, `1110`, `1111` and `1109`, in the order below.

- **A site's own content files can't be applied to it once a photo was uploaded.** `crombolo media import`, `content export --all`, `site apply`: refused, *"pier.png" is
  already here and its umbracoFile differs from the bundle's*, for each item uploaded on the site. Nothing is lost. A file's address is made from the item's key
  (`packages/server/src/seed/compile.ts`), and the site's is another, so the two never compare as the same. Closed by `1108`: the trial now counts such a refusal as a fault.
- **A page moved since its content file was written is written to a second file.** `content export --all` leaves the first, and the next `site apply` stops at
  *the key … is also content/pages/leaflet.ts's*, until one is deleted by hand (`packages/server/src/seed/export.ts`).
- **An upgrade, and `crombolo status`, name commands as servers.** Each command that opens the site is noted as a server (`packages/server/src/schema.ts`), so for a minute after it
  the upgrade says that *… (web) on 0.116.0 is still running*, once for each.
- **A server beside which types are published from the command line is read only until it is restarted,** as `docs/schema-at-runtime.md` has it, but what it says is *Try again
  shortly*, and the command that published says nothing of a restart.

## What the release notes leave for a person to do

Tried on a site made on 0.116.0 and upgraded, by a script used once, but for what the trial itself does in each release:

| Story | What was tried | What it showed |
| --- | --- | --- |
| `977` | a site with two types that need `variesByCulture` | the check names each, the server doesn't start and says why; mended as the notes say, it starts. The notes now name `--no-apply` |
| `944` | `recycle-bin empty` with a page and a Library item in the bin | deletes both, naming each |
| `943` | media deleted for good before and after | its file is under `.deleted/`; `--permanently` empties it |
| `971` | `workspace conflicts` on a workspace opened before | `@` and twelve characters after each item |
| `968` | a workspace opened before and never worked in | still open and listed; nothing closes it |
| `969` | a release scheduled before, with a draft made since | refused, and says that publishing also takes the draft |
| `957`, `1022` | an import made before, edited since and undone | asked about what was edited; `skip` and `discard` do what they say; undone again it is back |
| `979`, `980`, `981` | an import into a workspace, and a file with drafts applied with `--publish` | what was changed on the site stays; `take-bundle` takes the file's; the draft stays a draft |
| `836`, `947` | a replace with a file from before | names what it takes away before it is told to, and then does that |
| `1012` | a page made in a workspace opened before | goes live among the pages it was made with |
| `972`, `1007`, `1024` | deleting types in use, an id in use, a folder made in a Library item | 409, 400 and 400, each saying why |
| `993`, `1340` | a group with Publish and without Update | is as it was, and publishes what others wrote in a workspace |
| `942` | `content check` | nothing |
| `975` | `upgrade check` on a site with a number made in the back office | nothing to list |
| `983`, `987`, `1038` | content files, a users file and a whole-site file from before | in each run of the trial |

Not tried on an upgraded site, and held by the tests of their own stories: what needs a second site (`986`, `1043`, `1048`), a host's own subscriber (`1015`, `1025`), a deploy with other
code or a killed upgrade (`964`, `965`, `1001`), and who may do what (`955`, `982`, `988` to `991`, `992`, `994`, `1003`, `1010`). Nothing else was left to do on the
upgraded sites.
