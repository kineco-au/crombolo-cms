# 1328 — Health Check says when a change's packages aren't installed

**Epic:** C — The backoffice, end to end · **Priority:** must · **Size:** S · **Release:** 0.118.0
**Depends on:** 1285

## Story

As whoever looks after a site, I want the back office to say that a published change's packages aren't installed yet, and not to ask for a restart until they are, so that I don't restart the site into code that it can't run.

## Context

Found by reading on 2027-01-01, while `1302` was built, and told in `1327`.

Since `1220`, a publish whose packages can't be installed warns: *Its packages aren’t installed yet. The site tries again every minute. Don’t restart the site until they are, or undo the change.* The command line, the MCP tool and `crombolo status` say so. *Health Check* (Installing code) and *Bundles* said at the same time that the code runs once the site restarts, which is the opposite of what is asked.

**Read while this was built:** *Health Check* did name the packages in one place already, as an error under *Work cut short*, with why the last try failed. That line stays. So while packages are missing there are two: that error, which says why, and the warning added here, which stands where the restart was asked for and where somebody looks.

What a publish itself warns of in the back office is `1327`. The word *undo* in the sentence is `1325`'s to change.

## Plan

1. `packagesMissing` (`packages-wait.ts`) is the one place that says it, for `crombolo status`, *Health Check* and *Bundles*. It reads the note in the site's folder that the server reads as it starts.
2. While it has something to say, *Installing code* says that and not that a restart is waited for. *Bundles* and `crombolo extension list` ask for none, and say nothing of it. `crombolo status` said both, and says only not to restart. Once the packages are in, each does as before.
3. It is a warning, as `crombolo status` has it.
4. What `crombolo start` does without the packages is tried on a real site, and not changed here.

## What the tests showed first

Before the code, SQLite: with packages missing, *Installing code* had no word of them and asked for a restart.

What `crombolo start` does while packages can't be installed, on a real site (`tests/integration/restart.integration.ts`), and what the server that was running does with the same files:

| What needs the package | The server that was running | One that starts |
| --- | --- | --- |
| Nothing | Serves | Starts and serves |
| A page's own code | Takes the new code, and that page answers 500 | Starts, `/health` is 200, and that page answers 500 |
| A route | Keeps the code it had, and serves | Doesn't come up: it says why, answers 503 and tries again, ten times in all |

So a restart does harm in the last case. In the second the page is broken as soon as the files are there, restart or not. An action and middleware are checked where a route is, and weren't tried. None of this is changed here.

## Acceptance criteria

- [x] *Health Check* and `crombolo health` name packages that aren't installed, in the words that `crombolo status` has, as a warning.
- [x] While they are missing, none of *Health Check*, *Bundles* and `crombolo status` asks for a restart. Once they are in, all do.
- [x] A test starts a real site whose packages can't be installed, and says whether it starts and serves.
- [x] `/health` is as it was. No new screen, migration or command.
