# 1327 — What a publish warns of is shown in the back office

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.119.0
**Depends on:** 1302

## Story

As someone who publishes a workspace in the back office, I want to be told what the publish has to say, so that I know what is left for somebody to do.

## Context

Found by reading, 2027-01-01, while `1302` was built. Not yet shown by a test.

A publish answers with `warnings`. `crombolo workspace publish` and the MCP tool print them. The back office passes on only the change's id (`#finished` in `workspace-scheduling.js`), and a publish without approval ignores the answer (`#withoutApproval` in `workspace-request.js`). An undo done at once does show them, on the change's page (`change-page.js`).

Each publish on a person's word, on an approval or at its time also writes its warnings in the audit log. Nobody is sent there.

**What a workspace's publish can warn of,** read from the code:

| It says | Asks for something to be done | Told in the back office elsewhere |
| --- | --- | --- |
| *Its packages aren’t installed yet. The site tries again every minute. Don’t restart the site until they are, or undo the change.* With why, where the install failed (`site-packages.ts`) | **Yes:** not to restart, or to undo | **In part.** *Health Check* names it as an error under *Work cut short*, with why the last try failed. Under *Installing code* it asked for a restart all the same, until `1328`. |
| *Its code takes effect once the site restarts.* (`published-code.ts`) | **Yes:** a restart | After it: *Health Check* (Code from packages), and *Bundles*. Not before it |
| *<Extension>'s settings are saved. It could not start: …* (`extension-settings-tried.ts`) | **Yes:** mend the settings | *Health Check* says which extension could not start. A release says it before its publish |
| *It is published. Some of what follows isn’t finished yet. The site tries again every minute.* (`publish-journal.ts`) | No, unless it goes on | No |
| *There is already a page called "…" there, so this one is called "…".* (`page-names.ts`) | Perhaps: another name | No, but the page shows its name |
| *Hostnames another page has now, so not put back: …*, and the same of a language that is gone (`undo-gives-back.ts`) | Perhaps: give the page another | Before the undo is made, among what it leaves |
| *The folder "…" stays, as something else is in it.* (`folders-binned.ts`) | Perhaps | No |
| What the undo of an undo could not put back in the recycle bin, and why (`undo-bin.ts`, `change-undo-below.ts`) | No | Before the undo is made, as far as it is known then |
| *The order of what is in … was changed in Main since; the workspace's replaces it.* | No | *To know*, before the publish |
| *The folder "…" is now called "…", and was moved to "…".* (`1302`) | No | *To know*, before the publish |
| *<File> is already gone from Main.* (`workspace-schema.ts`) | No | No |

**The first two meet.** Where the packages couldn't be installed, *Health Check* and *Bundles* still say that the code runs once the site restarts, and only the error under *Work cut short* says not to restart it yet, once a try has failed. `crombolo start` tries to install them again before it starts the site. `1328` mends this for 0.118.0.

Of several workspaces published together, each sentence says which one it is of.

## For the maintainer to choose: where it is shown

After a publish the workspace is closed and its screen is left, so the sentences need a place of their own.

- **A (proposed). On the change's page,** which the publish opens, in a box at its top, as an undo done at once has it now. The change keeps what was said, so that somebody who comes later reads it too. A publish without approval opens the same page. Keeping them needs a place to keep them in: a column, and so a migration, or the change's own detail.
- **B. The same box, not kept.** Smaller, with no migration. It is gone once the page is left, and a publish at its time tells nobody.
- **C. In the dialog,** which stays open with what was said and a *Close* button, only where there is something to say. Nothing is kept.

Whichever it is: what asks for something to be done comes first, and is the only part drawn as a warning. What still holds belongs in *Health Check* as well, and goes from there by itself once it is done, as an install that failed does already.

## What to build

1. A test that publishes a workspace from the back office's own client code, and fails as the sentences are dropped.
2. The place chosen above, for a publish, one without approval, an approved one and a release.
3. *Its code takes effect once the site restarts* is said before the publish too, under *To know*.

## Acceptance criteria

- [ ] The maintainer has chosen where it is shown, on a design board where it is a new element.
- [ ] Every sentence of the table is shown in the back office after a publish, a publish without approval, an approved publish and a release's.
- [ ] What asks for something to be done comes first.
- [ ] A person is named nothing that they may not open.
- [ ] No new `crombolo` command, as it says these already, and no operation added.
- [ ] `docs/workspaces.md` and `docs/diagnostics.md` say so.
