# Less to keep in step: more simplifications for 0.119.0

**Status:** accepted, stories `1172` to `1185` for 0.119.0, one for each item in order; decisions open in `1172`, `1175` and `1180` · **Date:** 2026-12-31

`one-place-for-each-rule.md` found that most faults of 0.117.0 came from one rule written in several
places. Its stories cover where an item is, imports, undo and what an operation records. This lists
what else is written more than once, or kept for nobody, found by three readings of the 0.117.0 code.
All of it was **read, not run**. Where it says *checked*, a second reading of the lines agreed.
Each can be accepted alone.

## The list, best first

| | What | Size | Faults it has caused | People would notice |
|---|---|---|---|---|
| 1 | Help for sites older than 0.116.0 goes | L, in parts | few | An older site upgrades by way of 0.118 |
| 2 | Publishing is one act, however it was asked for | L | 705, 967, 971, 1000, 1027 | Some refusals worded alike |
| 3 | A time belongs to a release alone | L | 817, 962, 969, 971, 1027 | Nothing |
| 4 | Whether two workspaces clash is asked one way | L | 789, 907, 967, 971, 1027 | A pick in a release no longer restarts an approval |
| 5 | A workspace says whether a page will be live | L | 899, 919, 926, 1044, 1051, 1055, 1061, 1076, 1083, 1143 | Nothing |
| 6 | A command works the same in a folder and on a hosted site | L, a family at a time | 863, 864, 944 | Paths, `--workspace` and exit codes match |
| 7 | What only Main keeps in files is saved by one function | M to L | 999, 1005, 1008, 1046, 1066, 1069 | More in *Changes*, with a name |
| 8 | A refusal is written one way | M | none by number | Some exit codes change |
| 9 | The schema store goes | S to M | 106, 1000, 1005, 1008 | A setting goes |
| 10 | Replacing a site is one operation | M | 836, 860, 978, 985 | A push's dry run tells the whole truth |
| 11 | Each server is told what to forget in one way | M | 1001, 1066 | Nothing |
| 12 | What a type's change costs is worked out once | S | none by number | Version numbers move differently |
| 13 | The workspace a request names is looked up in one place | S to M | none by number | An approver sees the history of a page they can see |
| 14 | Putting an item into a workspace, and taking it out, are written once | M | 926, 958, 970, 1021, 1039, 1056, 1072 | Nothing |

**1. Help for sites older than 0.116.0.** Some 180 steps bring a database up from 0.3.0, about 12,000
lines, and about 9,400 more on the command line convert old forms, routes and definitions. Beside them
are a false approval request written so that a 0.110.0 server leaves a scheduled workspace alone, 21
stubs of moved commands, and branches of the remote protocol for older sites. Every new migration needs
an undo by hand in the tests for this. One step to 0.116.0's database takes the place of the old ones,
and an older site is told to upgrade to 0.118 first. In parts: the converters, the database steps, the
stand-ins, the protocol. Overlaps `619`, which is for 1.0 and suggests 0.102 as the oldest.

**2. Publishing is one act.** One engine writes, but nine ways lead to it, by hand, by the last approval,
past approval, several together, a release, a time, each with its own checks and its own record of who
approved. One `publish` checks in one order and writes the approvals and the end of the request in the
publish's own transaction. Several published together is a release without a name.

**3. A time belongs to a release alone.** A workspace and a release each have a clock, a claim, a check and
a retry, eleven pairs of functions over the same dozen columns. A workspace given a time becomes a
release of one, kept out of the list. After `1116`, `1117`, `1122`.

**4. Clashes.** Publishing together, scheduling and releases compare two workspaces by different code
(*checked*: one by `JSON.stringify`, one treating empty values as equal), and keep the answer in four
ways. One question on the merge `1088` builds, and one stored answer. Then most of
`scheduled-in-main.ts` (1,067 lines), which watches each write to Main, has nothing left to watch.

**5. Whether a page will be live** is worked out from three facts in six places, for the page and again
for each language, and they answer differently for a page made in the workspace. Each language's row says
*live*, *not live* or *as Main has it*. The longest list of faults here.

**6. Commands written twice.** Undo and history, the media library, members, users, jobs and the audit log
have one implementation for the folder you are in and another for `--profile`, some 2,500 lines. Two
patterns with one implementation are there already. Undo first.

**7. Files only Main has:** member types, workflows, languages, addresses, an extension's types. Eleven
writers each do some of: lock, check what is scheduled, write, raise the version, record who, tell other
servers, put back on failure. Nearly each leaves out another. `1097` finishes work cut short; it doesn't
make them share the rest.

**8. Refusals.** Four files use the shared form and a dozen have a table of their own. A rollback that needs
approval ends with 8, *refused*, in the folder, and with 6, *try again*, on a hosted site. With `1091`.

**9. The schema store** keeps `schema/` in S3 or Azure for other servers. Types have moved to `components/`,
which it doesn't carry, and since `1066` servers get both from the database. After `1097`, `1099`, `1157`.

**10. Replacing a site.** `site import --replace`, `push` and `pull` over a folder end in one function, each
with its own check before. A push's dry run says nothing of workflows. After `1095`, `1119`.

**11. What servers forget.** A server that missed messages reloads a list written by hand, one whose
database was put back another (*checked*: the first leaves out releases, search settings and the inbox). One
register of what is kept in memory, and both drop all of it.

**12. A type's change** is classed by three pieces of code. A field that no longer varies by language is
nothing to a save, breaking to a publish and additive to `types check`.

**13. The workspace a request names** is looked up in six places, which differ on approvers who aren't
members.

**14. Putting in and taking out.** Copy, a pick in a release, staging again and reopening each write an
item's state into a workspace by hand. `1159` writes the first part, what else goes with a waiting row.

## Faults found on the way

Read in the code. Each needs a test that fails first.

- A release drops who approved a change brought from another site; published by hand it is kept (*checked*).
- A publish without approval is recorded after it commits, so a server stopped between leaves it published
  with no record that approval was passed over (*checked*).
- Two workspaces in a release that give a page different templates can't be settled by picking one (*checked*).
- A scheduled release isn't published if a member group is renamed between its check and its publish.
- A server that missed messages can keep old search settings and releases (*checked*, see 11).

## Recommendation

**Accepted by the maintainer, 2026-12-31:** all fourteen are stories for 0.119.0, and what follows is as it was proposed. The faults found on the way have no stories yet.

For 0.119.0: **1, 2, 3, 6, 8, 11 and 12**, with **4** and **5** for the release after, as both stand on
`1088` having settled. **13** goes with `1091`. **7, 9, 10** and **14** wait for the 0.118.0 and 0.119.0
stories they follow. The five faults are fixed in 0.118.0, as stories of their own.

0.119.0 has 21 stories, most of them simplifications too. Adding seven makes it as large as 0.118.0 in
work: 884, 886, 916, 932 and 875, which add things, could go to 0.120.0 with Slack.

## Open decisions

1. The oldest release that upgrades straight: 0.116.0, or 0.102 as `619` and `624` suggest.
2. Whether the schema store, a public setting, may go.
3. Whether a pick in a release should stop changing the other workspace.

## Looked at and left

The publish engine, the locks, the content cache's catching-up, the timers of jobs, the merge of type
files, the bundle formats and the test runner's scripts are sound. What someone agreed to lose is kept in
several places, but drafts cause most of its faults, and `1123` removes them. Not read closely: backup,
value conversions, linked workspaces, the marketplace, and the 189 settings.
